"""What works on corners, and team-by-team set-piece cards.

Team rates come from 15-60 corners, so they are noisy. xG per corner is shrunk towards the
pool average with an empirical-Bayes weight n / (n + k): a team needs about k corners
before its own rate counts as much as the average.
"""

from __future__ import annotations

import numpy as np
import pandas as pd

from .corners import ZONES

SHRINK_K = 40
SCHEMES = ["man", "mixed", "zonal"]


def _rate(df: pd.DataFrame) -> pd.Series:
    n = len(df)
    xg = df["xg"]
    return pd.Series({
        "corners": n,
        "xg_per_corner": xg.mean() if n else np.nan,
        "xg_se": xg.std(ddof=1) / np.sqrt(n) if n > 1 else np.nan,
        "shot_rate": (df["shots"] > 0).mean() if n else np.nan,
        "goal_rate": df["goal"].mean() if n else np.nan,
    })


def zone_value(c: pd.DataFrame) -> pd.DataFrame:
    t = c.groupby("zone").apply(_rate, include_groups=False).reindex(ZONES)
    t["share"] = t["corners"] / t["corners"].sum()
    return t.reset_index()


def scheme_value(c: pd.DataFrame) -> pd.DataFrame:
    """xG per corner by delivery zone against each defensive scheme."""
    d = c[c["scheme"].isin(SCHEMES)]
    t = d.groupby(["scheme", "zone"]).apply(_rate, include_groups=False).reset_index()
    overall = d.groupby("scheme").apply(_rate, include_groups=False).reset_index()
    overall["zone"] = "all"
    return pd.concat([t, overall], ignore_index=True)


def scheme_consistency(c: pd.DataFrame, min_matches: int = 4) -> dict:
    """Do teams defend the same way from match to match? Split-half over matches."""
    d = c[c["scheme"] != "unclear"]
    keys = ["competition", "defending", "match_id"]
    per_match = d.groupby(keys)["man_share"].mean().reset_index()
    per_match["half"] = per_match.groupby(["competition", "defending"]).cumcount() % 2
    n = per_match.groupby(["competition", "defending"]).size()
    keep = n[n >= min_matches].index
    pm = per_match.set_index(["competition", "defending"]).loc[keep].reset_index()
    s = pm.groupby(["competition", "defending", "half"])["man_share"].mean().unstack()
    r = s[0].corr(s[1])
    # Spearman-Brown: reliability of the full-tournament team average.
    return {"split_half_r": round(float(r), 2), "full_r": round(float(2 * r / (1 + r)), 2),
            "teams": int(len(s))}


def shrink(rate: pd.Series, n: pd.Series, prior: float, k: float = SHRINK_K) -> pd.Series:
    w = n / (n + k)
    return w * rate + (1 - w) * prior


def team_cards(c: pd.DataFrame, min_corners: int = 15) -> pd.DataFrame:
    """One row per team and competition: how they take and how they defend corners."""
    prior = c["xg"].mean()
    att = c.groupby(["competition", "team"])
    a = att.agg(
        matches=("match_id", "nunique"), corners=("event_id", "size"),
        xg=("xg", "sum"), goals=("goal", "sum"), shot_corners=("shots", lambda s: (s > 0).sum()),
        att_box=("att_box", "mean"), att_six=("att_six", "mean"),
        att_on_keeper=("att_on_keeper", "mean"),
    )
    zone_mix = pd.crosstab([c["competition"], c["team"]], c["zone"], normalize="index")
    tech_mix = pd.crosstab([c["competition"], c["team"]], c["technique"], normalize="index")

    dfd = c.groupby(["competition", "defending"])
    d = dfd.agg(
        corners_faced=("event_id", "size"), xg_conceded=("xg", "sum"),
        goals_conceded=("goal", "sum"),
    )
    known = c[c["scheme"] != "unclear"].groupby(["competition", "defending"])
    d = d.join(known.agg(man_share=("man_share", "mean"), zone_share=("zone_share", "mean"),
                         def_six=("def_six", "mean"), def_near_post=("def_near_post", "mean"),
                         def_box=("def_box", "mean"), frames=("event_id", "size")))
    scheme_mix = pd.crosstab([c["competition"], c["defending"]], c["scheme"], normalize="index")
    d.index.names = ["competition", "team"]
    scheme_mix.index.names = ["competition", "team"]

    t = a.join(d, how="outer").reset_index()
    t["xg_per_corner"] = t["xg"] / t["corners"]
    t["xg_per_corner_adj"] = shrink(t["xg_per_corner"], t["corners"], prior)
    t["xg_conceded_per_corner"] = t["xg_conceded"] / t["corners_faced"]
    t["xg_conceded_adj"] = shrink(t["xg_conceded_per_corner"], t["corners_faced"], prior)
    t = t[(t["corners"] >= min_corners) & (t["corners_faced"] >= min_corners)]
    zm = zone_mix.reindex(columns=ZONES, fill_value=0).add_prefix("zone_")
    tm = tech_mix.add_prefix("tech_")
    sm = scheme_mix.add_prefix("scheme_")
    t = t.join(zm, on=["competition", "team"]).join(tm, on=["competition", "team"]).join(
        sm, on=["competition", "team"])
    return t.reset_index(drop=True)


def scheme_label(man_share: float) -> str:
    return "man" if man_share >= 0.40 else "zonal" if man_share <= 0.25 else "mixed"


def advice(card: pd.Series, sv: pd.DataFrame, zv: pd.DataFrame, pool: pd.DataFrame) -> dict:
    """Rule-based points for facing this team on corners (ids + numbers, for translation).

    Traits are judged against the other teams in `pool`: top or bottom quarter.
    """
    out = {"attack": [], "defend": []}
    q = lambda col, p: pool[col].quantile(p)  # noqa: E731
    man = card.get("man_share", np.nan)
    if pd.notna(man):
        scheme = scheme_label(man)
        out["attack"].append({"rule": "their_scheme", "scheme": scheme,
                              "man_share": round(float(man), 2),
                              "def_six": round(float(card["def_six"]), 1)})
        s = sv[(sv["scheme"] == scheme) & (sv["zone"].isin(ZONES[:4]))
               & (sv["corners"] >= 60)].sort_values("xg_per_corner", ascending=False)
        if len(s):
            best = s.iloc[0]
            out["attack"].append({
                "rule": "target_zone_vs_scheme", "scheme": scheme, "zone": best["zone"],
                "xg": round(float(best["xg_per_corner"]), 3),
            })
        if card["def_six"] >= q("def_six", 0.75):
            out["attack"].append({"rule": "crowded_six", "value": round(float(card["def_six"]), 1)})
        if card["def_near_post"] <= q("def_near_post", 0.25):
            out["attack"].append({"rule": "near_post_open",
                                  "value": round(float(card["def_near_post"]), 1)})
    if card["xg_conceded_adj"] >= q("xg_conceded_adj", 0.75):
        xg = round(float(card["xg_conceded_per_corner"]), 3)
        out["attack"].append({"rule": "leaky", "xg": xg, "goals": int(card["goals_conceded"])})

    zones = {z: card.get(f"zone_{z}", 0) for z in ZONES}
    top = max(zones, key=zones.get)
    league = zv.set_index("zone")["share"]
    out["defend"].append({"rule": "main_zone", "zone": top, "share": round(float(zones[top]), 2),
                          "league": round(float(league.get(top, 0)), 2)})
    if zones["short"] >= q("zone_short", 0.75) and zones["short"] >= 0.15:
        out["defend"].append({"rule": "short_corners", "share": round(float(zones["short"]), 2)})
    if card["att_on_keeper"] >= q("att_on_keeper", 0.8) and card["att_on_keeper"] >= 0.4:
        out["defend"].append({"rule": "block_keeper",
                              "value": round(float(card["att_on_keeper"]), 1)})
    tech = {k[5:]: card[k] for k in card.index if k.startswith("tech_") and pd.notna(card[k])}
    if tech:
        tk = max(tech, key=tech.get)
        if tk in ("Inswinging", "Outswinging") and tech[tk] >= 0.6:
            out["defend"].append({"rule": "swing", "technique": tk.lower(),
                                  "share": round(float(tech[tk]), 2)})
    if card["xg_per_corner_adj"] >= q("xg_per_corner_adj", 0.75):
        out["defend"].append({"rule": "dangerous", "xg": round(float(card["xg_per_corner"]), 3),
                              "goals": int(card["goals"])})
    return out
