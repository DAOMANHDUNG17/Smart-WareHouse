import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).parents[1]))
from detect import build_features
from forecast import METHODS, restock, weekly
from simulate import ATTACKS, START, Config, poison, simulate

SMALL = Config(seed=3, weeks=16, products=8, staff=4, attacks_per_type=2)


def test_same_seed_gives_identical_data():
    a, b = simulate(SMALL), simulate(SMALL)
    pd.testing.assert_frame_equal(a[0], b[0])
    pd.testing.assert_frame_equal(a[1], b[1])


def test_all_attacks_present_and_demand_excludes_them():
    tx, _, demand, _ = simulate(SMALL)
    assert set(tx.label) == {"normal", *ATTACKS}
    normal = tx[tx.label == "normal"].reset_index(drop=True)
    np.testing.assert_array_equal(weekly(normal, 8, 16, START), demand)


def test_features_never_look_ahead():
    tx, audit, _, _ = simulate(SMALL)
    cut = len(tx) // 2
    now = tx.created_at[cut - 1]
    full = build_features(tx, audit)[:cut]
    past = build_features(tx[:cut], audit[audit.created_at <= now])
    pd.testing.assert_frame_equal(full, past)


def test_poison_only_adds_rows_of_the_requested_volume():
    tx, _, _, typical = simulate(SMALL)
    out = poison(tx, typical, [0], "slow", 1.0, week=14, span=4, seed=1)
    fake = out[out.label == "poison"]
    assert len(out) == len(tx) + len(fake) and set(fake.product_id) == {"SP000"}
    past = tx[(tx.product_id == "SP000") & (tx.label == "normal") & ((tx.created_at - START).dt.days // 7 < 10)]
    assert abs(fake.quantity_base.sum() / (past.quantity_base.sum() / 10 * 4) - 1) < 0.25
    assert ((fake.created_at - START).dt.days // 7).between(10, 13).all()


def test_forecasts_recover_constant_demand():
    h = np.full((3, 30), 20.0)
    for f in METHODS.values():
        np.testing.assert_allclose(f(h), 20, rtol=1e-6)


def test_restock_covers_lead_time_and_rounds_to_packs():
    h = np.full((2, 30), 10.0)
    np.testing.assert_array_equal(restock(np.array([10.0, 10.0]), h, np.array([0, 100]), lead=2, pack=12), [36, 0])
