import numpy as np
import pandas as pd
import pytest

from setpiece import analysis, corners, data


def test_delivery_zones():
    z = corners.delivery_zone(
        end_x=[116, 118, 116, 106, 95, 110, 105],
        end_y=[34, 41, 52, 40, 40, 40, 22],
        length=[30, 35, 45, 30, 25, 10, 30],
    )
    assert list(z) == ["near_post", "six_yard", "far_post", "penalty_spot", "edge", "short",
                       "back_of_box"]


def test_classify_schemes():
    s = corners.classify(def_box=[8, 8, 8, 3], man_share=[0.6, 0.1, 0.4, 0.9],
                         zone_share=[0.2, 0.7, 0.4, 0.1])
    assert list(s) == ["man", "zonal", "mixed", "unclear"]


def _corner_events():
    rows = [
        # corner from the right touchline, delivered to the near post
        dict(index=1, type="Pass", pass_type="Corner", t=100.0, x=120.0, y=79.9, end_x=116.0,
             end_y=45.0, pass_length=36.0, pass_outcome=None, pass_technique="Inswinging"),
        dict(index=2, type="Shot", pass_type=None, t=103.0, x=114.0, y=42.0, shot_xg=0.2,
             shot_outcome="Goal", shot_body_part="Head"),
        dict(index=3, type="Shot", pass_type=None, t=140.0, x=100.0, y=40.0, shot_xg=0.5,
             shot_outcome="Saved", shot_body_part="Right Foot"),
    ]
    ev = pd.DataFrame(rows)
    ev["match_id"] = 1
    ev["possession"] = 7
    ev["team"] = "A"
    ev["event_id"] = ["c", "s1", "s2"]
    for col in ["pass_outcome", "pass_technique", "shot_xg", "shot_outcome", "shot_body_part"]:
        if col not in ev:
            ev[col] = None
    return ev


def test_corner_mirroring_and_shot_window():
    c = corners.corners(_corner_events())
    row = c.iloc[0]
    assert row["side"] == "right"
    assert row["end_ym"] == pytest.approx(35.0)  # mirrored: near post side
    assert row["zone"] == "near_post"
    # Only the shot 3 s later counts; the one 40 s later is outside the window.
    assert row["shots"] == 1 and row["xg"] == pytest.approx(0.2) and row["goal"]


def test_frame_features_marking():
    c = pd.DataFrame({"event_id": ["c"], "side": ["left"]})
    pts = [  # (teammate, actor, keeper, x, y)
        (True, True, False, 120, 0),
        (True, False, False, 110, 40), (False, False, False, 110.5, 40.5),  # tight pair
        (True, False, False, 112, 30), (False, False, False, 112.8, 30.4),  # tight pair
        (False, False, False, 116, 36), (False, False, False, 116, 44),     # zone
        (False, False, False, 105, 50), (False, False, False, 104, 25),     # zone
        (False, False, True, 119, 40),
    ]
    fr = pd.DataFrame(pts, columns=["teammate", "actor", "keeper", "x", "y"])
    fr["event_id"] = "c"
    f = corners.frame_features(c, fr).iloc[0]
    assert f["def_box"] == 6 and f["def_man"] == 2 and f["def_zone"] == 4
    assert f["man_share"] == pytest.approx(2 / 6)
    assert f["scheme"] == "mixed"


def test_shrink_moves_small_samples_to_prior():
    r = analysis.shrink(pd.Series([0.10, 0.10]), pd.Series([10, 400]), prior=0.04, k=40)
    assert r[0] == pytest.approx(0.2 * 0.10 + 0.8 * 0.04)
    assert r[1] > 0.09


def test_flatten_event_reads_end_height():
    e = {"id": "a", "index": 1, "period": 1, "timestamp": "00:00:05.000", "minute": 0,
         "second": 5, "type": {"name": "Shot"}, "possession": 1,
         "possession_team": {"name": "A"}, "play_pattern": {"name": "From Corner"},
         "team": {"name": "A"}, "location": [110, 40],
         "shot": {"end_location": [120, 38, 1.5], "statsbomb_xg": 0.3,
                  "outcome": {"name": "Goal"}}}
    row = data.flatten_event(e, 1)
    assert row["end_z"] == 1.5 and row["shot_xg"] == 0.3 and np.isclose(row["t"], 5.0)
