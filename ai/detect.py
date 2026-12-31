"""Causal per-transaction features and unsupervised detectors. Labels are never read here."""
from __future__ import annotations

from collections import Counter, defaultdict, deque

import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest
from sklearn.neural_network import MLPRegressor
from sklearn.preprocessing import StandardScaler

FEATURES = ["size_ratio", "after_hours", "user_rows_1h", "same_product_1h", "user_product_rarity", "failed_logins_24h", "denied_24h", "new_ip"]
REASONS = {
    "size_ratio": "số lượng lớn hơn thường lệ của mặt hàng", "after_hours": "ngoài giờ làm việc",
    "user_rows_1h": "nhiều giao dịch trong 1 giờ", "same_product_1h": "lặp lại cùng mặt hàng trong 1 giờ",
    "user_product_rarity": "người này ít khi xử lý mặt hàng này", "failed_logins_24h": "nhiều lần đăng nhập sai trong 24 giờ",
    "denied_24h": "bị từ chối quyền trong 24 giờ", "new_ip": "đăng nhập từ IP chưa từng thấy",
}


def build_features(tx: pd.DataFrame, audit: pd.DataFrame) -> pd.DataFrame:
    """Each row only uses transactions and log entries that happened before it."""
    events = list(audit.itertuples(index=False))
    pos = 0
    failed, denied, seen_ip, fresh_ip = defaultdict(deque), defaultdict(deque), defaultdict(set), {}
    sizes, recent = defaultdict(list), defaultdict(deque)
    pair, per_user = Counter(), Counter()
    day, hour1 = pd.Timedelta(hours=24), pd.Timedelta(hours=1)
    out = np.zeros((len(tx), len(FEATURES)))
    for i, row in enumerate(tx.itertuples(index=False)):
        now, user, product = row.created_at, row.user_id, row.product_id
        while pos < len(events) and events[pos].created_at <= now:
            e = events[pos]
            pos += 1
            if e.action == "LOGIN_FAILED":
                failed[e.user_id].append(e.created_at)
            elif e.action == "ACCESS_DENIED":
                denied[e.user_id].append(e.created_at)
            elif e.action == "LOGIN":
                fresh_ip[e.user_id] = bool(seen_ip[e.user_id]) and e.ip_address not in seen_ip[e.user_id]
                seen_ip[e.user_id].add(e.ip_address)
        for queue in (failed[user], denied[user]):
            while queue and now - queue[0] > day:
                queue.popleft()
        window = recent[user]
        while window and now - window[0][0] > hour1:
            window.popleft()
        history = sizes[product][-200:]
        usual = np.median(history) if len(history) >= 5 else row.quantity_base
        clock = now.hour + now.minute / 60
        out[i] = (
            np.log(row.quantity_base / usual), max(0.0, 7.5 - clock, clock - 17.5), len(window),
            sum(p == product for _, p in window), -np.log((pair[user, product] + 1) / (per_user[user] + 30)),
            len(failed[user]), len(denied[user]), float(fresh_ip.get(user, False)),
        )
        window.append((now, product))
        sizes[product].append(row.quantity_base)
        pair[user, product] += 1
        per_user[user] += 1
    return pd.DataFrame(out, columns=FEATURES, index=tx.index)


def rule_score(x: pd.DataFrame) -> np.ndarray:
    """Baseline: number of hand-written rules hit, size used only to break ties."""
    hits = ((x.size_ratio > np.log(4)).astype(float) + (x.after_hours > 0) + (x.same_product_1h >= 4)
            + (x.failed_logins_24h >= 3) + ((x.new_ip > 0) & (x.denied_24h > 0)))
    return (hits + 0.01 * np.tanh(x.size_ratio)).to_numpy()


def size_score(x: pd.DataFrame) -> np.ndarray:
    return x.size_ratio.to_numpy()


class Forest:
    def __init__(self, seed: int = 0):
        self.model = IsolationForest(n_estimators=300, max_samples=512, random_state=seed)

    def fit(self, x):
        self.model.fit(x.to_numpy())
        return self

    def score(self, x):
        return -self.model.score_samples(x.to_numpy())


class Autoencoder:
    """Small bottleneck network; the score is the reconstruction error."""

    def __init__(self, seed: int = 0):
        self.scale = StandardScaler()
        self.model = MLPRegressor(hidden_layer_sizes=(6, 3, 6), activation="tanh", alpha=1e-3, early_stopping=True, max_iter=1000, random_state=seed)

    def fit(self, x):
        z = self.scale.fit_transform(x.to_numpy())
        self.model.fit(z, z)
        return self

    def score(self, x):
        z = self.scale.transform(x.to_numpy())
        return ((z - self.model.predict(z)) ** 2).mean(axis=1)


def combined_score(rules, forest, reference_forest) -> np.ndarray:
    """Forest percentile against a past period, plus the rule hits. Chosen on development seeds 0-1 only."""
    rank = np.searchsorted(np.sort(reference_forest), forest, side="right") / len(reference_forest)
    return rank + np.minimum(rules, 2) / 2


def explain(x: pd.DataFrame, reference: pd.DataFrame, top: int = 2) -> list[str]:
    """Plain-language reasons: the features furthest above their usual range."""
    z = (x - reference.mean()) / reference.std().replace(0, 1)
    return ["; ".join(REASONS[c] for c in r.sort_values(ascending=False).index[:top] if r[c] > 1) for _, r in z.iterrows()]
