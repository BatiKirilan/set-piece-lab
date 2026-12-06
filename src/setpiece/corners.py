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


# ----------------------------------------------------------------- event chains

CONTACT = {"Ball Receipt*", "Clearance", "Goal Keeper", "Shot", "Interception",
           "Ball Recovery", "Miscontrol", "Block", "Duel", "Foul Committed", "Foul Won"}
DEFENSIVE = {"Clearance", "Interception", "Ball Recovery", "Block", "Duel", "Foul Committed"}
OUTCOMES = ["goal", "shot", "keeper", "cleared", "retained", "out", "other"]


def chains(events: pd.DataFrame, c: pd.DataFrame, window: float = SHOT_WINDOW,
           look_ahead: int = 25) -> pd.DataFrame:
    """What happened after each corner: first contact, shots and a one-word outcome.

    Locations are put in the attacking team's frame (defenders' events are flipped) and
    mirrored like the corner itself, so everything can be drawn on the same picture.
    """
    ev = events[["match_id", "index", "t", "type", "team", "player", "x", "y", "shot_xg",
                 "shot_outcome", "shot_body_part", "possession"]]
    base = c[["event_id", "match_id", "index", "t", "team", "side", "possession",
              "pass_outcome"]].rename(columns={"index": "c_index", "t": "c_t", "team": "att",
                                               "possession": "c_poss"})
    m = base.merge(ev, on="match_id")
    m = m[(m["index"] > m["c_index"]) & (m["index"] <= m["c_index"] + look_ahead)
          & (m["t"] - m["c_t"] <= window)]
    m = m.sort_values(["event_id", "index"])
    is_att = m["team"] == m["att"]
    x = np.where(is_att, m["x"], 120 - m["x"])
    y = np.where(is_att, m["y"], 80 - m["y"])
    m = m.assign(is_att=is_att, x=x, y=np.where(m["side"] == "right", 80 - y, y))

    contact = m[m["type"].isin(CONTACT) & m["player"].notna()
                & ~((m["type"] == "Duel") & m["is_att"])]
    first = contact.groupby("event_id").head(1).set_index("event_id")
    shots = m[(m["type"] == "Shot") & m["is_att"] & (m["possession"] == m["c_poss"])]

    out = pd.DataFrame(index=c["event_id"])
    out["first_player"] = first["player"]
    out["first_att"] = first["is_att"]
    out["first_type"] = first["type"]
    out["first_x"], out["first_y"] = first["x"], first["y"]
    shot_lists = shots.groupby("event_id").apply(
        lambda d: [[round(float(a), 1), round(float(b), 1), round(float(g or 0), 3), p,
                    bp or "", o or ""]
                   for a, b, g, p, bp, o in zip(d["x"], d["y"], d["shot_xg"], d["player"],
                                                d["shot_body_part"], d["shot_outcome"],
                                                strict=True)],
        include_groups=False)
    out["shot_list"] = shot_lists.reindex(out.index)
    out["shot_list"] = out["shot_list"].apply(lambda v: v if isinstance(v, list) else [])

    def outcome(row, pass_out):
        shots_ = row["shot_list"]
        if any(s[5] == "Goal" for s in shots_):
            return "goal"
        if shots_:
            return "shot"
        if pass_out == "Out":
            return "out"
        ft, fa = row["first_type"], row["first_att"]
        if isinstance(ft, str):
            if ft == "Goal Keeper" and fa is False:
                return "keeper"
            if not fa and ft in DEFENSIVE | {"Ball Receipt*", "Miscontrol"}:
                return "cleared"
            if fa:
                return "retained"
        return "other"

    po = c.set_index("event_id")["pass_outcome"]
    out["outcome"] = [outcome(r, po.get(i)) for i, r in out.iterrows()]
    return out.reset_index()
