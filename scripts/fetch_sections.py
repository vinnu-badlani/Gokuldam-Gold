#!/usr/bin/env python3
"""Run on a normal computer (YouTube must be reachable). Free, no Apify.

For every episode in data/windows.json that has no 60 s reel yet:
  1. the clip is centred on the "Most replayed" peak ("peak"; older entries use the middle of
     their start/end window). With no heatmap at all, ytscrape reads the top comments and uses the
     moment people timestamp most ("12:34 😂😂"), weighted by likes.
  2. yt-dlp downloads ONLY that minute plus a few seconds at 360p (never the full episode),
     several episodes in parallel.
  3. writes data/windows_sections.json for scripts/cut_episodes.py.

setup:  pip install ytscrape yt-dlp numpy   (and ffmpeg on PATH)
usage:  python3 scripts/fetch_sections.py [workers=4] && \
        python3 scripts/cut_episodes.py sections data/windows_sections.json .
"""
import json, re, shutil, subprocess, sys, pathlib
from collections import Counter
from concurrent.futures import ThreadPoolExecutor, as_completed

ROOT = pathlib.Path(__file__).resolve().parent.parent
SECT = ROOT / "sections"; SECT.mkdir(exist_ok=True)
HALF, PAD, CLIP_LEN = 30, 5, 60          # clip = peak - 30 s .. peak + 30 s
TS = re.compile(r"(?<!\d)(\d{1,2}):([0-5]\d)(?!\d)")


def comment_peak(vid):
    """Most-timestamped moment in the comments, or None."""
    from ytscrape import YouTube, CommentSort
    votes = Counter()
    with YouTube(language="en", region="IN") as yt:
        for c in yt.comments(f"https://www.youtube.com/watch?v={vid}", sort=CommentSort.TOP, max_results=400):
            for m, s in TS.findall(c.text or ""):
                t = int(m) * 60 + int(s)
                if 60 < t < 1500: votes[t // 10 * 10] += 1 + (c.like_count or 0) ** 0.5
    if not votes: return None
    best = max(votes, key=lambda t: sum(votes[t + d] for d in (-10, 0, 10, 20)))
    return best + 10


def centre(w):
    if w.get("peak") is not None: return w["peak"], "heatmap"
    if w.get("start") is not None: return w["start"] + 20, "heatmap"
    try:
        p = comment_peak(w["vid"])
        if p is not None: return p, "comments"
    except Exception as e:
        print(f"  comments failed for EP {w['ep']}: {e}")
    return 450, "fallback"


def fetch(w):
    peak, src = centre(w)
    a, b = max(0, peak - HALF - PAD), peak + HALF + PAD
    dest = SECT / f"{w['vid']}_{a}.mp4"
    if not dest.exists():
        js = ["--js-runtimes", "node"] if shutil.which("node") else []
        with open(SECT / f"{w['vid']}.log", "w") as log:
            subprocess.run([sys.executable, "-m", "yt_dlp", "--no-warnings", *js, "-f", "bv*[height<=360]+ba/b[height<=360]/b",
                            "--download-sections", f"*{a}-{b}", "--force-keyframes-at-cuts",
                            "--merge-output-format", "mp4", "-o", str(dest),
                            f"https://www.youtube.com/watch?v={w['vid']}"], check=False, stdout=log, stderr=subprocess.STDOUT)
    if dest.exists():
        return {**w, "peak": peak, "offset": a, "file": dest.name, "how": src}, f"EP {w['ep']:4d} {a}-{b}s ({src})"
    log = SECT / f"{w['vid']}.log"
    tail = log.read_text().strip().splitlines()[-1:] if log.exists() else []
    return None, f"  ! download failed for EP {w['ep']}: {tail}"


def main():
    workers = int(sys.argv[1]) if len(sys.argv) > 1 else 4
    wins = json.loads((ROOT / "data" / "windows.json").read_text())
    clips = ROOT / "data" / "clips.json"
    done = {c["id"] for c in json.loads(clips.read_text()) if c.get("len") == CLIP_LEN} if clips.exists() else set()
    todo = [w for w in wins if f"ep{w['ep']}" not in done]
    print(f"{len(todo)} episodes to fetch ({len(done)} already cut)")
    out = []
    with ThreadPoolExecutor(workers) as ex:
        for f in as_completed([ex.submit(fetch, w) for w in todo]):
            r, msg = f.result(); print(msg, flush=True)
            if r: out.append(r)
    out.sort(key=lambda w: w["ep"])
    (ROOT / "data" / "windows_sections.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    print(f"{len(out)} sections ready -> now run: python3 scripts/cut_episodes.py sections data/windows_sections.json .")


if __name__ == "__main__":
    sys.exit(main())
