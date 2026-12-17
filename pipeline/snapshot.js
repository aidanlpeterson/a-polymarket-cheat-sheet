/* Prediction ledger.
   Live: every upcoming game is (re)predicted on each run until it tips off; after tip-off its entry is frozen,
   so the Record page grades exactly what the site showed before the game.
   Replay: past games are predicted with only the data from before their date (and the players who sat,
   standing in for that day's injury report), clearly marked as replays.
   Usage: node snapshot.js SITE_DIR [REPLAY_DAYS]   -> updates SITE_DIR/data/ledger.json */
'use strict';
const fs = require('fs'), path = require('path');
const SITE = process.argv[2], REPLAY_DAYS = +(process.argv[3] || 10);
global.window = {};
eval(fs.readFileSync(path.join(SITE, 'core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(SITE, 'model.js'), 'utf8') + '\nglobal.PB = PB;');
const read = f => JSON.parse(fs.readFileSync(path.join(SITE, 'data', f)));
const r1 = x => Math.round(x * 10) / 10, r3 = x => Math.round(x * 1000) / 1000;
// one file per league per day (data/ledger/nba-2026-12-15.json) so each run touches only a few small files
const LDIR = path.join(SITE, 'data', 'ledger');
fs.mkdirSync(LDIR, { recursive: true });
const ledger = { nba: {}, nfl: {} };
fs.readdirSync(LDIR).filter(f => /^(nba|nfl)-\d{4}-\d\d-\d\d\.json$/.test(f)).forEach(f => Object.assign(ledger[f.slice(0, 3)], JSON.parse(fs.readFileSync(path.join(LDIR, f)))));
const before = JSON.stringify(ledger);
const cal = read('calibration.json'), inj = read('injuries.json');
const LEARN = fs.existsSync(path.join(SITE, 'data', 'learning.json')) ? read('learning.json') : {};
const MMOD = fs.existsSync(path.join(SITE, 'data', 'matchup_model.json')) ? read('matchup_model.json') : null;
const setup = (L, lg) => { L.cal = cal[lg]; if (cal.value) L.cal.value = cal.value; L.learn = LEARN[lg] || null; if (MMOD) { L.mm = MMOD[lg]; L.mmMeta = MMOD; } PB.setInjuries(L, inj[lg]); return L; };
const now = Date.now();

function truncate(D, day) {
  const keep = new Set(D.games.map((g, i) => g.d < day ? i : -1).filter(i => i >= 0));
  const cut = t => ({ f: t.f, r: t.r.filter(r => keep.has(r[0])) });
  const prev = D.games.filter(g => g.d < day).map(g => g.d).sort();
  return Object.assign({}, D, { tl: cut(D.tl), pl: cut(D.pl), asof: prev[prev.length - 1], next: [] });
}
const keyOf = (L, g) => g.d + ':' + L.teams[g.a].a + '@' + L.teams[g.h].a;

function entry(L, H, g, src, opt = {}) {
  const O = PB.gameOdds(L, H, g);
  const e = { d: g.d, t: g.t || null, h: L.teams[g.h].a, a: L.teams[g.a].a, src, made: new Date(now).toISOString(),
    win: r3(O.win), wsrc: O.winSrc, margin: r1(O.margin), total: r1(O.total), players: [] };
  if (g.sp != null) e.mkt = { sp: g.sp, tot: g.tot };
  [g.a, g.h].forEach(ti => {
    let ids = PB.teamPlayers(L, ti);
    if (opt.played) ids = ids.filter(i => opt.played.has(i));
    ids.forEach(pi => {
      const o = PB.playerOutlook(L, H, pi, g, PB.ledgerStats(L, pi), opt.gate || {});
      if (!o.pr) return;
      const st = opt.gate && opt.gate.inj === false ? null : PB.status(L, pi);
      const s = {}, raw = {};
      o.pr.stats.forEach(x => { s[x.f] = [r1(x.proj)].concat(...x.calls.map(c => [c.t, r3(c.p)])); if (x.learned) raw[x.f] = x.calls.map(c => r3(x.pGEraw(c.t))); });
      const c0 = (o.pr.stats[0] || {}).cx || {};
      const cx = { i: c0.inj || 0, r: c0.road || 0, b: c0.short || 0, m: o.pr.stats.filter(x => x.cx && x.cx.mo).map(x => x.f) };
      e.players.push(Object.assign({ p: String(L.pids[pi]), n: L.players[pi].n, tm: L.teams[ti].a, pl: opt.gate && opt.gate.inj === false ? null : r3(o.play), st: st && st.st !== 'cleared' ? st.st : null, rel: Object.fromEntries(o.pr.stats.map(x => [x.f, x.rel.grade[0]])), s, cx },
        Object.keys(raw).length ? { r: raw } : {}));
    });
  });
  return e;
}

['nba', 'nfl'].forEach(lg => {
  const D = read(lg + '.json'), H = PB.buildHist(lg, read(lg + '_hist.json'));
  const L = setup(PB.prepare(D), lg);
  const book = ledger[lg] = ledger[lg] || {};
  let live = 0, frozen = 0, rep = 0;
  // live predictions for games that haven't started
  L.next.forEach(g => {
    const k = keyOf(L, g), started = g.t && Date.parse(g.t) <= now;
    if (started) { frozen++; return; }
    if (book[k] && book[k].src === 'live' && book[k].t && Date.parse(book[k].t) <= now) { frozen++; return; }
    book[k] = entry(L, H, g, 'live'); live++;
  });
  // replays for recent completed games that have no locked live prediction
  const days = [...new Set(D.games.map(g => g.d))].sort();
  const lastDay = days[days.length - 1];
  const window = lg === 'nba' ? REPLAY_DAYS : REPLAY_DAYS * 3;
  const since = new Date(Date.parse(lastDay) - window * 864e5).toISOString().slice(0, 10);
  const plF = D.pl.f, gi = plF.indexOf('g'), pIdx = plF.indexOf('p'), tIdx = plF.indexOf('t');
  days.filter(d => d > since).forEach(day => {
    const todays = D.games.map((g, i) => [g, i]).filter(([g]) => g.d === day);
    const missing = todays.filter(([g]) => { const k = day + ':' + D.teams[g.a].a + '@' + D.teams[g.h].a; return !book[k]; });
    if (!missing.length) return;
    const L2 = PB.prepare(truncate(D, day)); L2.cal = cal[lg]; if (MMOD) { L2.mm = MMOD[lg]; L2.mmMeta = MMOD; }
    missing.forEach(([g, gix]) => {
      const rows = D.pl.r.filter(r => r[gi] === gix);
      const played = new Set(rows.map(r => r[pIdx]));
      const absent = new Set(L2.players.map((q, i) => i).filter(i => (L2.players[i].t === g.h || L2.players[i].t === g.a) && !played.has(i)));
      book[keyOf(L2, g)] = entry(L2, H, { d: g.d, h: g.h, a: g.a, hr: g.hr, ar: g.ar, sp: g.sp, tot: g.tot }, 'replay', { played, gate: { inj: false, absent } });
      rep++;
    });
  });
  console.log(lg, 'live', live, 'frozen', frozen, 'replays added', rep, 'entries', Object.keys(book).length);
});
const index = {};
['nba', 'nfl'].forEach(lg => {
  const byDay = {};
  Object.entries(ledger[lg]).forEach(([k, e]) => (byDay[e.d] = byDay[e.d] || {})[k] = e);
  index[lg] = Object.keys(byDay).sort();
  Object.entries(byDay).forEach(([d, entries]) => {
    const f = path.join(LDIR, lg + '-' + d + '.json'), txt = JSON.stringify(entries);
    if (!fs.existsSync(f) || fs.readFileSync(f, 'utf8') !== txt) fs.writeFileSync(f, txt);
  });
});
fs.writeFileSync(path.join(LDIR, 'index.json'), JSON.stringify(Object.assign(index, { updated: new Date(now).toISOString() })));
console.log('ledger days', index.nba.length, 'nba,', index.nfl.length, 'nfl');

/* ---------- Locks of the day ----------
   Every side of every Polymarket market for the next slate gets a chance from the model, blended toward the market:
   game markets by the weights the closing-line test earned (none if the model showed no edge there), player props
   partway by the stat's tested reliability. Value = blended chance against the price you'd pay (ask plus fee).
   The five best by Kelly fraction (edge relative to price), at most two per game and one per player.
   A pick freezes when its game tips off; open slots refill from games that haven't started. */
const markets = fs.existsSync(path.join(SITE, 'data', 'markets.json')) ? read('markets.json') : null;
const VAL = (cal.value || {});
const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').trim();
const sigm = x => 1 / (1 + Math.exp(-x)), lgt = p => { const c = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return Math.log(c / (1 - c)); };
function findMarket(L, lg, g) {
  if (!markets || !markets[lg]) return null;
  const a = L.teams[g.a].a, h = L.teams[g.h].a, d0 = Date.parse(g.d);
  const k = Object.keys(markets[lg]).find(k => k.endsWith(':' + a + '@' + h) && Math.abs(Date.parse(k.slice(0, 10)) - d0) <= 864e5);
  return k ? markets[lg][k] : null;
}
let PROPS = null;
function candidates(L, H, lg, g) {
  const mk = findMarket(L, lg, g); if (!mk) return [];
  const O = PB.gameOdds(L, H, g), V = VAL[lg] || {}, out = [];
  const hA = L.teams[g.h].a, aA = L.teams[g.a].a, key = keyOf(L, g);
  const sd = lg === 'nba' ? 13 : 13.5, tsd = lg === 'nba' ? 18 : 14;
  // our chance against Polymarket's own number (the midpoint of its book); the buy-now price is kept for reference
  const side = (o) => {
    if (o.price == null || o.price < 0.05 || o.price > 0.95) return;
    const mid = Math.round(o.pm * 100) / 100, edge = o.p - mid;
    out.push(Object.assign(o, { cost: o.price, mid, limit: mid, edge: +(o.p - o.price).toFixed(4), edgeL: +edge.toFixed(4), evL: +(o.p / mid - 1).toFixed(4),
      check: o.modelP != null && Math.abs(o.modelP - o.pm) >= 0.15, game: key, gameT: g.t || null }));
  };
  const tight = m => m && m.bid != null && m.ask != null && m.ask - m.bid <= 0.15;
  // moneyline
  if (V.ml && V.ml.use && tight(mk.ml)) {
    const pm0 = (mk.ml.bid + mk.ml.ask) / 2, homeFirst = mk.ml.team === hA, pmH = homeFirst ? pm0 : 1 - pm0;
    const pH = sigm(V.ml.b[0] + V.ml.b[1] * lgt(pmH) + V.ml.b[2] * (lgt(PB.Phi(O.margin / sd)) - lgt(pmH)));
    const pFirst = homeFirst ? pH : 1 - pH;
    [[mk.ml.team, pFirst, mk.ml.ask, pm0], [mk.ml.other, 1 - pFirst, 1 - mk.ml.bid, 1 - pm0]].forEach(([t, p, price, pm]) => side({ type: 'ml', team: t, proj: r1(t === hA ? O.margin : -O.margin), p: +p.toFixed(4), price, pm: +pm.toFixed(4), modelP: +(t === hA ? PB.Phi(O.margin / sd) : 1 - PB.Phi(O.margin / sd)).toFixed(4),
      label: L.teams[t === hA ? g.h : g.a].nick + ' to win', why: 'Model has ' + (O.margin >= 0 ? hA : aA) + ' by ' + Math.abs(O.margin).toFixed(1) + '; Polymarket prices ' + t + ' at ' + Math.round(pm * 100) + '%' }));
  }
  // spreads
  if (V.spread && V.spread.use) mk.spreads.filter(tight).forEach(s => {
    const homeLine = s.team === hA ? s.line : -s.line, pm0 = (s.bid + s.ask) / 2, pmH = s.team === hA ? pm0 : 1 - pm0;
    const pH = sigm(V.spread.b[0] + V.spread.b[1] * lgt(pmH) + V.spread.b[2] * (O.margin + homeLine) / sd);
    const pFirst = s.team === hA ? pH : 1 - pH, other = s.team === hA ? aA : hA, oLine = -s.line;
    const fmtL = l => (l > 0 ? '+' : '') + l;
    [[s.team, s.line, pFirst, s.ask, pm0], [other, oLine, 1 - pFirst, 1 - s.bid, 1 - pm0]].forEach(([t, l, p, price, pm]) => side({ type: 'spread', team: t, line: l, proj: r1(t === hA ? O.margin : -O.margin), p: +p.toFixed(4), price, pm: +pm.toFixed(4),
      label: L.teams[t === hA ? g.h : g.a].nick + ' ' + fmtL(l), why: 'Model margin ' + (O.margin >= 0 ? hA + ' by ' : aA + ' by ') + Math.abs(O.margin).toFixed(1) + ' against a line of ' + t + ' ' + fmtL(l) }));
  });
  // totals
  if (V.total && V.total.use) mk.totals.filter(tight).forEach(s => {
    const pm = (s.bid + s.ask) / 2, pO = sigm(V.total.b[0] + V.total.b[1] * lgt(pm) + V.total.b[2] * (O.total - s.line) / tsd);
    [['Over', pO, s.ask, pm], ['Under', 1 - pO, 1 - s.bid, 1 - pm]].forEach(([w, p, price, pmm]) => side({ type: 'total', pick: w, line: s.line, proj: r1(O.total), p: +p.toFixed(4), price, pm: +pmm.toFixed(4),
      label: w + ' ' + s.line + ' total points', why: 'Model total ' + O.total.toFixed(1) + ' against ' + s.line }));
  });
  // player props (chance he plays included: a player who sits resolves "No")
  const W = VAL.props || {};
  const roster = new Map(); [g.a, g.h].forEach(t => L.players.forEach((p, i) => { if (p.t === t && L.playerRows[i].length) roster.set(plain(p.n), i); }));
  const byLast = new Map(); roster.forEach((i, n) => { const ln = n.split(' ').pop(); byLast.set(ln, byLast.has(ln) ? -1 : i); });
  const outs = new Map();
  mk.props.filter(tight).forEach(pr => {
    const n = plain(pr.player); let pi = roster.get(n); if (pi == null) { const c = byLast.get(n.split(' ').pop()); if (c != null && c >= 0) pi = c; }
    if (pi == null) return;
    if (!outs.has(pi)) outs.set(pi, PB.playerOutlook(L, H, pi, g, ['pts', 'reb', 'ast', 'tpm', 'stl', 'blk']));
    const o = outs.get(pi); if (!o.pr) return;
    const s = o.pr.stats.find(x => x.f === pr.stat); if (!s) return;
    const pm = (pr.bid + pr.ask) / 2, pModel = o.play * s.pOver(pr.line);
    // every priced prop is saved (frozen at tip-off) so learn.js can grade the market against the model
    if (PROPS) PROPS.set(key + '|' + L.pids[pi] + '|' + pr.stat + '|' + pr.line, { g: key, t: g.t || null, p: String(L.pids[pi]), f: pr.stat, l: pr.line, pm: r3(pm), mp: r3(pModel), rel: s.rel.grade[0], play: r3(o.play) });
    // how far the model moves the market: learned from graded props once there are enough, else the fixed blend
    const lk = L.learn && L.learn.locks && L.learn.locks[s.rel.grade[0]];
    let p;
    if (lk && lk.status === 'active') p = sigm(lk.a + lk.b * lgt(pm) + lk.c * (lgt(pModel) - lgt(pm)));
    else { const w = W[s.rel.grade] ?? 0; if (!w) return; p = pm + w * (pModel - pm); }
    const lab = L.stat.player.get(pr.stat).label.toLowerCase(), nm = L.players[pi].n;
    const whyFor = (dir, mp) => 'Predicted ' + s.proj.toFixed(1) + ' (season ' + s.seasonAvg.toFixed(1) + ', last 5 ' + s.last5.toFixed(1) + '); model ' + Math.round(mp * 100) + '% ' + dir + (o.play < 0.99 ? ', counting a ' + Math.round(o.play * 100) + '% chance he plays' : '') + (o.gate.minNote ? '. ' + o.gate.minNote : '') + (o.gate.matesNote ? '. ' + o.gate.matesNote.split(';')[0] : '');
    [['Over', p, pr.ask, pm, pModel], ['Under', 1 - p, 1 - pr.bid, 1 - pm, 1 - pModel]].forEach(([w2, q, price, pmm, mp]) => side({ type: 'prop', player: String(L.pids[pi]), name: nm, stat: pr.stat, pick: w2, line: pr.line, proj: r1(s.proj), p: +q.toFixed(4), price, pm: +pmm.toFixed(4), modelP: +mp.toFixed(4), rel: s.rel.grade,
      label: nm + ' ' + w2.toLowerCase() + ' ' + pr.line + ' ' + lab, why: whyFor(w2.toLowerCase(), mp) }));
  });
  return out;
}
['nba', 'nfl'].forEach(lg => {
  if (!markets) return;
  const D = read(lg + '.json'), H = PB.buildHist(lg, read(lg + '_hist.json'));
  const L = setup(PB.prepare(D), lg);
  const upcoming = L.next.filter(g => !g.t || Date.parse(g.t) > now);
  const day = (L.next.find(g => !g.t || Date.parse(g.t) > now - 4 * 3600e3) || {}).d; if (!day) return;
  const f = path.join(LDIR, 'locks-' + lg + '-' + day + '.json');
  const prev = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : { picks: [] };
  const frozen = prev.picks.filter(p => p.gameT && Date.parse(p.gameT) <= now);
  const PF = path.join(SITE, '..', 'pipeline', 'cache', 'props', lg + '-' + day + '.json');
  fs.mkdirSync(path.dirname(PF), { recursive: true });
  const saved = fs.existsSync(PF) ? JSON.parse(fs.readFileSync(PF)) : {};
  PROPS = new Map();
  const all = upcoming.filter(g => g.d === day).flatMap(g => candidates(L, H, lg, g));
  // keep what was saved for games already under way (frozen at tip-off); replace the rest with the latest prices
  const keep = Object.fromEntries(Object.entries(saved).filter(([, x]) => x.t && Date.parse(x.t) <= now));
  PROPS.forEach((x, k) => { if (!keep[k]) keep[k] = x; });
  if (PROPS.size || Object.keys(saved).length) fs.writeFileSync(PF, JSON.stringify(keep));
  PROPS = null;
  if (process.env.DUMP) fs.writeFileSync(process.env.DUMP + '-' + lg + '.json', JSON.stringify(all));
  // locks: good odds only (55%+ by the blended chance), ranked by the edge at a limit-order price, at least 2 points
  const MIN_P = 0.55, MIN_EDGE = 0.01;
  const pool = all.filter(c => c.p >= MIN_P && c.edgeL >= MIN_EDGE).sort((a, b) => b.edgeL - a.edgeL || b.p - a.p);
  const picks = frozen.slice(), perGame = {}, used = new Set();
  picks.forEach(p => { perGame[p.game] = (perGame[p.game] || 0) + 1; used.add(p.player || p.game + p.type); });
  for (const c of pool) {
    if (picks.length >= 5) break;
    const who = c.player || c.game + c.type;
    if ((perGame[c.game] || 0) >= 2 || used.has(who)) continue;
    picks.push(Object.assign(c, { made: new Date(now).toISOString(), lockedAt: c.limit })); perGame[c.game] = (perGame[c.game] || 0) + 1; used.add(who);
  }
  // biggest disagreements: model alone against the market midpoint, our side 50%+, one per player
  const seenG = new Set();
  const gaps = all.filter(c => c.type === 'prop' && c.modelP >= 0.5).sort((a, b) => (b.modelP - b.pm) - (a.modelP - a.pm))
    .filter(c => { if (seenG.has(c.player)) return false; seenG.add(c.player); return true; }).slice(0, 8);
  const doc = { day, made: new Date(now).toISOString(), priced: all.length, rule: { minP: MIN_P, minEdge: MIN_EDGE }, picks, gaps };
  fs.writeFileSync(f, JSON.stringify(doc));
  const ix = JSON.parse(fs.readFileSync(path.join(LDIR, 'index.json'))); ix.locks = ix.locks || {};
  // every day that has a saved locks file (the ledger step rewrites this index, so rebuild it from disk)
  ix.locks[lg] = fs.readdirSync(LDIR).filter(x => x.startsWith('locks-' + lg + '-') && x.endsWith('.json')).map(x => x.slice(6 + lg.length + 1, -5)).sort();
  fs.writeFileSync(path.join(LDIR, 'index.json'), JSON.stringify(ix));
  console.log(lg, 'locks for', day, ':', pool.length, 'qualify;', picks.map(p => p.label + ' p' + p.p + ' limit ' + p.limit + ' edge ' + p.edgeL).join(' | '));
});
