#!/usr/bin/env python3
"""Add one clip per story arc from data/reddit_arcs.txt (TMKOC GUIDE by u/Inspector_Chingum, r/TMKOC).

For every arc not yet in data/windows.json:
  1. search YouTube (ytscrape) for a few episodes of the arc and keep official full-episode
     uploads (Sony SAB, Taarak Mehta Ka Ooltah Chashmah) whose title names an episode of the arc;
  2. take the most-viewed one that plays in your region (no VPN/proxy) and has "Most replayed" data;
  3. store the episode, the arc name as the clip title and the peak second ("peak") in windows.json.
Episodes already in windows.json get their arc name as title.

usage: python3 scripts/add_reddit_arcs.py [workers=6]
"""
import json, re, sys, pathlib, threading
from concurrent.futures import ThreadPoolExecutor, as_completed
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from find_mirrors import OFFICIAL, info, peak_center, mins

ROOT = pathlib.Path(__file__).resolve().parent.parent
WIN = ROOT / "data" / "windows.json"
ARCS = ROOT / "data" / "reddit_arcs.txt"
EPNUM = re.compile(r"\bEp(?:isode)?\.?\s*(?:No\.?\s*)?0*(\d{1,4})(?!\d)", re.I)
TAGWORDS = {
    "jethalal": ["jetha", "babuchak"], "babita": ["babita"], "daya": ["daya"], "champaklal": ["champak", "bapuji"],
    "iyer": ["iyer"], "bhide": ["bhide", "madhvi"], "popatlal": ["popat"], "tapu-sena": ["tapu", "sonu", "goli", "gogi"],
    "sodhi": ["sodhi", "roshan"], "hathi": ["hathi"], "bagha": ["bagha", "bawri"], "sundar": ["sundar"],
    "mehta": ["mehta", "taarak", "anjali"], "abdul": ["abdul"],
    "festival": ["diwali", "holi", "navratri", "garba", "ganesh", "janmashtami", "lohri", "sankranti", "dahi handi",
                 "raksha", "christmas", "new year", "dussehra", "teej", "iftar", "valentine", "republic", "independence"],
    "cricket": ["gpl", "cricket"], "travel": ["trip", "london", "hong kong", "paris", "ahmedabad", "pakistan", "camp", "kutch"],
    "ghost": ["bhoot", "bhootni"], "promo": ["promo", "kareena", "akshay", "shah rukh", "cid", "promotion"],
}


def parse_arcs():
    arcs = []
    for line in ARCS.read_text().splitlines():
        if not line.strip() or line.startswith("#"): continue
        rng, _, name = line.partition("|")
        a, _, b = rng.strip().partition("-")
        arcs.append({"first": int(a), "last": int(b or a), "name": name.strip()})
    return arcs


def tags_for(name):
    t = name.lower()
    return [k for k, ws in TAGWORDS.items() if any(w in t for w in ws)][:4] or ["comedy"]


_local = threading.local()
_cache, _lock = {}, threading.Lock()


def yt():
    if not hasattr(_local, "yt"):
        from ytscrape import YouTube
        _local.yt = YouTube(language="en", region="IN")
    return _local.yt


def search_ep(ep):
    """Official full-episode uploads seen when searching for episode `ep` (cached by episode number)."""
    try:
        res = list(yt().search(f"Taarak Mehta Ka Ooltah Chashmah Episode {ep}", max_results=20))
    except Exception:
        return
    with _lock:
        for v in res:
            m = EPNUM.search(v.title or "")
            if not m or v.channel not in OFFICIAL or not 15 <= mins(v.duration) <= 30: continue
            n = int(m.group(1))
            _cache.setdefault(n, {})[v.video_id] = {"ep": n, "vid": v.video_id, "title": v.title,
                                                    "channel": v.channel, "views": v.views or 0}


def sample(arc):
    eps = list(range(arc["first"], arc["last"] + 1))
    if len(eps) <= 4: return eps
    k = len(eps) - 1
    return sorted({eps[0], eps[k // 3], eps[2 * k // 3], eps[-1]})


def resolve(arc):
    for ep in sample(arc):
        with _lock: seen = ep in _cache
        if not seen: search_ep(ep)
    with _lock:
        cands = [c for n in range(arc["first"], arc["last"] + 1) for c in _cache.get(n, {}).values()]
    for c in sorted(cands, key=lambda c: -c["views"]):
        d = info(c["vid"])
        if not d: continue
        p = peak_center(d)
        if not p: continue
        return {**c, "peak": p[0], "score": p[1], "dur": p[2]}
    return None


def main():
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 6
    arcs = parse_arcs()
    wins = json.loads(WIN.read_text())
    todo = []
    for arc in arcs:
        name = arc["name"] or None
        have = [w for w in wins if arc["first"] <= w["ep"] <= arc["last"]]
        for w in have:                       # existing clip in this arc: give it the arc's name
            if name: w["label"] = name
            w["arc"] = f"{arc['first']}-{arc['last']}"
        if not have: todo.append(arc)
    print(f"{len(arcs)} arcs, {len(arcs) - len(todo)} already covered, searching {len(todo)}")
    added = missing = 0
    with ThreadPoolExecutor(workers) as ex:
        futs = {ex.submit(resolve, a): a for a in todo}
        for f in as_completed(futs):
            arc, r = futs[f], f.result()
            rng = f"{arc['first']}-{arc['last']}"
            if not r:
                missing += 1; print(f"  - {rng:10s} {arc['name'] or '?'}: no playable official upload"); continue
            w = {"ep": r["ep"], "vid": r["vid"], "label": arc["name"] or f"Episode {r['ep']}", "peak": r["peak"],
                 "start": r["peak"] - 30, "end": r["peak"] + 30, "dur": r["dur"], "score": r["score"],
                 "channel": r["channel"], "yt_title": r["title"], "views": r["views"], "arc": rng,
                 "tags": tags_for(arc["name"]), "source": "r/TMKOC guide"}
            wins.append(w); added += 1
            print(f"  + {rng:10s} EP {r['ep']:4d} {r['views']:>11,} views  peak {r['peak']:4d}s  {w['label'][:45]}")
    wins.sort(key=lambda w: w["ep"])
    WIN.write_text(json.dumps(wins, indent=1, ensure_ascii=False))
    print(f"{added} arcs added, {missing} not found -> {len(wins)} episodes in data/windows.json")


if __name__ == "__main__":
    sys.exit(main())
