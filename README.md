# Gokuldham Gold: TMKOC best moments

A vertical, shuffled, sound-on swipe feed of the most-replayed minute (peak ±30 s) from about 270 classic
*Taarak Mehta Ka Ooltah Chashmah* episodes: one per story arc of episodes 1–1572 from the
**TMKOC GUIDE** by u/Inspector_Chingum on r/TMKOC (`data/reddit_arcs.txt`), plus hand-picked and most-watched extras. Every clip is credited to Neela Film Productions, and
**Full episode ↗** opens the official upload at that exact moment.

## Using the feed
- **Tap to start** once; sound stays on for every reel (🔊 button or `m` to mute)
- **Swipe left / ✕ / ←**: remove the clip
- **Swipe right / ♥ / → / double-tap**: like it, and similar episodes play next
- New order on every visit: a popularity-weighted shuffle (big-view episodes tend to come early, the first clip is always a top-25 one) that rarely puts nearby episode numbers back to back; likes and removals are remembered in the browser

## Commands
| | |
|---|---|
| `npm run arcs` | add one episode per arc in `data/reddit_arcs.txt`, then fetch and cut |
| `npm run discover` | add the 25 most-watched classic episodes not yet in the feed, then fetch and cut them |
| `npm run fetch` | download and cut any missing episode clips (free, ytscrape + yt-dlp) |
| `npm run dev` | preview at http://localhost:8000 |
| `npm run deploy` | deploy the static site to Vercel |

## How clips are made
1. `data/windows.json` holds every episode. `scripts/add_reddit_arcs.py` adds one per Reddit-guide arc (the most-viewed
   official upload of the arc that plays here, titled with the arc name). Also: 21 hand-picked ones plus the most-watched classics added by
   `scripts/discover_episodes.py` (official full episodes found by theme search, ranked by views). Each has its official YouTube ID, title and "Most replayed" peak.
2. `scripts/find_mirrors.py`: the original channel's uploads are blocked in some countries (India included).
   For each episode whose video won't play where you are, it finds the same episode on an official channel
   (Sony SAB or the TMKOC channel) that does play, and reads that upload's "Most replayed" peak with yt-dlp.
   No VPN or proxy: an episode with no playable official upload is skipped (currently EP 370, whose video was taken down).
3. `scripts/fetch_sections.py`: centres each clip on the "Most replayed" peak (or, with no heatmap, the moment most timestamped in the top comments via **ytscrape**). **yt-dlp** downloads only those 70 s at 360p, 6 episodes at a time.
4. `scripts/cut_episodes.py` cuts peak −30 s to peak +30 s, strips the 4:3 black bars, and renders a 9:16 reel over a blurred background. It also evens out the audio and writes `media/` and `data/clips.js`.

## Structure
```
index.html  styles.css  app.js     the web app (static, no build step)
data/       windows.json (all episodes), clips.js (what the feed plays)
media/      epNNN.mp4 + epNNN.jpg reels
scripts/    run_all.sh, add_reddit_arcs.py, discover_episodes.py, find_mirrors.py, fetch_sections.py, cut_episodes.py
```
