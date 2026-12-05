"""Command line: `setpiece download` then `setpiece build`."""

from __future__ import annotations

import argparse
import json
import math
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


def _frame(fr: pd.DataFrame, row: pd.Series) -> dict:
    """One freeze frame, mirrored like the corner, with each defender's marking role."""
    f = fr[fr["event_id"] == row["event_id"]].astype({"x": float, "y": float})
    y = 80 - f["y"] if row["side"] == "right" else f["y"]
    f = f.assign(y=y)
    att = f[f["teammate"] & ~f["actor"]]
    pts = []
    for _, p in f.iterrows():
        if p["actor"]:
            role = "taker"
        elif p["teammate"]:
            role = "att"
        elif p["keeper"]:
            role = "gk"
        else:
            d = np.hypot(att["x"] - p["x"], att["y"] - p["y"]).min() if len(att) else 30
            role = ("man" if d <= corners.MAN_DIST else "zone" if d >= corners.ZONE_DIST
                    else "def")
        pts.append([_r(p["x"], 1), _r(p["y"], 1), role])
    return {"players": pts, "end": [_r(row["end_x"], 1), _r(row["end_ym"], 1)],
            "zone": row["zone"], "xg": _r(row["xg"]), "goal": bool(row["goal"])}


def _representative(c: pd.DataFrame, target: float) -> pd.Series | None:
    ok = c[(c["def_box"] >= 7) & (c["scheme"] != "unclear") & (c["zone"] != "short")]
    if not len(ok):
        return None
    return ok.loc[(ok["man_share"] - target).abs().idxmin()]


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

    teams = {}
    for _, card in cards.iterrows():
        key = f"{card['competition']}|{card['team']}"
        att = c[(c["competition"] == card["competition"]) & (c["team"] == card["team"])]
        dfd = c[(c["competition"] == card["competition"]) & (c["defending"] == card["team"])]
        rep_d = _representative(dfd, card["man_share"]) if pd.notna(card["man_share"]) else None
        main_zone = max(analysis.ZONES, key=lambda z: card.get(f"zone_{z}", 0))
        att_main = att[(att["zone"] == main_zone) & (att["att_box"] >= 4)]
        rep_a = att_main.sort_values("att_box", ascending=False).iloc[0] if len(att_main) else None
        teams[key] = {
            "card": {k: (_r(v) if isinstance(v, (float, np.floating, np.integer)) else v)
                     for k, v in card.items()},
            "advice": analysis.advice(card, sv, zv, cards),
            "deliveries": [[_r(x, 1), _r(y, 1), int(s > 0), int(g)] for x, y, s, g in zip(
                att["end_x"], att["end_ym"], att["shots"], att["goal"], strict=True)
                if pd.notna(x)],
            "frame_def": _frame(fr, rep_d) if rep_d is not None else None,
            "frame_att": _frame(fr, rep_a) if rep_a is not None else None,
        }

    out = {
        "n_corners": int(len(c)),
        "n_matches": int(c["match_id"].nunique()),
        "competitions": sorted(c["competition"].unique().tolist()),
        "zone_value": {"all": _records(zv), "women": _records(zv_w), "men": _records(zv_m)},
        "scheme_value": _records(sv),
        "scheme_counts": c["scheme"].value_counts().to_dict(),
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
