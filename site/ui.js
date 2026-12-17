/* A-Polymarket Cheat Sheet: pages */
'use strict';
{
  const $ = s => document.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = { get(k, d) { try { const v = localStorage.getItem('pb.' + k); return v ? JSON.parse(v) : d; } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem('pb.' + k, JSON.stringify(v)); } catch (e) { } } };
  const fmtDate = (s, long) => new Date(s + 'T12:00:00Z').toLocaleDateString('en-US', long ? { weekday: 'long', month: 'short', day: 'numeric', timeZone: 'UTC' } : { month: 'short', day: 'numeric', timeZone: 'UTC' });
  const sign = (v, d = 1) => v == null ? '–' : (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v).toFixed(d);
  const P = p => p == null ? '–' : p < 0.01 ? '<1%' : p > 0.99 ? '>99%' : Math.round(p * 100) + '%';
  const ord = n => n == null ? '' : n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const fmt1 = v => v == null ? '–' : (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1));

  const S = { lg: store.get('lg', 'nba'), L: {}, H: {}, hLoading: {}, split: { win: 'season', venue: 'all', rest: 'any' }, Q: {}, pageSplit: { win: 'season', venue: 'all', rest: 'any' }, tables: {}, selStat: {}, line: {}, facts: {}, factOff: {} };
  const view = $('#view');


  /* ---------- motion: bars grow from the left, percentages count up (off for reduced motion) ---------- */
  const PC = p => p == null ? '–' : (p < 0.01 || p > 0.99) ? P(p) : '<span data-count="' + Math.round(p * 100) + '">' + P(p) + '</span>';
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  let queued = 0, qTimer = null;
  function play(el) {
    const delay = (queued++ % 14) * 45; clearTimeout(qTimer); qTimer = setTimeout(() => (queued = 0), 400);
    setTimeout(() => {
      if (el.classList.contains('gbar') || el.classList.contains('dbar')) { el.classList.remove('pre'); return; }
      const to = +el.dataset.count, t0 = performance.now(), dur = 650;
      el.style.opacity = 1;
      const step = t => { const k = Math.min(1, (t - t0) / dur), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(to * e) + '%'; if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    }, delay);
  }
  // anything that has entered (or already scrolled past) the screen plays, however fast you scroll
  const pending = new Set();
  let ticking = false;
  function check() {
    ticking = false;
    const lim = innerHeight * 0.94;
    pending.forEach(el => { if (!el.isConnected) { pending.delete(el); return; } if (el.getBoundingClientRect().top < lim) { pending.delete(el); play(el); } });
  }
  const schedule = () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } };
  addEventListener('scroll', schedule, { passive: true }); addEventListener('resize', schedule);
  function animateIn(root) {
    if (RM.matches) return;
    root.querySelectorAll('[data-count]:not([data-anim]), .gbar:not([data-anim]), .dbar:not([data-anim])').forEach(el => {
      el.dataset.anim = '1';
      if (el.classList.contains('gbar') || el.classList.contains('dbar')) el.classList.add('pre'); else { el.style.opacity = 0; el.textContent = '0%'; }
      pending.add(el);
    });
    schedule();
  }
  new MutationObserver(() => requestAnimationFrame(() => animateIn(view))).observe(view, { childList: true, subtree: true });

  /* ---------- loading ---------- */
  async function fetchJSON(url, onp) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + ' returned ' + res.status);
    if (!res.body || !onp) return res.json();
    const reader = res.body.getReader(); const chunks = []; let got = 0;
    for (; ;) { const { done, value } = await reader.read(); if (done) break; chunks.push(value); got += value.length; onp(got); }
    const all = new Uint8Array(got); let o = 0; chunks.forEach(c => { all.set(c, o); o += c.length; });
    return JSON.parse(new TextDecoder().decode(all));
  }
  async function loadLeague(lg, show) {
    if (S.L[lg]) return S.L[lg];
    if (!S.extra) S.extra = Promise.all([fetchJSON('data/injuries.json').catch(() => null), fetchJSON('data/calibration.json').catch(() => null), fetchJSON('data/meta.json').then(m => (S.meta = m)).catch(() => null), fetchJSON('data/matchup_model.json').catch(() => null), fetchJSON('data/learning.json').catch(() => null)]);
    if (!S['p' + lg]) S['p' + lg] = Promise.all([fetchJSON('data/' + lg + '.json', show ? n => { const el = $('#loadmsg'); if (el) el.textContent = 'Loading ' + lg.toUpperCase() + ' game logs, ' + (n / 1e6).toFixed(1) + ' MB'; } : null), S.extra])
      .then(([d, [inj, cal, , mm, learn]]) => { const L = PB.prepare(d); L.cal = cal && cal[lg]; if (mm) { L.mm = mm[lg]; L.mmMeta = mm; } if (learn) { L.learn = learn[lg] || null; S.learnMeta = learn; } if (L.cal && cal.value) L.cal.value = cal.value; if (inj && inj[lg]) { PB.setInjuries(L, inj[lg]); L.injChecked = inj[lg].checked; } return (S.L[lg] = L); });
    return S['p' + lg];
  }
  async function loadHist(lg) {
    if (S.H[lg]) return S.H[lg];
    if (!S.hLoading[lg]) S.hLoading[lg] = fetchJSON('data/' + lg + '_hist.json', n => document.querySelectorAll('.histmsg').forEach(el => el.textContent = 'Loading career game logs, ' + (n / 1e6).toFixed(1) + ' of about 8 MB'))
      .then(h => (S.H[lg] = PB.buildHist(lg, h)));
    return S.hLoading[lg];
  }
  const injAgeH = L => L.injChecked ? (Date.now() - Date.parse(L.injChecked)) / 3600e3 : null;
  function injCheckedText(L) {
    const h = injAgeH(L); if (h == null) return 'No injury report loaded';
    const when = new Date(L.injChecked).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    return 'Injury report checked ' + (h < 1 ? 'under an hour ago' : Math.round(h) + (Math.round(h) === 1 ? ' hour' : ' hours') + ' ago') + ', ' + when + (h > 18 ? '. It may be out of date' : '');
  }

  // 'Updated N minutes ago', kept current while the page is open
  function stampUpdated() {
    let el = $('#updstat'); if (!el) { el = document.createElement('span'); el.id = 'updstat'; $('.status').prepend(el); }
    if (!S.meta) { el.textContent = ''; return; }
    const m = Math.round((Date.now() - Date.parse(S.meta.updated)) / 6e4);
    el.textContent = 'Updated ' + (m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : new Date(S.meta.updated).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }));
  }
  setInterval(stampUpdated, 60000);

  /* ---------- routing ---------- */
  function go(hash) { if (location.hash === '#' + hash) route(); else location.hash = hash; }
  async function route() {
    const h = (location.hash || '').slice(1) || S.lg;
    const m = h.match(/^(nba|nfl)(?:-(games|matchups|locks|record|proof|teams|players|team|player|game|accuracy))?(?:-(.+))?$/);
    const lg = m ? m[1] : S.lg, page = m && m[2] || 'ask', id = m && m[3];
    S.lg = lg; store.set('lg', lg);
    document.querySelectorAll('[data-lg]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lg === lg));
    document.querySelectorAll('nav a[data-page]').forEach(a => { a.href = '#' + lg + (a.dataset.page === 'ask' ? '' : '-' + a.dataset.page); a.toggleAttribute('aria-current', a.dataset.page === page || (a.dataset.page === 'teams' && page === 'team') || (a.dataset.page === 'players' && page === 'player') || (a.dataset.page === 'games' && page === 'game')); });
    if (!S.L[lg]) view.innerHTML = '<p class="loading" id="loadmsg">Loading ' + lg.toUpperCase() + ' game logs</p>';
    let L;
    try { L = await loadLeague(lg, true); } catch (e) { view.innerHTML = '<section><h1 class="mast s">Not loaded</h1><p class="lede">The ' + lg.toUpperCase() + ' data file didn’t load (' + esc(e.message) + '). Reload the page to try again.</p></section>'; return; }
    $('#asof').textContent = lg === 'nba' ? 'NBA 2026–27, games through ' + fmtDate(L.asof) : 'NFL 2026, through week ' + L.week + ', ' + fmtDate(L.asof);
    $('#injstat').textContent = injCheckedText(L);
    stampUpdated();
    const other = lg === 'nba' ? 'nfl' : 'nba'; setTimeout(() => loadLeague(other).catch(() => { }), 1500);
    ({ ask: () => renderAsk(L), games: () => renderGames(L), matchups: () => renderMatchups(L), teams: () => renderTeams(L), players: () => renderPlayers(L), team: () => renderTeam(L, L.teamIndex.get(id)),
      player: () => renderPlayer(L, L.pidIndex.get(id)), game: () => renderGame(L, +id), accuracy: () => renderAccuracy(L), record: () => renderRecord(L), proof: () => renderProof(L), locks: () => renderLocks(L) })[page]();
    if (page !== 'ask') window.scrollTo(0, 0);
    if (S.lastPage !== h) { view.classList.remove('enter'); void view.offsetWidth; view.classList.add('enter'); S.lastPage = h; }
  }
  const teamHref = (L, ti) => '#' + L.lg + '-team-' + L.teams[ti].a.toLowerCase();
  const playerHref = (L, pi) => '#' + L.lg + '-player-' + L.pids[pi];
  const teamLink = (L, ti, label) => '<a href="' + teamHref(L, ti) + '">' + esc(label || L.teams[ti].n) + '</a>';
  const playerLink = (L, pi) => '<a href="' + playerHref(L, pi) + '">' + esc(L.players[pi].n) + '</a>';
  const posOf = (L, pi) => PB.posOf(L, pi);

  /* ---------- sortable tables ---------- */
  function table(id, cols, rows, opt = {}) {
    S.tables[id] = { cols, rows, opt, sk: null, sd: -1 };
    return '<div class="scroll" id="tw-' + id + '">' + tableInner(id) + '</div>';
  }
  function tableInner(id) {
    const T = S.tables[id];
    const th = T.cols.map(c => '<th scope="col" class="' + (c.n ? 'n ' : '') + (c.cls || '') + '">' + (c.ns ? esc(c.l) : '<button type="button" data-sort="' + id + '" data-k="' + c.k + '"' + (T.sk === c.k ? ' aria-sort="' + (T.sd < 0 ? 'descending' : 'ascending') + '"' : '') + '>' + esc(c.l) + '</button>') + '</th>').join('');
    const tb = T.rows.map(r => '<tr' + (r._cls ? ' class="' + r._cls + '"' : '') + '>' + T.cols.map(c => '<td class="' + (c.n ? 'n ' : '') + (c.cls || '') + '">' + (r['_' + c.k] ?? (c.f ? c.f(r[c.k], r) : esc(r[c.k] ?? '–'))) + '</td>').join('') + '</tr>').join('');
    return '<table><thead><tr>' + th + '</tr></thead><tbody>' + (tb || '<tr><td colspan="' + T.cols.length + '" class="empty">' + esc(T.opt.empty || 'No games match this filter.') + '</td></tr>') + '</tbody></table>';
  }
  function sortTable(id, k) {
    const T = S.tables[id]; if (!T) return;
    if (T.sk === k) T.sd = -T.sd; else { T.sk = k; T.sd = typeof T.rows.find(r => r[k] != null)?.[k] === 'string' ? 1 : -1; }
    const dir = T.sd;
    T.rows.sort((a, b) => { const x = a[k], y = b[k]; if (x == null && y == null) return 0; if (x == null) return 1; if (y == null) return -1; return typeof x === 'string' ? dir * x.localeCompare(y) : dir * (x - y); });
    document.getElementById('tw-' + id).innerHTML = tableInner(id);
    const b = document.querySelector('#tw-' + id + ' [data-k="' + k + '"]'); if (b) b.focus();
  }
  function splitBar(L, sp, scope) {
    const seg = (name, opts, cur) => '<div class="seg" role="group" aria-label="' + name + '">' + opts.map(([v, l]) => '<button type="button" data-split="' + scope + '" data-key="' + name + '" data-v="' + v + '" aria-pressed="' + (cur === v) + '">' + l + '</button>').join('') + '</div>';
    const wins = [['season', 'Season'], ['month', 'Last month'], ['l10', 'Last 10'], ['l5', 'Last 5']];
    if (!wins.some(w => w[0] === sp.win)) wins.push([sp.win, 'Last ' + sp.win.slice(1)]);
    return '<div class="splits">' + seg('win', wins, sp.win) + seg('venue', [['all', 'Home and away'], ['home', 'Home'], ['away', 'Away']], sp.venue) +
      seg('rest', [['any', 'Any rest']].concat(L.C.rest.map(r => [r.id, r.label])), sp.rest) + '</div>';
  }
  const toc = (rows, cls = '') => '<ul class="toc ' + cls + '">' + rows.filter(Boolean).join('') + '</ul>';
  const row = (lbl, num, det = '', href, cls = '') => '<li class="' + cls + '">' + (href ? '<a class="row" href="' + href + '">' : '<div class="row">') + '<span class="lbl">' + lbl + '</span><span class="num">' + num + '</span>' + (href ? '</a>' : '</div>') + (det ? '<div class="det">' + det + '</div>' : '') + '</li>';

  /* ---------- ASK ---------- */
  const EXAMPLES = {
    nba: ['Which teams allow the most points to point guards?', 'Fewest rebounds allowed to centers last 10 games', 'Most 3-pointers made per game on the road', 'Teams with the most bench points last 5 games', 'Who averages the most assists on back-to-backs?'],
    nfl: ['Top 5 teams that allow the least yards to slot receivers', 'Most fantasy points allowed to tight ends last 5 games', 'Which defenses blitz the most?', 'Most rushing yards allowed up the middle', 'Who has the most red-zone targets?'],
  };
  const defaultQ = lg => lg === 'nba' ? { league: 'nba', subject: 'teams', ctx: 'pos', pos: 'PG1', stat: 'pts', order: 'desc', limit: 10, mode: 'pg', v: 2 }
    : { league: 'nfl', subject: 'teams', ctx: 'pos', pos: 'SLOT', stat: 'recyds', order: 'asc', limit: 10, mode: 'pg' };
  function renderAsk(L) {
    const lg = L.lg;
    const Q = S.Q[lg] || (S.Q[lg] = store.get('q.' + lg, null) || defaultQ(lg));
    // saved questions from before starting spots existed meant 'the starter at that position'
    if (lg === 'nba' && !Q.v) { if (['PG', 'SG', 'SF', 'PF', 'C'].includes(Q.pos)) Q.pos += '1'; Q.v = 2; }
    Q.split = Q.split || S.split;
    view.innerHTML = '<section><h1 class="mast">Ask the<br>numbers</h1><form id="askf" role="search"><label for="q" class="vh">Ask a stats question</label>' +
      '<input id="q" name="q" type="search" autocomplete="off" spellcheck="false" placeholder="' + esc(EXAMPLES[lg][0]) + '" value="' + esc(S.lastText?.[lg] || '') + '"><button type="submit">Search</button></form>' +
      '<p class="tries">' + EXAMPLES[lg].slice(1).map(e => '<button type="button" class="ex" data-ex="' + esc(e) + '">' + esc(e) + '</button>').join('') + '</p>' +
      '<p class="note" id="parsenote" aria-live="polite"></p><div class="builder" id="builder"></div><div id="splitwrap"></div></section>' +
      '<section class="cols inv"><div id="result" aria-live="polite"></div><aside><h2>Worth a look</h2><p class="small">The league’s biggest outliers right now, measured against the average team.</p><ul class="facts" id="factlist"></ul><button type="button" id="morefacts" class="ghost">Show others</button></aside></section>';
    renderBuilder(L); renderResult(L); renderFacts(L);
  }
  function renderBuilder(L) {
    const Q = S.Q[L.lg], C = L.C;
    const sel = (id, opts, label) => '<label class="pick"><span class="vh">' + label + '</span><select id="' + id + '" data-b="' + id + '">' + opts + '</select></label>';
    const op = (v, l, cur) => '<option value="' + esc(v) + '"' + (String(v) === String(cur) ? ' selected' : '') + '>' + esc(l) + '</option>';
    const pool = Q.subject === 'teams' && Q.ctx !== 'pos' ? C.team.filter(s => Q.ctx === 'own' || !s.own) : C.player.filter(s => !(Q.ctx === 'pos' && s.nov));
    const groups = [...new Set(pool.map(s => s.g))];
    const statOpts = groups.map(g => '<optgroup label="' + esc(g) + '">' + pool.filter(s => s.g === g).map(s => op(s.id, Q.ctx === 'allowed' && Q.subject === 'teams' ? (s.al || s.label + ' allowed') : s.label, Q.stat)).join('') + '</optgroup>').join('');
    const posOpts = C.pos.map(p => op(p.id, Q.subject === 'teams' ? p.label : (p.id === 'ALL' ? 'all positions' : p.label), Q.pos || 'ALL')).join('');
    let h = '<span>Rank</span>' + sel('b-subject', op('teams', C.name + ' teams', Q.subject) + op('players', C.name + ' players', Q.subject), 'Teams or players');
    if (Q.subject === 'teams') {
      h += '<span>by</span>' + sel('b-ctx', op('own', 'what they do', Q.ctx) + op('allowed', 'what they allow', Q.ctx) + op('pos', 'what they allow to', Q.ctx), 'Offense or defense');
      if (Q.ctx === 'pos') h += sel('b-pos', posOpts, 'Position');
      h += '<span>in</span>' + sel('b-stat', statOpts, 'Stat');
    } else h += '<span>by</span>' + sel('b-stat', statOpts, 'Stat') + '<span>among</span>' + sel('b-pos', posOpts, 'Position') + '<span>on</span>' + sel('b-team', op('', 'any team', Q.team ?? '') + L.teams.map((t, i) => op(i, t.n, Q.team ?? '')).join(''), 'Team');
    h += '<span>with the</span>' + sel('b-order', op('desc', 'most first', Q.order) + op('asc', 'fewest first', Q.order), 'Order') +
      sel('b-mode', op('pg', 'per game', Q.mode) + op('tot', 'season totals', Q.mode) + (L.lg === 'nba' && Q.subject === 'players' ? op('p36', 'per 36 minutes', Q.mode) : ''), 'Per game or totals') +
      '<span>showing</span>' + sel('b-limit', [5, 10, 15, 0].map(n => op(n, n ? 'top ' + n : 'everyone', Q.limit)).join(''), 'How many');
    $('#builder').innerHTML = h;
    $('#splitwrap').innerHTML = splitBar(L, Q.split, 'q');
  }
  function companions(L, Q) {
    if (Q.subject === 'teams' && Q.ctx !== 'pos') { const s = L.stat.team.get(Q.stat); return L.C.team.filter(x => x.g === s.g && x.id !== s.id && !(Q.ctx === 'allowed' && x.own)).slice(0, 3).map(x => x.id); }
    let base;
    if (L.lg === 'nba') base = Q.subject === 'players' ? ['min', 'pts', 'reb', 'ast', 'tpm'] : ['pts', 'reb', 'ast', 'tpm', 'fp'];
    else {
      const p = Q.pos || '';
      base = /QB/.test(p) ? ['pyds', 'ptd', 'int', 'ryds', 'ppr'] : /RB/.test(p) ? ['car', 'ryds', 'rec', 'tds', 'ppr'] : /K/.test(p) ? ['fgm', 'fga', 'xpm', 'kpts'] : /^(DL|LB|CB|S|DB)$/.test(p) ? ['tkl', 'dsk', 'dint', 'pd'] : /P$/.test(p) ? ['punts', 'pavg', 'in20']
        : (/WR|TE|SLOT|OUT|FLEX/.test(p) || !p) ? ['tgt', 'rec', 'recyds', 'rectd', 'ppr'] : ['ppr'];
      if (!p && Q.subject === 'players') { const g = L.stat.player.get(Q.stat).g; base = L.C.player.filter(s => s.g === g).map(s => s.id).concat(['ppr']); }
    }
    return base.filter(x => x !== Q.stat).slice(0, 3);
  }
  function renderResult(L) {
    const Q = S.Q[L.lg];
    store.set('q.' + L.lg, Q);
    const res = PB.rank(L, Q);
    const label = PB.statLabel(L, Q), sp = PB.splitText(L, Q.split);
    let rows = Q.limit ? res.rows.slice(0, Q.limit) : res.rows;
    const foc = Q.focus != null && Q.subject === 'teams' ? res.rows.find(r => r.id === Q.focus) : null;
    if (foc && !rows.includes(foc)) rows = rows.concat([foc]);
    const top = rows[0], st = res.stat, mode = Q.mode;
    const posL = Q.ctx === 'pos' ? (L.pos.get(Q.pos) || {}).label : '';
    const count = st.kind === 'avg' && !st.rate;
    const most = Q.order === 'desc' ? (count ? 'the most' : 'the highest') : (count ? 'the fewest' : 'the lowest');
    const unit = mode === 'pg' && count ? ' a game' : mode === 'p36' ? ' per 36' : '';
    let head = 'No one qualifies yet';
    if (top) {
      const lab = label.charAt(0).toLowerCase() + label.slice(1);
      const v = PB.fmt(st, top.v, mode) + unit;
      if (Q.subject === 'teams' && Q.ctx === 'pos') head = top.name + ' allow ' + most + ' ' + L.stat.player.get(Q.stat).label.toLowerCase() + ' to ' + posL + ', ' + v;
      else if (Q.subject === 'teams') head = top.name + (Q.ctx === 'allowed' && !st.al ? ' allow ' + most + ' ' + st.label.toLowerCase() : ' have ' + most + ' ' + lab) + ', ' + v;
      else head = top.name + ' has ' + most + ' ' + lab + (Q.pos && Q.pos !== 'ALL' ? ' among ' + L.pos.get(Q.pos).label : '') + ', ' + v;
      if (foc) head = foc.name + ', ' + PB.fmt(st, foc.v, mode) + unit + ': ' + ord(foc.rank) + ' in the ' + L.C.name;
    }
    const comp = companions(L, Q);
    const cstat = id => Q.subject === 'teams' && Q.ctx !== 'pos' ? L.stat.team.get(id) : L.stat.player.get(id);
    const pre = Q.ctx === 'allowed' ? 'o_' : '';
    const href = r => r.kind === 'team' ? teamHref(L, r.id) : playerHref(L, r.id);
    const vmax = Math.max(...res.rows.map(r => Math.abs(r.v)), 1e-9);
    const tocRows = rows.map(r => row('<span class="rkn">' + r.rank + '</span>' + esc(r.name) + (r.kind === 'player' ? '<small class="tm"> ' + esc(r.short) + ' ' + esc(posOf(L, r.id)) + '</small>' : ''), PB.fmt(st, r.v, mode), '<span class="gbar"><i style="--w:' + (Math.abs(r.v) / vmax * 100).toFixed(1) + '%"></i></span>', href(r), foc && r === foc ? 'sel' : ''));
    const cols = [{ k: 'rank', l: '#', n: 1, cls: 'rk' }, { k: 'name', l: Q.subject === 'teams' ? 'Team' : 'Player' }, { k: 'v', l: label, n: 1 }, { k: 'd', l: 'vs average', n: 1 }, { k: 'n', l: 'Games', n: 1 }]
      .concat(comp.map(id => ({ k: 'c_' + id, l: (Q.ctx === 'allowed' && cstat(id).al) || cstat(id).label, n: 1 })));
    const trs = res.rows.map(r => {
      const o = { rank: r.rank, name: r.name, v: r.v, d: r.v - res.avg, n: r.n, _cls: foc && r === foc ? 'mark' : '' };
      o._name = '<a href="' + href(r) + '">' + esc(r.name) + '</a>' + (r.kind === 'player' ? ' <span class="tm">' + esc(r.short) + '</span>' : '');
      o._v = PB.fmt(st, r.v, mode); o._d = sign(r.v - res.avg, st.dec ?? 1);
      comp.forEach(id => { const cs = cstat(id); const v = PB.statValue(cs, r.S, r.n, mode === 'p36' && cs.kind !== 'avg' ? 'pg' : mode, pre); o['c_' + id] = v; o['_c_' + id] = PB.fmt(cs, v, mode); });
      return o;
    });
    const meta = [L.C.name + ' average ' + PB.fmt(st, res.avg, mode), sp.charAt(0).toUpperCase() + sp.slice(1), Q.subject === 'players' ? 'players with ' + res.minG + '+ games' : res.rows.length + ' teams'];
    const note = Q.ctx === 'pos' || (Q.subject === 'players' && Q.pos && Q.pos !== 'ALL') ? posNoteFor(L, Q.pos) : '';
    $('#result').innerHTML = '<h2 class="find">' + esc(head) + '</h2><p class="small">' + meta.map(esc).join('. ') + '.' + (note ? ' ' + esc(note) : '') + '</p>' +
      (top ? toc(tocRows, 'm') + '<h3>Every ' + (Q.subject === 'teams' ? 'team' : 'qualifying player') + '</h3>' + table('rank', cols, trs) : '<p>Widen the window, or set home/away back to both.</p>');
  }
  function posNoteFor(L, pos) {
    if (L.lg === 'nba' && /1$/.test(pos)) return 'One player per game: whoever filled that spot in the opposing starting five. ESPN marks starters but not their spots, so each lineup is slotted point guard to center by listed position, height and assist rate.';
    if (L.lg === 'nba' && ['PG', 'SG', 'SF', 'PF', 'C'].includes(pos)) return 'Every player at this position who played, starters and bench added together.';
    if (L.lg === 'nfl' && ['SLOT', 'OUT'].includes(pos)) return 'Slot and outside receivers come from each week’s depth chart.';
    if (L.lg === 'nfl' && /\d$/.test(pos)) return 'WR1, RB1 and so on follow each week’s depth chart order.';
    return '';
  }
  function renderFacts(L, shuffle) {
    if (!S.facts[L.lg]) S.facts[L.lg] = PB.discover(L);
    const all = S.facts[L.lg];
    if (shuffle) S.factOff[L.lg] = ((S.factOff[L.lg] || 0) + 6) % Math.max(all.length, 1);
    const off = S.factOff[L.lg] || 0, list = all.slice(off, off + 6).concat(off + 6 > all.length ? all.slice(0, off + 6 - all.length) : []);
    $('#factlist').innerHTML = list.map(f => {
      const Q = f.Q, st = f.stat, w = PB.splitText(L, Q.split);
      const lead = Q.order === 'desc' ? (st.kind === 'avg' ? 'most' : 'highest') : (st.kind === 'avg' ? 'fewest' : 'lowest');
      const what = Q.ctx === 'pos' ? st.label.toLowerCase() + ' allowed to ' + L.pos.get(Q.pos).label : Q.ctx === 'allowed' ? (st.al || st.label + ' allowed').toLowerCase() : st.label.toLowerCase();
      return '<li><button type="button" class="fact" data-fact="' + all.indexOf(f) + '"><b>' + esc(PB.fmt(st, f.top.v, 'pg')) + '</b>' + esc(f.top.name + ', ' + what + ' ' + w + '. The ' + lead + ' in the ' + L.C.name + '; average ' + PB.fmt(st, f.avg, 'pg') + '.') + '</button></li>';
    }).join('');
  }

  /* ---------- GAMES ---------- */
  const restText = (L, r) => { const c = PB.restCat(L, r); if (!c || r >= 99) return ''; if (L.lg === 'nba') return c === 'b2b' ? 'back-to-back' : (r - 1) + (r - 1 === 1 ? ' day' : ' days') + ' rest'; return c === 'short' ? 'short week (' + r + ' days)' : c === 'long' ? r + ' days rest' : ''; };
  const statusTag = (L, pi) => { const s = PB.status(L, pi); return s && s.st !== 'cleared' ? ' <span class="tag">' + esc(PB.STATUS[s.st]) + '</span>' : ''; };
  const keyStats = PB.keyStats, projStats = PB.projStats, teamPlayers = PB.teamPlayers, avg = PB.avgStat;
  const callsText = s => s.calls.map(c => c.t + '+ <b>' + PC(c.p) + '</b>').join('&emsp;');

  const fmtTime = t => new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit', timeZoneName: 'short' });
  function renderGames(L) {
    const H = S.H[L.lg], now = Date.now();
    const all = L.next.map((g, i) => [g, i]);
    const up = all.filter(([g]) => !g.t || Date.parse(g.t) > now), under = all.filter(([g]) => g.t && Date.parse(g.t) <= now);
    const days = [...new Set(up.map(([g]) => g.d))];
    const listed = ti => { const tp = new Set(teamPlayers(L, ti)); return ((L.inj && L.inj.byT.get(ti)) || []).filter(e => e.p != null && tp.has(e.p) && PB.status(L, e.p).st !== 'cleared').map(e => e.n + ' ' + PB.STATUS[PB.status(L, e.p).st].toLowerCase()); };
    const gameRow = ([g, i]) => {
      const O = PB.gameOdds(L, H, g), fav = O.win >= 0.5 ? g.h : g.a, pw = Math.max(O.win, 1 - O.win);
      const out = listed(g.a).concat(listed(g.h));
      const det = [g.t ? esc(fmtTime(g.t)) : '', 'Predicted total <b>' + O.total.toFixed(1) + '</b>',
        L.lg === 'nfl' && g.sp != null ? 'Market ' + esc(L.teams[g.sp >= 0 ? g.h : g.a].a) + ' −' + Math.abs(g.sp).toFixed(1) + ', total ' + g.tot : '',
        restText(L, g.ar) ? esc(L.teams[g.a].a + ' ' + restText(L, g.ar)) : '', restText(L, g.hr) ? esc(L.teams[g.h].a + ' ' + restText(L, g.hr)) : '',
        out.length ? esc(out.slice(0, 4).join(', ') + (out.length > 4 ? ', ' + (out.length - 4) + ' more listed' : '')) : ''].filter(Boolean).map(x => '<span>' + x + '</span>').join('');
      return row(esc(L.teams[g.a].nick + ' at ' + L.teams[g.h].nick), esc(L.teams[fav].a) + ' ' + PC(pw), det + '<span class="gbar"><i style="--w:' + (pw * 100).toFixed(1) + '%"></i><em style="left:50%"></em></span>', '#' + L.lg + '-game-' + i);
    };
    const todayLocal = new Date().toLocaleDateString('en-CA');
    const title = L.lg === 'nfl' ? 'Week ' + (up[0]?.[0].wk || under[0]?.[0].wk || '') : days[0] === todayLocal ? 'Tonight' : 'Next<br>games';
    view.innerHTML = '<section><h1 class="mast">' + title + '</h1><p class="lede">Each game’s favorite and win chance, the predicted total, and who is on the injury report. Open a game for every player’s predictions.</p>' +
      '<div id="lastnight"></div>' + (H ? '' : '<p class="small histmsg">Loading career game logs</p>') + '</section>' +
      days.map(d => '<section class="inv"><h2>' + fmtDate(d, true) + '</h2>' + toc(up.filter(([g]) => g.d === d).map(gameRow), 'm') + '</section>').join('') +
      (under.length ? '<section><h2>Under way</h2><p class="small">Predictions for these games locked at tip-off; they’ll be graded on the Record page once final.</p>' + toc(under.map(gameRow), 'm') + '</section>' : '') +
      (up.length || under.length ? '' : '<section><p class="lede">No upcoming games are on the schedule file.</p></section>') +
      '<section id="shifts"></section>';
    if (!H) { loadHist(L.lg).then(() => { if (/games$/.test(location.hash)) renderGames(L); }); }
    else renderShifts(L, H, up.filter(([g]) => g.d === days[0]).map(([g]) => g));
    lastNight(L);
  }
  // players whose prediction moved furthest from their season average, and why
  function renderShifts(L, H, games) {
    if (!games.length) return;
    const out = [];
    games.forEach(g => [g.a, g.h].forEach(ti => teamPlayers(L, ti).forEach(pi => {
      if (PB.playChance(L, pi) < 0.5) return;
      const f = L.lg === 'nba' ? 'pts' : PB.keyStats(L, pi)[1] || PB.keyStats(L, pi)[0];
      const o = PB.playerOutlook(L, H, pi, g, [f]); if (!o.pr) return;
      const s = o.pr.stats[0]; if (s.seasonAvg < (L.lg === 'nba' ? 8 : 15)) return;
      out.push({ pi, g, s, d: s.proj - s.seasonAvg, why: o.gate.matesNote ? o.gate.matesNote.replace('Teammates out or doubtful: ', 'With ') : 'Recent form' });
    })));
    out.sort((a, b) => Math.abs(b.d) / b.s.seasonAvg - Math.abs(a.d) / a.s.seasonAvg);
    const el = $('#shifts'); if (!el) return;
    el.innerHTML = '<h2>Biggest shifts<br>' + (L.lg === 'nba' ? 'tonight' : 'this week') + '</h2><p class="small">Players whose prediction sits furthest from their season average for ' + fmtDate(games[0].d, true) + ', and why.</p>' +
      toc(out.slice(0, 8).map(x => row(playerLink(L, x.pi) + '<small class="tm"> ' + esc(L.teams[L.players[x.pi].t].a) + '</small>', sign(x.d) + '<small>' + esc(L.stat.player.get(x.s.f).label.toLowerCase()) + '</small>',
        '<span>Predicted ' + fmt1(x.s.proj) + ', season ' + fmt1(x.s.seasonAvg) + '</span><span>' + esc(x.why.split(';')[0]) + '</span>')), 'm');
  }
  async function lastNight(L) {
    const led = await loadLedger(); const el = $('#lastnight'); if (!el) return;
    const g = gradeLedger(L, led); if (!g.length) return;
    const d = g[0].g.d, day = g.filter(r => r.g.d === d), T = tally(day);
    const w = T.winners, c80 = T.calls.filter(c => c.p >= 0.65), c50 = T.calls.filter(c => c.p >= 0.35 && c.p < 0.65);
    el.innerHTML = '<h3>Last results, ' + fmtDate(d, true) + '</h3>' + toc([
      row('Winners picked', w.filter(x => x.hit).length + ' of ' + w.length, '', '#' + L.lg + '-record'),
      row('80% calls hit', PC(mean(c80.map(x => x.hit))), '<span>' + c80.length + ' calls</span>'),
      row('50% calls hit', PC(mean(c50.map(x => x.hit))), '<span>' + c50.length + ' calls</span>')], 'm') + '<p class="small"><a href="#' + L.lg + '-record">Full record, game by game</a></p>';
  }
  async function renderGame(L, gi) {
    const g = L.next[gi];
    if (!g) { view.innerHTML = '<section><h1 class="mast s">Not found</h1><p class="lede">That game isn’t on the schedule any more. <a href="#' + L.lg + '-games">See upcoming games</a>.</p></section>'; return; }
    view.innerHTML = '<section><p class="loading histmsg">Loading career game logs</p></section>';
    const H = await loadHist(L.lg);
    if (!location.hash.endsWith('game-' + gi)) return;
    const O = PB.gameOdds(L, H, g), c = L.cal || {};
    const fav = O.win >= 0.5 ? g.h : g.a, dog = fav === g.h ? g.a : g.h, pf = Math.max(O.win, 1 - O.win);
    const wr = O.winRel, tr = O.totRel;
    const winNote = O.winSrc === 'market' ? 'From the market spread (' + esc(L.teams[g.sp >= 0 ? g.h : g.a].a) + ' −' + Math.abs(g.sp).toFixed(1) + '). Over ' + c.market.fitGames.toLocaleString() + ' games since 2005 this conversion was within ' + (c.market.fitGrade.ece * 100).toFixed(1) + ' points; this season within ' + (wr.ece * 100).toFixed(1) + '. Our own team model says ' + P(O.win >= 0.5 ? O.model : 1 - O.model) + '.'
      : 'Team model: each offense’s scoring rate against the other defense, home court and rest, plus who may sit. In testing its win chances were within ' + (wr ? (wr.ece * 100).toFixed(1) : '–') + ' points on average over ' + (wr ? wr.n : '–') + ' games: a fair guide, not a precise one.';
    const players = ti => teamPlayers(L, ti).map(pi => {
      const o = PB.playerOutlook(L, H, pi, g, keyStats(L, pi));
      if (!o.pr) return '';
      const trs = o.pr.stats.map(s => ({ stat: L.stat.player.get(s.f).label, _proj: '<b>' + fmt1(s.proj) + '</b>', _calls: callsText(s), rel: s.rel.grade }));
      return '<div class="pl"><h3>' + playerLink(L, pi) + statusTag(L, pi) + '<span class="small">plays ' + P(o.play) + '</span></h3>' + (o.gate.matesNote ? '<p class="small">' + esc(o.gate.matesNote) + '</p>' : '') +
        table('p' + pi, [{ k: 'stat', l: 'Stat', ns: 1 }, { k: 'proj', l: 'Prediction', n: 1, ns: 1 }, { k: 'calls', l: 'Chance of at least, if he plays', ns: 1, cls: 'c' }, { k: 'rel', l: 'Reliability', ns: 1 }], trs) + '</div>';
    }).join('');
    const injTable = ti => {
      const list = ((L.inj && L.inj.byT.get(ti)) || []).map(e => Object.assign({}, e, e.p != null ? PB.status(L, e.p) : {})).filter(e => e.st !== 'cleared');
      if (!list.length) return '<p class="small">No one listed.</p>';
      return table('inj' + ti, [{ k: 'n', l: 'Player' }, { k: 'st', l: 'Status' }, { k: 'pl', l: 'Plays', n: 1 }, { k: 'note', l: 'Latest note', ns: 1 }],
        list.sort((a, b) => (PB.PLAY[a.st] ?? 1) - (PB.PLAY[b.st] ?? 1)).map(e => ({ n: e.n, _n: e.p != null ? playerLink(L, e.p) : esc(e.n), st: PB.STATUS[e.st], pl: PB.PLAY[e.st], _pl: P(PB.PLAY[e.st]), _note: esc((e.inj ? e.inj + '. ' : '') + e.note) })));
    };
    view.innerHTML = '<section><p class="crumb"><a href="#' + L.lg + '-games">All games</a></p><h1 class="mast s">' + esc(L.teams[g.a].nick) + '<br>at ' + esc(L.teams[g.h].nick) + '</h1>' +
      '<p class="lede">' + fmtDate(g.d, true) + (g.time && g.time !== 'undefined' ? ', ' + esc(g.time) + ' ET' : '') + (restText(L, g.ar) || restText(L, g.hr) ? '. ' + esc([restText(L, g.ar) ? L.teams[g.a].nick + ' on ' + restText(L, g.ar) : '', restText(L, g.hr) ? L.teams[g.h].nick + ' on ' + restText(L, g.hr) : ''].filter(Boolean).join('; ')) : '') + '.</p>' +
      toc([row(esc(L.teams[fav].nick) + ' win', PC(pf), '<span>' + winNote + '</span><span class="gbar"><i style="--w:' + (pf * 100).toFixed(1) + '%"></i><em style="left:50%"></em></span>'), row(esc(L.teams[dog].nick) + ' win', PC(1 - pf)),
        row('Predicted margin', esc(L.teams[O.margin >= 0 ? g.h : g.a].a) + ' by ' + Math.abs(O.margin).toFixed(1)),
        row('Predicted total', O.total.toFixed(1), '<span>' + (tr ? 'Over/under chances from this total were within ' + (tr.ece * 100).toFixed(1) + ' points in testing (' + tr.n + ' lines).' : '') + (L.lg === 'nfl' && g.tot != null ? ' Market total ' + g.tot + '.' : '') + '</span>')]) +
      '<form class="line" id="totform" data-gi="' + gi + '"><label for="totline">Total line</label><input id="totline" type="number" step="0.5" inputmode="decimal" value="' + (L.lg === 'nfl' && g.tot != null ? g.tot : Math.round(O.total) + 0.5) + '"><output></output></form>' +
      (O.notes.length ? '<p class="small">Priced in: ' + esc(O.notes.join('; ')) + '.</p>' : '') + '</section>' +
      '<section class="inv"><h2>Players</h2><p class="small">Everyone with a role gets a prediction, including players on the injury report. “Plays” is the chance he plays; the percentages are his chance of reaching each number if he does. Reliability is how close that stat’s percentages came to reality in testing: High, Good, Fair or Rough.</p>' +
      '<div class="two"><div><h3>' + teamLink(L, g.a) + '</h3>' + players(g.a) + '</div><div><h3>' + teamLink(L, g.h) + '</h3>' + players(g.h) + '</div></div></section>' +
      '<section><h2>Injury report</h2><p class="small">' + esc(injCheckedText(L)) + '. Chance of playing by status is measured from ten seasons of NFL reports' + (L.lg === 'nba' ? '; the NBA has no report history in this data, so it uses the same rates' : '') + '.</p><div class="two"><div><h3>' + teamLink(L, g.a) + '</h3>' + injTable(g.a) + '</div><div><h3>' + teamLink(L, g.h) + '</h3>' + injTable(g.h) + '</div></div></section>';
    totUpdate(L, $('#totline'));
  }
  function totUpdate(L, el) {
    if (!el) return;
    const g = L.next[+el.closest('form').dataset.gi], v = parseFloat(el.value); if (!isFinite(v)) return;
    const po = PB.gameOdds(L, S.H[S.lg], g).pOverTotal(v);
    el.closest('form').querySelector('output').innerHTML = '<b>' + P(po) + '</b> over&emsp;<b>' + P(1 - po) + '</b> under';
  }

  /* ---------- TEAMS ---------- */
  function record(L, rows) { const w = rows.reduce((a, r) => a + (r.w === 1 ? 1 : 0), 0), t = rows.filter(r => r.w === 0.5).length; return w + '–' + (rows.length - w - t) + (t ? '–' + t : ''); }
  function renderTeams(L) {
    const rows = L.teams.map((t, i) => {
      const R = L.teamRows[i], n = R.length || 1;
      const o = { i, name: t.n, _name: teamLink(L, i), w: R.reduce((a, r) => a + r.w, 0) / n * 100, rec: record(L, R), home: record(L, R.filter(r => r.h)), away: record(L, R.filter(r => !r.h)), l10: record(L, R.slice(-10)),
        pts: R.reduce((a, r) => a + r.pts, 0) / n, opp: R.reduce((a, r) => a + r.o_pts, 0) / n };
      o.mar = o.pts - o.opp;
      if (L.lg === 'nfl') { const aw = R.reduce((a, r) => a + r.atsw, 0), al = R.reduce((a, r) => a + r.atsl, 0), ov = R.reduce((a, r) => a + r.ovr, 0), un = R.reduce((a, r) => a + r.und, 0); o.ats = aw + '–' + al; o.ou = ov + '–' + un; }
      return o;
    }).sort((a, b) => b.w - a.w || b.mar - a.mar);
    const cols = [{ k: 'name', l: 'Team' }, { k: 'rec', l: 'Record', ns: 1 }, { k: 'w', l: 'Win %', n: 1, f: v => v.toFixed(0) + '%' }, { k: 'home', l: 'Home', ns: 1 }, { k: 'away', l: 'Away', ns: 1 }, { k: 'l10', l: 'Last 10', ns: 1 },
      { k: 'pts', l: 'Points', n: 1, f: v => v.toFixed(1) }, { k: 'opp', l: 'Allowed', n: 1, f: v => v.toFixed(1) }, { k: 'mar', l: 'Margin', n: 1, f: v => sign(v) }]
      .concat(L.lg === 'nfl' ? [{ k: 'ats', l: 'vs spread', ns: 1 }, { k: 'ou', l: 'Over–under', ns: 1 }] : []);
    view.innerHTML = '<section><h1 class="mast">Teams</h1>' + toc(rows.slice(0, 6).map(r => row(esc(r.name), r.rec, '', teamHref(L, r.i))), 'm') + '</section><section class="inv"><h2>All ' + L.teams.length + '</h2>' + table('teams', cols, rows) + '</section>';
  }
  function teamAll(L, sp) {
    const fields = L.teamFields.flatMap(f => [f, 'o_' + f]);
    return L.teams.map((t, ti) => { const rows = PB.applySplit(L, L.teamRows[ti], sp); return { S: PB.sumRows(rows, fields), n: rows.length }; });
  }
  const rankAmong = (vals, ti, desc = true) => { const v = vals[ti]; if (v == null) return null; return 1 + vals.filter(x => x != null && (desc ? x > v + 1e-9 : x < v - 1e-9)).length; };
  function renderTeam(L, ti) {
    if (ti == null) { view.innerHTML = '<section><h1 class="mast s">Not found</h1><p class="lede">That team isn’t in the ' + L.C.name + ' data. <a href="#' + L.lg + '-teams">See all teams</a>.</p></section>'; return; }
    const t = L.teams[ti], R = L.teamRows[ti], sp = S.pageSplit;
    const next = L.next.map((g, i) => [g, i]).find(([g]) => g.h === ti || g.a === ti);
    const T = teamAll(L, sp), cur = T[ti];
    const fields = L.teamFields.flatMap(f => [f, 'o_' + f]);
    const splits = [['Season', { win: 'season' }], ['Last month', { win: 'month' }], ['Last 10', { win: 'l10' }], ['Last 5', { win: 'l5' }], ['Home', { venue: 'home' }], ['Away', { venue: 'away' }]].concat(L.C.rest.map(r => [r.label, { rest: r.id }]));
    const keys = L.lg === 'nba' ? [['pts', ''], ['pts', 'o_'], ['margin', ''], ['ortg', ''], ['ortg', 'o_'], ['poss', ''], ['tpp', ''], ['tpp', 'o_'], ['reb', ''], ['ast', ''], ['tov', '']]
      : [['pts', ''], ['pts', 'o_'], ['margin', ''], ['yds', ''], ['yds', 'o_'], ['pyds', 'o_'], ['ryds', 'o_'], ['to', ''], ['to', 'o_'], ['d3p', ''], ['ats', '']];
    const spRows = splits.map(([lab, o]) => {
      const rows = PB.applySplit(L, R, Object.assign({ win: 'season', venue: 'all', rest: 'any' }, o)), Sx = PB.sumRows(rows, fields);
      const r = { split: lab, rec: record(L, rows) };
      keys.forEach(([id, pre]) => { const st = L.stat.team.get(id); const v = PB.statValue(st, Sx, rows.length, 'pg', pre); r[pre + id] = v; r['_' + pre + id] = PB.fmt(st, v); });
      return r;
    });
    const spCols = [{ k: 'split', l: 'Split', ns: 1 }, { k: 'rec', l: 'Record', ns: 1 }].concat(keys.map(([id, pre]) => { const st = L.stat.team.get(id); return { k: pre + id, l: pre ? (st.al || st.label + ' allowed') : st.label, n: 1 }; }));
    const posIds = L.lg === 'nba' ? ['PG1', 'SG1', 'SF1', 'PF1', 'C1', 'BN'] : ['QB', 'RB', 'RB1', 'WR', 'WR1', 'WR2', 'WR3', 'SLOT', 'OUT', 'TE', 'K', 'DL', 'LB', 'CB', 'S'];
    const gridStats = id => L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'pra', 'fgp', 'fp'] : ({ QB: ['pyds', 'ptd', 'int', 'ryds', 'ppr'], RB: ['car', 'ryds', 'rec', 'recyds', 'tds', 'ppr'], RB1: ['car', 'ryds', 'rec', 'recyds', 'tds', 'ppr'], K: ['fgm', 'fga', 'xpm', 'kpts'], DL: ['tkl', 'dsk', 'qbh'], LB: ['tkl', 'dsk', 'qbh'], CB: ['tkl', 'dint', 'pd'], S: ['tkl', 'dint', 'pd'] })[id] || ['tgt', 'rec', 'recyds', 'rectd', 'ppr'];
    const grid = posIds.map(pid => { const pl = L.pos.get(pid).label; return '<h3>' + esc(pl.charAt(0).toUpperCase() + pl.slice(1)) + '</h3><div class="grid">' + gridStats(pid).map(sid => {
      const res = PB.rank(L, { subject: 'teams', ctx: 'pos', pos: pid, stat: sid, split: sp, order: 'desc', mode: 'pg' });
      const me = res.rows.find(r => r.id === ti); if (!me) return '';
      return '<div class="cell' + (me.rank <= 5 ? ' on' : '') + '"><span>' + esc(res.stat.label) + '</span><b>' + PB.fmt(res.stat, me.v) + '</b><span>' + ord(me.rank) + ' most</span></div>';
    }).join('') + '</div>'; }).join('');
    const every = pre => L.C.team.filter(s => !(pre && s.own)).map(st => {
      const vals = T.map(x => PB.statValue(st, x.S, x.n, 'pg', pre)), good = (st.good || 1) * (pre ? -1 : 1);
      const lv = vals.filter(v => v != null), la = lv.reduce((a, v) => a + v, 0) / (lv.length || 1);
      return { stat: pre ? (st.al || st.label + ' allowed') : st.label, v: vals[ti], _v: PB.fmt(st, vals[ti]), lg: la, _lg: PB.fmt(st, la), rk: rankAmong(vals, ti, good > 0), _rk: ord(rankAmong(vals, ti, good > 0)) };
    });
    const evCols = [{ k: 'stat', l: 'Stat' }, { k: 'v', l: 'Value', n: 1 }, { k: 'lg', l: 'League', n: 1 }, { k: 'rk', l: 'Rank', n: 1 }];
    const swRows = PB.swings(L, ti).slice(0, 8).map(x => ({ stat: x.label + ' over ' + PB.fmt(x.s, x.med), hi: x.hi[0] / x.hi[1], _hi: x.hi[0] + '–' + (x.hi[1] - x.hi[0]), lo: x.lo[0] / x.lo[1], _lo: x.lo[0] + '–' + (x.lo[1] - x.lo[0]) }));
    const logCols = [{ k: 'dn', l: 'Date' }, { k: 'opp', l: 'Opponent' }, { k: 'res', l: 'Result', ns: 1 }].concat((L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'tov'] : ['pts', 'yds', 'pyds', 'ryds', 'to']).map(f => ({ k: f, l: L.stat.team.get(f).label, n: 1 })));
    const logRows = R.slice().reverse().map(r => ({ dn: r.dn, _dn: fmtDate(L.games[r.g].d), opp: L.teams[r.o].n, _opp: (r.h ? 'vs ' : 'at ') + teamLink(L, r.o, L.teams[r.o].a), _res: (r.w === 1 ? 'W ' : r.w === 0.5 ? 'T ' : 'L ') + r.pts + '–' + r.o_pts, pts: r.pts, yds: r.yds, pyds: r.pyds, ryds: r.ryds, to: r.to, reb: r.reb, ast: r.ast, tpm: r.tpm, tov: r.tov }));
    const rk = L.lg === 'nba' ? ['min', 'pts', 'reb', 'ast', 'tpm'] : ['pyds', 'ryds', 'rec', 'recyds', 'tds', 'tkl', 'ppr'];
    const roster = L.players.map((p, i) => i).filter(i => L.players[i].t === ti && L.playerRows[i].length).map(i => {
      const rows = L.playerRows[i].filter(r => r.t === ti), n = rows.length || 1; const o = { name: L.players[i].n, _name: playerLink(L, i) + statusTag(L, i), pos: posOf(L, i), g: rows.length };
      rk.forEach(f => { o[f] = rows.reduce((a, r) => a + (r[f] || 0), 0) / n; o['_' + f] = o[f].toFixed(1); }); return o;
    }).filter(o => L.lg === 'nba' || rk.some(f => o[f] >= 0.5)).sort((a, b) => (L.lg === 'nba' ? b.min - a.min : b.ppr - a.ppr || b.tkl - a.tkl));
    const inj = ((L.inj && L.inj.byT.get(ti)) || []).map(e => Object.assign({}, e, e.p != null ? PB.status(L, e.p) : {})).filter(e => e.st !== 'cleared');
    const nx = next && next[0];
    const city = t.loc || t.n.replace(' ' + t.nick, '');
    view.innerHTML = '<section><p class="crumb"><a href="#' + L.lg + '-teams">All teams</a></p><h1 class="mast s">' + esc(city) + '<br>' + esc(t.nick) + '</h1>' +
      toc([row('Record', record(L, R)), row('Point margin', sign((cur.S.pts - cur.S.o_pts) / Math.max(cur.n, 1)), '<span>' + esc(PB.splitText(L, sp)) + '</span>'),
        nx ? row('Next, ' + (nx.h === ti ? 'vs ' : 'at ') + esc(L.teams[nx.h === ti ? nx.a : nx.h].nick), fmtDate(nx.d), '', '#' + L.lg + '-game-' + next[1]) : ''], 'm') +
      '<div id="splitwrap">' + splitBar(L, sp, 'page') + '</div></section>' +
      '<section><h2>Injury report</h2><p class="small">' + esc(injCheckedText(L)) + '.</p>' + (inj.length ? toc(inj.sort((a, b) => (PB.PLAY[a.st] ?? 1) - (PB.PLAY[b.st] ?? 1)).map(e => row(e.p != null ? playerLink(L, e.p) : esc(e.n), esc(PB.STATUS[e.st]), '<span>Plays ' + P(PB.PLAY[e.st]) + '</span><span>' + esc((e.inj ? e.inj + '. ' : '') + e.note) + '</span>')), 'm') : '<p class="lede">No one listed.</p>') + '</section>' +
      '<section class="inv"><h2>What they allow<br>to each position</h2><p class="small">Per game, ' + esc(PB.splitText(L, sp)) + '. Ranked 1st means they allow the most. Filled boxes are top-five soft spots.</p>' + grid + '</section>' +
      '<section><h2>Splits</h2>' + table('tsp', spCols, spRows) + '</section>' +
      '<section><h2>What decides<br>their games</h2><p class="small">Their record when a stat lands above its median game, against when it doesn’t.</p>' + (swRows.length ? table('sw', [{ k: 'stat', l: 'When', ns: 1 }, { k: 'hi', l: 'Record', n: 1 }, { k: 'lo', l: 'Otherwise', n: 1 }], swRows) : '<p>Needs six games.</p>') + '</section>' +
      '<section class="inv"><h2>Every stat</h2><div class="two"><div><h3>Offense and team</h3>' + table('ev1', evCols, every('')) + '</div><div><h3>Allowed</h3>' + table('ev2', evCols, every('o_')) + '</div></div></section>' +
      '<section><h2>Players</h2>' + table('roster', [{ k: 'name', l: 'Player' }, { k: 'pos', l: 'Pos' }, { k: 'g', l: 'Games', n: 1 }].concat(rk.map(f => ({ k: f, l: L.stat.player.get(f).label, n: 1 }))), roster) + '</section>' +
      '<section class="inv"><h2>Game log</h2>' + table('tlog', logCols, logRows) + '</section>';
  }

  /* ---------- PLAYERS ---------- */
  function renderPlayers(L) {
    const f = S.pf || (S.pf = { q: '', pos: 'ALL', team: '' });
    view.innerHTML = '<section><h1 class="mast">Players</h1><form class="filters" id="pform"><label>Name<input id="pq" type="search" value="' + esc(f.q) + '" placeholder="Search by name" autocomplete="off"></label>' +
      '<label>Position<select id="ppos">' + L.C.pos.map(p => '<option value="' + p.id + '"' + (f.pos === p.id ? ' selected' : '') + '>' + esc(p.id === 'ALL' ? 'All positions' : p.label) + '</option>').join('') + '</select></label>' +
      '<label>Team<select id="pteam"><option value="">All teams</option>' + L.teams.map((t, i) => '<option value="' + i + '"' + (String(f.team) === String(i) ? ' selected' : '') + '>' + esc(t.n) + '</option>').join('') + '</select></label></form></section><section class="inv"><div id="plist"></div></section>';
    listPlayers(L);
  }
  function listPlayers(L) {
    const f = S.pf, q = f.q.toLowerCase().trim(), pos = f.pos !== 'ALL' ? L.pos.get(f.pos) : null;
    const keys = L.lg === 'nba' ? ['min', 'pts', 'reb', 'ast', 'tpm', 'pra'] : ['pyds', 'ryds', 'rec', 'recyds', 'tds', 'tkl', 'ppr'];
    let rows = L.players.map((p, i) => i).filter(i => L.playerRows[i].length && (!q || L.players[i].n.toLowerCase().includes(q)) && (f.team === '' || L.players[i].t === +f.team) && (!pos || L.playerRows[i].some(r => pos.m(r, L.players))))
      .map(i => { const rows = L.playerRows[i], n = rows.length, o = { name: L.players[i].n, _name: playerLink(L, i) + statusTag(L, i), team: L.teams[L.players[i].t].a, pos: posOf(L, i), g: n }; keys.forEach(k => { o[k] = rows.reduce((a, r) => a + (r[k] || 0), 0) / n; o['_' + k] = o[k].toFixed(1); }); o.sv = L.lg === 'nba' ? o.min : o.ppr + o.tkl; return o; })
      .sort((a, b) => b.sv - a.sv);
    const total = rows.length; rows = rows.slice(0, 150);
    $('#plist').innerHTML = '<p class="small">' + total + ' players' + (total > 150 ? ', showing the 150 with the biggest roles' : '') + '. Per-game averages this season.</p>' +
      table('plist', [{ k: 'name', l: 'Player' }, { k: 'team', l: 'Team' }, { k: 'pos', l: 'Pos' }, { k: 'g', l: 'Games', n: 1 }].concat(keys.map(k => ({ k, l: L.stat.player.get(k).label, n: 1 }))), rows, { empty: 'No players match. Clear the name or pick another team.' });
  }

  // usage, true shooting and assist % from his box scores (NBA)
  function advLine(L, rows) {
    if (L.lg !== 'nba' || !rows.length) return '';
    const S = PB.sumRows(rows, L.playerFields), val = id => { const st = L.stat.player.get(id); return st ? PB.statValue(st, S, rows.length, 'pg') : null; };
    const parts = [['usg', 'Usage rate'], ['ts', 'True shooting'], ['astp', 'Assist %'], ['trbp', 'Rebound %']].map(([id, l]) => { const v = val(id); return v == null ? null : '<span><b>' + v.toFixed(1) + '%</b> ' + l.toLowerCase() + '</span>'; }).filter(Boolean);
    return parts.length ? '<p class="small adv">' + parts.join('') + '</p>' : '';
  }
  async function renderPlayer(L, pi) {
    if (pi == null) { view.innerHTML = '<section><h1 class="mast s">Not found</h1><p class="lede">That player isn’t in the ' + L.C.name + ' data. <a href="#' + L.lg + '-players">Search players</a>.</p></section>'; return; }
    const p = L.players[pi], rows = L.playerRows[pi];
    const ids = projStats(L, pi);
    const next = L.next.map((g, i) => [g, i]).find(([g]) => g.h === p.t || g.a === p.t);
    const ht = p.ht ? Math.floor(p.ht / 12) + '′' + (p.ht % 12) + '″' : '';
    const nm = p.n.split(' '), first = nm.length > 1 ? nm.slice(0, -1).join(' ') : '', last = nm[nm.length - 1];
    const splits = [['Season', { win: 'season' }], ['Last month', { win: 'month' }], ['Last 10', { win: 'l10' }], ['Last 5', { win: 'l5' }], ['Home', { venue: 'home' }], ['Away', { venue: 'away' }]].concat(L.C.rest.map(r => [r.label, { rest: r.id }]));
    const spIds = ids.filter(f => L.stat.player.has(f)).slice(0, L.lg === 'nba' ? 12 : 10);
    const spRows = splits.map(([lab, o]) => { const rr = PB.applySplit(L, rows, Object.assign({ win: 'season', venue: 'all', rest: 'any' }, o)); const n = rr.length; const r = { split: lab, g: n }; spIds.forEach(f => { r[f] = n ? rr.reduce((a, x) => a + (x[f] || 0), 0) / n : null; r['_' + f] = r[f] == null ? '–' : r[f].toFixed(1); }); return r; });
    const logIds = spIds.slice(0, L.lg === 'nba' ? 10 : 8);
    const logRows = rows.slice().reverse().map(r => { const g = L.games[r.g]; const o = { dn: r.dn, _dn: fmtDate(g.d), opp: L.teams[r.o].a, _opp: (r.h ? 'vs ' : 'at ') + teamLink(L, r.o, L.teams[r.o].a) }; logIds.forEach(f => { o[f] = r[f] || 0; o['_' + f] = String(Math.round((r[f] || 0) * 10) / 10); }); return o; });
    view.innerHTML = '<section><p class="crumb">Player profile · ' + teamLink(L, p.t) + '</p><h1 class="mast s">' + (first ? esc(first) + '<br>' : '') + esc(last) + '</h1>' +
      '<p class="lede">' + esc([posOf(L, pi), p.j ? '#' + p.j : '', ht, p.wt ? p.wt + ' lb' : '', p.exp ? p.exp + (p.exp === 1 ? ' year' : ' years') + ' in the league' : ''].filter(Boolean).join(', ')) + '. ' + rows.length + ' games this season.</p>' + advLine(L, rows) + '</section>' +
      '<section id="projsec" class="inv">' + (next ? '<p class="loading histmsg">Loading career game logs</p>' : '<h2>Next game</h2><p class="lede">No upcoming game on the schedule file.</p>') + '</section>' +
      '<section id="musec"></section><section id="ahead" class="inv"></section>' +
      '<section><h2>Splits</h2>' + table('psp', [{ k: 'split', l: 'Split', ns: 1 }, { k: 'g', l: 'Games', n: 1 }].concat(spIds.map(f => ({ k: f, l: L.stat.player.get(f).label, n: 1 }))), spRows) + '</section>' +
      '<section id="impact"></section>' +
      '<section class="inv"><h2>Game log</h2>' + table('plog', [{ k: 'dn', l: 'Date' }, { k: 'opp', l: 'Opponent' }].concat(logIds.map(f => ({ k: f, l: L.stat.player.get(f).label, n: 1 }))), logRows) + '</section>';
    renderImpact(L, pi);
    renderPlayerMatchup(L, pi, next ? next[0] : null);
    if (!next) return;
    const H = await loadHist(L.lg);
    if (!location.hash.endsWith('player-' + L.pids[pi])) return;
    renderProjection(L, H, pi, next[0], next[1]);
  }
  function renderImpact(L, pi) {
    const rows = L.playerRows[pi].filter(r => r.t === L.players[pi].t);
    const tr = new Map(L.teamRows[L.players[pi].t].map(r => [r.g, r]));
    const ids = L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'stl', 'tov', 'min'] : projStats(L, pi).slice(0, 6);
    if (rows.length < 6) { $('#impact').innerHTML = ''; return; }
    const out = ids.map(f => {
      const a = rows.reduce((s, r) => s + (r[f] || 0), 0) / rows.length;
      const hi = rows.filter(r => (r[f] || 0) > a), lo = rows.filter(r => (r[f] || 0) <= a);
      const w = arr => arr.reduce((s, r) => s + (tr.get(r.g)?.w === 1 ? 1 : 0), 0);
      return { stat: L.stat.player.get(f).label + ' over ' + a.toFixed(1), hi: hi.length ? w(hi) / hi.length : null, _hi: w(hi) + '–' + (hi.length - w(hi)), lo: lo.length ? w(lo) / lo.length : null, _lo: w(lo) + '–' + (lo.length - w(lo)) };
    });
    $('#impact').innerHTML = '<h2>His numbers<br>and the result</h2><p class="small">His team’s record when he beats his season average in each stat, against when he doesn’t.</p>' + table('imp', [{ k: 'stat', l: 'When he has', ns: 1 }, { k: 'hi', l: 'Team record', n: 1 }, { k: 'lo', l: 'Otherwise', n: 1 }], out);
  }

  function renderProjection(L, H, pi, g, gi) {
    const p = L.players[pi], ids = projStats(L, pi);
    const o = PB.playerOutlook(L, H, pi, g, ids);
    const home = p.t === g.h, opp = L.teams[home ? g.a : g.h];
    if (!o.pr) { $('#projsec').innerHTML = '<h2>Next game</h2><p class="lede">Not enough games this season to predict.</p>'; return; }
    const sel = S.selStat[pi] && ids.includes(S.selStat[pi]) ? S.selStat[pi] : ids[0];
    const st = o.gate.st;
    const playDet = st && st.st !== 'cleared' ? '<span>' + esc(PB.STATUS[st.st] + (st.inj ? ', ' + st.inj.toLowerCase() : '') + '. ' + st.note) + '</span><span>Rate measured on ten seasons of NFL injury reports' + (L.lg === 'nba' ? ', used as the NBA estimate' : '') + '</span>' : '<span>Not on the injury report</span>';
    const muTag = f => { const m = PB.matchupStats(L).includes(f) ? PB.matchupFor(L, pi, g, f) : null; return m && m.flag ? '<span class="mtag ' + (m.flag === 'fav' ? 't-g2' : 't-r2') + '">' + (m.flag === 'fav' ? 'Favorable' : 'Unfavorable') + '</span>' : ''; };
    const statRows = o.pr.stats.map(s => '<li' + (s.f === sel ? ' class="sel"' : '') + '><button type="button" class="row" data-pstat="' + s.f + '" aria-pressed="' + (s.f === sel) + '"><span class="lbl">' + esc(L.stat.player.get(s.f).label) + (muTag(s.f) ? ' ' + muTag(s.f) : '') + '</span><span class="num">' + fmt1(s.proj) + '</span></button><div class="det"><span>' + callsText(s) + '</span><span>Reliability <b>' + s.rel.grade + '</b></span></div></li>');
    $('#projsec').innerHTML = '<h2>' + (home ? 'vs ' : 'at ') + esc(opp.n) + ',<br>' + fmtDate(g.d, true) + '</h2>' +
      toc([row('Chance he plays', PC(o.play), playDet)], 'm') + (o.gate.matesNote ? '<p class="small">' + esc(o.gate.matesNote) + '.</p>' : '') +
      '<p class="small"><a href="#' + L.lg + '-game-' + gi + '">Full game page</a></p>' +
      '<div class="cols"><div><ul class="toc m">' + statRows.join('') + '</ul><p class="small">Under each prediction: his chance of reaching that number if he plays. Select a stat for its working and to price your own line.</p></div><div class="why" id="why"></div></div>';
    renderWhy(L, H, pi, o, sel);
  }
  function renderWhy(L, H, pi, o, f) {
    const s = o.pr.stats.find(x => x.f === f); if (!s) return;
    const stl = L.stat.player.get(f), opp = L.teams[o.pr.opp], cfg = (L.cal && L.cal.cfg) || PB.MODEL[L.lg], c = L.cal && L.cal.stats[f];
    const line = S.line[pi + f] ?? (Math.floor(s.proj) + 0.5);
    const lab = { mates: 'Teammates out', cal: 'Bias correction', blend: 'Model blend', matchup: 'Matchup' };
    const expl = { mates: 'Measured from his games without them this season, pulled toward no change because those samples are small.', cal: 'In testing this stat ran slightly ' + (c && c.b < 1 ? 'high' : 'low') + ', so it is scaled by ' + (c ? c.b : 1) + '.',
      blend: s.ens ? 'This stat uses a blend of estimates that beat the single model in testing: ' + PB.ESTIMATORS.map((k, i) => [k, s.ens.w[i]]).filter(x => x[1] >= 0.05).map(([k, w]) => EST_NAME[k].toLowerCase() + ' ' + fmt1(s.ens.E[k]) + ' (' + Math.round(w * 100) + '%)').join(', ') + '.' : '',
      matchup: 'The defense he faces and his form (see Matchup).' };
    const grp = L.pos.get(L.players[pi].grp) || { label: 'his position' };
    const rows = L.playerRows[pi], vsOpp = PB.career(L, H, pi).filter(r => r.o === o.pr.opp);
    const hit = arr => arr.length ? arr.filter(r => (r[f] || 0) > line).length + ' of ' + arr.length : '–';
    $('#why').innerHTML = '<h2>' + esc(stl.label) + '<br>' + fmt1(s.proj) + '</h2>' +
      '<ol class="steps"><li><span>Recent form</span><span class="v">' + fmt1(s.base) + '</span><span class="x">Season average weighted toward recent games' + (cfg.half ? ' (half-life ' + cfg.half + ')' : '') + ', blended with last season' + (s.prior != null ? ' (' + fmt1(s.prior) + ')' : '') + '. Season ' + fmt1(s.seasonAvg) + ', last 5 ' + fmt1(s.last5) + '.</span></li>' +
      s.steps.map(x => '<li><span>' + esc(lab[x.k] || x.k) + '</span><span class="v">' + sign(x.d, 2) + '</span><span class="x">' + esc(expl[x.k] || '') + '</span></li>').join('') +
      '<li class="tot"><span>Prediction</span><span class="v">' + fmt1(s.proj) + '</span></li></ol>' +
      '<form class="line" id="lineform" data-pi="' + pi + '" data-f="' + f + '"><label for="lineval">Line</label><input id="lineval" type="number" step="0.5" inputmode="decimal" value="' + line + '"><output>' + lineOut(s, line, o.play) + '</output></form>' +
      '<p class="small" id="hitline">Went over ' + line + ': ' + hit(rows) + ' games this season, ' + hit(rows.slice(-10)) + ' of his last 10, ' + hit(vsOpp) + ' career games vs ' + esc(opp.a) + '.</p>' +
      '<p class="small">Reliability <b>' + s.rel.grade + '</b>: ' + esc(s.rel.note) + '. Eight in ten outcomes should land between ' + fmt1(s.lo) + ' and ' + fmt1(s.hi) + '.</p>' +
      (s.learned ? '<p class="small">Learned from live results: ' + [s.learned.calib ? 'this stat’s percentages are recalibrated' : '', s.learned.shifts.length ? 'adjusted for ' + s.learned.shifts.map(k => ({ inj: 'his injury listing', mo: 'teammates out', road: 'playing on the road', short: 'short rest' })[k]).join(', ') : ''].filter(Boolean).join('; ') + ' (see Accuracy).</p>' : '') +
      muWhy(L, pi, o.pr.game, f) +
      '<p class="small">Context, not in the number: ' + esc(opp.nick) + ' allow ' + s.opp.oppAvg.toFixed(1) + ' ' + stl.label.toLowerCase() + ' a game to ' + grp.label + ' (league ' + s.opp.lgAvg.toFixed(1) + '); he has ' + s.h2.n + ' career games against them at ' + Math.round(s.h2.ratio * 100) + '% of his usual. Testing found that opponent, home/road, rest and head-to-head adjustments applied to every game made predictions less accurate, so they are left out; only matchups strong enough to matter are flagged, on the <a href="#' + L.lg + '-matchups">Matchups</a> page.</p>';
  }
  function muWhy(L, pi, game, f) {
    if (!L.mm || !PB.matchupStats(L, true).includes(f)) return '';
    const m = PB.matchupFor(L, pi, game, f); if (!m) return '';
    const used = PB.matchupStats(L).includes(f), T = (L.mmMeta && L.mmMeta.thresh) || 0.12;
    const grp = PB.GROUP_LABEL[m.grp] || m.grp, opp = L.teams[m.opp];
    const verdict = m.flag ? '<b>' + (m.flag === 'fav' ? 'Favorable' : 'Unfavorable') + ' matchup.</b> ' : !used ? 'Not flagged: this stat didn’t pass the matchup test. ' : 'Below the ' + Math.round(T * 100) + '% flag line. ';
    return '<p class="small">Matchup: ' + verdict + esc(opp.nick) + ' have let ' + esc(grp) + ' produce ' + Math.abs((m.O - 1) * 100).toFixed(0) + '% ' + (m.O >= 1 ? 'more' : 'less') + ' than their own averages (' + ord(m.rank) + ' of ' + m.of + '). With his form (last 5 ' + fmt1(m.L5) + ' against ' + fmt1(m.B) + '), the expected change is ' + (m.boost >= 0 ? '+' : '−') + Math.abs(m.boost * 100).toFixed(0) + '%' + (m.top ? '; he’s in the top third at his spot, so matchups move him less' : '') + '.</p>';
  }
  function lineOut(s, v, play) {
    const po = s.pOver(v);
    return '<b>' + P(po) + '</b> over&emsp;<b>' + P(1 - po) + '</b> under, if he plays' + (play < 0.99 ? '. Counting his ' + P(play) + ' chance to play: ' + P(po * play) + ' over' : '');
  }

  /* ---------- LOCKS: the day's best value against Polymarket prices ---------- */
  async function loadLocks(lg) {
    S.locks = S.locks || {};
    if (S.locks[lg]) return S.locks[lg];
    try {
      const ix = await fetchJSON('data/ledger/index.json');
      const days = ((ix.locks || {})[lg] || []).slice(-60);
      const docs = await Promise.all(days.map(d => fetchJSON('data/ledger/locks-' + lg + '-' + d + '.json').catch(() => null)));
      return (S.locks[lg] = docs.filter(Boolean));
    } catch (e) { return (S.locks[lg] = []); }
  }
  // grade one pick against the final box score; null while the game isn't final
  function gradePick(L, p) {
    const [d, teams] = p.game.split(':'), [aA, hA] = teams.split('@');
    const gi = L.games.findIndex(g => g.d === d && L.teams[g.a].a === aA && L.teams[g.h].a === hA);
    if (gi < 0) return null;
    const g = L.games[gi], home = g.hs, away = g.as;
    let won, act = null;
    if (p.type === 'ml') { act = p.team === hA ? home - away : away - home; won = act > 0; }
    else if (p.type === 'spread') { act = p.team === hA ? home - away : away - home; const m = act + p.line; if (m === 0) return { push: true }; won = m > 0; }
    else if (p.type === 'total') { const t = home + away; if (t === p.line) return { push: true }; won = p.pick === 'Over' ? t > p.line : t < p.line; act = t; }
    else {
      const pi = L.pidIndex.get(p.player), row = pi != null ? L.playerRows[pi].find(r => r.g === gi) : null;
      act = row ? row[p.stat] || 0 : null;
      won = p.pick === 'Over' ? !!row && act > p.line : !row || act < p.line; // a player who sits resolves "No"
    }
    const c = p.mid ?? p.lockedAt ?? p.cost;
    return { won, act, units: won ? (1 - c) / c : -1 };
  }
  const cents = x => Math.round(x * 100) + '¢';
  const pays = c => (1 / c).toFixed(2) + '×';
  function pickRow(L, p, i, graded) {
    const g = graded || null, mid = p.mid ?? p.lockedAt ?? p.limit ?? p.cost;
    const res = g ? (g.push ? 'Push' : g.won ? 'Won' : 'Lost') : '';
    const det = [
      '<span>Our chance <b>' + PC(p.p) + '</b> vs Polymarket <b>' + P(mid) + '</b>: edge <b>' + sign((p.p - mid) * 100, 1) + ' pts</b></span>',
      p.modelP != null ? '<span>Model alone ' + P(p.modelP) + ', blended toward the market for reliability <b>' + (p.rel || '') + '</b></span>' : '',
      '<span>Buy now at ' + cents(p.price) + ' (pays ' + pays(p.price) + ')</span>',
      '<span>' + esc(p.game.split(':')[1].replace('@', ' at ')) + (p.gameT ? ', ' + esc(fmtTime(p.gameT)) : '') + '</span>',
      p.check ? '<span><b>Check the news:</b> the model and the market are 15+ points apart, which usually means the market knows something</span>' : '',
      g && !g.push ? '<span><b>' + res + '</b>' + (g.act != null ? ', finished with ' + fmt1(g.act) : '') + ' (' + sign(g.units, 2) + ' units)</span>' : '',
      '<span class="why">' + esc(p.why) + '</span>',
      '<span class="gbar"><i style="--w:' + (p.p * 100).toFixed(1) + '%"></i><em style="left:' + (mid * 100).toFixed(1) + '%"></em></span>'].filter(Boolean).join('');
    return row((i != null ? '<span class="rkn">' + (i + 1) + '</span>' : '') + esc(p.label), PC(p.p) + '<small>vs ' + P(mid) + '</small>', det, p.player ? playerHref(L, L.pidIndex.get(p.player)) : null);
  }
  function gapRow(L, p) {
    const det = '<span>Model alone <b>' + PC(p.modelP) + '</b> vs Polymarket ' + P(p.pm) + '</span>' +
      '<span>Blended for reliability ' + (p.rel ? '<b>' + p.rel + '</b>' : '') + ': ' + P(p.p) + ', edge ' + sign((p.p - (p.mid ?? p.pm)) * 100, 1) + ' pts</span>' +
      (p.check ? '<span><b>Check the news</b> before trusting a gap this big</span>' : '') + '<span class="why">' + esc(p.why) + '</span>' +
      '<span class="gbar"><i style="--w:' + (p.modelP * 100).toFixed(1) + '%"></i><em style="left:' + (p.pm * 100).toFixed(1) + '%"></em></span>';
    return row(esc(p.label), sign((p.modelP - p.pm) * 100, 0) + '<small>pts</small>', det, p.player ? playerHref(L, L.pidIndex.get(p.player)) : null);
  }
  /* ---------- Locks record: every past lock, projection against outcome, and the locks-only tally ---------- */
  const projOf = p => p.proj != null ? p.proj : (m => m ? +m[1] : null)(/Predicted (-?[\d.]+)/.exec(p.why || ''));
  function lockBar(proj, act, line, won) {
    if (proj == null || act == null || line == null || act < 0) return '';
    const top = Math.max(proj, act, line, 1) * 1.2, at = v => (Math.max(0, v) / top * 100).toFixed(1) + '%';
    return '<span class="gbar lbar ' + (won ? 'won' : 'lost') + '"><i style="--w:' + at(act) + '"></i><em style="left:' + at(proj) + '"></em><b class="ln" style="left:' + at(line) + '"></b></span>';
  }
  function recordRow(L, p, g) {
    const proj = projOf(p), act = g.act, won = g.won;
    const unit = p.type === 'prop' ? '' : p.type === 'total' ? ' points' : ' point margin';
    const lineTxt = p.type === 'prop' || p.type === 'total' ? p.pick.toLowerCase() + ' ' + p.line : p.type === 'spread' ? (p.line > 0 ? '+' : '') + p.line : 'to win';
    const mid = p.mid ?? p.lockedAt ?? p.cost;
    const det = '<span>Projected <b>' + (proj != null ? fmt1(proj) : '–') + '</b>' + unit + ' · finished <b>' + (act != null ? fmt1(act) : (p.type === 'prop' ? 'did not play' : '–')) + '</b> · ' + esc(lineTxt) + '</span>' +
      '<span>Our chance ' + P(p.p) + ' vs Polymarket ' + P(mid) + ' when it locked; ' + sign(g.units, 2) + ' units</span>' +
      '<span>' + esc(p.game.split(':')[1].replace('@', ' at ')) + '</span>' + (p.type === 'prop' || p.type === 'total' ? lockBar(proj, act, p.line, won) : '');
    const lbl = esc(p.label) + ' <span class="mtag ' + (won ? 't-g2' : 't-r2') + '">' + (won ? 'Won' : 'Lost') + '</span>';
    return row(lbl, act != null ? fmt1(act) + (proj != null ? '<small>proj ' + fmt1(proj) + '</small>' : '') : '–', det, p.player ? playerHref(L, L.pidIndex.get(p.player)) : null);
  }
  function lockRecord(L, docs, graded, won, units, expW) {
    const n = graded.length;
    if (!n) return '<section><h2>Locks record</h2><p class="lede">Nothing graded yet. Picks are graded here once their games are final.</p></section>';
    const days = [...new Set(graded.map(x => x.d.day))].sort().reverse();
    const tally = xs => { const w = xs.filter(x => x.g.won).length; return w + '–' + (xs.length - w); };
    return '<section><h2>Locks record</h2>' +
      '<div class="tally"><div><b>' + tally(graded) + '</b><i class="tl">record</i></div><div><b>' + PC(won / n) + '</b><i class="tl">of locks won</i></div><div><b>' + sign(units, 1) + '</b><i class="tl">units</i></div></div>' +
      '<p class="small">Locks only: this record counts nothing but the picks listed as locks, and is separate from every other percentage on the site. Our chances on these ' + n + ' picks added up to ' + expW.toFixed(1) + ' expected wins; ' + won + ' won. Units: one unit staked per pick at Polymarket’s price when it locked.</p>' +
      '<div class="legend"><span><i class="sw fillw"></i>What he finished with (green won, red lost)</span><span><i class="sw markp"></i>Our projection</span><span><i class="sw markl"></i>The line</span></div>' +
      days.map(d => { const xs = graded.filter(x => x.d.day === d); return '<h3>' + fmtDate(d, true) + ' <small>' + tally(xs) + '</small></h3>' + toc(xs.map(x => recordRow(L, x.p, x.g)), 'm'); }).join('') + '</section>';
  }
  async function renderLocks(L) {
    view.innerHTML = '<section><h1 class="mast">Locks</h1><p class="loading">Loading the day’s picks</p></section>';
    const docs = await loadLocks(L.lg);
    if (!/locks/.test(location.hash)) return;
    const V = (L.cal && L.cal.value) || {}, VL = V[L.lg] || {};
    const today = docs[docs.length - 1];
    const past = docs.filter(d => d !== today || d.picks.every(p => gradePick(L, p)));
    const graded = docs.flatMap(d => d.picks.map(p => ({ p, d, g: gradePick(L, p) }))).filter(x => x.g && !x.g.push);
    const won = graded.filter(x => x.g.won).length, units = graded.reduce((s, x) => s + x.g.units, 0);
    const expW = graded.reduce((s, x) => s + x.p.p, 0);
    const typeRow = (k, label) => { const v = VL[k]; if (!v) return ''; return row(esc(label), v.use ? 'In use' : 'No edge', '<span>' + v.n + ' games tested against ' + (L.lg === 'nba' ? 'DraftKings' : 'the') + ' closing lines</span><span>model’s extra signal z = ' + v.z + (v.use ? '' : ' (needs 1.64)') + '</span>' + (v.sim && v.sim.bets ? '<span>betting its edges on the last ' + v.sim.games + ' games: ' + v.sim.won + ' of ' + v.sim.bets + ', ' + sign(v.sim.roi * 100, 0) + '% return</span>' : '')); };
    const picks = today ? today.picks : [], gaps = today ? (today.gaps || []) : [];
    view.innerHTML = '<section><h1 class="mast">Locks</h1>' +
      '<p class="lede">' + (today ? fmtDate(today.day, true) + '. ' : '') + (picks.length ? 'The ' + (picks.length === 5 ? 'five' : picks.length) + ' best plays at good odds: each one 55% or better by our numbers, where Polymarket’s chance is lower than ours.' : 'Nothing at 55% or better is priced below our chance today.') + '</p>' +
      '<p class="small">Polymarket’s chance is the middle of its order book; the buy-now price sits a cent or two above it. Ranked by edge, the gap between our chance and theirs. Picks freeze when their game tips off. ' + (today && today.made ? 'Checked ' + esc(new Date(today.made).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + (today.priced ? ' against ' + today.priced.toLocaleString() + ' Polymarket prices.' : '.') : '') + '</p></section>' +
      (picks.length ? '<section class="inv">' + toc(picks.map((p, i) => pickRow(L, p, i, gradePick(L, p))), 'm') +
        '<p class="small">The bar is our chance; the mark is Polymarket’s. The gap is the edge. Edges of 1 to 5 points are what a real edge looks like: they pay off over many picks, not every night.</p></section>' : '') +
      lockRecord(L, docs, graded, won, units, expW) +
      (gaps.length ? '<section class="inv"><h2>Biggest<br>disagreements</h2><p class="small">Where the model alone differs most from Polymarket’s price, on sides it gives 50% or better. Not all are picks: most of these stats rate Fair, so the model’s view is heavily discounted before it counts.</p>' + toc(gaps.map(p => gapRow(L, p)), 'm') + '</section>' : '') +
      '<section><h2>Why no spreads,<br>totals or winners</h2><p class="lede">Game lines were tested first. Across the season, once you know the closing betting line, the model’s disagreement with it hasn’t predicted results, so it gets no say there. A pick on those markets would just be the market’s own number.</p>' +
      toc([typeRow('ml', 'Winners (moneyline)'), typeRow('spread', 'Spreads'), typeRow('total', 'Totals')], 'm') +
      '<p class="small">Player props are where value can exist: Polymarket’s prop books are thin, and the model’s player percentages tested well (see Record). Props can’t yet be tested against Polymarket’s own past prices, so the model is blended toward the price: halfway for High-reliability stats, a third for Good, a fifth for Fair. That discount is why a 20-point disagreement can end up a 4-point edge. Every day’s prop prices are being saved so that blend can be fitted from results. ' + (L.lg === 'nfl' ? 'Polymarket lists no NFL player props, so NFL locks come only from game lines, which currently show no edge.' : '') + '</p></section>';
  }

  /* ---------- MATCHUPS: the week's favorable and unfavorable matchups, and how Polymarket prices them ---------- */
  async function loadMatchups() {
    if (S.mu && Date.now() - S.muAt < 10 * 60e3) return S.mu;
    try { S.mu = await fetchJSON('data/matchups.json'); S.muAt = Date.now(); } catch (e) { S.mu = null; }
    return S.mu;
  }
  const pct = (x, d = 0) => (x > 0 ? '+' : x < 0 ? '−' : '') + Math.abs(x * 100).toFixed(d) + '%';
  const muStatLabel = (M, lg, f) => ((M.model[lg] || {})[f] || {}).label || f;
  const nick = (L, a) => { const ti = L.teamIndex.get(String(a).toLowerCase()); return ti != null ? L.teams[ti].nick : a; };
  function mktText(L, e) {
    const k = e.mkt; if (!k) return '';
    const side = k.side.toLowerCase(), line = k.main.l;
    const lab = '<b>' + k.side + ' ' + line + '</b>';
    const med = k.med != null ? ' Its line sits at ' + fmt1(k.med) + '.' : '';
    if (k.view === 'far') return '<span>Polymarket: its nearest line is ' + lab + ' at ' + P(k.midSide) + ' for the ' + side + ', a long shot, so no market verdict.</span>';
    const nums = 'Polymarket <b>' + P(k.midSide) + '</b> for ' + lab + '; ours with the matchup <b>' + PC(k.p) + '</b>, without it ' + P(k.p0) + '.' + med;
    const verdict = { priced: 'Polymarket has priced the matchup in.', unpriced: 'Polymarket hasn’t moved for the matchup.', against: 'Polymarket leans the other way: below even our no-matchup chance.' }[k.view];
    return '<span>' + nums + '</span><span><b>' + verdict + '</b>' + (k.outlier ? ' Outlier: ' + sign(k.gap * 100, 0) + ' points between our matchup chance and the market.' : '') + '</span>' +
      (e.moves && e.moves.length ? '<span>Market line moved: ' + [e.first.med].concat(e.moves.map(m => m.med)).filter(x => x != null).map(fmt1).join(' → ') + ' since ' + fmtDate(e.first.at.slice(0, 10)) + '</span>' : '');
  }
  function muRow(L, M, e, opt = {}) {
    const fav = e.flag === 'fav', st = muStatLabel(M, 'nba', e.f), grp = PB.GROUP_LABEL[e.grp] || e.grp;
    const pi = L.pidIndex.get(e.p), href = pi != null ? playerHref(L, pi) : null;
    const oPct = (e.O - 1), more = oPct >= 0;
    const withM = (e.proj != null ? e.proj : e.B) * (1 + e.boost);
    const res = e.res ? (e.res.dnp ? '<span><b>Did not play</b></span>' : '<span><b>' + (e.res.beat ? 'Beat' : 'Missed') + '</b> his average: ' + fmt1(e.res.x) + ' against ' + fmt1(e.B) + (e.res.won != null ? '; the ' + e.mkt.side.toLowerCase() + ' ' + e.mkt.main.l + ' ' + (e.res.won ? 'won' : 'lost') : '') + '</span>') : '';
    const det = [
      '<span>' + esc(nick(L, e.opp)) + ' have let ' + esc(grp) + ' produce <b>' + Math.abs(oPct * 100).toFixed(0) + '% ' + (more ? 'more' : 'less') + '</b> ' + esc(st.toLowerCase()) + ' than their own averages (' + ord(e.rank) + ' of ' + e.of + ', ' + e.oN + ' games)</span>',
      '<span>Form: last 5 ' + fmt1(e.L5) + ' against ' + fmt1(e.B) + ' on the season</span>',
      e.top ? '<span>One of the best at his spot in this stat: matchups move players like him less, and that’s counted</span>' : '',
      '<span>Expected ' + pct(e.boost) + ': opponent ' + pct(e.oppPart) + ', form ' + pct(e.formPart) + '. Season ' + fmt1(e.B) + (e.proj != null ? ', our projection ' + fmt1(e.proj) : '') + ', with the matchup <b>' + fmt1(withM) + '</b></span>',
      e.st ? '<span><b>' + esc(PB.STATUS[e.st] || e.st) + '</b>, ' + P(e.play) + ' to play</span>' : '',
      opt.market === false ? '' : mktText(L, e), res,
      '<span class="gbar"><i style="--w:' + (Math.min(1, Math.abs(e.boost) / 0.4) * 100).toFixed(1) + '%"></i><em style="left:' + (0.12 / 0.4 * 100).toFixed(1) + '%"></em></span>'].filter(Boolean).join('');
    const lbl = esc(e.n) + '<small class="tm"> ' + esc(e.tm) + (e.home ? ' vs ' : ' at ') + esc(e.opp) + ' · ' + esc(st) + '</small> <span class="mtag ' + (fav ? 't-g2' : 't-r2') + '">' + (fav ? 'Favorable' : 'Unfavorable') + '</span>';
    return row(lbl, (e.boost > 0 ? '+' : '−') + '<span data-count="' + Math.round(Math.abs(e.boost) * 100) + '">' + Math.round(Math.abs(e.boost) * 100) + '%</span>', det, href);
  }
  function mktRow(L, M, e) {
    const k = e.mkt, st = muStatLabel(M, 'nba', e.f), pi = L.pidIndex.get(e.p);
    const det = mktText(L, e) + '<span>' + (e.flag === 'fav' ? 'Favorable' : 'Unfavorable') + ' matchup, ' + pct(e.boost) + ': ' + esc(nick(L, e.opp)) + ' ' + ord(e.rank) + ' of ' + e.of + ' against ' + esc(PB.GROUP_LABEL[e.grp] || e.grp) + '</span>' +
      '<span class="gbar"><i style="--w:' + (k.p * 100).toFixed(1) + '%"></i><em style="left:' + (k.midSide * 100).toFixed(1) + '%"></em></span>';
    return row(esc(e.n) + ' ' + k.side.toLowerCase() + ' ' + k.main.l + ' ' + esc(st.toLowerCase()) + (k.outlier ? ' <span class="mtag fav">Outlier</span>' : ''), PC(k.p) + '<small>vs ' + P(k.midSide) + '</small>', det, pi != null ? playerHref(L, pi) : null);
  }
  async function renderMatchups(L) {
    if (!S.mu) view.innerHTML = '<section><h1 class="mast">Matchups</h1><p class="loading">Loading the week’s matchups</p></section>';
    const M = await loadMatchups();
    if (!/matchups/.test(location.hash)) return;
    if (!M) { view.innerHTML = '<section><h1 class="mast">Matchups</h1><p class="lede">The matchup file didn’t load. Reload the page to try again.</p></section>'; return; }
    const lg = L.lg, model = M.model[lg] || {}, T = Math.round(M.thresh * 100);
    const testRows = Object.entries(model).filter(([f]) => f !== 'seasons').map(([f, m]) => {
      const t = m.test || {}, fv = t.fav || {}, nu = t.neutral || {}, uf = t.unfav || {};
      const c = ((M.confirm[lg] || {}).stats || {})[f];
      const sides = m.fav && m.unfav ? 'Flagged both ways' : m.fav ? 'Favorable flags only' : m.unfav ? 'Unfavorable flags only' : 'Not flagged';
      const det = (fv.beat != null ? '<span>Favorable: beat their own average <b>' + P(fv.beat) + '</b> of ' + fv.n.toLocaleString() + ' games</span>' : '<span>Favorable: too few games (' + (fv.n || 0) + ')</span>') +
        (nu.beat != null ? '<span>Neutral: ' + P(nu.beat) + '</span>' : '') +
        (uf.beat != null ? '<span>Unfavorable: <b>' + P(uf.beat) + '</b> of ' + uf.n.toLocaleString() + '</span>' : '<span>Unfavorable: too few games (' + (uf.n || 0) + ')</span>') +
        (c && (c.fav.n || c.unfav.n) ? '<span>This season so far: favorable ' + (c.fav.n ? P(c.fav.beat) + ' of ' + c.fav.n : 'none') + ', unfavorable ' + (c.unfav.n ? P(c.unfav.beat) + ' of ' + c.unfav.n : 'none') + ', neutral ' + P(c.neutral.beat) + '</span>' : '') +
        (fv.beat != null && nu.beat != null ? '<span class="gbar"><i style="--w:' + (fv.beat * 100).toFixed(1) + '%"></i><em style="left:' + (nu.beat * 100).toFixed(1) + '%"></em></span>' : '');
      return row(esc(m.label) + '<small class="tm"> ' + sides + '</small>', fv.beat != null ? PC(fv.beat) + '<small>vs ' + P(nu.beat) + '</small>' : '–', det);
    });
    const method = '<section><h2>How a flag<br>is made</h2><p class="lede">Three things, all measured against the player himself. What the defense gives up to his position: the players at his spot who faced it produced X% more or less than their own averages, so a defense isn’t called weak just for having faced good players. How he’s playing now: his last five games against his season. What he’s good at: players in the top third at their position in a stat are moved about a third as much by matchups.</p>' +
      '<p class="small">Those combine into an expected change. A flag needs ' + T + '% or more, with the defense on its own pushing the same way by at least ' + Math.round(M.oppMin * 100) + '%. The weights were fitted on ' + esc(model.seasons || '') + ', and graded on seasons the fit never saw. A stat is flagged only on a side where, in those test seasons, flagged games beat (or fell short of) the player’s average clearly more often than neutral games: at least 4 points apart, with z of 3 or more. Below: how often players beat their own season average, by flag.</p>' +
      toc(testRows, 'm') + '</section>';
    if (lg === 'nfl') {
      const ref = (M.nfl && M.nfl.reference || []).slice().sort((a, b) => Math.abs(b.O - 1) - Math.abs(a.O - 1)).slice(0, 16);
      const lab = { ryds: 'rushing yards', recyds: 'receiving yards', pyds: 'passing yards' };
      view.innerHTML = '<section><h1 class="mast">Matchups</h1><p class="lede">No NFL flags. Over 14 seasons, what an NFL defense had allowed to a position didn’t predict how players at that position did against it, once you know their own level and form. Rushing yards: favorable matchups beat the player’s average 40% of the time, neutral ones 41%.</p>' +
        '<p class="small">Seventeen games is too few to tell a defense’s real weakness from noise. The biggest defense-versus-position gaps this week are below for reference. They are not predictions.</p></section>' +
        '<section class="inv"><h2>Biggest gaps<br>this week</h2>' + (ref.length ? toc(ref.map(r => row(esc(r.tm) + ' ' + esc(PB.GROUP_LABEL[r.grp] || r.grp) + '<small class="tm"> vs ' + esc(r.opp) + ', ' + fmtDate(r.d) + '</small>', pct(r.O - 1),
          '<span>' + esc(nick(L, r.opp)) + ' have let ' + esc(PB.GROUP_LABEL[r.grp] || r.grp) + ' gain ' + Math.abs((r.O - 1) * 100).toFixed(0) + '% ' + (r.O >= 1 ? 'more' : 'fewer') + ' ' + lab[r.f] + ' than their own averages (' + ord(r.rank) + ' of ' + r.of + ', ' + r.oN + ' games)</span>' + (r.lead ? '<span>' + esc(r.lead) + ' averages ' + fmt1(r.leadAvg) + '</span>' : ''))), 'm') : '<p class="lede">No games this week.</p>') + '</section>' + method;
      return;
    }
    const N = M.nba, side = S.muSide || 'all', stat = S.muStat || 'all';
    const ORD = ['pts', 'reb', 'ast', 'tpm', 'pra', 'stl', 'blk'];
    const stats = [...new Set(N.flags.map(e => e.f))].sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b));
    const list = N.flags.filter(e => (side === 'all' || e.flag === side) && (stat === 'all' || e.f === stat));
    const days = [...new Set(list.map(e => e.d))];
    const segS = '<div class="seg" role="group" aria-label="Which flags">' + [['all', 'All'], ['fav', 'Favorable'], ['unfav', 'Unfavorable']].map(([v, l]) => '<button type="button" data-mus="' + v + '" aria-pressed="' + (side === v) + '">' + l + '</button>').join('') + '</div>';
    const segT = '<div class="seg" role="group" aria-label="Stat">' + [['all', 'Every stat']].concat(stats.map(f => [f, muStatLabel(M, lg, f)])).map(([v, l]) => '<button type="button" data-mut="' + v + '" aria-pressed="' + (stat === v) + '">' + esc(l) + '</button>').join('') + '</div>';
    const priced = N.flags.filter(e => e.mkt && e.mkt.view !== 'far').sort((a, b) => b.mkt.outlier - a.mkt.outlier || b.mkt.gap - a.mkt.gap);
    const far = N.flags.filter(e => e.mkt && e.mkt.view === 'far').length;
    const R = N.record, fv = R.fav, uf = R.unfav, graded = fv.n + uf.n;
    const tf = ((model.pts || {}).test || {});
    view.innerHTML = '<section><h1 class="mast">Matchups</h1><p class="lede">' + (N.from ? fmtDate(N.from, true) + ' to ' + fmtDate(N.to, true) + ': ' : '') + N.flags.length + ' flagged matchups across ' + N.games + ' games. Each is a player whose expected output moves ' + T + '% or more because of who he’s facing, measured against what that defense allows at his position and how he’s playing now.</p>' +
      '<p class="small">Re-checked every two hours with the latest games, injuries and prices. Flags freeze at tip-off and are graded after the game. ' + (M.made ? 'Last checked ' + esc(new Date(M.made).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '.' : '') + '</p></section>' +
      '<section class="inv"><h2>Against<br>Polymarket</h2>' + (priced.length ? '<p class="small">Flagged players Polymarket has priced at a line near his range. Compared at the same line, in chances: Polymarket, our matchup-adjusted chance, and ours without the matchup. Outlier means the market sits ' + '6+ points from our matchup chance, either because it hasn’t moved for the matchup or because it leans the other way.</p>' + toc(priced.map(e => mktRow(L, M, e)), 'm') :
        '<p class="lede">Nothing to compare yet.</p>') + '<p class="small">Polymarket posts player props on game day, so later days fill in as their games approach. ' + (far ? far + ' flagged player' + (far === 1 ? ' has' : 's have') + ' only long-shot lines listed (priced under 20% or over 80%), which get no verdict.' : '') +
        (R.market.n ? ' Graded so far: the flagged side won ' + R.market.won + ' of ' + R.market.n + ' at Polymarket’s line (its prices said ' + R.market.expected.toFixed(1) + ')' + (R.outlier.n ? '; outliers ' + R.outlier.won + ' of ' + R.outlier.n + ' (market said ' + R.outlier.expected.toFixed(1) + ')' : '') + '.' : '') + '</p></section>' +
      '<section><h2>The week</h2>' + segS + segT +
      (days.length ? days.map(d => '<h3>' + fmtDate(d, true) + '</h3>' + toc(list.filter(e => e.d === d).map(e => muRow(L, M, e)), 'm')).join('') : '<p class="lede">No flags match.</p>') +
      '<p class="small">The bar is the expected change; the mark is the ' + T + '% flag line.</p></section>' +
      '<section class="inv"><h2>Record</h2>' + (graded ? toc([
        row('Favorable flags', fv.n ? PC(fv.beat / fv.n) : '–', '<span>' + fv.beat + ' of ' + fv.n + ' beat their own average' + (tf.fav && tf.fav.beat != null ? '; in testing, favorable flags beat it ' + P(tf.fav.beat) + ' and neutral games ' + P(tf.neutral.beat) : '') + '</span>'),
        row('Unfavorable flags', uf.n ? PC(uf.beat / uf.n) : '–', '<span>' + uf.beat + ' of ' + uf.n + ' beat their own average (lower is right)' + (tf.unfav && tf.unfav.beat != null ? '; in testing, ' + P(tf.unfav.beat) : '') + '</span>'),
        R.dnp ? row('Didn’t play', R.dnp + '', '<span>not graded</span>') : ''], 'm') +
        '<h3>Latest graded</h3>' + toc(N.recent.slice(0, 30).map(e => muRow(L, M, e)), 'm')
        : '<p class="lede">Nothing graded yet. Tonight’s flags are graded here once their games are final.</p>') + '</section>' + method;
  }

  /* ---------- player profile: tonight's matchup and the matchups down the line ---------- */
  // tier of one matchup: g2/r2 = clears the tested flag line; g1/r1 = a lean (6-12%, defense pointing the same way); n = neutral
  function muTier(L, m, oppOnly) {
    if (!m) return null;
    const mm = L.mm && L.mm[m.f]; if (!mm || !mm.use) return 'n';
    if (oppOnly) {
      const o = m.oppPart, M = L.mmMeta || {}, a = M.opp1 || 0.04, b = M.opp2 || 0.08;
      return mm.fav && o >= b ? 'g2' : mm.fav && o >= a ? 'g1' : mm.unfav && o <= -b ? 'r2' : mm.unfav && o <= -a ? 'r1' : 'n';
    }
    if (m.flag === 'fav') return 'g2'; if (m.flag === 'unfav') return 'r2';
    const om = (L.mmMeta && L.mmMeta.oppMin) || 0.04;   // a lean, like a flag, has to come from the matchup itself
    if (mm.fav && m.boost >= 0.06 && m.oppPart >= om) return 'g1';
    if (mm.unfav && m.boost <= -0.06 && m.oppPart <= -om) return 'r1';
    return 'n';
  }
  const TIER_WORD = { g2: 'Favorable', g1: 'Lean favorable', n: 'Neutral', r1: 'Lean unfavorable', r2: 'Unfavorable' };
  const muLabel = (L, f) => f === 'pra' ? 'Pts + Reb + Ast' : (L.stat.player.get(f) || { label: f }).label;
  const dbar = v => { const w = Math.min(1, Math.abs(v) / 0.3) * 50; return '<span class="dbar"><i class="' + (v >= 0 ? 'pos' : 'neg') + '" style="--w:' + w.toFixed(1) + '%"></i></span>'; };
  function oppEvidence(L, f) {
    const o = L.mm && L.mm[f] && L.mm[f].test && L.mm[f].test.opp; if (!o || !o.neutral || o.neutral.beat == null) return '';
    const part = (k, w) => o[k] && o[k].beat != null ? w + ' ' + P(o[k].beat) : null;
    return 'In testing on seasons the model never saw, players beat their own ' + esc(muLabel(L, f)) + ' average ' + [part('fav2', 'in solid green games'), part('fav1', 'light green'), part('neutral', 'blank'), part('unf1', 'light red'), part('unf2', 'solid red')].filter(Boolean).join(', ') + '.';
  }
  function renderPlayerMatchup(L, pi, game) {
    const ms = $('#musec'), ah = $('#ahead'); if (!ms || !ah) return;
    const p = L.players[pi];
    if (!L.mm) { ms.remove(); ah.remove(); return; }
    const used = PB.matchupStats(L), all = PB.matchupStats(L, true);
    const ORD = ['pts', 'reb', 'ast', 'tpm', 'pra', 'stl', 'blk', 'ryds', 'car', 'recyds', 'rec', 'tgt', 'pyds', 'ptd', 'cmp'];
    const grpNow = PB.nextGroup(L, pi), grpLab = PB.GROUP_LABEL[grpNow] || 'his position';
    const nfl = L.lg === 'nfl';
    const stats = (nfl ? all : used).filter(f => (L.mm[f].grps ? L.mm[f].grps.includes(grpNow) : true)).sort((a, b) => ORD.indexOf(a) - ORD.indexOf(b));
    const qual = game ? stats.map(f => PB.matchupFor(L, pi, game, f)).filter(Boolean) : [];
    if (!stats.length || (game && !qual.length && !nfl)) {
      ms.innerHTML = '<h2>Matchup</h2><p class="lede">Not rated. Matchups are rated for players averaging 20+ minutes with enough volume in a stat (for example 8+ points, 3+ rebounds, 2+ assists), so the numbers mean something.</p>';
      ah.remove(); return;
    }
    // ---- tonight
    if (game) {
      const oT = game.h === p.t ? game.a : game.h, opp = L.teams[oT], home = game.h === p.t;
      const rows = qual.map(m => {
        const t = muTier(L, m), f = m.f, st = muLabel(L, f).toLowerCase();
        const det = '<span>' + esc(opp.nick) + ' have let ' + esc(grpLab) + ' produce <b>' + Math.abs((m.O - 1) * 100).toFixed(0) + '% ' + (m.O >= 1 ? 'more' : 'less') + '</b> ' + esc(st) + ' than their own averages: ' + ord(m.rank) + ' most of ' + m.of + ' (' + m.oN + ' games)</span>' +
          '<span>He averages ' + fmt1(m.B) + ', better than ' + Math.round(m.pct * 100) + '% of ' + esc(grpLab) + (m.top ? ': top third, so matchups move him less' : '') + '</span>' +
          '<span>Form: last 5 ' + fmt1(m.L5) + '</span>' +
          (nfl ? '<span>Reference only: NFL matchups didn’t predict anything in testing</span>' : '<span>Expected ' + pct(m.boost) + ' (defense ' + pct(m.oppPart) + ', form ' + pct(m.formPart) + '): about <b>' + fmt1(m.B * (1 + m.boost)) + '</b></span>') +
          '<span id="mumk-' + f + '"></span>' + dbar(nfl ? m.O - 1 : m.boost);
        const tag = !nfl && t !== 'n' ? ' <span class="mtag t-' + t + '">' + TIER_WORD[t] + '</span>' : '';
        return row(esc(muLabel(L, f)) + tag, nfl ? pct(m.O - 1) : (m.boost >= 0 ? '+' : '−') + '<span data-count="' + Math.round(Math.abs(m.boost) * 100) + '">' + Math.round(Math.abs(m.boost) * 100) + '%</span>', det, null, 'mu-' + t);
      });
      const favN = qual.filter(m => ['g2', 'g1'].includes(muTier(L, m))).length, unfN = qual.filter(m => ['r2', 'r1'].includes(muTier(L, m))).length;
      const head = nfl ? 'For reference only. Over 14 seasons, what an NFL defense allowed to a position didn’t predict how players did against it, so nothing here is rated favorable or unfavorable.'
        : 'How ' + esc(opp.nick) + ' defend ' + esc(grpLab) + ', against what he does well and how he’s playing. ' + (favN || unfN ? favN + ' stat' + (favN === 1 ? '' : 's') + ' lean his way, ' + unfN + ' against him.' : 'Nothing strong either way.');
      ms.innerHTML = '<h2>Matchup<br>' + (home ? 'vs ' : 'at ') + esc(opp.nick) + '</h2><p class="lede">' + head + '</p>' + (rows.length ? toc(rows, 'm') : '<p class="lede">Not enough of his games to rate.</p>') +
        (nfl ? '' : '<p class="small">Green: favorable, red: unfavorable. Solid means it clears the ' + Math.round(((L.mmMeta || {}).thresh || 0.12) * 100) + '% flag line, the level that held up in testing on seasons the model never saw. Light means a lean (6–12%), weaker evidence. The bar runs from the center: right is better for him, left is worse. <a href="#nba-matchups">All of this week’s flags</a>.</p>');
      // Polymarket check for tonight's flags, from the matchup file
      if (!nfl) loadMatchups().then(M => { if (!M || !M.nba) return; M.nba.flags.filter(e => e.p === String(L.pids[pi]) && e.mkt).forEach(e => { const el = document.getElementById('mumk-' + e.f); if (el) el.outerHTML = mktText(L, e); }); });
    } else ms.innerHTML = '<h2>Matchup</h2><p class="lede">No upcoming game on the schedule file.</p>';
    // ---- down the line
    const games = (L.raw.ahead || []).filter(([d, h, a]) => (h === p.t || a === p.t) && (!game || d >= game.d)).slice(0, nfl ? 8 : 18);
    if (!games.length) { ah.remove(); return; }
    const head = nfl ? stats.slice(0, 4) : ['pra'].concat(stats.filter(f => f !== 'pra'));
    const cells = games.map(([d, h, a]) => { const g = { d, h, a }; return { d, home: h === p.t, opp: h === p.t ? a : h, m: Object.fromEntries(head.map(f => [f, PB.matchupFor(L, pi, g, f)])) }; });
    const num = v => { const r = Math.round(Math.abs(v) * 100); return r === 0 ? '0' : (v > 0 ? '+' : '−') + r; };
    const cellHtml = (m, f) => { if (!m) return '<td class="n mx">–</td>'; const t = nfl ? 'n' : muTier(L, m, true), v = nfl ? m.O - 1 : m.oppPart; return '<td class="n mx t-' + t + '" title="' + esc(TIER_WORD[t] || '') + '">' + num(v) + '</td>'; };
    const overall = c => c.m[head[0]];
    const strip = '<div class="strip">' + cells.map(c => { const m = overall(c), t = m && !nfl ? muTier(L, m, true) : 'n'; return '<a class="t-' + t + '" href="' + teamHref(L, c.opp) + '" title="' + esc(fmtDate(c.d) + ' ' + (c.home ? 'vs ' : 'at ') + L.teams[c.opp].n + ': ' + (TIER_WORD[t] || '')) + '"><small>' + fmtDate(c.d) + '</small><b>' + (c.home ? '' : '@') + esc(L.teams[c.opp].a) + '</b><small>' + (m ? (nfl ? pct(m.O - 1) : num(m.oppPart) + '%') : '–') + '</small></a>'; }).join('') + '</div>';
    const tiers = cells.map(c => overall(c) && !nfl ? muTier(L, overall(c), true) : 'n');
    const cnt = k => tiers.filter(t => k.includes(t)).length;
    const lede = nfl ? 'His remaining opponents, by what each defense has allowed to ' + esc(grpLab) + ' (' + esc(muLabel(L, head[0]).toLowerCase()) + '). Reference only; not rated.'
      : 'His next ' + games.length + ' games, rated by what each defense does to ' + esc(grpLab) + ' in ' + esc(muLabel(L, head[0])) + ': <b>' + cnt(['g2']) + ' favorable</b>, ' + cnt(['g1']) + ' leaning favorable, ' + cnt(['r1']) + ' leaning unfavorable, <b>' + cnt(['r2']) + ' unfavorable</b>. Tap a team for how it defends.';
    ah.innerHTML = '<h2>Down<br>the line</h2><p class="lede">' + lede + '</p>' + strip +
      '<div class="tw"><table class="mxt"><thead><tr><th>Date</th><th>Opponent</th>' + head.map(f => '<th class="n">' + esc(muLabel(L, f).replace('Pts + Reb + Ast', 'P+R+A').replace('3-pointers made', '3PM')) + '</th>').join('') + '</tr></thead><tbody>' +
      cells.map(c => '<tr><td>' + fmtDate(c.d) + '</td><td>' + (c.home ? 'vs ' : 'at ') + teamLink(L, c.opp, L.teams[c.opp].a) + '</td>' + head.map(f => cellHtml(c.m[f], f)).join('') + '</tr>').join('') + '</tbody></table></div>' +
      '<p class="small">' + (nfl ? 'Numbers are how much more (+) or less (−) each defense has allowed to ' + esc(grpLab) + ' than their own averages, in percent.' : 'Each number is what that defense alone is expected to do to him, in percent: how it has treated ' + esc(grpLab) + ', scaled down if he’s among the best at his spot. His current form is left out here because it says little about games weeks away; it is in tonight’s rating above. Solid green or red: 8% or more; light: 4 to 8%; blank: neither, or a direction that didn’t hold up in testing. ' + oppEvidence(L, head[0]) + ' Updated every refresh as defenses and his role change.') + '</p>';
  }

  /* ---------- PROOF: the whole season re-run against the lines that existed before each game ---------- */
  async function loadProof() { if (!S.proof) S.proof = fetchJSON('data/proof/index.json').catch(() => null); return S.proof; }
  const PROOF_STATS = [['pts', 'Points'], ['reb', 'Rebounds'], ['ast', 'Assists'], ['pra', 'Pts + Reb + Ast'], ['tpm', '3-pointers made'], ['pr', 'Pts + Reb'], ['pa', 'Pts + Ast'], ['ra', 'Reb + Ast'], ['stl', 'Steals'], ['blk', 'Blocks']];
  const rec = x => x.w + '–' + x.l + (x.p ? '–' + x.p : '');
  const winPct = x => x.w + x.l ? x.w / (x.w + x.l) : null;
  function dkSection(st) {
    const rowsDK = PROOF_STATS.filter(([f]) => st[f] && st[f].dk && st[f].dk.n);
    if (!rowsDK.length) return '';
    const sum = k => rowsDK.reduce((a, [f]) => a + st[f].dk[k], 0);
    const n = sum('n'), h = sum('hit'), cn = sum('confN'), ch = sum('confHit'), mv = sum('moved'), tw = sum('toward');
    const rows = rowsDK.map(([f, lab]) => { const d = st[f].dk; return row(esc(lab), PC(d.hit / d.n) + '<small>' + d.hit.toLocaleString() + ' of ' + d.n.toLocaleString() + '</small>',
      '<span>Our side at the DraftKings closing line won ' + P(d.hit / d.n) + '; when our chance was 60%+ either way: ' + (d.confN ? d.confHit + ' of ' + d.confN + ' (' + P(d.confHit / d.confN) + ')' : 'none') + '</span>' +
      '<span>Average miss: the line ' + d.maeLine.toFixed(2) + ', our projection ' + d.maeProj.toFixed(2) + (d.maeProj < d.maeLine ? ' (ours closer)' : ' (the line closer)') + '</span>' +
      (['stl', 'blk', 'tpm'].includes(f) ? '<span>Mostly 0.5 and 1.5 lines, where the under is often priced well beyond −110: this record likely overstates the edge</span>' : '') +
      '<span class="gbar"><i style="--w:' + (d.hit / d.n * 100).toFixed(1) + '%"></i><em style="left:52.4%"></em></span>'); });
    return '<section class="inv"><h2>Player props<br>vs DraftKings</h2><p class="lede">Every player prop DraftKings offered this season, through ESPN: our side at the closing line won ' + h.toLocaleString() + ' of ' + n.toLocaleString() + ' (' + P(h / n) + '). To profit at the usual −110 you need 52.4% (the mark).' + (cn ? ' When our chance was 60% or more either way: ' + ch.toLocaleString() + ' of ' + cn.toLocaleString() + ' (' + P(ch / cn) + ').' : '') + '</p>' +
      '<p class="small">How to read it: points and the points combos sit at a coin flip, no edge. Rebounds, assists and threes clear 52.4% over thousands of props, the first sign of a real edge, but steals, blocks and threes are mostly 0.5 and 1.5 lines whose prices are often far from −110 (ESPN doesn’t label which of each pair is the over and which the under, so both are treated as −110). DraftKings’ line is still closer to the final number than our projection for most stats. Pushes are left out; props on players who sat are voided, so only players who played count. Line movement isn’t shown: in a replay the model already knows who sat, which is most of what moves a line, so it would flatter us.</p>' + toc(rows, 'm') + '</section>';
  }
  async function renderProof(L) {
    if (L.lg !== 'nba') { view.innerHTML = '<section><h1 class="mast">Proof</h1><p class="lede">The season replay covers the NBA, where Polymarket lists player props. Switch to NBA above.</p></section>'; return; }
    view.innerHTML = '<section><h1 class="mast">Proof</h1><p class="loading">Loading the season replay</p></section>';
    const X = await loadProof();
    if (!/proof/.test(location.hash)) return;
    if (!X) { view.innerHTML = '<section><h1 class="mast">Proof</h1><p class="lede">The season replay hasn’t been built yet.</p></section>'; return; }
    const G = X.game, st = X.stats;
    const lineStats = PROOF_STATS.filter(([f]) => st[f] && st[f].lines.n);
    const tot = k => lineStats.reduce((a, [f]) => a + st[f].lines[k], 0);
    const pn = tot('n'), ph = tot('hit'), pbn = tot('bigN'), pbh = tot('bigHit'), pmh = tot('mktHit');
    const pctRow = (label, x, det, mark) => row(esc(label), x.w + x.l ? PC(winPct(x)) + '<small>' + rec(x) + '</small>' : '–', det + (x.w + x.l ? '<span class="gbar"><i style="--w:' + (winPct(x) * 100).toFixed(1) + '%"></i>' + (mark != null ? '<em style="left:' + (mark * 100).toFixed(1) + '%"></em>' : '') + '</span>' : ''));
    const gameRows = [
      pctRow('Picking the winner', G.winners, '<span>Model’s pick won ' + G.winners.w + ' of ' + G.winners.n + '; the betting favorite won ' + G.marketWinners.w + ' of ' + G.marketWinners.n + ' (' + P(winPct(G.marketWinners)) + ')</span>', winPct(G.marketWinners)),
      pctRow('Against the spread', G.ats, '<span>Games where the model’s margin differed from the closing DraftKings spread by 2+ points, betting the model’s side. Break-even at standard prices: 52.4% (the mark)</span>', 0.524),
      pctRow('Over/under', G.totals, '<span>Games where the model’s total differed from the closing total by 3+ points. Break-even: 52.4%</span>', 0.524),
      row('Margin, average miss', fmt1(G.maeMargin) + '<small>pts</small>', '<span>The closing spread missed by ' + fmt1(G.maeMarginLine) + ' on average</span>'),
      row('Total, average miss', fmt1(G.maeTotal) + '<small>pts</small>', '<span>The closing total missed by ' + fmt1(G.maeTotalLine) + ' on average</span>')];
    const propRows = lineStats.map(([f, lab]) => { const l = st[f].lines; return row(esc(lab), PC(l.hit / l.n) + '<small>' + l.hit + ' of ' + l.n + '</small>', '<span>Our side at Polymarket’s most central line won ' + l.hit + ' of ' + l.n + '; Polymarket’s favored side won ' + l.mktHit + '</span>' + (l.bigN ? '<span>When we disagreed with Polymarket by 10+ points: ' + l.bigHit + ' of ' + l.bigN + '</span>' : '') + '<span class="gbar"><i style="--w:' + (l.hit / l.n * 100).toFixed(1) + '%"></i><em style="left:' + (l.mktHit / l.n * 100).toFixed(1) + '%"></em></span>'); });
    const statRows = PROOF_STATS.filter(([f]) => st[f]).map(([f, lab]) => { const x = st[f], better = (x.maeSeason - x.mae) / x.maeSeason; return { stat: lab, n: x.n, mae: x.mae, ms: x.maeSeason, m5: x.maeLast5, gain: better * 100, bias: x.bias, _mae: x.mae.toFixed(2), _ms: x.maeSeason.toFixed(2), _m5: x.maeLast5.toFixed(2), _gain: sign(better * 100, 1) + '%', _bias: sign(x.bias, 2), _n: x.n.toLocaleString() }; });
    const days = X.days.slice().reverse();
    S.proofDay = S.proofDay && days.includes(S.proofDay) ? S.proofDay : days[0];
    view.innerHTML = '<section><h1 class="mast">Proof</h1><p class="lede">Can it actually predict? Every NBA game this season (' + X.games + ' so far) re-run using only the games played before it, and set against the betting lines that existed before tip-off.</p>' +
      '<p class="small">Each projection uses only earlier games, and the players who sat stand in for that day’s injury report. The model’s overall settings (how much recent games count, the blend weights) were tuned on this season, so this is close to, not exactly, what the site would have shown. The <a href="#nba-record">Record</a> page has the predictions actually locked before tip-off. Closing lines: DraftKings, through ESPN. Player-prop lines: Polymarket, from Dec 16 (no earlier prop lines exist in the site’s sources).</p></section>' +
      '<section class="inv"><h2>Against<br>the lines</h2>' + toc(gameRows, 'm') + '</section>' +
      dkSection(st) +
      '<section><h2>Player props<br>vs Polymarket</h2>' + (pn ? '<p class="lede">At Polymarket’s most central line before tip-off, our side won ' + ph + ' of ' + pn + ' (' + P(ph / pn) + '); Polymarket’s favored side won ' + pmh + ' (' + P(pmh / pn) + '). Where we disagreed by 10+ points: ' + pbh + ' of ' + pbn + '.</p><p class="small">Only players who played. The bar is our side’s win rate; the mark is Polymarket’s favored side. Small samples so far: Polymarket lines only go back to Dec 16.</p>' + toc(propRows, 'm') : '<p class="lede">No Polymarket prop lines in the replay yet.</p>') + '</section>' +
      '<section class="inv"><h2>Every stat</h2><p class="small">Average miss of our projection against his season average and his last-5 average going into the game, each using only earlier games. “Better” is how much smaller our miss is than the season average’s. Bias: positive means we projected too high.</p>' +
      table('pfstats', [{ k: 'stat', l: 'Stat', ns: 1 }, { k: 'n', l: 'Projections', n: 1 }, { k: 'mae', l: 'Our miss', n: 1 }, { k: 'ms', l: 'Season avg', n: 1 }, { k: 'm5', l: 'Last 5', n: 1 }, { k: 'gain', l: 'Better', n: 1 }, { k: 'bias', l: 'Bias', n: 1 }], statRows) + '</section>' +
      '<section><h2>Game by game</h2><label class="pfpick">Date <select id="pfday">' + days.map(d => '<option value="' + d + '"' + (d === S.proofDay ? ' selected' : '') + '>' + fmtDate(d, true) + '</option>').join('') + '</select></label><div id="pfgames"><p class="loading">Loading</p></div></section>';
    const sel = document.getElementById('pfday');
    sel.addEventListener('change', () => { S.proofDay = sel.value; renderProofDay(L, sel.value); });
    renderProofDay(L, S.proofDay);
  }
  async function renderProofDay(L, day) {
    const el = document.getElementById('pfgames'); if (!el) return;
    el.innerHTML = '<p class="loading">Loading</p>';
    const doc = await fetchJSON('data/proof/nba-' + day + '.json').catch(() => null);
    if (!doc || document.getElementById('pfday')?.value !== day) return;
    const cell = (x, f) => {
      if (!x) return '<td class="n">–</td>';
      const [proj, act] = x, dkL = x[7], polyL = x[4];
      const line = dkL != null ? dkL : polyL, pov = dkL != null ? x[8] : x[6], src = dkL != null ? '' : ' PM';
      let cls = '', ln = '';
      if (line != null) { const over = pov >= 0.5, push = act === line, won = over ? act > line : act < line; cls = push ? '' : won ? ' t-g1' : ' t-r1'; ln = '<small>' + (over ? 'o' : 'u') + line + src + '</small>'; }
      return '<td class="n pf' + cls + '"><b>' + fmt1(act) + '</b><small>proj ' + fmt1(proj) + '</small>' + ln + '</td>';
    };
    const cols = ['pts', 'reb', 'ast', 'pra', 'tpm'];
    el.innerHTML = doc.games.map((g, i) => {
      const m = g.final.hs - g.final.as, t = g.final.hs + g.final.as, sp = g.line.sp, lt = g.line.tot;
      const mm = g.model.margin, fav = (v, home) => (v >= 0 ? home : g.a);
      const atsTxt = sp != null ? (Math.abs(mm + sp) >= 2 ? ' · model took ' + (mm > -sp ? g.h : g.a) + ' ' + ((m + sp === 0) ? '(push)' : (m + sp > 0) === (mm > -sp) ? '✓' : '✗') : '') : '';
      const ouTxt = lt != null && Math.abs(g.model.total - lt) >= 3 ? ' · model ' + (g.model.total > lt ? 'over' : 'under') + ' ' + ((t === lt) ? '(push)' : (t > lt) === (g.model.total > lt) ? '✓' : '✗') : '';
      const head = '<h3>' + esc(g.a) + ' at ' + esc(g.h) + ' <small>' + esc(g.h) + ' ' + g.final.hs + ', ' + esc(g.a) + ' ' + g.final.as + '</small></h3>' +
        '<p class="small pfline"><span>Closing line: ' + (sp != null ? esc(g.h) + ' ' + (sp > 0 ? '+' : '') + sp + ', total ' + lt : 'none saved') + '</span><span>Model: ' + esc(mm >= 0 ? g.h : g.a) + ' by ' + fmt1(Math.abs(mm)) + ', total ' + fmt1(g.model.total) + '</span><span>Final: ' + esc(m >= 0 ? g.h : g.a) + ' by ' + Math.abs(m) + ', total ' + t + atsTxt + ouTxt + '</span></p>';
      const ps = g.players.slice().sort((a, b) => b.min - a.min);
      const tb = '<div class="tw"><table class="pft"><thead><tr><th>Player</th><th class="n">Min</th>' + cols.map(f => '<th class="n">' + esc(({ pts: 'Pts', reb: 'Reb', ast: 'Ast', pra: 'P+R+A', tpm: '3PM' })[f]) + '</th>').join('') + '</tr></thead><tbody>' +
        ps.map(p => '<tr><td>' + esc(p.n) + ' <small class="tm">' + esc(p.tm) + '</small></td><td class="n">' + p.min + '</td>' + cols.map(f => cell(p.s[f], f)).join('') + '</tr>').join('') + '</tbody></table></div>';
      return '<div class="pfg">' + head + '<button type="button" class="pfbtn" data-pfgame="' + i + '" aria-expanded="' + (i === 0) + '">Players</button><div id="pf-' + i + '"' + (i === 0 ? '' : ' hidden') + '>' + tb + '</div></div>';
    }).join('') + '<p class="small">Each cell: what he finished with, our projection, and the DraftKings closing line (or Polymarket’s, marked PM, where DraftKings had none), with o if our side was the over and u if the under. Green: our side won; red: it lost.</p>';
  }
  /* ---------- RECORD: predictions against outcomes ---------- */
  async function loadLedger() {
    if (S.ledger) return S.ledger;
    if (!S.pLedger) S.pLedger = fetchJSON('data/ledger/index.json').then(async ix => {
      const out = { nba: {}, nfl: {} };
      await Promise.all(['nba', 'nfl'].flatMap(lg => (ix[lg] || []).slice(-45).map(d => fetchJSON('data/ledger/' + lg + '-' + d + '.json').then(e => Object.assign(out[lg], e)).catch(() => null))));
      return (S.ledger = out);
    }).catch(() => (S.ledger = { nba: {}, nfl: {} }));
    return S.pLedger;
  }
  // grade every ledger entry whose game is in the data
  function gradeLedger(L, led) {
    const book = (led && led[L.lg]) || {};
    const gIndex = new Map(L.games.map((g, i) => [g.d + ':' + L.teams[g.a].a + '@' + L.teams[g.h].a, i]));
    const out = [];
    Object.entries(book).forEach(([k, e]) => {
      const gi = gIndex.get(k); if (gi == null) return;
      const g = L.games[gi];
      const res = { k, e, g, gi, players: [] };
      res.homeWon = g.hs > g.as; res.pickHome = e.win >= 0.5; res.pickRight = g.hs !== g.as && res.pickHome === res.homeWon;
      res.total = g.hs + g.as; res.margin = g.hs - g.as;
      e.players.forEach(pl => {
        const pi = L.pidIndex.get(pl.p); if (pi == null) return;
        const row = L.playerRows[pi].find(r => r.g === gi);
        const stats = Object.entries(pl.s).map(([f, a]) => {
          const calls = []; for (let i = 1; i < a.length; i += 2) calls.push({ t: a[i], p: a[i + 1], hit: row ? (row[f] || 0) >= a[i] : null });
          return { f, proj: a[0], act: row ? row[f] || 0 : null, calls, rel: pl.rel ? pl.rel[f] : null };
        });
        res.players.push({ pl, pi, played: !!row, stats });
      });
      out.push(res);
    });
    return out.sort((a, b) => b.g.d.localeCompare(a.g.d) || a.k.localeCompare(b.k));
  }
  const BUCKETS = [{ id: 80, lo: 0.65, hi: 1, l: '80% calls' }, { id: 50, lo: 0.35, hi: 0.65, l: '50% calls' }, { id: 25, lo: 0, hi: 0.35, l: '25% calls' }];
  function tally(graded) {
    const calls = [], winners = [], totals = [];
    graded.forEach(r => {
      if (r.g.hs !== r.g.as) winners.push({ p: Math.max(r.e.win, 1 - r.e.win), hit: r.pickRight ? 1 : 0, src: r.e.src });
      totals.push({ miss: Math.abs(r.e.total - r.total), src: r.e.src });
      r.players.forEach(p => { if (!p.played) return; p.stats.forEach(s => s.calls.forEach(c => calls.push({ f: s.f, p: c.p, hit: c.hit ? 1 : 0, src: r.e.src, proj: s.proj, act: s.act }))); });
    });
    return { calls, winners, totals };
  }
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : null;
  function bar(pct, mark) { return '<span class="gbar"><i style="--w:' + (pct * 100).toFixed(1) + '%"></i>' + (mark != null ? '<em style="left:' + (mark * 100).toFixed(1) + '%"></em>' : '') + '</span>'; }

  async function renderRecord(L) {
    view.innerHTML = '<section><h1 class="mast">Record</h1><p class="loading">Loading graded predictions</p></section>';
    const led = await loadLedger();
    if (!/record/.test(location.hash) && location.hash !== '#' + L.lg + '-record') return;
    const all = gradeLedger(L, led);
    const srcSel = S.recSrc || 'all';
    const graded = all.filter(r => srcSel === 'all' || r.e.src === srcSel);
    const T = tally(graded);
    const liveN = all.filter(r => r.e.src === 'live').length, repN = all.length - liveN;
    const dates = [...new Set(graded.map(r => r.g.d))];
    const day = S.recDay && dates.includes(S.recDay) ? S.recDay : dates[0];
    const pct = (h, n) => n ? Math.round(h / n * 100) + '%' : '–';
    const bucketRows = BUCKETS.map(b => { const c = T.calls.filter(x => x.p >= b.lo && x.p < b.hi); const hr = mean(c.map(x => x.hit)), ep = mean(c.map(x => x.p)); return { b, n: c.length, hr, ep }; });
    const wins = T.winners, wHit = wins.filter(w => w.hit).length;
    const seg = '<div class="seg" role="group" aria-label="Which predictions">' + [['all', 'All'], ['live', 'Locked before tip-off'], ['replay', 'Replays']].map(([v, l]) => '<button type="button" data-rec="' + v + '" aria-pressed="' + (srcSel === v) + '">' + l + '</button>').join('') + '</div>';
    // by stat: how close stated chances came to reality, and how far projections missed
    const byStat = [...new Set(T.calls.map(c => c.f))].map(f => {
      const c = T.calls.filter(x => x.f === f), proj = graded.flatMap(r => r.players.filter(p => p.played).flatMap(p => p.stats.filter(s => s.f === f)));
      const gap = BUCKETS.map(b => { const cc = c.filter(x => x.p >= b.lo && x.p < b.hi); return cc.length ? { n: cc.length, d: Math.abs(mean(cc.map(x => x.hit)) - mean(cc.map(x => x.p))) } : null; }).filter(Boolean);
      const wgap = gap.reduce((s, x) => s + x.n * x.d, 0) / Math.max(1, gap.reduce((s, x) => s + x.n, 0));
      const mae = mean(proj.map(s => Math.abs(s.proj - s.act))), avgAct = mean(proj.map(s => s.act));
      return { f, label: L.stat.player.get(f)?.label || f, n: c.length, hr: mean(c.map(x => x.hit)), ep: mean(c.map(x => x.p)), gap: wgap, mae, rel: avgAct ? mae / avgAct : null };
    }).filter(x => x.n >= 30).sort((a, b) => a.gap - b.gap);
    // boldest calls that landed, and confident calls that didn't
    const called = [];
    graded.forEach(r => r.players.forEach(p => { if (!p.played) return; p.stats.forEach(s => s.calls.forEach(c => called.push({ r, p, s, c }))); }));
    // coin-flip-or-better calls on headline stats for the biggest roles, biggest lines first
    const headline = L.lg === 'nba' ? ['pts', 'pra', 'reb', 'ast'] : ['pyds', 'recyds', 'ryds', 'rec', 'tds'];
    const seen = new Set();
    const bold = called.filter(x => x.c.hit && x.c.p >= 0.4 && x.c.p <= 0.55 && headline.includes(x.s.f))
      .sort((a, b) => (b.s.f === 'pts') - (a.s.f === 'pts') || b.c.t - a.c.t)
      .filter(x => { const k = x.p.pl.p + x.r.g.d; if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 8);
    const callRow = x => row(esc(x.p.pl.n) + '<small class="tm"> ' + esc(L.stat.player.get(x.s.f).label.toLowerCase()) + ', ' + fmtDate(x.r.g.d) + '</small>', x.c.t + '+ at <span data-count="' + Math.round(x.c.p * 100) + '">' + P(x.c.p) + '</span>', '<span>Predicted ' + fmt1(x.s.proj) + ', scored <b>' + fmt1(x.s.act) + '</b></span><span>' + esc(x.r.e.a + ' at ' + x.r.e.h) + '</span><span>' + (x.r.e.src === 'live' ? 'Locked before tip-off' : 'Replay') + '</span>');
    // the chosen day, game by game
    const dayGames = graded.filter(r => r.g.d === day);
    const showStats = L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'pra'] : null;
    const gameBlock = r => {
      const e = r.e, fav = e.win >= 0.5 ? e.h : e.a;
      const head = esc(L.teams[r.g.a].nick) + ' ' + r.g.as + ', ' + esc(L.teams[r.g.h].nick) + ' ' + r.g.hs;
      const pls = r.players.map(p => {
        const sts = p.stats.filter(s => !showStats || showStats.includes(s.f));
        if (!p.played) return '<tr><td>' + playerLink(L, p.pi) + '</td><td colspan="4" class="small">Did not play' + (p.pl.st ? ' (listed ' + esc(PB.STATUS[p.pl.st] || p.pl.st).toLowerCase() + ')' : '') + '; calls void</td></tr>';
        return sts.map((s, i) => '<tr' + (i === 0 ? ' class="first"' : '') + '><td>' + (i === 0 ? playerLink(L, p.pi) : '') + '</td><td>' + esc(L.stat.player.get(s.f).label) + '</td><td class="n">' + fmt1(s.proj) + '</td><td class="n"><b>' + fmt1(s.act) + '</b></td><td class="c">' +
          s.calls.map(c => '<span class="call' + (c.hit ? ' hit' : '') + '">' + c.t + '+ ' + P(c.p) + '</span>').join('') + '</td></tr>').join('');
      }).join('');
      return '<div class="game-rec"><h3>' + head + '</h3><p class="det"><span>Pick <b>' + esc(fav) + ' ' + P(Math.max(e.win, 1 - e.win)) + '</b>, ' + (r.pickRight ? 'right' : 'wrong') + '</span><span>Predicted total ' + fmt1(e.total) + ', actual <b>' + r.total + '</b></span><span>Predicted margin ' + esc((e.margin >= 0 ? e.h : e.a) + ' by ' + Math.abs(e.margin).toFixed(1)) + '</span><span>' + (e.src === 'live' ? 'Locked before tip-off' : 'Replay: predicted with only earlier games') + '</span></p>' +
        '<div class="scroll"><table class="rec"><thead><tr><th>Player</th><th>Stat</th><th class="n">Predicted</th><th class="n">Actual</th><th class="c">Calls (filled = hit)</th></tr></thead><tbody>' + pls + '</tbody></table></div></div>';
    };
    view.innerHTML = '<section><h1 class="mast">Record</h1><p class="lede">Every prediction, graded against what happened. Predictions lock at tip-off and are never edited afterward; replays rebuild earlier games using only what was known before them.</p>' + seg +
      toc([row('Calls graded', T.calls.length.toLocaleString(), '<span>' + liveN + ' games locked before tip-off, ' + repN + ' replayed</span>'),
        ...bucketRows.map(x => row(x.b.l + ' hit', '<span data-count="' + Math.round((x.hr || 0) * 100) + '">' + pct(x.hr * x.n, x.n) + '</span>', '<span>' + x.n.toLocaleString() + ' calls averaging ' + P(x.ep) + '</span>' + bar(x.hr || 0, x.ep))),
        row('Winners picked', wHit + ' of ' + wins.length, '<span>' + pct(wHit, wins.length) + '; average stated chance ' + P(mean(wins.map(w => w.p))) + '</span>' + bar(wins.length ? wHit / wins.length : 0, mean(wins.map(w => w.p)))),
        row('Average miss on game totals', '±' + fmt1(mean(T.totals.map(t => t.miss)) || 0), '<span>' + T.totals.length + ' games</span>')], 'm') +
      '<p class="small">On each bar the line is what was predicted and the fill is what happened. When the fill ends at the line, the percentages are honest.</p></section>' +
      '<section class="inv"><h2>Called it</h2><p class="small">Coin-flip calls on the big numbers that landed: lines the model put at 40 to 55%.</p>' + toc(bold.map(callRow), 'm') + '</section>' +
      '<section><h2>Most accurate stats</h2><p class="small">Ranked by how close the stated chances came to what happened, across every graded call (at least 30). Typical miss is the average gap between the predicted and actual number.</p>' +
      toc(byStat.map(x => row(esc(x.label), '±' + (x.gap * 100).toFixed(1) + '<small>pts</small>', '<span>' + x.n.toLocaleString() + ' calls</span><span>stated ' + P(x.ep) + ', hit ' + P(x.hr) + '</span><span>typical miss ' + fmt1(x.mae) + '</span>' + bar(x.hr, x.ep))), 'm') + '</section>' +
      '<section class="inv"><h2>Game by game</h2><div class="seg" role="group" aria-label="Day">' + dates.slice(0, 10).map(d => '<button type="button" data-recday="' + d + '" aria-pressed="' + (d === day) + '">' + fmtDate(d) + '</button>').join('') + '</div>' +
      (dayGames.length ? dayGames.map(gameBlock).join('') : '<p class="lede">No graded games yet.</p>') + '</section>';
    animateIn(view);
  }

  /* ---------- ACCURACY ---------- */
  /* ---------- Accuracy page: the model blend and the learning system ---------- */
  const EST_NAME = { base: 'Recent form', flat: 'Season average', l10: 'Last 10', rate: 'Rate × minutes', prior: 'Last season', mu: 'Matchup', usg: 'Usage shift' };
  const sbar = w => '<span class="sbar">' + w.map((v, i) => v >= 0.005 ? '<i class="e' + i + '" style="width:' + (v * 100).toFixed(1) + '%" title="' + esc(EST_NAME[PB.ESTIMATORS[i]] + ' ' + Math.round(v * 100) + '%') + '"></i>' : '').join('') + '</span>';
  function ensSection(L) {
    const E = L.cal && L.cal.ens; if (!E || !E.stats) return '';
    const est = E.estimators || PB.ESTIMATORS;
    const rows = Object.entries(E.stats).filter(([f]) => L.stat.player.get(f)).sort((a, b) => (b[1].adopt - a[1].adopt) || (mean2(b[1].gains) - mean2(a[1].gains))).map(([f, e]) => {
      const w = e.adopt && E.w[f] ? E.w[f] : e.w, top = w.map((v, i) => [v, i]).sort((a, b) => b[0] - a[0]).filter(x => x[0] >= 0.05).map(([v, i]) => EST_NAME[est[i]] + ' ' + Math.round(v * 100) + '%').join(', ');
      const det = '<span>' + top + '</span><span>Log loss ' + (mean2(e.gains) >= 0 ? 'better' : 'worse') + ' by ' + Math.abs(mean2(e.gains) * 1000).toFixed(1) + ' thousandths on average; won ' + e.gains.filter(x => x > 0).length + ' of 3 splits</span><span>Checks passed ' + e.passes0 + ' → ' + e.passes1 + '; skill ' + sign(e.skill0 * 100, 2) + ' → ' + sign(e.skill1 * 100, 2) + '</span>' + sbar(w);
      return row(esc(L.stat.player.get(f).label), e.adopt ? 'Blend' : '<small>original</small>', det);
    });
    const legend = '<div class="legend">' + est.map((k, i) => '<span><i class="sw e' + i + '"></i>' + EST_NAME[k] + (k === 'rate' ? (L.lg === 'nba' ? ' (per minute)' : ' (per snap)') : '') + '</span>').join('') + '</div>';
    return '<section><h2>The models</h2><p class="lede">Seven different estimates of every player’s average: recent form, the plain season average, his last 10, his production rate times his recent ' + (L.lg === 'nba' ? 'minutes' : 'snaps') + ', last season, the matchup, and the usage shift (when teammates sit, their shots go to whoever is left, in proportion to the plays each already uses). For each stat the test learns how much to trust each one.</p>' +
      '<p class="small">A blend replaces the original model for a stat only if, on at least 2 of 3 splits of the season, it predicted unseen games better, passed at least as many accuracy checks and didn’t lose skill. ' + E.adopt.length + ' of ' + Object.keys(E.stats).length + ' stats earned it. Weights are refit every day.</p>' + legend + toc(rows, 'm') + '</section>';
  }
  const mean2 = a => a && a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
  function learnSection(L) {
    const R = L.learn, M = S.learnMeta; if (!R || !M) return '';
    const st = x => x.status === 'active' ? '<b>On</b>' : x.status === 'checked' ? 'Checked, no change needed' : 'Collecting' + (x.needDays && x.days < x.needDays ? ' (' + (x.days || 0) + ' of ' + x.needDays + ' game days)' : '');
    const prog = (n, need) => '<span class="gbar"><i style="--w:' + (Math.min(1, n / need) * 100).toFixed(1) + '%"></i></span>';
    const lab = f => esc((L.stat.player.get(f) || { label: f }).label);
    const calibRows = Object.entries(R.calib || {}).filter(([f]) => L.stat.player.get(f)).sort((a, b) => b[1].n - a[1].n).slice(0, 14).map(([f, x]) => row(lab(f), x.n.toLocaleString() + '<small>/ ' + x.need + '</small>',
      '<span>' + st(x) + (x.status === 'active' ? ': percentages reshaped by what live results showed (' + (x.c > 1 ? 'more decisive' : 'more cautious') + ')' : '') + '</span>' + (x.gain != null ? '<span>On the most recent days, the correction ' + (x.gain > 0 ? 'improves' : 'doesn’t improve') + ' log loss (' + sign(x.gain * 1000, 1) + ' thousandths)</span>' : '') + prog(x.n, x.need)));
    const CTX = { inj: 'Player on the injury report', mo: 'Teammates out', road: 'Road games', short: L.lg === 'nba' ? 'Back-to-backs' : 'Short weeks' };
    const ctxRows = Object.entries(R.ctx || {}).map(([k, x]) => row(CTX[k] || k, x.n.toLocaleString() + '<small>/ ' + x.need + '</small>',
      '<span>' + st(x) + (x.n ? ': his calls hit ' + P(x.hit) + ' where the model said ' + P(x.said) + ' (z ' + x.z.toFixed(1) + ')' : '') + '</span>' + prog(x.n, x.need)));
    const GR = { H: 'High', G: 'Good', F: 'Fair', R: 'Rough' };
    const lockRows = Object.entries(R.locks || {}).map(([g, x]) => row('Locks, ' + GR[g] + ' stats', x.n.toLocaleString() + '<small>/ ' + x.need + '</small>',
      '<span>' + (x.status === 'active' ? '<b>On</b>: the blend with Polymarket’s price is learned from results' : st(x) + ': using the fixed blend (' + ({ H: 'half', G: 'a third', F: 'a fifth', R: 'none' })[g] + ' of the model’s view)') + '</span>' + (x.z != null ? '<span>Model’s extra signal over the market so far: z ' + x.z.toFixed(1) + '</span>' : '') + prog(x.n, x.need)));
    const muRows = Object.entries(R.mu || {}).map(([f, x]) => row('Matchup flags, ' + lab(f).toLowerCase(), x.n + '<small>/ ' + x.need + '</small>', '<span>' + st(x) + (x.n ? ': flags were ' + Math.round(x.raw * 100) + '% as strong as expected' + (x.status === 'active' ? ', so their size is scaled to ' + Math.round(x.lam * 100) + '%' : '') : '') + '</span>' + prog(x.n, x.need)));
    const sw = (list, good) => list && list.length ? toc(list.map(x => row(lab(x.f), P(x.hit) + '<small>vs ' + P(x.said) + '</small>', '<span>' + x.n.toLocaleString() + ' live calls; ' + (Math.abs(x.z) < 2 ? 'on target' : x.z > 0 ? 'happening more than predicted' : 'happening less than predicted') + ' (z ' + x.z.toFixed(1) + '), calibration ±' + (x.ece * 100).toFixed(1) + '</span>')), 'm') : '<p class="small">Needs 200+ graded live calls in a stat.</p>';
    return '<section class="inv"><h2>Learning<br>from results</h2><p class="lede">Every prediction locked before tip-off is graded after the game and fed back. ' + (R.events ? R.events.toLocaleString() + ' live calls graded so far, over ' + R.days + ' days.' : 'Nothing graded yet: live predictions began this week, and each correction below switches on by itself once it has enough results.') + '</p>' +
      '<p class="small">Each correction learns from the model’s raw percentages, never from its own corrections, and switches on only when it has the sample size shown, at least ' + ((M.rules || {}).minDays || 14) + ' different game days of results (one night’s results move together), and proves itself on the most recent days. Until then the site runs exactly as tested above. Checked every refresh; last ' + esc(new Date(M.built).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })) + '.</p>' +
      '<h3>Where it’s strongest</h3>' + sw(R.strong) + '<h3>Where it misses</h3>' + sw(R.weak) +
      '<h3>Recalibration by stat</h3>' + (calibRows.length ? toc(calibRows, 'm') : '<p class="small">Each stat appears here after its first graded live game. A stat’s correction needs ' + ((M.rules || {}).calib || {}).minN + ' graded calls and has to beat the uncorrected numbers on the most recent 30% of days.</p>') + '<h3>Situations</h3>' + toc(ctxRows, 'm') +
      (L.lg === 'nba' || (R.props || 0) ? '<h3>Locks against Polymarket</h3><p class="small">Every priced prop is saved at tip-off and graded, ' + (R.props || 0).toLocaleString() + ' so far.</p>' + toc(lockRows, 'm') : '') +
      (muRows.length ? '<h3>Matchup flags</h3>' + toc(muRows, 'm') : '') + '</section>';
  }
  function renderAccuracy(L) {
    const c = L.cal;
    if (!c) { view.innerHTML = '<section><h1 class="mast">Accuracy</h1><p class="lede">The accuracy test hasn’t run on this data yet.</p></section>'; return; }
    const stats = Object.entries(c.stats).map(([f, s]) => ({ f, s, st: L.stat.player.get(f), rel: PB.reliability(s) })).filter(x => x.st).sort((a, b) => a.rel.miss - b.rel.miss);
    const t = c.team, m = c.market, games = [];
    if (m) games.push(row('Win chance, market spread', '±' + (m.fitGrade.ece * 100).toFixed(1), '<span>' + m.fitGames.toLocaleString() + ' games, 2005–2025</span><span>this season ±' + (m.test.ece * 100).toFixed(1) + ' on ' + m.test.n + ' games</span>'));
    if (t) games.push(row('Win chance, team model', '±' + (t.test.win.ece * 100).toFixed(1), '<span>' + t.test.win.n + ' test games</span><span>' + (t.test.win.skill * 100).toFixed(0) + '% better than always picking the home team (Brier score)</span>'));
    if (t) games.push(row('Over/under on totals', '±' + (t.test.total.ece * 100).toFixed(1), '<span>' + t.test.total.n + ' test lines</span>'));
    view.innerHTML = '<section><h1 class="mast">Accuracy</h1><p class="lede">Every percentage here was put on trial. The season was replayed one day at a time, each game predicted with only what was known before it, then checked against what happened.</p>' +
      '<p class="small"><a href="#' + L.lg + '-record">See every prediction graded on the Record page</a></p><p>The number on each row is the average gap, in percentage points, between what the model said and what happened. ±2 means that when it said 60%, it happened about 58 to 62% of the time. Settings were fit on the early part of the season and graded on the rest, at three different cut points; the worst of the three is shown.</p>' +
      '<div class="legend"><span><b>High</b> passed every check: within 3, no band off by more than 7, better than the player’s own hit rate</span><span><b>Good</b> within 5</span><span><b>Fair</b> within 8</span><span><b>Rough</b> beyond 8</span></div></section>' +
      '<section class="inv"><h2>Player stats</h2>' + toc(stats.map(x => row(esc(x.st.label), '±' + (x.rel.miss * 100).toFixed(1) + '<small>' + x.rel.grade + '</small>', '<span>' + x.s.test.n.toLocaleString() + ' tested lines</span><span>' + x.s.passes + ' of 3 checks passed</span><span>' + (x.s.test.skill > 0 ? 'beats his own hit rate' : 'no better than his own hit rate') + '</span>')), 'm') + '</section>' +
      '<section><h2>Games</h2>' + toc(games, 'm') + '</section>' +
      ensSection(L) + learnSection(L) +
      '<section class="inv"><h2>How a prediction<br>is built</h2><p class="lede">Several estimates of his average, blended where the blend proved better (above), adjusted for teammates who may sit. The spread of outcomes comes from the player’s own game log, recalibrated with what the test learned, then corrected by what live results have taught it, once they have.</p>' +
      '<p>Chance of playing comes from injury-report history: Out 0.1%, Doubtful 0.9%, Questionable 67%, Probable 95%, from about 30,000 NFL listings (2016–2025) checked against snap counts. The NBA has no report history in this data, so it uses the same rates. Opponent, home/road, rest and head-to-head adjustments were tested and made predictions less accurate, so they are left out of the numbers. Last run ' + fmtDate(c.built.slice(0, 10)) + '.</p></section>';
  }

  /* ---------- events ---------- */
  document.addEventListener('click', e => {
    const b = e.target.closest('button,[data-lg]'); if (!b) return;
    const L = S.L[S.lg];
    if (b.dataset.lg) { e.preventDefault(); const page = (location.hash.match(/^#(?:nba|nfl)-(games|matchups|locks|record|proof|teams|players|accuracy)/) || [])[1]; go(b.dataset.lg + (page ? '-' + page : '')); return; }
    if (b.dataset.sort) { sortTable(b.dataset.sort, b.dataset.k); return; }
    if (b.dataset.split) {
      const sp = b.dataset.split === 'q' ? S.Q[S.lg].split : S.pageSplit;
      sp[b.dataset.key] = b.dataset.v;
      if (b.dataset.split === 'q') { S.split = Object.assign({}, sp); renderBuilder(L); renderResult(L); } else route();
      return;
    }
    if (b.dataset.ex) { $('#q').value = b.dataset.ex; runText(b.dataset.ex); return; }
    if (b.dataset.fact != null) { const f = S.facts[S.lg][+b.dataset.fact]; S.Q[S.lg] = JSON.parse(JSON.stringify(Object.assign({}, f.Q, { limit: 10 }))); $('#q').value = ''; $('#parsenote').textContent = ''; renderBuilder(L); renderResult(L); $('#result').scrollIntoView({ block: 'start' }); return; }
    if (b.id === 'morefacts') { renderFacts(L, true); return; }
    if (b.dataset.rec) { S.recSrc = b.dataset.rec; renderRecord(L); return; }
    if (b.dataset.pfgame != null) { const el = document.getElementById('pf-' + b.dataset.pfgame); if (el) el.toggleAttribute('hidden'); b.setAttribute('aria-expanded', el && !el.hidden); return; }
    if (b.dataset.mus || b.dataset.mut) { if (b.dataset.mus) S.muSide = b.dataset.mus; if (b.dataset.mut) S.muStat = b.dataset.mut; const y = window.scrollY; renderMatchups(L).then(() => window.scrollTo(0, y)); return; }
    if (b.dataset.recday) { S.recDay = b.dataset.recday; const y = window.scrollY; renderRecord(L).then(() => window.scrollTo(0, y)); return; }
    if (b.dataset.pstat) {
      const pi = L.pidIndex.get(location.hash.split('player-')[1]); S.selStat[pi] = b.dataset.pstat;
      const next = L.next.map((g, i) => [g, i]).find(([g]) => g.h === L.players[pi].t || g.a === L.players[pi].t);
      renderProjection(L, S.H[S.lg], pi, next[0], next[1]);
      if (matchMedia('(max-width: 900px)').matches) document.getElementById('why').scrollIntoView({ block: 'start' });
    }
  });
  document.addEventListener('change', e => {
    const el = e.target, L = S.L[S.lg];
    if (el.dataset.b) {
      const Q = S.Q[S.lg], k = el.dataset.b.slice(2), v = el.value;
      if (k === 'subject') { Q.subject = v; if (v === 'players') { Q.ctx = null; if (!L.stat.player.has(Q.stat)) Q.stat = L.C.defaultStat(Q.pos); if (Q.pos === 'ALL') delete Q.pos; } else { Q.ctx = 'own'; if (!L.stat.team.has(Q.stat)) Q.stat = 'pts'; Q.team = null; if (Q.mode === 'p36') Q.mode = 'pg'; } }
      else if (k === 'ctx') { Q.ctx = v; if (v === 'pos') { Q.pos = Q.pos && Q.pos !== 'ALL' ? Q.pos : (L.lg === 'nba' ? 'PG' : 'WR'); if (!L.stat.player.has(Q.stat) || L.stat.player.get(Q.stat).nov) Q.stat = L.C.defaultStat(Q.pos); } else { if (!L.stat.team.has(Q.stat)) Q.stat = 'pts'; if (v === 'allowed' && L.stat.team.get(Q.stat).own) Q.stat = 'pts'; } }
      else if (k === 'pos') Q.pos = v;
      else if (k === 'stat') Q.stat = v;
      else if (k === 'team') Q.team = v === '' ? null : +v;
      else if (k === 'order') Q.order = v;
      else if (k === 'mode') Q.mode = v;
      else if (k === 'limit') Q.limit = +v;
      delete Q.focus;
      renderBuilder(L); renderResult(L); return;
    }
    if (el.id === 'ppos' || el.id === 'pteam') { S.pf[el.id === 'ppos' ? 'pos' : 'team'] = el.value; listPlayers(L); }
  });
  document.addEventListener('input', e => {
    const el = e.target, L = S.L[S.lg];
    if (el.id === 'pq') { S.pf.q = el.value; listPlayers(L); }
    if (el.id === 'totline') totUpdate(L, el);
    if (el.id === 'lineval') {
      const form = el.closest('form'), pi = +form.dataset.pi, f = form.dataset.f, v = parseFloat(el.value); if (!isFinite(v)) return;
      S.line[pi + f] = v;
      const next = L.next.find(g => g.h === L.players[pi].t || g.a === L.players[pi].t);
      const o = PB.playerOutlook(L, S.H[S.lg], pi, next, [f]); const s = o.pr && o.pr.stats[0]; if (!s) return;
      form.querySelector('output').innerHTML = lineOut(s, v, o.play);
      const rows = L.playerRows[pi], vsOpp = PB.career(L, S.H[S.lg], pi).filter(r => r.o === o.pr.opp);
      const hit = arr => arr.length ? arr.filter(r => (r[f] || 0) > v).length + ' of ' + arr.length : '–';
      $('#hitline').textContent = 'Went over ' + v + ': ' + hit(rows) + ' games this season, ' + hit(rows.slice(-10)) + ' of his last 10, ' + hit(vsOpp) + ' career games vs ' + L.teams[o.pr.opp].a + '.';
    }
  });
  document.addEventListener('submit', e => { e.preventDefault(); if (e.target.id === 'askf') runText($('#q').value); });
  async function runText(text) {
    if (!text.trim()) return;
    const ready = {}; ready[S.lg] = S.L[S.lg];
    const other = S.lg === 'nba' ? 'nfl' : 'nba';
    if (!S.L[other]) { try { await loadLeague(other); } catch (e) { } }
    if (S.L[other]) ready[other] = S.L[other];
    const r = PB.parse(ready, text, S.lg);
    if (r.needLeague) return;
    const want = r.Q?.league || r.league;
    S.lastText = S.lastText || {}; S.lastText[want] = text;
    if (r.goto) { S.pageSplit = Object.assign({ win: 'season', venue: 'all', rest: 'any' }, r.split); go(r.league + '-' + r.goto + '-' + (r.goto === 'team' ? S.L[r.league].teams[r.id].a.toLowerCase() : S.L[r.league].pids[r.id])); return; }
    S.Q[r.Q.league] = r.Q;
    if (r.Q.league !== S.lg) { go(r.Q.league); return; }
    $('#parsenote').textContent = 'Read as the sentence below. Change any part of it.';
    renderBuilder(S.L[S.lg]); renderResult(S.L[S.lg]);
  }
  window.addEventListener('scroll', () => document.querySelector('header').style.borderBottomColor = window.scrollY > 8 ? 'var(--fg)' : 'transparent', { passive: true });
  window.addEventListener('hashchange', route);
  route();
}
