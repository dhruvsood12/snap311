"""README charts from committed reports only.

Reads reports/final_eval.json and contracts/categories.json, and writes light and dark SVGs to
docs/media/charts/. It never reads split files or image data.

    python eval/readme_charts.py
"""
import json
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt

ROOT = Path(__file__).resolve().parents[1]
REPORT = ROOT / "reports" / "final_eval.json"
CATEGORIES = ROOT / "contracts" / "categories.json"
OUT = ROOT / "docs" / "media" / "charts"

THEMES = {
    "light": {
        "bg": "#FFFFFF",
        "fg": "#1E1C19",
        "muted": "#6B665E",
        "grid": "#E6E1D8",
        "accent": "#B8860B",
        "other": "#A8A29A",
    },
    "dark": {
        "bg": "#161513",
        "fg": "#EDE8DF",
        "muted": "#8D867B",
        "grid": "#2E2B27",
        "accent": "#F2C230",
        "other": "#6B665E",
    },
}

FONT = ["Helvetica Neue", "Helvetica", "Arial", "DejaVu Sans"]


def load():
    report = json.loads(REPORT.read_text())
    categories = json.loads(CATEGORIES.read_text())["classes"]
    names = {c["label"]: c["display_name"] for c in categories}
    return report, names


def style(theme):
    t = THEMES[theme]
    plt.rcParams.update(
        {
            "font.family": "sans-serif",
            "font.sans-serif": FONT,
            "font.size": 11,
            "svg.fonttype": "none",
            "svg.hashsalt": "fixline-readme",
            "axes.edgecolor": t["grid"],
            "axes.labelcolor": t["fg"],
            "xtick.color": t["muted"],
            "ytick.color": t["fg"],
            "text.color": t["fg"],
        }
    )
    return t


def frame(ax, t):
    ax.set_facecolor(t["bg"])
    for side in ("top", "right", "left"):
        ax.spines[side].set_visible(False)
    ax.spines["bottom"].set_color(t["grid"])
    ax.grid(axis="x", color=t["grid"], linewidth=0.8)
    ax.set_axisbelow(True)
    ax.tick_params(length=0)


def save(fig, name, theme, t):
    OUT.mkdir(parents=True, exist_ok=True)
    fig.patch.set_facecolor(t["bg"])
    path = OUT / f"{name}-{theme}.svg"
    fig.savefig(path, format="svg", facecolor=t["bg"], bbox_inches="tight", metadata={"Date": None})
    plt.close(fig)
    return path


def percent(x):
    return f"{100 * x:.1f}%"


def subset_chart(report, theme):
    t = style(theme)
    s = report["subset_1020"]
    rows = [
        ("Fixline model", s["model"], t["accent"]),
        ("Model, then Claude on unsure photos", s["cascade_model_then_claude_on_abstain"], t["other"]),
        ("Frozen ViT-B probe (SigLIP 2)", s["best_frozen_probe"], t["other"]),
        ("Claude zero-shot", s["claude_zeroshot"], t["other"]),
    ]
    fig, ax = plt.subplots(figsize=(7.2, 3.1))
    frame(ax, t)
    for i, (label, r, color) in enumerate(reversed(rows)):
        lo, hi = r["ci95"]["top1"]
        ax.barh(i, r["top1"], color=color, height=0.6)
        ax.errorbar(r["top1"], i, xerr=[[r["top1"] - lo], [hi - r["top1"]]], fmt="none", ecolor=t["fg"], elinewidth=1.2, capsize=4)
        ax.text(hi + 0.015, i, f"{percent(r['top1'])}", va="center", color=t["fg"], fontsize=10.5, fontweight="bold")
        ax.text(hi + 0.14, i, f"[{percent(lo)}, {percent(hi)}]", va="center", color=t["muted"], fontsize=9)
    ax.axvline(s["chance_top1"], color=t["muted"], linestyle=":", linewidth=1)
    ax.text(s["chance_top1"] + 0.01, -0.55, f"chance {percent(s['chance_top1'])}", color=t["muted"], fontsize=8.5, va="top")
    ax.set_yticks(range(len(rows)))
    ax.set_yticklabels([label for label, _, _ in reversed(rows)])
    ax.set_xlim(0, 1.32)
    ax.set_ylim(-0.9, len(rows) - 0.5)
    ax.set_xticks([0, 0.25, 0.5, 0.75, 1.0])
    ax.set_xticklabels(["0%", "25%", "50%", "75%", "100%"])
    ax.set_title(f"Top-1 accuracy on the {s['n']:,} pre-registered test photos, with 95% CIs", loc="left", fontsize=12, color=t["fg"], pad=10)
    return save(fig, "top1-vs-claude", theme, t)


def per_class_chart(report, names, theme):
    t = style(theme)
    g = report["without_geo_prior"]
    rows = sorted(((names.get(k, k), v["f1"]) for k, v in g["per_class"].items()), key=lambda x: x[1])
    fig, ax = plt.subplots(figsize=(7.2, 6.2))
    frame(ax, t)
    for i, (label, f1) in enumerate(rows):
        ax.barh(i, f1, color=t["accent"] if f1 >= g["macro_f1"] else t["other"], height=0.65)
        ax.text(f1 + 0.012, i, f"{f1:.2f}", va="center", color=t["fg"], fontsize=9)
    ax.set_yticks(range(len(rows)))
    ax.set_yticklabels([label for label, _ in rows], fontsize=9.5)
    ax.set_xlim(0, 1.05)
    ax.set_ylim(-0.6, len(rows) - 0.4)
    ax.set_xticks([0, 0.25, 0.5, 0.75, 1.0])
    ax.set_title(f"F1 by category on the sealed test set (n = {g['n']:,})\nHighlighted: above the macro-F1 of {g['macro_f1']:.3f}", loc="left", fontsize=12, color=t["fg"], pad=10)
    return save(fig, "per-category-f1", theme, t)


def selective_chart(report, theme):
    t = style(theme)
    g = report["without_geo_prior"]
    sel, ci = g["selective"], g["ci95"]
    fig, ax = plt.subplots(figsize=(7.2, 3.6))
    frame(ax, t)
    ax.grid(axis="y", color=t["grid"], linewidth=0.8)
    all_lo, all_hi = ci["top1"]
    ax.errorbar(1.0, g["top1"], yerr=[[g["top1"] - all_lo], [all_hi - g["top1"]]], fmt="o", color=t["other"], ecolor=t["other"], markersize=8, capsize=4)
    cov_lo, cov_hi = ci["coverage"]
    acc_lo, acc_hi = ci["selective_accuracy"]
    ax.errorbar(
        sel["coverage"],
        sel["selective_accuracy"],
        xerr=[[sel["coverage"] - cov_lo], [cov_hi - sel["coverage"]]],
        yerr=[[sel["selective_accuracy"] - acc_lo], [acc_hi - sel["selective_accuracy"]]],
        fmt="o",
        color=t["accent"],
        ecolor=t["accent"],
        markersize=9,
        capsize=4,
    )
    ax.annotate("", xy=(sel["coverage"], sel["selective_accuracy"]), xytext=(1.0, g["top1"]), arrowprops={"arrowstyle": "->", "color": t["muted"], "linestyle": "--"})
    ax.text(1.0, g["top1"] - 0.03, f"Answer every photo\n{percent(g['top1'])} right", ha="center", va="top", color=t["fg"], fontsize=10)
    ax.text(sel["coverage"], sel["selective_accuracy"] + 0.03, f"Answer only when sure\n{percent(sel['coverage'])} of photos, {percent(sel['selective_accuracy'])} right", ha="center", va="bottom", color=t["fg"], fontsize=10)
    ax.set_xlim(0.55, 1.08)
    ax.set_ylim(0.70, 1.0)
    ax.set_xticks([0.6, 0.7, 0.8, 0.9, 1.0])
    ax.set_xticklabels(["60%", "70%", "80%", "90%", "100%"])
    ax.set_yticks([0.7, 0.8, 0.9, 1.0])
    ax.set_yticklabels(["70%", "80%", "90%", "100%"])
    ax.tick_params(axis="y", colors=t["muted"])
    ax.set_xlabel("Share of photos the app answers on its own", color=t["muted"])
    ax.set_ylabel("Accuracy on those photos", color=t["muted"])
    ax.set_title(f"Abstaining when unsure, on the sealed test set (n = {g['n']:,}), with 95% CIs", loc="left", fontsize=12, color=t["fg"], pad=10)
    return save(fig, "coverage-vs-accuracy", theme, t)


def main():
    report, names = load()
    written = []
    for theme in THEMES:
        written.append(subset_chart(report, theme))
        written.append(per_class_chart(report, names, theme))
        written.append(selective_chart(report, theme))
    for path in written:
        print(path.relative_to(ROOT))


if __name__ == "__main__":
    main()
