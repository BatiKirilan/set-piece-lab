"""StatsBomb open data for every competition with 360 frames.

Each match is fetched once and reduced on the spot: all events are kept as a slim flat
table, but 360 frames are kept only for set-piece deliveries (corners and wide free kicks).
That turns ~4 GB of JSON into a few hundred MB of Parquet under data/matches/.

Coordinates are StatsBomb's, from the attacking team's point of view: x 0-120 towards the
goal being attacked, y 0-80 (y = 0 is the attackers' left touchline).
"""

from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from pathlib import Path

import pandas as pd
import requests

BASE = "https://raw.githubusercontent.com/statsbomb/open-data/master/data"
DATA = Path("data")


@dataclass(frozen=True)
class Competition:
    competition_id: int
    season_id: int
    label: str
    women: bool = False

    @property
    def key(self) -> str:
        return f"{self.competition_id}_{self.season_id}"


COMPETITIONS = [
    Competition(53, 315, "Women's Euro 2025", True),
    Competition(72, 107, "Women's World Cup 2023", True),
    Competition(53, 106, "Women's Euro 2022", True),
    Competition(55, 282, "Euro 2024"),
    Competition(43, 106, "World Cup 2022"),
    Competition(55, 43, "Euro 2020"),
    Competition(9, 281, "Bundesliga 2023/24"),
    Competition(7, 235, "Ligue 1 2022/23"),
    Competition(7, 108, "Ligue 1 2021/22"),
    Competition(11, 90, "La Liga 2020/21"),
    Competition(44, 107, "MLS 2023"),
    Competition(1267, 107, "AFCON 2023"),
]

# Raw JSON already on disk from a sibling project can be reused instead of downloaded.
LOCAL_RAW = [Path("../womens-euro-2025-opposition/data/raw")]


def _fetch(url: str, local: Path | None = None, tries: int = 4):
    if local is not None and local.exists():
        try:
            return json.loads(local.read_text())
        except json.JSONDecodeError:
            pass
    for attempt in range(tries):
        try:
            r = requests.get(url, timeout=120)
            r.raise_for_status()
            return r.json()
        except (requests.RequestException, ValueError):
            if attempt == tries - 1:
                raise
            time.sleep(3 * (attempt + 1))
    return None


def _local(comp: Competition, kind: str, mid: int) -> Path | None:
    for root in LOCAL_RAW:
        p = root / comp.key / kind / f"{mid}.json"
        if p.exists():
            return p
    return None


# ---------------------------------------------------------------------- flatten


def _xy(v):
    if isinstance(v, list) and len(v) >= 2:
        return float(v[0]), float(v[1])
    return None, None


def _seconds(ts: str) -> float:
    h, m, s = ts.split(":")
    return int(h) * 3600 + int(m) * 60 + float(s)


def _name(obj, key):
    v = (obj or {}).get(key)
    return v.get("name") if isinstance(v, dict) else None


def flatten_event(e: dict, match_id: int) -> dict:
    x, y = _xy(e.get("location"))
    detail = e.get("pass") or e.get("carry") or e.get("shot") or {}
    end_x, end_y = _xy(detail.get("end_location"))
    end = detail.get("end_location") or []
    p = e.get("pass") or {}
    s = e.get("shot") or {}
    return {
        "match_id": match_id,
        "event_id": e["id"],
        "index": e["index"],
        "period": e["period"],
        "minute": e["minute"],
        "second": e["second"],
        "t": _seconds(e["timestamp"]) + (e["period"] - 1) * 10_000,
        "type": e["type"]["name"],
        "possession": e["possession"],
        "possession_team": e["possession_team"]["name"],
        "play_pattern": e["play_pattern"]["name"],
        "team": e["team"]["name"],
        "player": (e.get("player") or {}).get("name"),
        "position": (e.get("position") or {}).get("name"),
        "x": x, "y": y, "end_x": end_x, "end_y": end_y,
        "end_z": float(end[2]) if len(end) > 2 else None,
        "pass_outcome": _name(p, "outcome"),
        "pass_type": _name(p, "type"),
        "pass_technique": _name(p, "technique"),
        "pass_height": _name(p, "height"),
        "pass_body_part": _name(p, "body_part"),
        "pass_length": p.get("length"),
        "pass_recipient": _name(p, "recipient"),
        "shot_xg": s.get("statsbomb_xg"),
        "shot_outcome": _name(s, "outcome"),
        "shot_body_part": _name(s, "body_part"),
        "shot_first_time": bool(s.get("first_time", False)),
    }


def is_delivery(e: dict) -> bool:
    """Corners, and free kicks from the wide areas of the attacking third."""
    if e["type"]["name"] != "Pass":
        return False
    kind = _name(e.get("pass"), "type")
    if kind == "Corner":
        return True
    x, y = _xy(e.get("location"))
    return kind == "Free Kick" and x is not None and x >= 80 and (y < 18 or y > 62)


def reduce_match(events: list[dict], frames: list[dict] | None, match_id: int):
    ev = pd.DataFrame([flatten_event(e, match_id) for e in events])
    keep = {e["id"] for e in events if is_delivery(e)}
    rows = []
    for f in frames or []:
        if f["event_uuid"] not in keep:
            continue
        for p in f["freeze_frame"]:
            rows.append((match_id, f["event_uuid"], bool(p["teammate"]), bool(p["actor"]),
                         bool(p["keeper"]), float(p["location"][0]), float(p["location"][1])))
    fr = pd.DataFrame(rows, columns=["match_id", "event_id", "teammate", "actor", "keeper",
                                     "x", "y"])
    return ev, fr


# ------------------------------------------------------------------------ build


def fetch_match(comp: Competition, mid: int, out: Path) -> str:
    ev_path, fr_path = out / f"{mid}_events.parquet", out / f"{mid}_frames.parquet"
    if ev_path.exists() and fr_path.exists():
        return "cached"
    events = _fetch(f"{BASE}/events/{mid}.json", _local(comp, "events", mid))
    try:
        frames = _fetch(f"{BASE}/three-sixty/{mid}.json", _local(comp, "three-sixty", mid))
    except (requests.RequestException, ValueError):
        frames = None  # a few upstream 360 files are missing or corrupt
    ev, fr = reduce_match(events, frames, mid)
    ev.to_parquet(ev_path, index=False)
    fr.to_parquet(fr_path, index=False)
    return "ok" if frames else "no-360"


def download(comps: list[Competition] = COMPETITIONS, data_dir: Path = DATA,
             workers: int = 6) -> pd.DataFrame:
    out = data_dir / "matches"
    out.mkdir(parents=True, exist_ok=True)
    meta = []
    for comp in comps:
        ms = _fetch(f"{BASE}/matches/{comp.competition_id}/{comp.season_id}.json")
        ms = [m for m in ms if m.get("match_status_360") == "available"]
        with ThreadPoolExecutor(workers) as pool:
            status = list(pool.map(lambda m, c=comp: fetch_match(c, m["match_id"], out), ms))
        print(f"{comp.label}: {len(ms)} matches "
              f"({status.count('no-360')} without readable 360)", flush=True)
        meta += [{
            "match_id": m["match_id"], "competition": comp.label, "women": comp.women,
            "date": m["match_date"], "home": m["home_team"]["home_team_name"],
            "away": m["away_team"]["away_team_name"],
            "home_score": m["home_score"], "away_score": m["away_score"],
        } for m in ms]
    matches = pd.DataFrame(meta)
    (data_dir / "tables").mkdir(parents=True, exist_ok=True)
    matches.to_parquet(data_dir / "tables" / "matches.parquet", index=False)
    return matches


def build_tables(data_dir: Path = DATA) -> dict[str, int]:
    src = data_dir / "matches"
    out = data_dir / "tables"
    sizes = {}
    for kind in ("events", "frames"):
        files = sorted(src.glob(f"*_{kind}.parquet"))
        df = pd.concat([pd.read_parquet(f) for f in files], ignore_index=True)
        df.to_parquet(out / f"{kind}.parquet", index=False)
        sizes[kind] = len(df)
    return sizes


def load(name: str, data_dir: Path = DATA) -> pd.DataFrame:
    return pd.read_parquet(data_dir / "tables" / f"{name}.parquet")


def warehouse(data_dir: Path = DATA):
    """DuckDB connection with every table as a view, for ad-hoc SQL."""
    import duckdb

    con = duckdb.connect(str(data_dir / "warehouse.duckdb"))
    for f in sorted((data_dir / "tables").glob("*.parquet")):
        con.execute(f"CREATE OR REPLACE VIEW {f.stem} AS SELECT * FROM read_parquet('{f}')")
    return con
