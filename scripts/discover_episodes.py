#!/usr/bin/env python3
"""Grow the collection: add the most-watched classic episodes from the official channels.

Searches YouTube (ytscrape) with a set of well-known TMKOC themes, keeps only full episodes from
official channels (Sony SAB, Taarak Mehta Ka Ooltah Chashmah) whose title names an exact episode
number, ranks them by views, and appends the top ones that play in your region and have
"Most replayed" data to data/windows.json. Then run fetch_sections.py and cut_episodes.py.

usage: python3 scripts/discover_episodes.py [how_many=25] [max_episode=3000]
"""
import json, re, sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from find_mirrors import OFFICIAL, info, peak, clip_title, mins, CLIP

ROOT = pathlib.Path(__file__).resolve().parent.parent
WIN = ROOT / "data" / "windows.json"
EPNUM = re.compile(r"\bEp(?:isode)?\.?\s*(?:No\.?\s*)?0*(\d{1,4})(?!\d)", re.I)

THEMES = [
    "Jethalal Babita", "Jethalal Daya", "Jethalal Champaklal", "Jethalal Iyer fight", "Jethalal shop Gada Electronics",
    "Bhide Madhavi", "Bhide scooter", "Popatlal marriage", "Popatlal umbrella", "Tapu Sena", "Tapu Sena prank",
    "Sodhi Roshan party", "Hathi Komal", "Natu Kaka Bagha", "Sundar Jethalal", "Daya Garba", "Navratri Gokuldham",
    "Ganesh Utsav Gokuldham", "Diwali Gokuldham", "Holi Gokuldham", "Uttarayan kite", "Gokuldham meeting",
    "Abdul soda shop", "Champak chacha Mumbai", "Jethalal jail", "Jethalal ghost bhoot", "Gokuldham trip",
    "Jethalal Tarak Mehta", "Anjali diet food Tarak", "Bapuji angry Jethalal", "Gokuldham Premier League",
    "classic old episode", "throwback full episode", "funniest episode",
]
TAGWORDS = {
    "jethalal": ["jetha", "jethalal"], "babita": ["babita"], "daya": ["daya"], "champaklal": ["bapuji", "champak"],
    "iyer": ["iyer"], "bhide": ["bhide"], "popatlal": ["popat"], "tapu-sena": ["tapu"], "sodhi": ["sodhi"],
    "hathi": ["hathi", "dr. hathi"], "bagha": ["bagha", "natu"], "sundar": ["sundar"], "festival": ["garba", "navratri", "diwali", "holi", "ganesh", "uttarayan", "kite"],
    "society": ["gokuldham", "society", "meeting"], "travel": ["trip", "travel", "tour"], "cricket": ["cricket", "gpl"],
    "ghost": ["bhoot", "ghost"], "food": ["food", "diet", "khana"], "business": ["shop", "dukaan", "gada electronics"],
}


def tags_for(text):
    t = text.lower()
    tags = [k for k, words in TAGWORDS.items() if any(w in t for w in words)]
    return tags[:4] or ["comedy"]


def main():
    want = int(sys.argv[1]) if len(sys.argv) > 1 else 25
    max_ep = int(sys.argv[2]) if len(sys.argv) > 2 else 3000
    wins = json.loads(WIN.read_text())
    have = {w["ep"] for w in wins}
    from ytscrape import YouTube
    found = {}
    with YouTube(language="en", region="IN") as yt:
        for theme in THEMES:
            try:
                res = list(yt.search(f"Taarak Mehta Ka Ooltah Chashmah {theme} full episode", max_results=30))
            except Exception as e:
                print(f"  search failed ({theme}): {e}"); continue
            for v in res:
                m = EPNUM.search(v.title or "")
                if not m or v.channel not in OFFICIAL or not 15 <= mins(v.duration) <= 30: continue
                ep = int(m.group(1))
                if ep in have or ep > max_ep or ep < 1: continue
                if ep not in found or (v.views or 0) > found[ep]["views"]:
                    found[ep] = {"ep": ep, "vid": v.video_id, "title": v.title, "channel": v.channel,
                                 "views": v.views or 0, "theme": theme}
    ranked = sorted(found.values(), key=lambda x: -x["views"])
    print(f"{len(ranked)} candidate episodes; checking the most watched")
    added = 0
    for c in ranked:
        if added >= want: break
        d = info(c["vid"])
        if not d: continue
        p = peak(d)
        if not p: continue
        start, score, dur = p
        w = {"ep": c["ep"], "vid": c["vid"], "label": clip_title(c["title"], c["ep"]), "start": start, "end": start + CLIP,
             "dur": dur, "score": score, "channel": c["channel"], "yt_title": c["title"], "views": c["views"],
             "tags": tags_for(c["title"] + " " + c["theme"]), "source": "most-watched"}
        wins.append(w); added += 1
        print(f"+ EP {c['ep']:4d} {c['views']:>10,} views  {w['label'][:40]:40s} peak {start}s  {w['tags']}")
    wins.sort(key=lambda w: w["ep"])
    WIN.write_text(json.dumps(wins, indent=1, ensure_ascii=False))
    print(f"{added} episodes added -> {len(wins)} in data/windows.json")


if __name__ == "__main__":
    sys.exit(main())
