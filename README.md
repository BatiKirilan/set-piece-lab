# Set-piece lab: corner kicks through 360 data

How teams defend corners, where they deliver them and what actually creates chances:
4,020 corners from 426 matches across 12 men's and women's competitions, read from
StatsBomb 360 freeze frames.

### [▶ Open the interactive dashboard](https://batikirilan.github.io/set-piece-lab/) · English, Türkçe, Italiano

<table>
  <tr>
    <td width="58%"><img src="reports/figures/marking_schemes.png" alt="Zonal and man-oriented corner defences read from one frame"></td>
    <td width="42%"><img src="reports/figures/zone_value.png" alt="xG per corner by delivery zone"></td>
  </tr>
</table>

## What's inside

**Team report.** Pick a competition and a team and get the story in plain language: how
many corners became shots and goals, who takes them, who attacks the ball, their best
chance and the biggest one they allowed. Every corner is listed with its outcome (goal,
shot, keeper, cleared, kept the ball) and can be replayed: players stand where the 360
frame put them at the kick, while the delivery, the first contact and any shot are
animated from the event data. Rule-based advice covers both sides of the ball.

**What works.** xG per corner by delivery zone (men, women, all), and which zones pay off
against each defensive scheme.

**Marking scheme from one frame.** At the moment of the kick, every box defender within
1.5 m of an attacker counts as marking a player, and one 2.5 m or more from every attacker
as holding a zone. The share decides the corner's scheme.

## Results

| Check | Result |
|---|---|
| Is the marking measure a team trait or noise? | Split-half across matches r = **0.67** (64 teams), full-tournament reliability 0.81 |
| Best delivery zone | Penalty spot: 0.051 xG per corner, against 0.040 overall |
| Weakest options | Short corners (0.028) and deliveries to the edge of the box (0.026) |
| Corners with a readable scheme | 61%: the rest have too few defenders in the camera view |

Team rates are shrunk towards the pool average, because a team has only 15 to 240 corners.
Differences between schemes are small: the dashboard shows them as tendencies, with sample
sizes.

## Run it

```bash
uv venv && uv pip install -e ".[dev]" matplotlib
setpiece download && setpiece build   # ~4 GB of JSON reduced on the fly to ~190 MB of Parquet
pytest
```

Code: `src/setpiece` (data pipeline, corner features, marking schemes, team cards and
advice rules). Dashboard: `docs/` (vanilla JS + SVG).

**Limits:** one frame per corner, so runs and blocks after the kick are not seen; players
off camera are missing; distance to the nearest attacker is a proxy for marking.

Data: [StatsBomb Open Data](https://github.com/statsbomb/open-data).
