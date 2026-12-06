"""Command line: `setpiece download` then `setpiece build`."""

from __future__ import annotations

import argparse
import json
import math
import re
from pathlib import Path

import numpy as np
import pandas as pd

from . import analysis, corners, data

DOCS = Path("docs")


def _r(v, nd=3):
    if v is None or (isinstance(v, float) and math.isnan(v)):
        return None
    if isinstance(v, (np.integer,)):
        return int(v)
    return round(float(v), nd)


def _records(df: pd.DataFrame, nd: int = 3) -> list[dict]:
    out = []
    for row in df.to_dict("records"):
        out.append({k: (_r(v, nd) if isinstance(v, (float, np.floating, np.integer)) else
                        (bool(v) if isinstance(v, (bool, np.bool_)) else v))
                    for k, v in row.items()})
    return out


ROLE_CODE = {"att": "a", "man": "m", "zone": "z", "def": "d", "gk": "g", "taker": "t"}


def _players(f: pd.DataFrame | None, side: str) -> list:
    """Freeze-frame players, mirrored like the corner, each with a role code:
    a attacker, t taker, g goalkeeper, m defender marking a player, z holding a zone,
    d other defender."""
    if f is None or not len(f):
        return []
    x = f["x"].to_numpy(float)
    y = f["y"].to_numpy(float)
    if side == "right":
        y = 80 - y
    mate, actor, keeper = (f[k].to_numpy(bool) for k in ("teammate", "actor", "keeper"))
    att = mate & ~actor
    out = []
    for i in range(len(f)):
        if actor[i]:
            role = "taker"
        elif mate[i]:
            role = "att"
        elif keeper[i]:
            role = "gk"
        else:
            d = np.hypot(x[att] - x[i], y[att] - y[i]).min() if att.any() else 30.0
            role = ("man" if d <= corners.MAN_DIST else "zone" if d >= corners.ZONE_DIST
                    else "def")
        out.append([round(float(x[i]), 1), round(float(y[i]), 1), ROLE_CODE[role]])
    return out


def _corner_record(r, frames_by_event: dict, opponent: str) -> list:
    """Compact corner record for the dashboard (field order documented in docs/app.js)."""
    tech = r["technique"] if isinstance(r["technique"], str) else "Unknown"
    first = r["first_player"] if isinstance(r["first_player"], str) else ""
    return [
        int(r["minute"]) + 1, opponent, r["player"] or "", tech, r["zone"],
        _r(r["end_x"], 1), _r(r["end_ym"], 1), r["outcome"],
        first, int(bool(r["first_att"])) if first else -1,
        r["first_type"] if first else "", _r(r["first_x"], 1), _r(r["first_y"], 1),
        r["shot_list"], _players(frames_by_event.get(r["event_id"]), r["side"]),
        r["scheme"], _r(r["xg"]),
    ]


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")


def cmd_download(_args) -> None:
    data.download()
    print(data.build_tables())


def cmd_build(_args) -> None:
    ev, fr, m = data.load("events"), data.load("frames"), data.load("matches")
    c = corners.build(ev, fr, m)
    c.to_parquet(data.DATA / "tables" / "corners.parquet", index=False)
    print(f"{len(c)} corners, {int((c['scheme'] != 'unclear').sum())} with a readable scheme")

    zv = analysis.zone_value(c)
    zv_w = analysis.zone_value(c[c["women"]])
    zv_m = analysis.zone_value(c[~c["women"]])
    sv = analysis.scheme_value(c)
    cons = analysis.scheme_consistency(c)
    cards = analysis.team_cards(c)
    print("scheme consistency", cons, "| team cards:", len(cards))

    ch = corners.chains(ev, c)
    c = c.merge(ch, on="event_id", how="left")
    frames_by_event = {k: g for k, g in fr.groupby("event_id")}
    (DOCS / "teams").mkdir(parents=True, exist_ok=True)

    teams = {}
    for _, card in cards.iterrows():
        comp, name = card["competition"], card["team"]
        key = f"{comp}|{name}"
        att = c[(c["competition"] == comp) & (c["team"] == name)].sort_values(["match_id", "t"])
        dfd = c[(c["competition"] == comp) & (c["defending"] == name)].sort_values(
            ["match_id", "t"])
        file = slug(key) + ".json"
        detail = {
            "taken": [_corner_record(r, frames_by_event, r["defending"])
                      for _, r in att.iterrows()],
            "faced": [_corner_record(r, frames_by_event, r["team"]) for _, r in dfd.iterrows()],
        }
        (DOCS / "teams" / file).write_text(
            json.dumps(detail, ensure_ascii=False, separators=(",", ":")))
        teams[key] = {
            "card": {k: (_r(v) if isinstance(v, (float, np.floating, np.integer)) else v)
                     for k, v in card.items()},
            "advice": analysis.advice(card, sv, zv, cards),
            "file": file,
        }

    out = {
        "n_corners": int(len(c)),
        "n_matches": int(c["match_id"].nunique()),
        "competitions": sorted(c["competition"].unique().tolist()),
        "zone_value": {"all": _records(zv), "women": _records(zv_w), "men": _records(zv_m)},
        "scheme_value": _records(sv),
        "scheme_counts": c["scheme"].value_counts().to_dict(),
        "outcomes": c["outcome"].value_counts(normalize=True).round(4).to_dict(),
        "def_first_contact": _r(1 - c.loc[(c["zone"] != "short") & c["first_att"].notna(),
                                          "first_att"].astype(bool).mean()),
        "consistency": cons,
        "base_rates": {"xg_per_corner": _r(c["xg"].mean()),
                       "goal_rate": _r(c["goal"].mean()),
                       "shot_rate": _r((c["shots"] > 0).mean())},
        "thresholds": {"man": corners.MAN_DIST, "zone": corners.ZONE_DIST,
                       "min_defenders": corners.MIN_DEFENDERS, "window": corners.SHOT_WINDOW,
                       "shrink_k": analysis.SHRINK_K},
        "teams": teams,
    }
    DOCS.mkdir(exist_ok=True)
    (DOCS / "data.json").write_text(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
    print(f"docs/data.json: {len(teams)} teams")


def main() -> None:
    ap = argparse.ArgumentParser(prog="setpiece", description=__doc__)
    sub = ap.add_subparsers(dest="cmd", required=True)
    sub.add_parser("download").set_defaults(fn=cmd_download)
    sub.add_parser("build").set_defaults(fn=cmd_build)
    args = ap.parse_args()
    args.fn(args)


if __name__ == "__main__":
    main()
