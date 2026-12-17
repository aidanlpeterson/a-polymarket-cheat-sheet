/* Matchups of the week.
   For every game in the next 7 days: what each defense gives up to each position group (relative to what those players
   usually do), against what each player is good at and how he is playing now (see model.js, matchup_model.json).
   Flags only where the five-season test says the matchup matters (|expected boost| >= 12%, driven by the opponent,
   on a stat/side that passed). Each flag is compared with Polymarket's prop prices for the same player and stat:
   where the market sets his line, our matchup-adjusted chance at that line, and whether the market has priced it in.
   Flags are re-computed every run until tip-off, then frozen, then graded after the game.
   Usage: node matchups.js SITE_DIR      -> SITE_DIR/data/matchups.json and data/ledger/mu-<lg>-<day>.json */
'use strict';
const fs = require('fs'), path = require('path');
const SITE = process.argv[2];
global.window = {};
eval(fs.readFileSync(path.join(SITE, 'core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(SITE, 'model.js'), 'utf8') + '\nglobal.PB = PB;');
const read = f => JSON.parse(fs.readFileSync(path.join(SITE, 'data', f)));
const LDIR = path.join(SITE, 'data', 'ledger');
fs.mkdirSync(LDIR, { recursive: true });
const r1 = x => x == null ? null : Math.round(x * 10) / 10, r3 = x => x == null ? null : Math.round(x * 1000) / 1000;
const now = Date.now(), nowIso = new Date(now).toISOString();
const MM = read('matchup_model.json'), cal = read('calibration.json'), inj = read('injuries.json');
const LEARN = fs.existsSync(path.join(SITE, 'data', 'learning.json')) ? read('learning.json') : {};
const markets = fs.existsSync(path.join(SITE, 'data', 'markets.json')) ? read('markets.json') : null;
const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').trim();
const keyOf = (L, g) => g.d + ':' + L.teams[g.a].a + '@' + L.teams[g.h].a;
const WEEK = 7 * 864e5;

function findMarket(L, lg, g) {
  if (!markets || !markets[lg]) return null;
  const a = L.teams[g.a].a, h = L.teams[g.h].a, d0 = Date.parse(g.d);
  const k = Object.keys(markets[lg]).find(k => k.endsWith(':' + a + '@' + h) && Math.abs(Date.parse(k.slice(0, 10)) - d0) <= 864e5);
  return k ? markets[lg][k] : null;
}
// Polymarket's ladder for one player and stat -> the line it prices at 50% (interpolated), and its most central line
function marketView(mk, L, pi, f) {
  if (!mk || !mk.props) return null;
  const want = plain(L.players[pi].n), last = want.split(' ').pop();
  let lines = mk.props.filter(p => p.stat === f && p.bid != null && p.ask != null && p.ask - p.bid <= 0.15 && plain(p.player) === want);
  if (!lines.length) lines = mk.props.filter(p => p.stat === f && p.bid != null && p.ask != null && p.ask - p.bid <= 0.15 && plain(p.player).split(' ').pop() === last && plain(p.player)[0] === want[0]);
  if (!lines.length) return null;
  const pts = lines.map(p => ({ l: p.line, mid: (p.bid + p.ask) / 2, bid: p.bid, ask: p.ask, liq: Math.round(p.liq || 0) })).sort((a, b) => a.l - b.l);
  let med = null;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1];
    if (a.mid >= 0.5 && b.mid <= 0.5 && a.mid !== b.mid) { med = a.l + (a.mid - 0.5) / (a.mid - b.mid) * (b.l - a.l); break; }
  }
  if (med == null && pts.length === 1) med = null;
  const main = pts.reduce((b, x) => Math.abs(x.mid - 0.5) < Math.abs(b.mid - 0.5) ? x : b, pts[0]);
  return { lines: pts.map(x => [x.l, r3(x.mid)]), med: r1(med), main: { l: main.l, mid: r3(main.mid), bid: main.bid, ask: main.ask, liq: main.liq },
    above: med == null && pts.every(x => x.mid > 0.5) ? pts[pts.length - 1].l : null, below: med == null && pts.every(x => x.mid < 0.5) ? pts[0].l : null };
}

function entriesFor(L, H, lg, g) {
  const out = [], key = keyOf(L, g), mk = findMarket(L, lg, g);
  const stats = PB.matchupStats(L);
  if (!stats.length) return out;
  const C = L.cal || {}, cfg = C.cfg || PB.MODEL[lg];
  [g.a, g.h].forEach(ti => PB.teamPlayers(L, ti).forEach(pi => {
    const play = PB.playChance(L, pi); if (play < 0.1) return;
    const ms = stats.map(f => PB.matchupFor(L, pi, g, f)).filter(m => m && m.flag);
    if (!ms.length) return;
    const o = PB.playerOutlook(L, H, pi, g, ms.map(m => m.f));
    const st = PB.status(L, pi);
    ms.forEach(m => {
      const s = o.pr && o.pr.stats.find(x => x.f === m.f);
      const e = { k: key + ':' + L.pids[pi] + ':' + m.f, g: key, d: g.d, t: g.t || null, p: String(L.pids[pi]), n: L.players[pi].n, tm: L.teams[L.players[pi].t].a, opp: L.teams[m.opp].a,
        home: g.h === L.players[pi].t ? 1 : 0, f: m.f, flag: m.flag, boost: r3(m.boost), boost0: r3(m.boost0), oppPart: r3(m.oppPart), formPart: r3(m.formPart), B: r1(m.B), L5: r1(m.L5),
        O: r3(m.O), oN: m.oN, rank: m.rank, of: m.of, grp: m.grp, top: m.top ? 1 : 0, gp: m.n,
        proj: s ? r1(s.proj) : null, play: r3(play), st: st && st.st !== 'cleared' ? st.st : null };
      // market check (NBA props): matchup-adjusted chance at Polymarket's most central line, against its price
      const mv = lg === 'nba' ? marketView(mk, L, pi, m.f) : null;
      if (mv && s) {
        const c = C.stats && C.stats[m.f];
        const mates = (o.gate.adj && o.gate.adj[m.f] ? o.gate.adj[m.f].f : 1) * (o.gate.minF || 1);
        const P1 = PB.predict(s, cfg, c || {}, mates, 1 + m.boost), P0 = PB.predict(s, cfg, c || {}, mates, 1);
        const over1 = play * P1.pOver(mv.main.l), over0 = play * P0.pOver(mv.main.l);
        const fav = m.flag === 'fav';
        const pSide = fav ? over1 : 1 - over1, p0Side = fav ? over0 : 1 - over0, mid = fav ? mv.main.mid : 1 - mv.main.mid;
        // judged in chance terms at the same line (a market line is a median, a season average is a mean):
        //   priced   - Polymarket already gives at least half of the matchup's lift over our no-matchup chance
        //   against  - Polymarket is below even our no-matchup chance (it leans the other way)
        //   unpriced - in between: the market hasn't moved for the matchup
        // only at a line Polymarket prices between 20% and 80% (long-shot lines get no verdict)
        const central = mv.main.mid >= 0.2 && mv.main.mid <= 0.8;
        const view = !central ? 'far' : mid >= (p0Side + pSide) / 2 ? 'priced' : mid < p0Side - 0.03 ? 'against' : 'unpriced';
        const gap = pSide - mid;
        e.mkt = Object.assign(mv, { side: fav ? 'Over' : 'Under', p: r3(pSide), p0: r3(p0Side), midSide: r3(mid), gap: r3(gap), view,
          outlier: (view === 'against' || view === 'unpriced') && gap >= 0.06 ? 1 : 0, mproj1: r1(P1.mu), mproj0: r1(P0.mu) });
      }
      out.push(e);
    });
  }));
  return out;
}

// NFL: shown for reference only (no stat passed the test there) - the most lopsided defense-vs-position pairings
function nflReference(L, g) {
  const out = [];
  const P = PB.matchupPrep(L); if (!P) return out;
  const pick = { RB: 'ryds', WR: 'recyds', TE: 'recyds', QB: 'pyds' };
  [g.a, g.h].forEach(ti => {
    const oT = ti === g.h ? g.a : g.h;
    Object.entries(pick).forEach(([grp, f]) => {
      if (!P[f]) return;
      const o = P[f].opp.get(oT + '|' + grp); if (!o) return;
      const lead = PB.teamPlayers(L, ti).filter(pi => PB.nextGroup(L, pi) === grp && PB.playChance(L, pi) >= 0.1).sort((a, b) => PB.avgStat(L, b, f) - PB.avgStat(L, a, f))[0];
      out.push({ g: keyOf(L, g), d: g.d, tm: L.teams[ti].a, opp: L.teams[oT].a, grp, f, O: r3(o.O), oN: o.n, rank: o.rank, of: o.of, lead: lead != null ? L.players[lead].n : null, leadAvg: lead != null ? r1(PB.avgStat(L, lead, f)) : null });
    });
  });
  return out;
}

const page = { made: nowIso, thresh: MM.thresh, oppMin: MM.oppMin, model: {}, confirm: {}, nba: null, nfl: null };
['nba', 'nfl'].forEach(lg => {
  const D = read(lg + '.json'), H = PB.buildHist(lg, read(lg + '_hist.json'));
  const L = PB.prepare(D); L.cal = cal[lg]; L.mm = MM[lg]; L.mmMeta = MM; L.learn = LEARN[lg] || null; PB.setInjuries(L, inj[lg]);
  page.model[lg] = Object.fromEntries(Object.entries(MM[lg]).map(([f, m]) => [f, { use: m.use, fav: m.fav, unfav: m.unfav, test: m.test, label: (L.stat.player.get(f) || { label: f === 'pra' ? 'Pts + Reb + Ast' : f }).label }]));
  page.model[lg].seasons = MM.seasons[lg];
  page.confirm[lg] = cal[lg].matchup || null;
  const week = L.next.filter(g => Date.parse(g.t || g.d) > now - 4 * 3600e3 && Date.parse(g.d) <= now + WEEK);
  if (lg === 'nfl') { page.nfl = { reference: week.flatMap(g => nflReference(L, g)), games: week.length }; return; }
  // ledger: one file per day; live flags replace earlier ones until tip-off, then freeze
  const files = new Map();
  const fileOf = d => { if (!files.has(d)) { const f = path.join(LDIR, 'mu-' + lg + '-' + d + '.json'); files.set(d, fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : { day: d, flags: [], dropped: [] }); } return files.get(d); };
  fs.readdirSync(LDIR).filter(f => f.startsWith('mu-' + lg + '-')).forEach(f => fileOf(f.slice(3 + lg.length + 1, -5)));
  let live = 0;
  week.forEach(g => {
    const doc = fileOf(g.d), key = keyOf(L, g);
    const started = g.t && Date.parse(g.t) <= now;
    if (started) return;
    const fresh = entriesFor(L, H, lg, g);
    const old = new Map(doc.flags.filter(e => e.g === key).map(e => [e.k, e]));
    fresh.forEach(e => {
      const was = old.get(e.k);
      e.first = was ? was.first : { at: nowIso, boost: e.boost, med: e.mkt ? e.mkt.med : null, main: e.mkt ? e.mkt.main.l : null, mid: e.mkt ? e.mkt.main.mid : null };
      // market movement since the flag first appeared
      const hist = was && was.moves ? was.moves.slice() : [];
      const lastMed = hist.length ? hist[hist.length - 1].med : e.first.med;
      if (e.mkt && e.mkt.med != null && lastMed != null && Math.abs(e.mkt.med - lastMed) >= 0.5) hist.push({ at: nowIso, med: e.mkt.med });
      if (e.mkt && e.mkt.med != null && lastMed == null && was) hist.push({ at: nowIso, med: e.mkt.med });
      e.moves = hist.slice(-8);
      e.updated = nowIso;
    });
    // flags that faded before tip-off are kept aside (not graded)
    old.forEach((e, k) => { if (!fresh.some(x => x.k === k)) doc.dropped = (doc.dropped || []).filter(x => x.k !== k).concat([{ k, n: e.n, f: e.f, flag: e.flag, at: nowIso, boostWas: e.boost }]).slice(-40); });
    doc.flags = doc.flags.filter(e => e.g !== key).concat(fresh);
    live += fresh.length;
  });
  // grading: games that have been played
  const gameIx = new Map(L.games.map((gm, i) => [gm.d + ':' + L.teams[gm.a].a + '@' + L.teams[gm.h].a, i]));
  files.forEach(doc => doc.flags.forEach(e => {
    if (e.res) return;
    const gi = gameIx.get(e.g); if (gi == null) return;
    const pi = L.pidIndex.get(e.p); if (pi == null) return;
    const row = L.playerRows[pi].find(r => r.g === gi);
    if (!row) { e.res = { dnp: 1 }; return; }
    const x = e.f === 'pra' ? row.pts + row.reb + row.ast : row[e.f] || 0;
    e.res = { x, beat: x > e.B ? 1 : 0 };
    if (e.mkt) e.res.won = e.mkt.side === 'Over' ? (x > e.mkt.main.l ? 1 : 0) : (x < e.mkt.main.l ? 1 : 0);
  }));
  files.forEach((doc, d) => { doc.made = nowIso; fs.writeFileSync(path.join(LDIR, 'mu-' + lg + '-' + d + '.json'), JSON.stringify(doc)); });
  // the page: this week's flags, and the running record of graded flags
  const all = [...files.values()].flatMap(d => d.flags);
  const upcoming = all.filter(e => !e.res && Date.parse(e.d) >= now - 2 * 864e5).sort((a, b) => (a.t || a.d).localeCompare(b.t || b.d) || Math.abs(b.boost) - Math.abs(a.boost));
  const graded = all.filter(e => e.res && !e.res.dnp);
  const tally = list => ({ n: list.length, beat: list.filter(e => e.res.beat).length });
  const rec = { fav: tally(graded.filter(e => e.flag === 'fav')), unfav: tally(graded.filter(e => e.flag === 'unfav')), byStat: {}, outlier: null, dnp: all.filter(e => e.res && e.res.dnp).length };
  [...new Set(graded.map(e => e.f))].forEach(f => rec.byStat[f] = { fav: tally(graded.filter(e => e.f === f && e.flag === 'fav')), unfav: tally(graded.filter(e => e.f === f && e.flag === 'unfav')) });
  const outl = graded.filter(e => e.mkt && e.mkt.outlier), withM = graded.filter(e => e.mkt);
  rec.outlier = { n: outl.length, won: outl.filter(e => e.res.won).length, expected: outl.reduce((a, e) => a + e.mkt.midSide, 0) };
  rec.market = { n: withM.length, won: withM.filter(e => e.res.won).length, expected: withM.reduce((a, e) => a + e.mkt.midSide, 0) };
  page.nba = { from: week.length ? week[0].d : null, to: week.length ? week[week.length - 1].d : null, games: week.length, flags: upcoming, record: rec,
    recent: graded.sort((a, b) => b.d.localeCompare(a.d)).slice(0, 60) };
  console.log(lg, 'matchups: games', week.length, 'live flags', live, 'upcoming', upcoming.length, 'with market', upcoming.filter(e => e.mkt).length, 'outliers', upcoming.filter(e => e.mkt && e.mkt.outlier).length, 'graded', graded.length);
});
fs.writeFileSync(path.join(SITE, 'data', 'matchups.json'), JSON.stringify(page));
