"""Corner kicks: delivery, outcome and the 360 picture at the moment the ball is struck.

Every corner is mirrored so it is taken from the attackers' left (y near 0). The goal is
at x = 120 between y = 36 and y = 44, so after mirroring the near post is at y = 36.

Defensive scheme from one freeze frame
--------------------------------------
For each outfield defender in the box we measure the distance to the nearest attacker.

- tight to an attacker (<= MAN_DIST m): man-marking behaviour
- far from every attacker (>= ZONE_DIST m): holding a zone

A corner is "man-oriented" when most box defenders are tight to someone, "zonal" when most
are free of attackers, otherwise "mixed". Frames with too few visible defenders are left
unclassified.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

MAN_DIST = 1.5
ZONE_DIST = 2.5
MIN_DEFENDERS = 5          # box defenders needed to judge the scheme
SHOT_WINDOW = 20.0         # seconds after the delivery that still count as "from the corner"

ZONES = ["near_post", "six_yard", "far_post", "penalty_spot", "back_of_box", "edge", "short"]


def in_box(x, y):
    return (x >= 102) & (y >= 18) & (y <= 62)


def delivery_zone(end_x, end_y, length) -> np.ndarray:
    """Target zone of a delivery, with y already mirrored (corner from y ~ 0)."""
    x = np.asarray(end_x, float)
    y = np.asarray(end_y, float)
    ln = np.asarray(length, float)
    z = np.full(len(x), "back_of_box", dtype=object)
    box = in_box(x, y)
    z[~box & (x >= 90)] = "edge"
    z[box & (x >= 102) & (y > 30) & (y < 50)] = "penalty_spot"
    z[(x >= 114) & (y >= 30) & (y <= 50)] = "six_yard"
    z[box & (x >= 108) & (y < 38)] = "near_post"
    z[box & (x >= 108) & (y > 44)] = "far_post"
    z[(ln < 18) | (x < 90)] = "short"
    return z


def corners(events: pd.DataFrame) -> pd.DataFrame:
    """Corner deliveries with side, zone, technique and what happened next."""
    ev = events.sort_values(["match_id", "index"])
    c = ev[(ev["type"] == "Pass") & (ev["pass_type"] == "Corner")].copy()
    c["side"] = np.where(c["y"] < 40, "left", "right")
    flip = c["side"] == "right"
    c["end_ym"] = np.where(flip, 80 - c["end_y"], c["end_y"])
    c["zone"] = delivery_zone(c["end_x"], c["end_ym"], c["pass_length"])
    tech = c["pass_technique"].fillna("Unknown")
    c["technique"] = np.where(c["zone"] == "short", "Short", tech)
    c["completed"] = c["pass_outcome"].isna()

    # Shots by the attacking team in the same possession within SHOT_WINDOW seconds.
    shots = ev[ev["type"] == "Shot"][["match_id", "possession", "team", "t", "shot_xg",
                                      "shot_outcome", "shot_body_part", "x", "y"]]
    m = c[["event_id", "match_id", "possession", "team", "t"]].merge(
        shots, on=["match_id", "possession", "team"], suffixes=("", "_s"))
    m = m[(m["t_s"] >= m["t"]) & (m["t_s"] - m["t"] <= SHOT_WINDOW)]
    g = m.groupby("event_id")
    c = c.set_index("event_id")
    c["shots"] = g.size().reindex(c.index).fillna(0).astype(int)
    c["xg"] = g["shot_xg"].sum().reindex(c.index).fillna(0.0)
    c["goal"] = g["shot_outcome"].apply(lambda s: (s == "Goal").any()).reindex(
        c.index).fillna(False).astype(bool)
    c["header_shot"] = g["shot_body_part"].apply(lambda s: (s == "Head").any()).reindex(
        c.index).fillna(False).astype(bool)
    return c.reset_index()


def frame_features(corner_rows: pd.DataFrame, frames: pd.DataFrame) -> pd.DataFrame:
    """Per-corner 360 features in mirrored coordinates."""
    f = frames.merge(corner_rows[["event_id", "side"]], on="event_id")
    f = f.astype({"x": float, "y": float, "teammate": bool, "actor": bool, "keeper": bool})
    f["y"] = np.where(f["side"] == "right", 80 - f["y"], f["y"])
    att = f[f["teammate"] & ~f["actor"]]
    dfn = f[~f["teammate"] & ~f["keeper"]]
    gk = f[~f["teammate"] & f["keeper"]].groupby("event_id")[["x", "y"]].first()

    att_box = att[in_box(att["x"], att["y"])]
    def_box = dfn[in_box(dfn["x"], dfn["y"])]

    # Nearest attacker for every box defender.
    pair = def_box[["event_id", "x", "y"]].reset_index().merge(
        att[["event_id", "x", "y"]], on="event_id", suffixes=("", "_a"))
    pair["d"] = np.hypot(pair["x"] - pair["x_a"], pair["y"] - pair["y_a"])
    nearest = pair.groupby("index")["d"].min()
    def_box = def_box.assign(nearest_att=nearest.reindex(def_box.index).fillna(30.0))

    out = pd.DataFrame(index=corner_rows["event_id"].unique())
    out.index.name = "event_id"
    out["att_box"] = att_box.groupby("event_id").size()
    out["def_box"] = def_box.groupby("event_id").size()
    six = lambda d: d[(d["x"] >= 114) & d["y"].between(30, 50)]  # noqa: E731
    out["att_six"] = six(att).groupby("event_id").size()
    out["def_six"] = six(dfn).groupby("event_id").size()
    out["def_man"] = def_box[def_box["nearest_att"] <= MAN_DIST].groupby("event_id").size()
    out["def_zone"] = def_box[def_box["nearest_att"] >= ZONE_DIST].groupby("event_id").size()
    out["def_near_post"] = dfn[(dfn["x"] >= 114) & dfn["y"].between(30, 38)].groupby(
        "event_id").size()
    out["def_edge"] = dfn[(dfn["x"] >= 96) & (dfn["x"] < 102)].groupby("event_id").size()
    if len(gk):
        near_gk = att.merge(gk.add_suffix("_gk"), left_on="event_id", right_index=True)
        near_gk = near_gk[np.hypot(near_gk["x"] - near_gk["x_gk"],
                                   near_gk["y"] - near_gk["y_gk"]) <= 2.0]
        out["att_on_keeper"] = near_gk.groupby("event_id").size()
    out = out.fillna(0).astype(int)
    out["man_share"] = np.where(out["def_box"] > 0, out["def_man"] / out["def_box"].clip(1), np.nan)
    out["zone_share"] = np.where(out["def_box"] > 0, out["def_zone"] / out["def_box"].clip(1),
                                 np.nan)
    out["scheme"] = classify(out["def_box"], out["man_share"], out["zone_share"])
    return out.reset_index()


def classify(def_box, man_share, zone_share) -> np.ndarray:
    def_box = np.asarray(def_box)
    man = np.asarray(man_share, float)
    zone = np.asarray(zone_share, float)
    s = np.full(len(def_box), "mixed", dtype=object)
    s[man >= 0.5] = "man"
    s[(zone >= 0.5) & (man < 0.3)] = "zonal"
    s[def_box < MIN_DEFENDERS] = "unclear"
    return s


def defending_team(corner_rows: pd.DataFrame, matches: pd.DataFrame) -> pd.Series:
    m = matches.set_index("match_id")
    home = corner_rows["match_id"].map(m["home"])
    away = corner_rows["match_id"].map(m["away"])
    return pd.Series(np.where(corner_rows["team"] == home, away, home), index=corner_rows.index)


def build(events: pd.DataFrame, frames: pd.DataFrame, matches: pd.DataFrame) -> pd.DataFrame:
    """One row per corner: delivery, outcome, 360 features, both teams and competition."""
    c = corners(events)
    feats = frame_features(c, frames)
    c = c.merge(feats, on="event_id", how="left")
    c["scheme"] = c["scheme"].fillna("unclear")
    c["defending"] = defending_team(c, matches)
    meta = matches.set_index("match_id")
    c["competition"] = c["match_id"].map(meta["competition"])
    c["women"] = c["match_id"].map(meta["women"])
    return c
