"""Synthetic warehouse history with the column names of public.stock_transactions and public.audit_logs.

Everything here is invented. Ground truth (`label`, `true_demand`) exists only because the data is simulated.
Legitimate noise (bulk orders, overtime, mistyped passwords, new IPs) is included on purpose, so that
"unusual" and "malicious" are not the same thing.
"""
from __future__ import annotations

from dataclasses import dataclass

import numpy as np
import pandas as pd

START = pd.Timestamp("2026-01-05")  # a Monday; times are Asia/Ho_Chi_Minh wall-clock
ATTACKS = ("large", "off_hours", "split", "takeover")


@dataclass(frozen=True)
class Config:
    seed: int = 0
    weeks: int = 52
    products: int = 30
    staff: int = 8
    points: int = 4
    attacks_per_type: int = 12
    strength: float = 1.0  # scales attack quantities; lower is stealthier


def _time(day: int, hour: float) -> pd.Timestamp:
    return START + pd.Timedelta(days=int(day)) + pd.Timedelta(seconds=round(float(hour) * 3600))


def simulate(cfg: Config = Config()):
    """Return (transactions, audit, true weekly demand[product, week], typical size per product)."""
    rng = np.random.default_rng(cfg.seed)
    days = cfg.weeks * 7
    kind = rng.choice(["smooth", "seasonal", "intermittent"], cfg.products, p=[0.4, 0.3, 0.3])
    typical = rng.integers(3, 30, cfg.products).astype(float)
    rate = np.where(kind == "intermittent", rng.uniform(0.05, 0.25, cfg.products), rng.uniform(0.8, 2.5, cfg.products))
    phase = rng.uniform(0, 2 * np.pi, cfg.products)
    favourite = rng.dirichlet(np.full(cfg.products, 0.7), cfg.staff) + 0.01  # staff handle some products more
    tx, audit = [], []
    demand = np.zeros((cfg.products, cfg.weeks))

    def add(day, hour, product, user, qty, label="normal"):
        tx.append((_time(day, hour), f"SP{product:03d}", user, f"SCAN-{user % cfg.points + 1:02d}", "OUT", max(1, int(round(qty))), label))

    def log(day, hour, action, user, ip):
        audit.append((_time(day, hour), action, user, ip))

    for day in range(days):
        if day % 7 == 6:
            continue  # closed on Sunday
        for user in range(cfg.staff):
            ip = f"10.0.{user}.{rng.integers(2, 250)}" if rng.random() < 0.03 else f"10.0.{user}.1"
            if rng.random() < 0.05:
                for k in range(rng.integers(1, 4)):
                    log(day, 7.2 + 0.02 * k, "LOGIN_FAILED", user, ip)
            log(day, 7.4 + rng.random() * 0.2, "LOGIN", user, ip)
            if rng.random() < 0.02:
                log(day, rng.uniform(8, 17), "ACCESS_DENIED", user, ip)
        for p in range(cfg.products):
            season = 1 + (0.5 * np.sin(2 * np.pi * day / 182 + phase[p]) if kind[p] == "seasonal" else 0)
            for _ in range(rng.poisson(rate[p] * season)):
                weights = favourite[:, p] / favourite[:, p].sum()
                qty = typical[p] * rng.lognormal(0, 0.4)
                if rng.random() < 0.01:
                    qty *= rng.uniform(4, 10)  # legitimate bulk order
                hour = rng.uniform(17.5, 20) if rng.random() < 0.01 else float(np.clip(rng.normal(12.5, 2.4), 7.6, 17.4))
                add(day, hour, p, int(rng.choice(cfg.staff, p=weights)), qty)
                demand[p, day // 7] += tx[-1][5]

    open_days = np.array([d for d in range(14, days) if d % 7 != 6])
    for attack in ATTACKS:
        # Even spread over time: training, validation and test periods all contain some attacks.
        for slot in np.array_split(open_days, cfg.attacks_per_type):
            day, user, p = int(rng.choice(slot)), int(rng.integers(cfg.staff)), int(rng.integers(cfg.products))
            size = typical[p] * cfg.strength
            if attack == "large":
                add(day, rng.uniform(8, 17), p, user, size * rng.uniform(6, 15), attack)
            elif attack == "off_hours":
                for k in range(rng.integers(1, 4)):
                    add(day, 21 + rng.random() * 2, p, user, size * rng.uniform(1, 3), attack)
            elif attack == "split":
                hour = rng.uniform(8, 15)
                for k in range(rng.integers(6, 13)):
                    add(day, hour + k * rng.uniform(0.05, 0.12), p, user, size * rng.uniform(0.8, 1.5), attack)
            else:
                ip, hour = f"203.0.113.{rng.integers(1, 255)}", rng.uniform(9, 19)
                for k in range(rng.integers(3, 10)):
                    log(day, hour + 0.01 * k, "LOGIN_FAILED", user, ip)
                log(day, hour + 0.12, "LOGIN", user, ip)
                for k in range(rng.integers(1, 4)):
                    log(day, hour + 0.15 + 0.02 * k, "ACCESS_DENIED", user, ip)
                for k in range(rng.integers(2, 5)):
                    add(day, hour + 0.3 + 0.1 * k, int(rng.integers(cfg.products)), user, size * rng.uniform(1, 4), attack)

    frame = pd.DataFrame(tx, columns=["created_at", "product_id", "user_id", "scan_point_id", "movement_type", "quantity_base", "label"])
    logs = pd.DataFrame(audit, columns=["created_at", "action", "user_id", "ip_address"])
    frame = frame.sort_values("created_at", kind="stable").reset_index(drop=True)
    return frame, logs.sort_values("created_at", kind="stable").reset_index(drop=True), demand, typical


def poison(frame: pd.DataFrame, typical, targets, style: str, ratio: float, week: int, span: int, seed: int) -> pd.DataFrame:
    """Add fake OUT rows worth `ratio` x normal volume of each target over `span` weeks before `week`.

    bulk: a few large rows · burst: many normal-sized rows within minutes · slow: normal-sized rows spread over work days.
    """
    rng = np.random.default_rng(seed + 90_000)
    rows = []
    week_no = (frame.created_at - START).dt.days // 7
    for p in targets:
        pid = f"SP{p:03d}"
        past = frame[(frame.product_id == pid) & (week_no < week - span) & (frame.label == "normal")]
        budget = ratio * past.quantity_base.sum() / (week - span) * span
        size = typical[p] * (8 if style == "bulk" else 1)
        n = max(1, int(round(budget / size)))
        # The attacker uses the account that handles this product most often, so the user looks normal too.
        user = int(past.user_id.mode().iloc[0])
        first = (week - span) * 7
        if style == "burst":
            starts = [(first + 7 * w + int(rng.integers(6)), rng.uniform(8, 15)) for w in range(span)]
            when = [(starts[k % span][0], starts[k % span][1] + (k // span) * 0.05) for k in range(n)]
        else:
            when = [(first + 7 * int(rng.integers(span)) + int(rng.integers(6)), np.clip(rng.normal(12.5, 2.4), 7.6, 17.4)) for _ in range(n)]
        for day, hour in when:
            rows.append((_time(day, min(hour, 23.9)), pid, user, "SCAN-01", "OUT", max(1, round(budget / n * rng.uniform(0.8, 1.2))), "poison"))
    fake = pd.DataFrame(rows, columns=frame.columns)
    return pd.concat([frame, fake]).sort_values("created_at", kind="stable").reset_index(drop=True)
