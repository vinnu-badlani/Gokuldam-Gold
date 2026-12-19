#!/usr/bin/env python3
"""Swap region-blocked episodes for an official upload that plays where you are.

The original channel's uploads are blocked in some countries (India included). For every
episode in data/windows.json that has no reel yet, this:
  1. checks the current video with yt-dlp; if it plays, it is left alone;
  2. otherwise searches YouTube (ytscrape) for "Taarak Mehta Ka Ooltah Chashmah Episode N",
     keeping only official channels (Sony SAB, Taarak Mehta Ka Ooltah Chashmah) whose title
     names exactly that episode and whose length is a full episode;
  3. takes the first one that plays, reads its "Most replayed" heatmap, and writes the
     new video id plus the peak 40 s window back into data/windows.json
     (the original id is kept as "vid_orig").

It never uses a proxy or VPN: if no official upload plays in your region, the episode is skipped.
usage: python3 scripts/find_mirrors.py
"""
import json, re, subprocess, sys, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
WIN = ROOT / "data" / "windows.json"
CLIPS = ROOT / "data" / "clips.json"
OFFICIAL = {"Sony SAB", "Taarak Mehta Ka Ooltah Chashmah"}
CLIP, HEAD, TAIL = 40, 90, 75


JUNK = re.compile(r"taarak|tmkoc|तारक|full episode|throwback|^\s*ep(isode)?\.?\s*\d+\s*$|\d{1,2}(st|nd|rd|th)\s+\w+,?\s+\d{4}", re.I)


def clip_title(yt_title, ep):
    """Descriptive part of the official upload title, e.g. 'Babita Ka Naya Phone'; else 'Episode N'."""
    parts = [x.strip(" -|!?") for x in re.split(r"\s[|\-–]\s|\|", yt_title or "")]
    parts = [re.sub(rf"\b(Full\s+)?Ep(isode)?\.?\s*{ep}\b", "", x, flags=re.I).strip(" -|") for x in parts]
    good = [x for x in parts if len(x) > 2 and not JUNK.search(x)]
    return good[0] if good else f"Episode {ep}"


def info(vid):
    """yt-dlp metadata if the video plays here, else None."""
    r = subprocess.run([sys.executable, "-m", "yt_dlp", "--no-warnings", "-J", "--skip-download",
                        f"https://www.youtube.com/watch?v={vid}"], capture_output=True, text=True)
    if r.returncode != 0: return None
    try: return json.loads(r.stdout)
    except json.JSONDecodeError: return None


def peak(d):
    """Best 40 s window from the heatmap, skipping recap/title song and precap/credits."""
    dur, hm = int(d.get("duration") or 0), d.get("heatmap") or []
    if not hm or dur < HEAD + TAIL + CLIP: return None
    sec = [0.0] * dur
    for p in hm:
        for t in range(int(p["start_time"]), min(dur, int(p["end_time"]) + 1)): sec[t] = max(sec[t], p["value"])
    best, start = -1.0, None
    for s in range(HEAD, dur - TAIL - CLIP):
        v = sum(sec[s:s + CLIP]) / CLIP
        if v > best: best, start = v, s
    return start, round(best, 2), dur


def peak_center(d, half=30):
    """Second with the highest (10 s smoothed) "Most replayed" value, away from recap and credits."""
    dur, hm = int(d.get("duration") or 0), d.get("heatmap") or []
    if not hm or dur < HEAD + TAIL + 2 * half: return None
    sec = [0.0] * dur
    for p in hm:
        for t in range(int(p["start_time"]), min(dur, int(p["end_time"]) + 1)): sec[t] = max(sec[t], p["value"])
    lo, hi = HEAD + half, dur - TAIL - half
    best, at = -1.0, None
    for c in range(lo, hi):
        v = sum(sec[c - 5:c + 5]) / 10
        if v > best: best, at = v, c
    return at, round(best, 2), dur


def mins(dur_text):
    try:
        parts = [int(x) for x in str(dur_text).split(":")]
        return sum(v * 60 ** i for i, v in enumerate(reversed(parts))) / 60
    except ValueError:
        return 0


def candidates(ep):
    from ytscrape import YouTube
    pat = re.compile(rf"\bEp(?:isode)?\.?\s*(?:No\.?\s*)?0*{ep}(?!\d)", re.I)
    seen = set()
    with YouTube(language="en", region="IN") as yt:
        for q in (f"Taarak Mehta Ka Ooltah Chashmah Episode {ep}", f"TMKOC Full Episode {ep}", f"Taarak Mehta Ka Ooltah Chashmah Ep {ep}",
                  f"Taarak Mehta Ka Ooltah Chashmah Throwback Episode {ep}", f"Episode {ep} Taarak Mehta Ka Ooltah Chashmah Full Episode",
                  f"तारक मेहता का उल्टा चश्मा Episode {ep}"):
            for v in yt.search(q, max_results=20):
                if v.video_id in seen: continue
                seen.add(v.video_id)
                if getattr(v, "channel", None) in OFFICIAL and pat.search(v.title or "") and 15 <= mins(v.duration) <= 30:
                    yield v.video_id, v.title, v.channel


def main():
    wins = json.loads(WIN.read_text())
    done = {c["id"] for c in json.loads(CLIPS.read_text())} if CLIPS.exists() else set()
    changed = 0
    for w in wins:
        if f"ep{w['ep']}" in done: continue
        if info(w["vid"]):
            print(f"EP {w['ep']:4d} plays as is ({w['vid']})"); continue
        found = False
        for vid, title, ch in candidates(w["ep"]):
            d = info(vid)
            if not d: continue
            p = peak(d)
            w.setdefault("vid_orig", w["vid"])
            w["vid"], w["channel"], w["yt_title"] = vid, ch, title
            w["label"] = clip_title(title, w["ep"])
            if p: w["start"], w["score"], w["dur"] = p[0], p[1], p[2]; w["end"] = p[0] + CLIP
            else: w["start"] = None; w.pop("end", None)
            print(f"EP {w['ep']:4d} -> {vid} ({ch}) peak {w['start']}s  [{title[:60]}]")
            changed, found = changed + 1, True
            break
        if not found: print(f"EP {w['ep']:4d} ! no official upload plays in this region; skipped")
    WIN.write_text(json.dumps(wins, indent=1, ensure_ascii=False))
    print(f"{changed} episodes switched to a playable upload")


if __name__ == "__main__":
    sys.exit(main())
