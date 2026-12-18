/* Proof: can the model actually predict?
   Every NBA game this season is re-run with only the games played before its date (the players who sat stand in for
   that day's injury report), and set against the lines that existed before tip-off:
     - closing DraftKings spread and total for every game (ESPN, pipeline/cache/nba_lines.csv)
     - Polymarket's player-prop lines, from Dec 16 on (pipeline/cache/markets/, the last prices saved before tip)
   Per game: the model's margin and total vs the lines vs the final score. Per player and stat: our projection, Polymarket's
   line where there was one, our chance of the over at that line, and what happened.
   Projections use only earlier games; the model's global settings (recency weighting, bias, blend weights) were fit on this
   season, so the replay is close to, not exactly, what the site would have shown. Live predictions (Record page) are exact.
   Days already computed are kept; each run adds the newest finished day.
   Usage: node proof.js SITE_DIR CACHE_DIR         -> SITE_DIR/data/proof/nba-<date>.json, index.json */
'use strict';
const fs = require('fs'), path = require('path');
const SITE = process.argv[2], CACHE = process.argv[3];
global.window = {};
eval(fs.readFileSync(path.join(SITE, 'core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(SITE, 'model.js'), 'utf8') + '\nglobal.PB = PB;');
const read = f => JSON.parse(fs.readFileSync(path.join(SITE, 'data', f)));
const PDIR = path.join(SITE, 'data', 'proof'); fs.mkdirSync(PDIR, { recursive: true });
const r1 = x => x == null ? null : Math.round(x * 10) / 10, r3 = x => x == null ? null : Math.round(x * 1000) / 1000;
const STATS = ['pts', 'reb', 'ast', 'pra', 'tpm', 'pr', 'pa', 'ra', 'stl', 'blk'];
const val = (r, f) => f === 'pra' ? r.pts + r.reb + r.ast : f === 'pr' ? r.pts + r.reb : f === 'pa' ? r.pts + r.ast : f === 'ra' ? r.reb + r.ast : r[f] || 0;
const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, '').replace(/\b(jr|sr|ii|iii|iv)\b/g, '').trim();

const D = read('nba.json'), cal = read('calibration.json'), MM = fs.existsSync(path.join(SITE, 'data', 'matchup_model.json')) ? read('matchup_model.json') : null;
const H = PB.buildHist('nba', read('nba_hist.json'));
// closing lines by date + home team
const lines = new Map();
const LF = path.join(CACHE, 'nba_lines.csv');
if (fs.existsSync(LF)) {
  const rows = fs.readFileSync(LF, 'utf8').trim().split('\n'), hd = rows[0].split(','), ix = k => hd.indexOf(k);
  rows.slice(1).map(l => l.split(',')).forEach(c => { const sp = parseFloat(c[ix('spread_home')]), tot = parseFloat(c[ix('total')]); lines.set(c[ix('game_date')] + '|' + c[ix('team_id')], { gid: c[ix('game_id')], sp: isFinite(sp) ? sp : null, tot: isFinite(tot) ? tot : null, mlh: +c[ix('ml_home')] || null, mla: +c[ix('ml_away')] || null }); });
}
function truncate(day) {
  const keep = new Set(D.games.map((g, i) => g.d < day ? i : -1).filter(i => i >= 0));
  const cut = t => ({ f: t.f, r: t.r.filter(r => keep.has(r[0])) });
  const prev = D.games.filter(g => g.d < day).map(g => g.d).sort();
  return Object.assign({}, D, { tl: cut(D.tl), pl: cut(D.pl), asof: prev[prev.length - 1], next: [] });
}
// Polymarket's most central prop line for a player/stat in that day's last pre-game snapshot
function marketsFor(day) { const f = path.join(CACHE, 'markets', 'nba-' + day + '.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f)) : null; }
function centralLine(mk, name, f) {
  if (!mk || !mk.props) return null;
  const want = plain(name);
  const ls = mk.props.filter(p => p.stat === f && p.bid != null && p.ask != null && p.ask - p.bid <= 0.15 && plain(p.player) === want);
  if (!ls.length) return null;
  const m = ls.map(p => ({ l: p.line, mid: (p.bid + p.ask) / 2 })).reduce((b, x) => Math.abs(x.mid - 0.5) < Math.abs(b.mid - 0.5) ? x : b);
  return m.mid >= 0.15 && m.mid <= 0.85 ? m : null;
}

const plF = D.pl.f, gi_ = plF.indexOf('g'), pi_ = plF.indexOf('p');
const days = [...new Set(D.games.map(g => g.d))].sort();
let added = 0;
days.forEach(day => {
  const file = path.join(PDIR, 'nba-' + day + '.json');
  const D2 = truncate(day);
  const counts = {}; D2.tl.r.forEach(r => counts[r[1]] = (counts[r[1]] || 0) + 1);
  const todays = D.games.map((g, i) => [g, i]).filter(([g]) => g.d === day && (counts[g.h] || 0) >= 5 && (counts[g.a] || 0) >= 5);
  if (!todays.length) return;
  // keep a finished day; redo it if more of its games have finished since it was written
  if (fs.existsSync(file) && JSON.parse(fs.readFileSync(file)).games.length >= todays.length) return;
  const L = PB.prepare(D2); L.cal = cal.nba; if (MM) { L.mm = MM.nba; L.mmMeta = MM; }
  const mk = marketsFor(day);
  const out = { day, made: new Date().toISOString(), games: [] };
  todays.forEach(([g, gix]) => {
    const T = L.teams, hA = T[g.h].a, aA = T[g.a].a, key = day + ':' + aA + '@' + hA;
    const ln = lines.get(day + '|' + T[g.h].id) || {};
    const game = { d: g.d, h: g.h, a: g.a, hr: g.hr, ar: g.ar };
    const O = PB.gameOdds(L, H, game);
    const rowsG = D.pl.r.filter(r => r[gi_] === gix), played = new Set(rowsG.map(r => r[pi_]));
    const absent = new Set(L.players.map((q, i) => i).filter(i => (L.players[i].t === g.h || L.players[i].t === g.a) && !played.has(i)));
    const mkG = mk && mk[key];
    // DraftKings player-prop lines (closing and opening) from ESPN, when cached for this game
    const dkF = ln.gid ? path.join(CACHE, 'espn_props', ln.gid + '.json') : null;
    const dk = dkF && fs.existsSync(dkF) ? JSON.parse(fs.readFileSync(dkF)) : null;
    const e = { k: key, h: hA, a: aA, line: { sp: ln.sp, tot: ln.tot, mlh: ln.mlh, mla: ln.mla }, model: { margin: r1(O.margin), total: r1(O.total), win: r3(O.win) }, final: { hs: g.hs, as: g.as }, poly: mkG ? 1 : 0, players: [] };
    rowsG.forEach(raw => {
      const row = {}; plF.forEach((f, i) => row[f] = raw[i]);
      const pi = row.p, p = L.players[pi];
      if (!p || !L.playerRows[pi] || L.playerRows[pi].length < 3 || (row.min || 0) <= 0) return;
      const o = PB.playerOutlook(L, H, pi, game, STATS, { inj: false, absent });
      if (!o.pr) return;
      const s = {};
      const dkP = dk && dk[String(L.pids[pi])];
      o.pr.stats.forEach(x => {
        const act = val(row, x.f), cl = centralLine(mkG, p.n, x.f), d = dkP && dkP[x.f];
        // [projection, actual, season avg, last 5, Polymarket line, its mid, our P(over) there, DK close, our P(over) at close, DK open, our P(over) at open]
        s[x.f] = [r1(x.proj), act, r1(x.seasonAvg), r1(x.last5), cl ? cl.l : null, cl ? r3(cl.mid) : null, cl ? r3(x.pOver(cl.l)) : null,
          d ? d[0] : null, d ? r3(x.pOver(d[0])) : null, d ? d[1] : null, d ? r3(x.pOver(d[1])) : null];
      });
      e.players.push({ p: String(L.pids[pi]), n: p.n, tm: T[p.t].a, min: Math.round(row.min), st: row.st ? 1 : 0, s });
    });
    out.games.push(e);
  });
  fs.writeFileSync(file, JSON.stringify(out));
  added++;
  process.stdout.write(day + ' ');
});
if (added) process.stdout.write('\n');

// ---- the summary: across every replayed game
const files = fs.readdirSync(PDIR).filter(f => /^nba-\d{4}-\d\d-\d\d\.json$/.test(f)).sort();
const all = files.map(f => JSON.parse(fs.readFileSync(path.join(PDIR, f))));
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const S = {};
STATS.forEach(f => {
  const xs = all.flatMap(d => d.games.flatMap(g => g.players.map(p => p.s[f]).filter(Boolean)));
  const ae = i => mean(xs.map(x => Math.abs(x[i] - x[1])));
  const withL = xs.filter(x => x[4] != null);
  // DraftKings closing lines: does our side win? (pushes left out) and who is closer, our projection or the line?
  const dk = xs.filter(x => x[7] != null && x[1] !== x[7]);
  const side = (x, li, pi) => x[pi] >= 0.5 ? x[1] > x[li] : x[1] < x[li];
  const conf = dk.filter(x => Math.abs(x[8] - 0.5) >= 0.1);
  // line movement: when DraftKings moved the line between open and close, did it move toward our side at the open?
  const moved = xs.filter(x => x[7] != null && x[9] != null && x[7] !== x[9]);
  const toward = moved.filter(x => (x[10] >= 0.5) === (x[7] > x[9]));
  const dkStats = { n: dk.length, hit: dk.filter(x => side(x, 7, 8)).length, confN: conf.length, confHit: conf.filter(x => side(x, 7, 8)).length,
    overShare: dk.length ? r3(dk.filter(x => x[1] > x[7]).length / dk.length) : null,
    maeLine: r3(mean(dk.map(x => Math.abs(x[7] - x[1])))), maeProj: r3(mean(dk.map(x => Math.abs(x[0] - x[1])))),
    moved: moved.length, toward: toward.length };
  const call = withL.map(x => { const over = x[6] >= 0.5, hit = over ? x[1] > x[4] : x[1] < x[4]; return { hit, conf: Math.abs(x[6] - 0.5), gap: Math.abs(x[6] - x[5]), agree: (x[6] >= 0.5) === (x[5] >= 0.5) }; });
  const big = call.filter(c => c.gap >= 0.1);
  S[f] = { n: xs.length, mae: r3(ae(0)), maeSeason: r3(ae(2)), maeLast5: r3(ae(3)), bias: r3(mean(xs.map(x => x[0] - x[1]))),
    lines: { n: withL.length, hit: call.filter(c => c.hit).length, bigN: big.length, bigHit: big.filter(c => c.hit).length, mktHit: withL.filter(x => (x[5] >= 0.5 ? x[1] > x[4] : x[1] < x[4])).length }, dk: dkStats };
});
const G = all.flatMap(d => d.games.map(g => Object.assign({ d: d.day }, g))).filter(g => g.final.hs != null);
const margin = g => g.final.hs - g.final.as, tot = g => g.final.hs + g.final.as;
const wl = list => ({ n: list.length, w: list.filter(x => x === 1).length, l: list.filter(x => x === 0).length, p: list.filter(x => x === 0.5).length });
const winners = G.map(g => (g.model.margin > 0) === (margin(g) > 0) ? 1 : 0);
const mktWin = G.filter(g => g.line.sp != null && g.line.sp !== 0).map(g => (-g.line.sp > 0) === (margin(g) > 0) ? 1 : 0);
const ats = G.filter(g => g.line.sp != null && Math.abs(g.model.margin - -g.line.sp) >= 2).map(g => { const side = g.model.margin > -g.line.sp ? 1 : -1, res = margin(g) + g.line.sp; return res === 0 ? 0.5 : (res > 0) === (side > 0) ? 1 : 0; });
const ous = G.filter(g => g.line.tot != null && Math.abs(g.model.total - g.line.tot) >= 3).map(g => { const side = g.model.total > g.line.tot ? 1 : -1, res = tot(g) - g.line.tot; return res === 0 ? 0.5 : (res > 0) === (side > 0) ? 1 : 0; });
const summary = { built: new Date().toISOString(), days: files.map(f => f.slice(4, 14)), games: G.length, stats: S,
  game: { winners: wl(winners), marketWinners: wl(mktWin), ats: wl(ats), totals: wl(ous),
    maeMargin: r1(mean(G.map(g => Math.abs(g.model.margin - margin(g))))), maeMarginLine: r1(mean(G.filter(g => g.line.sp != null).map(g => Math.abs(-g.line.sp - margin(g))))),
    maeTotal: r1(mean(G.map(g => Math.abs(g.model.total - tot(g))))), maeTotalLine: r1(mean(G.filter(g => g.line.tot != null).map(g => Math.abs(g.line.tot - tot(g))))) } };
fs.writeFileSync(path.join(PDIR, 'index.json'), JSON.stringify(summary));
console.log('proof: days', files.length, 'games', G.length, '| winners', summary.game.winners.w + '/' + summary.game.winners.n, 'market', summary.game.marketWinners.w + '/' + summary.game.marketWinners.n,
  '| ATS', summary.game.ats.w + '-' + summary.game.ats.l, '| totals', summary.game.totals.w + '-' + summary.game.totals.l,
  '| pts MAE', S.pts.mae, 'vs season avg', S.pts.maeSeason, '| prop lines', S.pts.lines.n + S.reb.lines.n + S.ast.lines.n);
Object.entries(S).forEach(([f, x]) => console.log('  DK', f.padEnd(4), 'n', x.dk.n, 'our side', x.dk.n ? (x.dk.hit / x.dk.n * 100).toFixed(1) + '%' : '-', '| confident', x.dk.confN, x.dk.confN ? (x.dk.confHit / x.dk.confN * 100).toFixed(1) + '%' : '-', '| miss line', x.dk.maeLine, 'proj', x.dk.maeProj, '| line moved toward us', x.dk.moved ? (x.dk.toward / x.dk.moved * 100).toFixed(1) + '% of ' + x.dk.moved : '-', '| overs', x.dk.overShare));
