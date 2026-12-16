/* Walk-forward accuracy test for every percentage the page shows.
   For each past game date, rebuild the data as it stood the day before, project, then compare with what happened.
   Fit calibration on the first half of those dates; grade on the second half. Only passing stats get percentages.
   Usage: node backtest.js SITE_DIR RAW_DIR   -> writes SITE_DIR/data/calibration.json */
'use strict';
const fs = require('fs'), path = require('path');
const SITE = process.argv[2], RAW = process.argv[3];
global.window = {};
eval(fs.readFileSync(path.join(SITE, 'core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(SITE, 'model.js'), 'utf8') + '\nglobal.PB = PB;');
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

function truncate(D, day) {
  const keep = new Set(D.games.map((g, i) => g.d < day ? i : -1).filter(i => i >= 0));
  const cut = t => ({ f: t.f, r: t.r.filter(r => keep.has(r[0])) });
  const prev = D.games.filter(g => g.d < day).map(g => g.d).sort();
  return Object.assign({}, D, { tl: cut(D.tl), pl: cut(D.pl), asof: prev[prev.length - 1], next: [] });
}
function bins(ev, nb = 10) {
  const B = Array.from({ length: nb }, () => ({ n: 0, p: 0, y: 0 }));
  ev.forEach(e => { const b = B[Math.min(nb - 1, Math.floor(e.p * nb))]; b.n++; b.p += e.p; b.y += e.y; });
  return B.filter(b => b.n).map(b => ({ n: b.n, p: b.p / b.n, y: b.y / b.n }));
}
function grade(ev, base) {
  const B = bins(ev), n = ev.length;
  const ece = B.reduce((s, b) => s + b.n / n * Math.abs(b.p - b.y), 0);
  const maxbin = Math.max(0, ...B.filter(b => b.n >= 40).map(b => Math.abs(b.p - b.y)));
  const brier = mean(ev.map(e => (e.p - e.y) ** 2)), bb = base ? mean(ev.map(e => (e.b - e.y) ** 2)) : null;
  return { n, ece: +ece.toFixed(4), maxbin: +maxbin.toFixed(4), brier: +brier.toFixed(4), skill: bb ? +(1 - brier / bb).toFixed(4) : null, bins: B.map(b => ({ n: b.n, p: +b.p.toFixed(3), y: +b.y.toFixed(3) })) };
}
// the events a stat would show: its ladder thresholds, scored against the outcome
function events(L, recs, b, k) {
  const ev = [];
  recs.forEach(r => {
    const mu = r.mu * b, sd = r.sd * k;
    const s = { f: r.f, proj: mu, sd, D: PB.dist(mu, sd, r.disc) };
    PB.ladder(L, s).forEach(({ t, p }) => {
      const hits = r.hist.filter(x => x >= t).length;
      ev.push({ p, y: r.actual >= t ? 1 : 0, b: (hits + 1) / (r.hist.length + 2) });
    });
  });
  return ev;
}
// two-parameter logistic regression of outcome y on feature x (IRLS)
function logit2(ev, xf) {
  let a = 0, c = 0;
  for (let it = 0; it < 50; it++) {
    let ga = 0, gc = 0, haa = 0, hac = 0, hcc = 0;
    ev.forEach(e => { const x = xf(e), q = 1 / (1 + Math.exp(-(a + c * x))), w = Math.max(q * (1 - q), 1e-9); ga += e.y - q; gc += (e.y - q) * x; haa += w; hac += w * x; hcc += w * x * x; });
    const det = haa * hcc - hac * hac; if (Math.abs(det) < 1e-12) break;
    const da = (hcc * ga - hac * gc) / det, dc = (haa * gc - hac * ga) / det;
    const sc = Math.min(1, 2 / (Math.abs(da) + Math.abs(dc))); a += da * sc; c += dc * sc; if (Math.abs(da) + Math.abs(dc) < 1e-7) break;
  }
  return { a, c };
}
const lg_ = p => { const c = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return Math.log(c / (1 - c)); };
const logloss = ev => mean(ev.map(e => -(e.y ? Math.log(Math.max(e.p, 1e-6)) : Math.log(Math.max(1 - e.p, 1e-6)))));

const MMF = path.join(SITE, 'data', 'matchup_model.json'), MM = fs.existsSync(MMF) ? JSON.parse(fs.readFileSync(MMF)) : null;
function run(lg) {
  const D = JSON.parse(fs.readFileSync(path.join(SITE, 'data', lg + '.json')));
  const H = PB.buildHist(lg, JSON.parse(fs.readFileSync(path.join(SITE, 'data', lg + '_hist.json'))));
  const days = [...new Set(D.games.map(g => g.d))].sort();
  const minTeamGames = lg === 'nba' ? 10 : 3;
  const recs = [], teamRecs = [];
  const plF = D.pl.f, gi = plF.indexOf('g'), pi_ = plF.indexOf('p');
  let tested = 0;
  days.forEach(day => {
    const D2 = truncate(D, day);
    const teamCounts = {}; D2.tl.r.forEach(r => teamCounts[r[1]] = (teamCounts[r[1]] || 0) + 1);
    const todays = D.games.map((g, i) => [g, i]).filter(([g]) => g.d === day && (teamCounts[g.h] || 0) >= minTeamGames && (teamCounts[g.a] || 0) >= minTeamGames);
    if (!todays.length) return;
    const L = PB.prepare(D2);
    if (MM) { L.mm = MM[lg]; L.mmMeta = MM; }
    tested++;
    // who sat in each game stands in for that day's injury report (the market knew it too)
    const sat = [];
    todays.forEach(([g, gix]) => {
      const playedIds = new Set(D.pl.r.filter(r => r[gi] === gix).map(r => r[pi_]));
      [g.h, g.a].forEach(t => L.players.forEach((p, i) => { if (p.t === t && L.playerRows[i].length && !playedIds.has(i)) sat.push({ p: i, t, st: 'out', date: day, n: p.n }); }));
    });
    PB.setInjuries(L, { checked: day, list: sat });
    todays.forEach(([g, gix]) => {
      const game = { d: g.d, h: g.h, a: g.a, hr: g.hr, ar: g.ar, sp: g.sp, tot: g.tot };
      const O = PB.gameOdds(L, H, game);
      teamRecs.push({ day, h: g.h, a: g.a, margin: O.margin, total: O.total, am: g.hs - g.as, at: g.hs + g.as, sp: g.sp });
      // players who actually played; teammates who sat count as "out" for the with/without logic
      const played = D.pl.r.filter(r => r[gi] === gix).map(r => { const o = {}; plF.forEach((f, i) => o[f] = r[i]); return o; });
      const playedSet = new Set(played.map(r => r.p));
      played.forEach(row => {
        const pi = row.p, p = L.players[pi];
        if (!p || !L.playerRows[pi].length || p.t !== row.t) return;
        const pp = p.pp || p.p;
        if (lg === 'nfl' && !['QB', 'RB', 'WR', 'TE', 'K'].includes(pp)) return;
        const absent = new Set(L.players.map((q, i) => i).filter(i => L.players[i].t === row.t && !playedSet.has(i)));
        const ids = lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stocks', 'tov', 'fgm', 'fga', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'min', 'fp']
          : pp === 'QB' ? ['pyds', 'ptd', 'cmp', 'att', 'int', 'car', 'ryds', 'ppr'] : pp === 'K' ? ['fgm', 'xpm', 'kpts']
            : pp === 'RB' ? ['car', 'ryds', 'rtd', 'tgt', 'rec', 'recyds', 'scrim', 'tds', 'ppr'] : ['tgt', 'rec', 'recyds', 'rectd', 'tds', 'ppr'];
        const gt = PB.gate(L, pi, { inj: false, absent });
        if (L.playerRows[pi].length < 3) return;
        const pr = PB.project(L, H, pi, game, ids);
        if (!pr) return;
        // derive combo stats for the actual row
        const a = Object.assign({}, row);
        if (lg === 'nba') { a.pra = a.pts + a.reb + a.ast; a.pr = a.pts + a.reb; a.pa = a.pts + a.ast; a.ra = a.reb + a.ast; a.stocks = a.stl + a.blk; const t = [a.pts, a.reb, a.ast, a.stl, a.blk].filter(x => x >= 10).length; a.fp = a.pts + 1.25 * a.reb + 1.5 * a.ast + 2 * a.stl + 2 * a.blk - 0.5 * a.tov + 0.5 * a.tpm + 1.5 * (t >= 2) + 3 * (t >= 3); }
        else { a.scrim = (a.ryds || 0) + (a.recyds || 0); a.tds = (a.rtd || 0) + (a.rectd || 0); a.kpts = 3 * (a.fgm || 0) + (a.xpm || 0); }
        const muUse = new Set(PB.matchupStats(L));
        pr.stats.forEach(s => { const { D, steps, ...ing } = s; const m = muUse.has(s.f) ? PB.matchupFor(L, pi, game, s.f) : null;
          recs.push({ day, f: s.f, s: ing, mates: gt.adj && gt.adj[s.f] ? gt.adj[s.f].f : 1, mb: m ? m.boost : 0, mflag: m ? m.flag : null, actual: a[s.f] || 0, hist: L.playerRows[pi].map(r => r[s.f] || 0), base: s.seasonAvg }); });
      });
    });
  });
  const testDays = [...new Set(recs.map(r => r.day))].sort();
  const split = testDays[Math.floor(testDays.length / 2)];
  const Lref = PB.prepare(D);
  const out = { built: new Date().toISOString(), tested_dates: tested, split, first: testDays[0], last: testDays[testDays.length - 1], stats: {} };
  const byStat = {}; recs.forEach(r => (byStat[r.f] = byStat[r.f] || []).push(r));
  const fitR = recs.filter(r => r.day < split), testR = recs.filter(r => r.day >= split);
  // 1. choose how the average is built, on the first half only: lowest error relative to each stat's scale
  const scale = {}; Object.entries(byStat).forEach(([f, rs]) => scale[f] = Math.max(mean(rs.map(r => r.actual)), 0.2));
  const base0 = PB.MODEL[lg];
  const grid = [];
  [0, 6, 12, 20, 40].forEach(half => [0, 3, 8].forEach(priorK => [0, 1].forEach(opp => [1, 3].forEach(km => [0, 1].forEach(sit => [0, 1].forEach(h2h => {
    if (!opp && km === 3) return;
    grid.push({ half, priorK, opp, kOpp: base0.kOpp * km, sit, kSit: base0.kSit * 2, h2h, kH2H: base0.kH2H * 2, wPrev: 0.5 });
  }))))));
  const err = (cfg, set) => mean(set.map(r => Math.abs(PB.predict(r.s, cfg, { muOnly: 1 }, r.mates).mu - r.actual) / scale[r.f]));
  let bestCfg = null, bestErr = Infinity;
  grid.forEach(cfg => { const e = err(cfg, fitR); if (e < bestErr) { bestErr = e; bestCfg = cfg; } });
  const plainCfg = { half: 0, priorK: 0, opp: 0, sit: 0, h2h: 0, wPrev: 0.5 };
  out.cfg = bestCfg;
  out.cfgCheck = { fitErr: +bestErr.toFixed(4), testErr: +err(bestCfg, testR).toFixed(4), seasonAvgTestErr: +err(plainCfg, testR).toFixed(4) };
  // 2. per stat: bias and smoothing fit on the first half, graded on the second
  const evts = (set, sc, cfg) => {
    const ev = [];
    set.forEach(r => {
      const P = PB.predict(r.s, cfg, sc, r.mates);
      PB.ladderFn(Lref, r.f, P.mu, P.sd, P.pGE).forEach(({ t, p }) => { const hits = r.hist.filter(x => x >= t).length; ev.push({ p, y: r.actual >= t ? 1 : 0, b: (hits + 1) / (r.hist.length + 2) }); });
    });
    return ev;
  };
  const fitStat = set => {
    const mus = set.map(r => PB.predict(r.s, bestCfg, { muOnly: 1 }, r.mates).mu);
    const bb = Math.min(1.15, Math.max(0.85, mean(set.map(r => r.actual)) / Math.max(mean(mus), 1e-6)));
    let best = { bw: 1, ll: Infinity };
    [0.5, 0.75, 1, 1.5, 2, 3, 4].forEach(bw => [0.25, 0.5, 1, 2].forEach(wPrev => { const ll = logloss(evts(set, { b: bb, bw, wPrev }, bestCfg)); if (ll < best.ll) best = { bw, wPrev, ll }; }));
    // recalibration curve on top of the smoothed distribution
    const pl = logit2(evts(set, { b: bb, bw: best.bw, wPrev: best.wPrev }, bestCfg), e => lg_(e.p));
    return { b: +bb.toFixed(3), bw: best.bw, wPrev: best.wPrev, pa: +pl.a.toFixed(4), pc: +pl.c.toFixed(4) };
  };
  // matchup confirmation: the five-season matchup model is a fixed hypothesis; on this season's walk-forward, fit the
  // calibration on the first half with and without the matchup boost and compare on the second half. Adopt it into the
  // projections for a stat only if it lowers the test log loss there by a real margin (0.001 or more).
  out.matchup = { adopt: [], stats: {} };
  if (MM) Object.entries(MM[lg]).forEach(([f, m]) => {
    if (!m.use || !byStat[f]) return;
    const rs = byStat[f], fit = rs.filter(r => r.day < split), test = rs.filter(r => r.day >= split);
    const withM = set => set.map(r => Object.assign({}, r, { mates: r.mates * (1 + r.mb) }));
    if (fit.length < 200 || test.length < 200) return;
    const p0 = fitStat(fit), p1 = fitStat(withM(fit));
    const e0 = evts(test, p0, bestCfg), e1 = evts(withM(test), p1, bestCfg);
    const ll0 = logloss(e0), ll1 = logloss(e1);
    const mae = (set, pf) => mean(set.map(r => Math.abs(PB.predict(r.s, bestCfg, Object.assign({ muOnly: 1 }, pf), r.mates).mu - r.actual)));
    const flagged = test.filter(r => r.mflag), fav = flagged.filter(r => r.mflag === 'fav'), unf = flagged.filter(r => r.mflag === 'unfav');
    const beat = set => set.length ? +(set.filter(r => r.actual > r.base).length / set.length).toFixed(3) : null;
    out.matchup.stats[f] = { n: test.length, withBoost: test.filter(r => r.mb).length, ll0: +ll0.toFixed(5), ll1: +ll1.toFixed(5), mae0: +mae(test, p0).toFixed(3), mae1: +mae(withM(test), p1).toFixed(3),
      fav: { n: fav.length, beat: beat(fav) }, unfav: { n: unf.length, beat: beat(unf) }, neutral: { n: test.length - flagged.length, beat: beat(test.filter(r => !r.mflag)) } };
    if (ll1 < ll0 - 0.001) out.matchup.adopt.push(f);
  });
  out.matchup.adopt.forEach(f => byStat[f].forEach(r => { r.mates *= 1 + r.mb; }));
  // grade each stat at three different fit/test cut points; it must pass all three
  const cuts = [0.4, 0.5, 0.6].map(q => testDays[Math.floor(testDays.length * q)]);
  Object.entries(byStat).forEach(([f, rs]) => {
    const grades = cuts.map(cut => {
      const fit = rs.filter(r => r.day < cut), test = rs.filter(r => r.day >= cut);
      if (fit.length < 50 || test.length < 50) return null;
      const pf = fitStat(fit);
      const g = grade(evts(test, pf, bestCfg), true);
      g.mae = +mean(test.map(r => Math.abs(PB.predict(r.s, bestCfg, Object.assign({ muOnly: 1 }, pf), r.mates).mu - r.actual))).toFixed(3);
      g.maeSeasonAvg = +mean(test.map(r => Math.abs(r.base - r.actual))).toFixed(3);
      g.players = test.length; g.cut = cut;
      g.pass = g.n >= 300 && g.ece <= 0.03 && g.maxbin <= 0.07 && g.skill > 0;
      return g;
    });
    if (grades.some(g => !g)) return;
    const all = fitStat(rs);
    out.stats[f] = { b: all.b, bw: all.bw, wPrev: all.wPrev, pa: all.pa, pc: all.pc, pass: grades.every(g => g.pass), passes: grades.filter(g => g.pass).length, test: grades[1], cuts: grades.map(g => ({ cut: g.cut, n: g.n, ece: g.ece, maxbin: g.maxbin, skill: g.skill, pass: g.pass })) };
  });
  // team model (NBA): margin and total
  {
    const params = set => {
      const hb = mean(set.map(r => r.am - r.margin)), tb = mean(set.map(r => r.at - r.total));
      const sdM = Math.sqrt(mean(set.map(r => (r.am - r.margin - hb) ** 2))), sdT = Math.sqrt(mean(set.map(r => (r.at - r.total - tb) ** 2)));
      return { hb: +hb.toFixed(2), totBias: +tb.toFixed(2), sdMargin: +sdM.toFixed(2), sdTotal: +sdT.toFixed(2) };
    };
    const totE = set => { const ev = []; set.forEach(r => [-8, -4, 0, 4, 8].forEach(d => { const line = Math.round(r.total + d) + 0.5; ev.push({ x: r.total - line, y: r.at > line ? 1 : 0 }); })); return ev; };
    const gameDays = [...new Set(teamRecs.map(r => r.day))].sort();
    const runs = [0.4, 0.5, 0.6].map(q => {
      const cut = gameDays[Math.floor(gameDays.length * q)];
      const fit = teamRecs.filter(r => r.day < cut), test = teamRecs.filter(r => r.day >= cut);
      const homeRate = mean(fit.map(r => r.am > 0 ? 1 : 0));
      const wfit = logit2(fit.map(r => ({ x: r.margin, y: r.am > 0 ? 1 : 0 })), e => e.x);
      const gw = grade(test.map(r => ({ p: 1 / (1 + Math.exp(-(wfit.a + wfit.c * r.margin))), y: r.am > 0 ? 1 : 0, b: homeRate })), true);
      const tfit = logit2(totE(fit), e => e.x);
      const gt = grade(totE(test).map(e => ({ p: 1 / (1 + Math.exp(-(tfit.a + tfit.c * e.x))), y: e.y })), false);
      return { cut, games: test.length, win: gw, total: gt, winPass: gw.n >= 100 && gw.ece <= 0.06 && gw.skill >= 0.03, totPass: gt.n >= 300 && gt.ece <= 0.04 && gt.maxbin <= 0.08 };
    });
    const wall = logit2(teamRecs.map(r => ({ x: r.margin, y: r.am > 0 ? 1 : 0 })), e => e.x), tall = logit2(totE(teamRecs), e => e.x);
    out.team = Object.assign(params(teamRecs), { recs: teamRecs.map(r => [r.day, r.h, r.a, +r.margin.toFixed(2), +r.total.toFixed(1)]), wa: +wall.a.toFixed(4), wc: +wall.c.toFixed(4), ta: +tall.a.toFixed(4), tc: +tall.c.toFixed(4),
      pass: runs.every(r => r.winPass), totPass: runs.every(r => r.totPass), test: { win: runs[1].win, total: runs[1].total, games: runs[1].games },
      cuts: runs.map(r => ({ cut: r.cut, winEce: r.win.ece, winPass: r.winPass, totEce: r.total.ece, totPass: r.totPass })) });
  }
  if (lg === 'nfl') {
    // market spread -> win probability, fit on 2005-2025, graded on this season
    const csv = fs.readFileSync(path.join(RAW, 'games.csv'), 'utf8').split('\n'), hd = csv[0].split(',');
    const ix = k => hd.indexOf(k);
    const G = csv.slice(1).map(l => l.split(',')).filter(c => c.length > 10 && c[ix('game_type')] === 'REG' && c[ix('spread_line')] !== '' && c[ix('spread_line')] !== 'NA' && c[ix('home_score')] !== '' && c[ix('home_score')] !== 'NA')
      .map(c => ({ s: +c[ix('season')], sp: +c[ix('spread_line')], m: +c[ix('home_score')] - +c[ix('away_score')] })).filter(g => g.m !== 0 && g.s >= 2005);
    const fit = G.filter(g => g.s < 2026), test = G.filter(g => g.s === 2026);
    let best = { s: 13, ll: Infinity };
    for (let s = 9; s <= 18; s += 0.1) { const ll = logloss(fit.map(g => ({ p: PB.Phi(g.sp / s), y: g.m > 0 ? 1 : 0 }))); if (ll < best.ll) best = { s: +s.toFixed(1), ll }; }
    const homeRate = mean(fit.map(g => g.m > 0 ? 1 : 0));
    const ev = test.map(g => ({ p: PB.Phi(g.sp / best.s), y: g.m > 0 ? 1 : 0, b: homeRate }));
    const gtest = grade(ev, true), gfit = grade(fit.map(g => ({ p: PB.Phi(g.sp / best.s), y: g.m > 0 ? 1 : 0, b: homeRate })), true);
    out.market = { s: best.s, pass: gfit.ece <= 0.03 && gtest.skill > 0 && gtest.ece <= 0.08, fitGames: fit.length, test: gtest, fitGrade: gfit };
  }
  return out;
}
const res = {};
['nba', 'nfl'].forEach(lg => { const t = Date.now(); res[lg] = run(lg); console.log(lg, 'done in', ((Date.now() - t) / 1000).toFixed(0) + 's'); });
fs.writeFileSync(path.join(SITE, 'data', 'calibration.json'), JSON.stringify(res));
['nba', 'nfl'].forEach(lg => {
  console.log('\n' + lg.toUpperCase(), 'dates', res[lg].first, '→', res[lg].last, 'split', res[lg].split, '\ncfg', JSON.stringify(res[lg].cfg), JSON.stringify(res[lg].cfgCheck));
  Object.entries(res[lg].stats).forEach(([f, s]) => console.log((s.pass ? 'PASS ' : 'fail ') + s.passes + '/3 ' + f.padEnd(8), 'n', String(s.test.n).padStart(5), 'ece', s.test.ece.toFixed(3), 'max', s.test.maxbin.toFixed(3), 'skill', s.test.skill, 'mae', s.test.mae, 'vs', s.test.maeSeasonAvg, 'b', s.b, 'bw', s.bw, 'wp', s.wPrev, 'platt', s.pa, s.pc));
  if (res[lg].matchup) { console.log('matchup adopt', JSON.stringify(res[lg].matchup.adopt)); Object.entries(res[lg].matchup.stats).forEach(([f, m]) => console.log('  matchup', f, JSON.stringify(m))); }
  if (res[lg].team) console.log('team cuts', JSON.stringify(res[lg].team.cuts)), console.log('team win', JSON.stringify({ pass: res[lg].team.pass, n: res[lg].team.test.win.n, ece: res[lg].team.test.win.ece, skill: res[lg].team.test.win.skill, sd: res[lg].team.sdMargin }), 'total', JSON.stringify({ pass: res[lg].team.totPass, ece: res[lg].team.test.total.ece, sd: res[lg].team.sdTotal }));
  if (res[lg].market) console.log('market', JSON.stringify({ s: res[lg].market.s, pass: res[lg].market.pass, test: { n: res[lg].market.test.n, ece: res[lg].market.test.ece, skill: res[lg].market.test.skill }, fitEce: res[lg].market.fitGrade.ece }));
});
