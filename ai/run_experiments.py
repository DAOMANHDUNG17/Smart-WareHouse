"""Reproduce every number in ai/README.md:  python run_experiments.py"""
from __future__ import annotations

import argparse
import json
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.metrics import average_precision_score

from detect import Autoencoder, Forest, build_features, combined_score, rule_score, size_score
from forecast import METHODS, moving_average, restock, weekly
from simulate import ATTACKS, START, Config, poison, simulate

ALERTS_PER_DAY = 2
LEAD = 2


def threshold(scores, days):
    """Alert budget, not labels: the cut-off that would have raised ALERTS_PER_DAY on the validation period."""
    return np.sort(scores)[-min(len(scores), int(ALERTS_PER_DAY * days))]


def detection(seed: int, strength: float):
    tx, audit, _, _ = simulate(Config(seed=seed, strength=strength))
    x = build_features(tx, audit)
    day = (tx.created_at - START).dt.days.to_numpy()
    a, b, end = int(364 * 0.6), int(364 * 0.8), 364
    train, val, test = day < a, (day >= a) & (day < b), day >= b
    bad = (tx.label != "normal").to_numpy()
    forest, auto = Forest(seed).fit(x[train]), Autoencoder(seed).fit(x[train])  # training data keeps its unlabelled attacks
    rows = []
    iso, rules = forest.score(x), rule_score(x)
    scores = {"Chỉ xét số lượng": size_score(x), "Luật cố định": rules, "Isolation Forest": iso, "Autoencoder": auto.score(x),
              "Kết hợp luật + Isolation Forest": combined_score(rules, iso, iso[val])}
    for name, s in scores.items():
        cut = threshold(s[val], b - a)
        flag = s >= cut
        hit = flag & test
        row = {"seed": seed, "strength": strength, "method": name, "pr_auc": average_precision_score(bad[test], s[test]),
               "precision": bad[hit].mean() if hit.any() else 0.0, "recall": flag[test & bad].mean(),
               "false_per_day": (hit & ~bad).sum() / (end - b), "base_rate": bad[test].mean(), "transactions": len(tx)}
        for kind in ATTACKS:
            row[f"recall_{kind}"] = flag[test & (tx.label == kind).to_numpy()].mean()
        rows.append(row)
    return rows


def forecasting(seed: int):
    _, _, demand, _ = simulate(Config(seed=seed, attacks_per_type=1))
    rows = []
    weeks = demand.shape[1]
    scale = np.abs(np.diff(demand[:, :36], axis=1)).mean(axis=1)
    for name, f in METHODS.items():
        err = act = 0.0
        mase, stock_level = [], []
        stock = demand[:, :36].mean(axis=1) * (LEAD + 1)
        pipeline = [np.zeros(len(demand)) for _ in range(LEAD)]
        lost = 0.0
        for t in range(36, weeks):
            pred = f(demand[:, :t])
            if t + LEAD <= weeks:
                true = demand[:, t:t + LEAD].mean(axis=1)
                err += np.abs(true - pred).sum()
                act += true.sum()
                mase.append((np.abs(true - pred) / scale).mean())
            order = restock(pred, demand[:, :t], stock + sum(pipeline), LEAD)
            pipeline.append(order)
            stock = stock + pipeline.pop(0)
            lost += np.maximum(demand[:, t] - stock, 0).sum()
            stock = np.maximum(stock - demand[:, t], 0)
            stock_level.append(stock.sum())
        rows.append({"seed": seed, "method": name, "wape": err / act, "mase": np.mean(mase),
                     "fill_rate": 1 - lost / demand[:, 36:].sum(), "avg_stock": np.mean(stock_level)})
    return rows


def poisoning(seed: int):
    """Do fake OUT rows shift the restock suggestion, and does filtering flagged rows undo that?"""
    cfg = Config(seed=seed, attacks_per_type=1)
    tx, audit, demand, typical = simulate(cfg)
    tx = tx[tx.label == "normal"].reset_index(drop=True)  # isolates the effect of the poison
    week, span = 48, 4
    rng = np.random.default_rng(seed)
    targets = rng.choice(np.flatnonzero((demand[:, :44] > 0).mean(axis=1) > 0.8), 5, replace=False)
    rows = []
    for style, ratio in [("clean", 0.0)] + [(s, r) for s in ("bulk", "burst", "slow") for r in (0.5, 1.0, 2.0)]:
        data = tx if style == "clean" else poison(tx, typical, targets, style, ratio, week, span, seed)
        x = build_features(data, audit)
        at = ((data.created_at - START).dt.days // 7).to_numpy()
        train = at < 40
        # Clean weeks 40-43 set the alert budget; the poison only starts at week 44.
        val = (at >= 40) & (at < 44)
        usual = data[train].groupby("product_id").quantity_base.median()
        cap = 3 * data.product_id.map(usual)
        iso = Forest(seed).fit(x[train]).score(x)
        flagged = iso >= threshold(iso[val], 28)
        flags = {"Không lọc": np.zeros(len(data), bool), "Chặn trần số lượng": (data.quantity_base > cap).to_numpy(),
                 "Lọc theo luật": rule_score(x) >= 1, "Lọc bằng Isolation Forest": flagged, "Isolation Forest + chặn trần": flagged,
                 "Lọc hoàn hảo": (data.label == "poison").to_numpy()}
        clean_per_week = moving_average(demand[:, :week])
        base = restock(clean_per_week, demand[:, :week], np.zeros(len(demand)), LEAD)
        for name, flag in flags.items():
            qty = data.quantity_base.astype(float).copy()
            if "hặn trần" in name:
                qty = np.minimum(qty, cap)  # a capped row still counts as demand, so real bulk orders are not erased
            if name != "Chặn trần số lượng":
                qty[flag] = 0.0
            h = weekly(data, cfg.products, cfg.weeks, START, qty)[:, :week]
            got = restock(moving_average(h), h, np.zeros(len(demand)), LEAD)
            scope = targets if style != "clean" else np.arange(cfg.products)
            fake = (data.label == "poison").to_numpy()
            rows.append({"seed": seed, "style": style, "ratio": ratio, "filter": name,
                         "excess": (got[scope].sum() - base[scope].sum()) / base[scope].sum(),
                         "caught": flag[fake].mean() if fake.any() else np.nan})
    return rows


def one_seed(seed: int):
    return [r for k in (1.0, 0.5) for r in detection(seed, k)], forecasting(seed), poisoning(seed)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--seeds", type=int, default=20)
    ap.add_argument("--first-seed", type=int, default=100, help="seeds 0-1 were used while designing the methods")
    ap.add_argument("--out", type=Path, default=Path(__file__).parent / "results")
    args = ap.parse_args()
    args.out.mkdir(exist_ok=True)
    with ProcessPoolExecutor() as pool:
        runs = list(pool.map(one_seed, range(args.first_seed, args.first_seed + args.seeds)))
    det, fc, poi = (pd.DataFrame([r for run in runs for r in run[i]]) for i in range(3))
    for name, frame, keys in (("detection", det, ["strength", "method"]), ("forecast", fc, ["method"]), ("poisoning", poi, ["style", "ratio", "filter"])):
        frame.to_csv(args.out / f"{name}_runs.csv", index=False, float_format="%.6f")
        table = frame.drop(columns="seed").groupby(keys, sort=False).agg(["mean", "std"])
        table.columns = ["_".join(c) for c in table.columns]
        table.reset_index().to_csv(args.out / f"{name}.csv", index=False, float_format="%.4f")
        print(f"\n== {name} ==\n{table.filter(like='_mean').round(3).to_string()}")
    (args.out / "meta.json").write_text(json.dumps({"first_seed": args.first_seed, "seeds": args.seeds, "alerts_per_day": ALERTS_PER_DAY, "lead_weeks": LEAD}, indent=2) + "\n")


if __name__ == "__main__":
    main()
