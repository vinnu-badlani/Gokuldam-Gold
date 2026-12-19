/* Gokuldham Gold — vertical swipe feed of TMKOC best moments.
 * Sound ON by default (one "tap to start" unlocks audio for the whole session).
 * Order is shuffled every visit. Swipe left = skip, swipe right = like + similar next.
 * Filter chips narrow the feed to a character or theme; liked clips are kept in a likes list.
 * Clips are short, credited excerpts; "Episode ↗" opens the official upload on YouTube. */
(() => {
  'use strict';

  const CLIPS = (window.CLIPS || []).filter(c => c.src);
  const byId = new Map(CLIPS.map(c => [c.id, c]));
  const $ = s => document.querySelector(s);
  const feed = $('#feed'), tpl = $('#cardTpl'), toastEl = $('#toast');
  const likedCountEl = $('#likedCount'), muteBtn = $('#muteBtn'), actionbar = $('#actionbar');

  const SWIPE_PX = 90, SIMILAR_PER_LIKE = 2, AHEAD = 3, POOL_SIZE = 3;

  // ---------- filters (characters + themes) ----------
  const FILTERS = [
    ['all', 'Sab kuch', ''], ['jethalal', 'Jethalal', '😩'], ['champaklal', 'Bapuji', '👴'], ['daya', 'Daya', '💃'],
    ['babita', 'Babita', '💄'], ['bhide', 'Bhide', '📏'], ['popatlal', 'Popatlal', '☂️'], ['tapu-sena', 'Tapu Sena', '🧒'],
    ['iyer', 'Iyer', '🔬'], ['sodhi', 'Sodhi', '🍗'], ['hathi', 'Dr. Hathi', '🍔'], ['bagha', 'Bagha & Bawri', '🙃'],
    ['sundar', 'Sundar', '😎'], ['mehta', 'Mehta & Anjali', '✍️'], ['festival', 'Tyohaar', '🪔'], ['cricket', 'Cricket & GPL', '🏏'],
    ['travel', 'Trips', '✈️'], ['ghost', 'Bhoot', '👻'], ['promo', 'Guest stars', '🎬'],
  ];

  // ---------- storage (best-effort) ----------
  const store = {
    get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* ignore */ } },
  };
  const prefs = store.get('gg2.prefs', {});
  const removed = new Set(store.get('gg2.removed', []));
  const liked = new Set(store.get('gg2.liked', []).filter(id => byId.has(id)));
  let muted = store.get('gg2.muted', false);          // sound ON by default
  let filter = store.get('gg2.filter', 'all');
  const save = () => {
    store.set('gg2.prefs', prefs); store.set('gg2.removed', [...removed]);
    store.set('gg2.liked', [...liked]); store.set('gg2.muted', muted); store.set('gg2.filter', filter);
  };

  const shown = new Set(), viewed = new Set();
  let current = null, started = false, tab = 'foryou', last = null, barTimer;

  // ---------- recommendation (random base order + learned taste) ----------
  // Each visit builds a fresh running order:
  //  1. popularity-weighted shuffle: a 50M-view episode tends to come early, but nothing is fixed
  //  2. spread pass: the next clip should be far from the last few in episode number and not
  //     lean on the same lead character, so the feed jumps across 15 years of the show
  //  3. the very first clip is always one of the 25 most-watched episodes
  const MAIN = ['jethalal', 'champaklal', 'daya', 'babita', 'bhide', 'popatlal', 'tapu-sena', 'iyer', 'sodhi', 'hathi', 'bagha', 'sundar', 'mehta'];
  const lead = c => c.tags.find(t => MAIN.includes(t)) || '';
  const rand = new Map();                       // id -> running-order position (lower = sooner)
  function shuffleOrder() {
    const vs = CLIPS.map(c => c.views || 0).filter(Boolean).sort((a, b) => a - b);
    const med = vs[vs.length >> 1] || 1;
    const weight = c => Math.min(6, Math.max(0.35, Math.pow((c.views || med * 0.4) / med, 0.55)));
    // Efraimidis–Spirakis weighted shuffle: key = u^(1/w), sort descending
    const bag = CLIPS.map(c => ({ c, k: Math.pow(Math.random(), 1 / weight(c)) })).sort((a, b) => b.k - a.k).map(x => x.c);
    const top = [...CLIPS].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 25);
    const first = top[Math.floor(Math.random() * top.length)];
    const order = [first]; bag.splice(bag.indexOf(first), 1);
    while (bag.length) {
      const recent = order.slice(-3);
      const clash = c => recent.reduce((s, r) => s + (Math.abs((c.episode || 0) - (r.episode || 0)) < 120 ? 2 : 0) + (lead(c) && lead(c) === lead(r) ? 1 : 0), 0);
      let pick = 0, best = Infinity;
      for (let i = 0; i < Math.min(8, bag.length); i++) { const s = clash(bag[i]) + i * 0.35; if (s < best) { best = s; pick = i; } }
      order.push(bag.splice(pick, 1)[0]);
    }
    rand.clear(); order.forEach((c, i) => rand.set(c.id, i));
  }
  shuffleOrder();
  const prefScore = c => c.tags.reduce((s, t) => s + (prefs[t] || 0), 0);
  const inFilter = c => (filter === 'all' || c.tags.includes(filter)) && (tab !== 'following' || prefScore(c) > 0);
  const available = () => CLIPS.filter(c => !shown.has(c.id) && !removed.has(c.id) && inFilter(c));
  function nextBest() {
    const pool = available();
    if (!pool.length) return null;
    // running order dominates; each liked tag pulls matching clips a few places forward
    const score = c => rand.get(c.id) - Math.min(prefScore(c), 12) * 3;
    pool.sort((a, b) => score(a) - score(b));
    return pool[0];
  }
  const overlap = (a, b) => {
    const A = new Set(a.tags); let n = 0; b.tags.forEach(t => { if (A.has(t)) n++; });
    return n / Math.max(1, new Set([...a.tags, ...b.tags]).size);
  };
  function queuedAfterCurrent() {
    const cards = [...feed.querySelectorAll('.card')];
    return cards.slice(cards.indexOf(current) + 1).filter(c => !viewed.has(c.dataset.id)).map(c => c._clip);
  }
  function similarTo(clip, n) {
    return [...available(), ...queuedAfterCurrent()]
      .filter(c => c.id !== clip.id)
      .map(c => ({ c, s: overlap(clip, c) * 3 + prefScore(c) * 0.2 + (1 - rand.get(c.id) / CLIPS.length) * 0.1 }))
      .filter(x => x.s > 0.15).sort((a, b) => b.s - a.s).slice(0, n).map(x => x.c);
  }
  function learn(clip, d) { clip.tags.forEach(t => { prefs[t] = (prefs[t] || 0) + d; }); save(); }

  // ---------- video pool: a few <video> elements unlocked once, reused for every card ----------
  // (iOS only lets an element play with sound after a user gesture has touched it)
  const pool = Array.from({ length: POOL_SIZE }, () => {
    const v = document.createElement('video');
    v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto'; v.loop = true;
    v._owner = null; return v;
  });
  function unlockPool() {
    pool.forEach(v => {
      v.muted = muted;
      if (!v.src) v.src = CLIPS[0].src;
      const p = v.play(); if (p) p.then(() => { if (v._owner !== current) v.pause(); }).catch(() => {});
    });
  }
  function attach(card) {
    if (card._video) return card._video;
    const near = nearbyCards();
    const v = pool.find(x => !x._owner) || pool.find(x => !near.includes(x._owner)) || pool[0];
    if (v._owner) detach(v._owner);
    v._owner = card; card._video = v;
    v.pause(); v.muted = muted;
    if (v.getAttribute('src') !== card._clip.src) { v.src = card._clip.src; v.poster = card._clip.poster || ''; }
    v.onplay = v.onpause = () => setPlayIcon(card);
    card.querySelector('.player').replaceChildren(v);
    return v;
  }
  function detach(card) {
    const v = card._video; if (!v) return;
    v.pause(); v._owner = null; card._video = null;
    card.querySelector('.player').replaceChildren();
  }
  function nearbyCards() {
    const cards = [...feed.querySelectorAll('.card')], i = cards.indexOf(current);
    return cards.slice(Math.max(0, i - 1), i + 2);
  }

  function play(card) {
    if (!card || !started) return;
    const v = attach(card); v.muted = muted;
    v.play().catch(() => {          // sound blocked by the browser: keep going muted, offer unmute
      if (!v.muted) { setMuted(true, true); v.play().catch(() => {}); toast('Sound ke liye speaker dabayein'); }
    });
  }
  const pause = card => card && card._video && card._video.pause();
  const isPlaying = card => !!(card && card._video && !card._video.paused);
  function setPlayIcon(card) {
    const on = isPlaying(card);
    card.classList.toggle('paused', !on && card === current && started);
  }

  function setMuted(m, silent) {
    muted = m; save();
    muteBtn.classList.toggle('off', muted);
    muteBtn.setAttribute('aria-label', muted ? 'Turn sound on' : 'Turn sound off');
    pool.forEach(v => { v.muted = muted; });
    if (!silent) toast(muted ? 'Sound band' : 'Sound on');
  }
  muteBtn.addEventListener('click', () => setMuted(!muted));

  // progress bar
  setInterval(() => {
    const v = current && current._video; if (!v || !v.duration) return;
    current.querySelector('.bar').style.width = (v.currentTime / v.duration) * 100 + '%';
  }, 200);

  // ---------- cards ----------
  const label = t => (FILTERS.find(f => f[0] === t) || [t, t])[1];
  const fmtViews = v => v >= 1e7 ? `${Math.round(v / 1e6)}M` : v >= 1e6 ? `${(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : '';

  function makeCard(clip, reason) {
    shown.add(clip.id);
    const card = tpl.content.firstElementChild.cloneNode(true);
    card._clip = clip; card.dataset.id = clip.id;
    card.querySelector('.ep').textContent = clip.episode ? `TMKOC · Ep ${clip.episode}` : 'TMKOC';
    card.querySelector('.title').textContent = clip.title;
    card.querySelector('.sub').textContent = [(clip.subtitle || '').replace('Most replayed minute · ', 'Sabse zyada replay · '), clip.views ? `${fmtViews(clip.views)} views` : ''].filter(Boolean).join(' · ');
    card.querySelector('.player').style.backgroundImage = clip.poster ? `url(${clip.poster})` : '';
    if (reason) { const r = card.querySelector('.reason'); r.textContent = reason; r.hidden = false; }
    card.querySelector('.watch').href = clip.watchUrl;
    if (liked.has(clip.id)) markLiked(card);
    card.querySelector('.btn.like').addEventListener('click', () => { if (!liked.has(clip.id)) swipe(card, 'right'); else unlike(card); });
    card.querySelector('.btn.share').addEventListener('click', () => share(clip));
    card.querySelector('.more-btn').addEventListener('click', () => openDetail(clip));
    attachGestures(card);
    io.observe(card);
    return card;
  }
  function markLiked(card) { card.classList.add('is-liked'); }
  function unlike(card, silent) {
    liked.delete(card._clip.id); learn(card._clip, silent ? -2 : -1);
    card.classList.remove('is-liked');
    if (!silent) toast('Pasand se hata diya');
    renderLikes();
  }

  async function share(clip) {
    const data = { title: clip.title, text: `${clip.title} · TMKOC Ep ${clip.episode}`, url: clip.watchUrl };
    try {
      if (navigator.share) await navigator.share(data);
      else { await navigator.clipboard.writeText(clip.watchUrl); toast('Link copy ho gaya'); }
    } catch { /* cancelled */ }
  }

  function togglePlay(card) { isPlaying(card) ? pause(card) : play(card); }

  function heartBurst(card, x, y) {
    const h = document.createElement('div'); h.className = 'burst'; h.innerHTML = '<svg viewBox="0 0 24 24"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2 0 3.6 1.1 5 2.9 1.4-1.8 3-2.9 5-2.9 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>';
    const r = card.querySelector('.card-inner').getBoundingClientRect();
    h.style.left = (x ?? r.width / 2) + 'px'; h.style.top = (y ?? r.height / 2) + 'px';
    card.querySelector('.card-inner').appendChild(h); setTimeout(() => h.remove(), 800);
  }

  function attachGestures(card) {
    const g = card.querySelector('.gesture'), inner = card.querySelector('.card-inner');
    const likeS = card.querySelector('.stamp-like'), nopeS = card.querySelector('.stamp-nope');
    const edgeL = card.querySelector('.edge-like'), edgeN = card.querySelector('.edge-nope');
    const setFx = p => {            // p: -1 (skip) .. 1 (like)
      const l = Math.max(0, Math.min(1, p)), n = Math.max(0, Math.min(1, -p));
      likeS.style.opacity = edgeL.style.opacity = l; nopeS.style.opacity = edgeN.style.opacity = n;
    };
    let x0 = 0, y0 = 0, dx = 0, mode = null, id = null, lastTap = 0, tapTimer = null;
    g.addEventListener('pointerdown', e => { id = e.pointerId; x0 = e.clientX; y0 = e.clientY; dx = 0; mode = null; });
    g.addEventListener('pointermove', e => {
      if (e.pointerId !== id) return;
      const mx = e.clientX - x0, my = e.clientY - y0;
      if (!mode && (Math.abs(mx) > 10 || Math.abs(my) > 10)) {
        mode = Math.abs(mx) > Math.abs(my) ? 'h' : 'v';
        if (mode === 'h') { g.setPointerCapture(id); inner.classList.add('dragging'); showBar(); }
      }
      if (mode !== 'h') return;
      dx = mx;
      inner.style.transform = `translateX(${dx}px) rotate(${dx / 22}deg)`;
      setFx(dx / SWIPE_PX);
    });
    const end = e => {
      if (e.pointerId !== id) return;
      id = null; inner.classList.remove('dragging');
      if (mode === 'h' && Math.abs(dx) >= SWIPE_PX) swipe(card, dx > 0 ? 'right' : 'left');
      else {
        inner.style.transform = ''; setFx(0); if (mode === 'h') hideBar();
        if (!mode) {                       // tap: single = play/pause, double = like
          const now = Date.now(), r = inner.getBoundingClientRect();
          if (now - lastTap < 300) {
            clearTimeout(tapTimer); lastTap = 0;
            heartBurst(card, e.clientX - r.left, e.clientY - r.top);
            if (!liked.has(card._clip.id)) setTimeout(() => swipe(card, 'right'), 350);
          } else {
            lastTap = now; tapTimer = setTimeout(() => togglePlay(card), 260);
          }
        }
      }
      mode = null;
    };
    g.addEventListener('pointerup', end); g.addEventListener('pointercancel', end);
  }

  // ---------- swipe actions ----------
  function swipe(card, dir) {
    const clip = card._clip, inner = card.querySelector('.card-inner'), w = card.clientWidth;
    last = { clip, dir, wasLiked: liked.has(clip.id) };
    hideBar();
    inner.style.transform = `translateX(${dir === 'right' ? w : -w}px) rotate(${dir === 'right' ? 24 : -24}deg)`;
    inner.style.opacity = '0';
    pause(card);
    if (dir === 'left') {
      removed.add(clip.id); liked.delete(clip.id); learn(clip, -1); toast('Skip kiya', true); renderLikes();
      setTimeout(() => removeCard(card), 280);
    } else {
      liked.add(clip.id); learn(clip, +2); renderLikes();
      const pill = likedCountEl.parentElement.querySelector('svg'); pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump');
      const recs = similarTo(clip, SIMILAR_PER_LIKE), reason = `Kyunki aapko “${clip.title}” pasand aaya`;
      let anchor = card;
      recs.forEach(r => {
        let nc = feed.querySelector(`.card[data-id="${CSS.escape(r.id)}"]`);
        if (nc) { const re = nc.querySelector('.reason'); re.textContent = reason; re.hidden = false; }
        else nc = makeCard(r, reason);
        anchor.after(nc); anchor = nc;
      });
      toast(recs.length ? `Pasand kiya · aise ${recs.length} aur aage` : 'Pasand kiya', true);
      setTimeout(() => {
        inner.style.transform = ''; inner.style.opacity = ''; inner.classList.remove('dragging');
        card.querySelectorAll('.stamp, .edge').forEach(e => { e.style.opacity = 0; });
        markLiked(card);
        card.nextElementSibling?.scrollIntoView({ behavior: 'smooth' });
      }, 300);
    }
    topUp();
  }

  function removeCard(card) {
    io.unobserve(card); detach(card);
    const next = card.nextElementSibling || card.previousElementSibling;
    card.remove();
    if (next && next.classList.contains('card')) { current = null; activate(next); next.scrollIntoView(); }
    topUp();
    if (!feed.querySelector('.card')) renderEmpty();
  }

  // ---------- feed ----------
  function topUp() {
    const cards = [...feed.querySelectorAll('.card')];
    let ahead = cards.length - 1 - (current ? cards.indexOf(current) : -1);
    while (ahead < AHEAD) { const c = nextBest(); if (!c) break; feed.appendChild(makeCard(c)); ahead++; }
    if (!feed.querySelector('.card') && !feed.querySelector('.empty')) renderEmpty();
    updateCounts(); renderUpNext();
  }

  function activate(card) {
    if (current === card) return;
    if (current) { pause(current); current.classList.remove('paused'); }
    current = card; viewed.add(card.dataset.id);
    const near = nearbyCards();
    feed.querySelectorAll('.card').forEach(c => { if (!near.includes(c) && c._video) detach(c); });
    near.forEach(c => { if (c !== card) { attach(c); c._video.pause(); } });
    play(card);
    topUp(); renderNowPlaying();
  }

  const io = new IntersectionObserver(es => es.forEach(e => {
    if (e.isIntersecting && e.intersectionRatio >= 0.6) activate(e.target);
  }), { root: feed, threshold: [0.6] });

  function resetFeed() {
    feed.querySelectorAll('.card').forEach(c => { io.unobserve(c); detach(c); });
    feed.replaceChildren(); shown.clear(); viewed.clear(); current = null;
    feed.scrollTop = 0; topUp();
  }

  function jumpTo(id) {
    const clip = byId.get(id); if (!clip) return;
    closeSheet();
    let card = feed.querySelector(`.card[data-id="${CSS.escape(id)}"]`);
    if (!card) {
      removed.delete(id); save();
      card = makeCard(clip);
      if (current) current.after(card); else feed.prepend(card);
    }
    card.scrollIntoView({ behavior: 'smooth' });
    if (!started) start();
  }

  function updateCounts() {
    likedCountEl.textContent = liked.size; likedCountEl.dataset.n = liked.size;
  }

  function renderEmpty() {
    const d = document.createElement('div'); d.className = 'empty';
    const inF = filter !== 'all';
    d.innerHTML = inF
      ? `<div><h2>“${label(filter)}” ke saare clips ho gaye</h2><p>Is category ka har clip aap dekh ya skip kar chuke hain.</p><button type="button">Sab kuch dikhao</button></div>`
      : '<div><h2>Poora Gokuldham dekh liya</h2><p>Har clip aap dekh ya skip kar chuke hain.</p><button type="button">Phir se shuffle karo</button></div>';
    d.querySelector('button').onclick = () => {
      if (inF) { setFilter('all'); return; }
      removed.clear(); Object.keys(prefs).forEach(k => delete prefs[k]); save();
      shuffleOrder();
      d.remove(); resetFeed();
    };
    feed.appendChild(d);
  }

  // ---------- chips ----------
  const chipsEl = $('#chips');
  function renderChips() {
    const counts = {}; CLIPS.forEach(c => c.tags.forEach(t => { counts[t] = (counts[t] || 0) + 1; }));
    chipsEl.replaceChildren(...FILTERS.filter(([id]) => id === 'all' || counts[id] >= 4).map(([id, name, emo]) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip'; b.setAttribute('role', 'tab'); b.dataset.f = id;
      b.setAttribute('aria-selected', String(id === filter));
      b.innerHTML = `${name}<span class="n">${id === 'all' ? CLIPS.length : counts[id]}</span>`;
      b.onclick = () => { setFilter(id); closeSheet(); };
      return b;
    }));
  }
  function setFilter(id) {
    if (!FILTERS.some(f => f[0] === id)) id = 'all';
    filter = id; save();
    chipsEl.querySelectorAll('.chip').forEach(b => b.setAttribute('aria-selected', String(b.dataset.f === id)));
    resetFeed();
    if (started && id !== 'all') toast(`${label(id)} · ${available().length + 1} clips`);
  }

  // ---------- side panels ----------
  const esc = s => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  function renderNowPlaying() {
    const np = $('#np'); if (!np || !current) return;
    const c = current._clip;
    np.innerHTML = `<div class="np-kicker">Abhi chal raha hai</div>
      <div class="np-ep"><small>Episode</small>${c.episode}</div>
      <h3>${esc(c.title)}</h3>
      <dl class="np-facts">
        ${c.arc ? `<div><dt>Story arc</dt><dd>${esc(c.arc.replace('-', '–'))}</dd></div>` : ''}
        ${c.views ? `<div><dt>YouTube views</dt><dd>${fmtViews(c.views)}</dd></div>` : ''}
        <div><dt>Clip</dt><dd>${esc((c.subtitle || '').replace('Most replayed minute · ', ''))} se 1 min</dd></div>
      </dl>
      <div class="np-tags">${c.tags.filter(t => t !== 'comedy').map(t => `<span>${esc(label(t))}</span>`).join('')}</div>
      <a class="np-watch" href="${esc(c.watchUrl)}" target="_blank" rel="noopener">Poora episode dekho ↗</a>
      <div class="np-credit">© ${esc(c.credit)}</div>`;
  }
  function renderUpNext() {
    const ol = $('#upNext'); if (!ol) return;
    const cards = [...feed.querySelectorAll('.card')], i = cards.indexOf(current);
    const next = cards.slice(i + 1, i + 5).map(c => c._clip);
    ol.replaceChildren(...next.map(c => {
      const li = document.createElement('li');
      li.innerHTML = `<button type="button"><img loading="lazy" src="${esc(c.poster)}" alt=""><span><b>${esc(c.title)}</b><small>Ep ${c.episode}${c.views ? ' · ' + fmtViews(c.views) + ' views' : ''}</small></span></button>`;
      li.querySelector('button').onclick = () => jumpTo(c.id);
      return li;
    }));
  }
  function renderLikes() {
    const items = [...liked].reverse().map(id => byId.get(id)).filter(Boolean);
    likedCountEl.textContent = liked.size; likedCountEl.dataset.n = liked.size;
    for (const grid of [$('#likesSheetGrid')]) {
      if (!items.length) { grid.innerHTML = '<div class="likes-empty">Kisi clip pe double-tap ya right swipe karo, woh yahan aa jayega.</div>'; continue; }
      grid.replaceChildren(...items.map(c => {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'like-item'; b.title = c.title;
        b.innerHTML = `<img loading="lazy" src="${esc(c.poster)}" alt=""><em>Ep ${c.episode}</em><span>${esc(c.title)}</span>`;
        b.onclick = () => jumpTo(c.id);
        return b;
      }));
    }
    save();
  }
  // ---------- sheets, nav, tabs, undo bar ----------
  const sheet = $('#sheet'), navBtns = [...document.querySelectorAll('[data-nav]')];
  function setNav(name) { navBtns.forEach(b => b.classList.toggle('on', b.dataset.nav === name)); }
  function openSheet(name) { sheet.dataset.open = name; sheet.hidden = false; setNav(name === 'detail' ? 'home' : name); }
  function closeSheet() { sheet.hidden = true; setNav('home'); }
  sheet.addEventListener('click', e => { if (e.target === sheet || e.target.closest('[data-close]')) closeSheet(); });
  navBtns.forEach(b => b.addEventListener('click', () => {
    const n = b.dataset.nav;
    if (n === 'home') { closeSheet(); if (tab !== 'foryou') setTab('foryou'); return; }
    if (n === 'likes') renderLikes();
    openSheet(n);
  }));

  function setTab(t) {
    if (t === 'following' && !CLIPS.some(c => prefScore(c) > 0)) { toast('Pehle kuch clips pasand karo'); return; }
    tab = t;
    document.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.tab === t)));
    resetFeed();
    if (started && t === 'following') toast('Aapki pasand ke hisaab se');
  }
  document.querySelectorAll('.tabs button').forEach(b => b.addEventListener('click', () => setTab(b.dataset.tab)));

  function showBar(ms) { clearTimeout(barTimer); actionbar.classList.add('show'); if (ms) barTimer = setTimeout(hideBar, ms); }
  function hideBar() { clearTimeout(barTimer); barTimer = setTimeout(() => actionbar.classList.remove('show'), 250); }
  function undo() {
    if (!last) { toast('Undo karne ko kuch nahi'); return; }
    const { clip, dir } = last; last = null;
    if (dir === 'left') {
      removed.delete(clip.id); learn(clip, +1);
      feed.querySelector('.empty')?.remove();
      const nc = makeCard(clip);
      if (current && current.parentNode === feed) feed.insertBefore(nc, current); else feed.appendChild(nc);
      nc.scrollIntoView(); toast('Wapas aa gaya'); renderLikes();
    } else {
      const card = feed.querySelector(`.card[data-id="${CSS.escape(clip.id)}"]`);
      if (card) { unlike(card, true); card.scrollIntoView({ behavior: 'smooth' }); } else { liked.delete(clip.id); learn(clip, -2); renderLikes(); }
      toast('Pasand hata diya');
    }
    updateCounts();
  }
  actionbar.addEventListener('click', e => {
    const b = e.target.closest('[data-act]'); if (!b || !started) return;
    if (b.dataset.act === 'undo') undo();
    else if (current) { if (b.dataset.act === 'skip') swipe(current, 'left'); else if (!liked.has(current._clip.id)) swipe(current, 'right'); }
  });

  // details sheet ("View More")
  function openDetail(clip) {
    $('#dImg').src = clip.poster || ''; $('#dTitle').textContent = clip.title;
    $('#dEp').textContent = clip.episode ? `TMKOC · Episode ${clip.episode}` : 'TMKOC';
    const reasonEl = feed.querySelector(`.card[data-id="${CSS.escape(clip.id)}"] .reason`);
    $('#dDesc').textContent = reasonEl && !reasonEl.hidden ? reasonEl.textContent : (clip.subtitle || '');
    $('#dWatch').href = clip.watchUrl;
    $('#dShare').onclick = () => share(clip);
    const info = $('#dInfo'), btn = $('#dInfoBtn');
    info.hidden = true; btn.setAttribute('aria-expanded', 'false');
    info.innerHTML = [
      clip.arc ? ['Story arc', clip.arc.replace('-', '–')] : null,
      clip.views ? ['YouTube views', fmtViews(clip.views)] : null,
      ['Clip', `${(clip.subtitle || '').replace('Most replayed minute · ', '')} se 1 min`],
      ['Tags', clip.tags.filter(t => t !== 'comedy').map(label).join(', ') || 'Comedy'],
    ].filter(Boolean).map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('') + `<small class="cr">© ${esc(clip.credit)}</small>`;
    btn.onclick = () => { info.hidden = !info.hidden; btn.setAttribute('aria-expanded', String(!info.hidden)); };
    const more = CLIPS.filter(c => c.id !== clip.id && !removed.has(c.id))
      .map(c => ({ c, s: overlap(clip, c) * 3 + Math.random() * 0.4 }))
      .sort((a, b) => b.s - a.s).slice(0, 8).map(x => x.c);
    $('#dMore').replaceChildren(...more.map(c => {
      const b = document.createElement('button'); b.type = 'button'; b.title = c.title;
      b.innerHTML = `<img loading="lazy" src="${esc(c.poster)}" alt=""><span><svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>Ep ${c.episode}</span>`;
      b.onclick = () => jumpTo(c.id);
      return b;
    }));
    $('#dMoreH').hidden = !more.length; $('#dMore').scrollLeft = 0;
    openSheet('detail');
  }

  let toastTimer;
  function toast(msg, withUndo) {
    toastEl.textContent = msg; toastEl.classList.toggle('act', !!withUndo);
    if (withUndo) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Undo';
      b.onclick = () => { toastEl.classList.remove('show'); undo(); };
      toastEl.appendChild(b);
    }
    toastEl.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), withUndo ? 3200 : 1600);
  }

  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') { closeSheet(); return; }
    if (!started || !current || !sheet.hidden || e.target.closest('input, textarea')) return;
    if (e.key === 'ArrowLeft') swipe(current, 'left');
    else if (e.key === 'ArrowRight') { if (!liked.has(current._clip.id)) swipe(current, 'right'); }
    else if (e.key === ' ') { e.preventDefault(); togglePlay(current); }
    else if (e.key === 'm' || e.key === 'M') setMuted(!muted);
    else if (e.key === 'ArrowDown') { e.preventDefault(); current.nextElementSibling?.scrollIntoView({ behavior: 'smooth' }); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); current.previousElementSibling?.scrollIntoView({ behavior: 'smooth' }); }
  });

  // ---------- start ----------
  const startEl = $('#start');
  $('#clipCount').textContent = CLIPS.length;
  const wall = $('#startWall');
  [...CLIPS].sort(() => Math.random() - 0.5).slice(0, 140).forEach(c => {
    const img = document.createElement('img'); img.src = c.poster; img.alt = ''; img.loading = 'lazy'; wall.appendChild(img);
  });
  function start() {
    if (started) return;
    started = true; startEl.classList.add('gone');
    unlockPool();                       // this tap unlocks sound for every reel
    setMuted(muted, true);
    if (current) play(current);
    if (!store.get('gg2.hinted', false)) { toast('← skip · pasand →   ↕ agla'); store.set('gg2.hinted', true); }
  }
  startEl.addEventListener('click', start);
  startEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); start(); } });
  window.__gg = { CLIPS, prefs, similarTo, nextBest, start, setFilter };

  setMuted(muted, true);
  renderChips(); renderLikes();
  if (!CLIPS.length) renderEmpty(); else { if (filter !== 'all' && !CLIPS.some(inFilter)) filter = 'all'; topUp(); }
})();
