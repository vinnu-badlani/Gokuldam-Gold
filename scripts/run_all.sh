#!/bin/bash
# Gokuldham Gold: fetch the missing episode clips (free: ytscrape + yt-dlp) and cut them into reels.
# Run from Terminal inside the project folder:   bash scripts/run_all.sh
set -e
cd "$(dirname "$0")/.."

# 1. tools (macOS: Homebrew gives a current Python and ffmpeg)
if ! command -v ffmpeg >/dev/null; then
  if command -v brew >/dev/null; then brew install ffmpeg; else echo "Install ffmpeg first (https://brew.sh then: brew install ffmpeg)"; exit 1; fi
fi
PY=python3
if ! $PY -c 'import sys; sys.exit(sys.version_info < (3,10))' 2>/dev/null; then
  if command -v brew >/dev/null; then brew install python@3.12; PY=$(brew --prefix)/bin/python3.12
  else echo "Python 3.10+ is needed (brew install python@3.12)"; exit 1; fi
fi

# 2. private virtualenv for this project
[ -d .venv ] || $PY -m venv .venv
.venv/bin/pip install -q --upgrade pip ytscrape "yt-dlp[default]" numpy
# yt-dlp needs a JS runtime for YouTube: uses node if present, else installs deno
command -v node >/dev/null || command -v deno >/dev/null || { command -v brew >/dev/null && brew install deno; }

# 3. swap region-blocked videos for an official upload that plays here (no VPN/proxy)
.venv/bin/python scripts/find_mirrors.py 2>&1 | tee data/fetch.log
# 4. fetch only ~70 s around each most-replayed peak, then cut 60 s vertical reels (peak +-30 s)
.venv/bin/python -u scripts/fetch_sections.py 6 2>&1 | tee -a data/fetch.log
.venv/bin/python -u scripts/cut_episodes.py sections data/windows_sections.json . 4

echo
echo "Done: $(ls media/*.mp4 | wc -l | tr -d ' ') clips in media/. Preview: .venv/bin/python -m http.server 8000  ->  http://localhost:8000"
