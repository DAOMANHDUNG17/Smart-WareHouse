"""Weekly demand forecasts and the restock quantity derived from them."""
from __future__ import annotations

import numpy as np
from sklearn.ensemble import HistGradientBoostingRegressor


def weekly(tx, products: int, weeks: int, start, quantity=None) -> np.ndarray:
    out = np.zeros((products, weeks))
    week = ((tx.created_at - start).dt.days // 7).to_numpy()
    np.add.at(out, (tx.product_id.str[2:].astype(int).to_numpy(), week), (tx.quantity_base if quantity is None else quantity).to_numpy(float))
    return out


# Every method takes history[product, week] and returns expected demand per week.
def naive(h):
    return h[:, -1]


def moving_average(h, k: int = 8):
    return h[:, -k:].mean(axis=1)


def smoothing(h, a: float = 0.2):
    level = h[:, :4].mean(axis=1)
    for t in range(4, h.shape[1]):
        level = a * h[:, t] + (1 - a) * level
    return level


def tsb(h, a: float = 0.2, b: float = 0.1):
    """Teunter-Syntetos-Babai, for products that do not sell every week."""
    prob = (h > 0).mean(axis=1)
    size = np.array([r[r > 0].mean() if (r > 0).any() else 0.0 for r in h[:, :8]])
    for t in range(h.shape[1]):
        sold = h[:, t] > 0
        prob = np.where(sold, prob + b * (1 - prob), prob * (1 - b))
        size = np.where(sold, size + a * (h[:, t] - size), size)
    return prob * size


def boosting(h, horizon: int = 2):
    """One gradient-boosted model over all products, trained on past windows of the same history."""
    scale = np.maximum(h.mean(axis=1), 1e-9)

    def lags(t):
        w = h[:, t - 8:t] / scale[:, None]
        return np.column_stack([w, w.mean(axis=1), w[:, -4:].mean(axis=1), (w > 0).mean(axis=1)])

    ends = range(8, h.shape[1] - horizon + 1)
    x = np.vstack([lags(t) for t in ends])
    y = np.concatenate([h[:, t:t + horizon].mean(axis=1) / scale for t in ends])
    model = HistGradientBoostingRegressor(max_iter=100, learning_rate=0.05, max_leaf_nodes=8, min_samples_leaf=30, random_state=0).fit(x, y)
    return np.maximum(model.predict(lags(h.shape[1])), 0) * scale


METHODS = {"Tuần trước": naive, "Trung bình trượt 8 tuần": moving_average, "Làm trơn hàm mũ": smoothing, "TSB": tsb, "Gradient boosting": boosting}


def restock(per_week, history, stock, lead: int, z: float = 1.65, pack=1):
    """Order up to demand over lead time + 1 review week + safety stock, rounded up to whole packs."""
    cover = lead + 1
    target = per_week * cover + z * history[:, -26:].std(axis=1) * np.sqrt(cover)
    return np.ceil(np.maximum(target - stock, 0) / pack) * pack
