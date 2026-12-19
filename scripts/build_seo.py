#!/usr/bin/env python3
"""Regenerate the SEO files from data/clips.json: sitemap.xml, llms.txt and the crawlable
episode guide inside index.html (between the EPISODES markers). Run: npm run seo"""
import json, re, datetime, pathlib
ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://gokuldam-gold.vercel.app"
clips = sorted(json.load(open(ROOT / "data/clips.json")), key=lambda c: c.get("episode") or 0)
today = datetime.date.today().isoformat()
fmt = lambda v: (f"{v/1e6:.0f}M" if v >= 1e7 else f"{v/1e6:.1f}M" if v >= 1e6 else f"{v/1e3:.0f}K") if v else ""
esc = lambda s: s.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")

(ROOT / "sitemap.xml").write_text(f'''<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
  <url>
    <loc>{SITE}/</loc>
    <lastmod>{today}</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
    <image:image><image:loc>{SITE}/icons/og-image.png</image:loc><image:title>Gokuldham Gold: best TMKOC episodes</image:title></image:image>
  </url>
</urlset>
''')

top = sorted(clips, key=lambda c: -(c.get("views") or 0))[:25]
lines = [
    "# Gokuldham Gold",
    "",
    "> Gokuldham Gold is a free, swipe-style web app that shows the best TMKOC (Taarak Mehta Ka Ooltah Chashmah) episodes as one-minute, most-replayed clips. "
    "Order is shuffled on every visit, sound is on, swipe right to like, left to skip, and each clip links to the full official episode on YouTube.",
    "",
    "## Pages",
    f"- [Gokuldham Gold app]({SITE}/): the swipe feed of best TMKOC episode moments",
    f"- [Sitemap]({SITE}/sitemap.xml)",
    "",
    "## Facts",
    f"- {len(clips)} classic TMKOC episodes, one most-replayed minute from each",
    "- Covers one episode per story arc from episode 1 onward, plus hand-picked and most-watched episodes",
    "- Filters: Jethalal, Bapuji, Daya, Babita, Bhide, Popatlal, Tapu Sena, Iyer, Sodhi, Dr. Hathi, festivals, cricket, trips and more",
    "- Clips are short credited excerpts (c) Neela Film Productions, via the official Sony SAB YouTube channel; fan project, not affiliated",
    "",
    "## Most-watched TMKOC episodes in the feed",
]
for c in top:
    lines.append(f"- Episode {c['episode']}: {c['title']}" + (f" ({fmt(c['views'])} views)" if c.get("views") else ""))
(ROOT / "llms.txt").write_text("\n".join(lines) + "\n")

items = "\n".join(f"      <li>TMKOC Episode {c['episode']}: {esc(c['title'])}</li>" for c in clips if c.get("episode"))
block = f'<!--EPISODES-->\n    <section class="sr" id="episode-guide" aria-label="TMKOC episode guide">\n      <h2>Best TMKOC episodes in Gokuldham Gold</h2>\n      <ol>\n{items}\n      </ol>\n    </section>\n    <!--/EPISODES-->'
p = ROOT / "index.html"; html = p.read_text()
html, n = re.subn(r"<!--EPISODES-->.*?<!--/EPISODES-->", lambda m: block, html, flags=re.S)
assert n == 1, "EPISODES markers missing in index.html"
p.write_text(html)
print(f"sitemap.xml, llms.txt, {len(clips)} episodes in index.html")
