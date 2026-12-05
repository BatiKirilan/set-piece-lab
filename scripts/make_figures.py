"""Static figures for the README, drawn from docs/data.json."""

import json
from pathlib import Path

import matplotlib.pyplot as plt
from matplotlib.patches import Arc, Rectangle

OUT = Path("reports/figures")
LINE, INK = "#9d9c97", "#0b0b0b"
ROLE = {"man": "#7a4cc4", "zone": "#2a78d6", "def": "#b9b8b3", "att": "#eb6834", "gk": INK}
LABEL = {"man": "Marking a player", "zone": "Holding a zone", "def": "Other defender",
         "att": "Attacker", "gk": "Goalkeeper"}
DEPTH = 34


def P(x, y):  # goal at the top, corner from the top-left flag
    return y, 120 - x


def box(ax):
    kw = dict(fill=False, ec=LINE, lw=1)
    ax.plot([0, 80], [0, 0], color=LINE, lw=1)
    ax.add_patch(Rectangle((18, 0), 44, 18, **kw))
    ax.add_patch(Rectangle((30, 0), 20, 6, **kw))
    ax.add_patch(Rectangle((36, -2), 8, 2, **kw))
    ax.add_patch(Arc((40, 12), 20, 20, theta1=37, theta2=143, ec=LINE, lw=1))
    ax.set_xlim(8, 72)
    ax.set_ylim(DEPTH - 6, -3)
    ax.set_aspect("equal")
    ax.axis("off")


def frame(ax, fr, title):
    box(ax)
    for x, y, role in fr["players"]:
        if role == "taker":
            continue
        u, v = P(x, y)
        ax.scatter(u, v, s=70, color=ROLE[role], ec="white", lw=0.8, zorder=3)
    u, v = P(*fr["end"])
    ax.scatter(u, v, marker="x", s=50, color=INK, zorder=4)
    ax.set_title(title, fontsize=10, loc="left")


def schemes(d):
    pairs = []
    for want in ("zonal", "man"):
        best = None
        for k, t in d["teams"].items():
            ms = t["card"].get("man_share")
            if ms is None or not t["frame_def"]:
                continue
            score = -ms if want == "zonal" else ms
            if best is None or score > best[0]:
                best = (score, k, t)
        pairs.append((want, best[1], best[2]))
    fig, axes = plt.subplots(1, 2, figsize=(9, 3.6), dpi=160)
    for ax, (_want, key, t) in zip(axes, pairs, strict=True):
        comp, team = key.split("|")
        share = t["card"]["man_share"]
        name = team.replace(" Women's", "")
        frame(ax, t["frame_def"], f"{name}, {comp}\n{share:.0%} of box defenders man-marking")
    handles = [plt.Line2D([], [], marker="o", ls="", color=ROLE[r], label=LABEL[r])
               for r in ("man", "zone", "def", "att", "gk")]
    fig.legend(handles=handles, loc="lower center", ncol=5, frameon=False, fontsize=8)
    fig.suptitle("Reading the marking scheme from one 360 frame at the moment of the kick",
                 x=0.02, ha="left", fontsize=11, fontweight="bold")
    fig.tight_layout(rect=(0, 0.07, 1, 1))
    fig.savefig(OUT / "marking_schemes.png", bbox_inches="tight")
    plt.close(fig)


def zones(d):
    names = {"near_post": "Near post", "six_yard": "Six-yard centre", "far_post": "Far post",
             "penalty_spot": "Penalty spot", "edge": "Edge of box", "short": "Short"}
    rows = [r for r in d["zone_value"]["all"] if r["zone"] in names]
    fig, ax = plt.subplots(figsize=(6, 3.4), dpi=160)
    y = range(len(rows))[::-1]
    xg = [r["xg_per_corner"] for r in rows]
    err = [1.96 * r["xg_se"] for r in rows]
    ax.barh(list(y), xg, xerr=err, color="#2a78d6", height=0.6,
            error_kw=dict(ecolor=INK, lw=1.2))
    ax.set_yticks(list(y), [f"{names[r['zone']]} (n={r['corners']:,.0f})" for r in rows],
                  fontsize=8)
    ax.axvline(d["base_rates"]["xg_per_corner"], color="#7a7974", ls="--", lw=1)
    ax.set_xlabel("xG per corner (shots within 20 s), 95% interval", fontsize=8)
    ax.spines[["top", "right"]].set_visible(False)
    fig.suptitle(f"Where corners create chances: {d['n_corners']:,} corners, "
                 f"{d['n_matches']} matches", x=0.02, ha="left", fontsize=11, fontweight="bold")
    fig.tight_layout()
    fig.savefig(OUT / "zone_value.png", bbox_inches="tight")
    plt.close(fig)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    d = json.loads(Path("docs/data.json").read_text())
    schemes(d)
    zones(d)
    print(sorted(p.name for p in OUT.glob("*.png")))
