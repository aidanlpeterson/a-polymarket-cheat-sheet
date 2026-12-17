/* Injuries, confidence gates, probabilities and game odds, layered on the PB engine.
   Used by the page and by pipeline/backtest.js, so what is shown is what was tested. */
'use strict';
(function (PB) {
  const shrink = (r, n, k, prior = 1) => (n * r + k * prior) / (n + k);
  const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;

  /* ---------- career logs ---------- */
  PB.buildHist = function (lg, h) {
    const f = h.log.f, byP = new Map();
    let last = 0;
    h.log.r.forEach(a => {
      const r = {}; f.forEach((k, i) => r[k] = a[i]);
      if (lg === 'nba') {
        r.pra = r.pts + r.reb + r.ast; r.pr = r.pts + r.reb; r.pa = r.pts + r.ast; r.ra = r.reb + r.ast; r.stocks = r.stl + r.blk; r.fg2m = r.fgm - r.tpm; r.fg2a = r.fga - r.tpa;
        const t = [r.pts, r.reb, r.ast, r.stl, r.blk].filter(x => x >= 10).length; r.dd = t >= 2 ? 1 : 0; r.td = t >= 3 ? 1 : 0;
        r.fp = r.pts + 1.25 * r.reb + 1.5 * r.ast + 2 * r.stl + 2 * r.blk - 0.5 * r.tov + 0.5 * r.tpm + 1.5 * r.dd + 3 * r.td;
      } else { r.scrim = r.ryds + r.recyds; r.tds = r.rtd + r.rectd; r.touches = r.car + r.rec; r.opps = r.car + r.tgt; r.kpts = 3 * r.fgm + r.xpm; }
      last = Math.max(last, r.s);
      if (!byP.has(r.p)) byP.set(r.p, []); byP.get(r.p).push(r);
    });
    return { priors: h.priors, teamPriors: h.teamPriors, byP, lastSeason: last, since: h.since };
  };

  /* ---------- injuries ---------- */
  PB.STATUS = { out: 'Out', doubtful: 'Doubtful', questionable: 'Questionable', dtd: 'Day-to-day', probable: 'Probable', cleared: 'Listed, but has played since' };
  PB.setInjuries = function (L, inj) {
    L.inj = { checked: inj.checked, byP: new Map(), byT: new Map() };
    inj.list.forEach(e => {
      if (e.p != null) L.inj.byP.set(e.p, e);
      if (e.t != null) { if (!L.inj.byT.has(e.t)) L.inj.byT.set(e.t, []); L.inj.byT.get(e.t).push(e); }
    });
  };
  // a player's status for the next game; soft tags dated before his latest game no longer apply
  PB.status = function (L, pi) {
    const e = L.inj && L.inj.byP.get(pi); if (!e) return null;
    const rows = L.playerRows[pi], last = rows.length ? rows[rows.length - 1].dn : null;
    const rep = e.date ? PB.dnum(e.date) : null;
    const playedSince = rep != null && last != null && last > rep;
    const st = playedSince && ['questionable', 'dtd', 'probable'].includes(e.st) ? 'cleared' : e.st;
    return Object.assign({}, e, { st, playedSince });
  };
  // chance of playing by report status: measured on NFL reports 2016-2025 vs snap counts (n in comments);
  // no NBA report history exists in the data, so the NBA uses the same rates, labelled as such
  PB.PLAY = { out: 0.001 /* 11,040 */, doubtful: 0.009 /* 1,870 */, questionable: 0.667 /* 15,463 */, dtd: 0.667, probable: 0.954 /* 2,553 */, cleared: 0.954 };
  PB.playChance = (L, pi) => { const s = PB.status(L, pi); return s ? PB.PLAY[s.st] ?? 1 : 1; };
  const isOut = s => s && (s.st === 'out' || s.st === 'doubtful');
  const isUnsure = s => s && (s.st === 'questionable' || s.st === 'dtd');

  /* ---------- roles ---------- */
  const avgOf = (rows, f) => mean(rows.map(r => r[f] || 0));
  function teamLastGames(L, ti, n) { return new Set(L.teamRows[ti].slice(-n).map(r => r.g)); }
  function playedCount(L, pi, gs) { return L.playerRows[pi].filter(r => gs.has(r.g)).length; }
  // teammates whose absence changes this player's role: big-minute players (NBA), the QB or a
  // same-group target/carry leader (NFL) who were playing recently
  function significantMates(L, pi) {
    const p = L.players[pi], ti = p.t;
    const recent = teamLastGames(L, ti, L.lg === 'nba' ? 5 : 2);
    return L.players.map((q, i) => i).filter(i => {
      if (i === pi || L.players[i].t !== ti) return false;
      const rows = L.playerRows[i].filter(r => r.t === ti); if (!rows.length) return false;
      if (playedCount(L, i, recent) < (L.lg === 'nba' ? 2 : 1)) return false;
      if (L.lg === 'nba') return avgOf(rows, 'min') >= 20;
      const q = L.players[i], qp = q.pp || q.p, pp = p.pp || p.p;
      if (!['QB', 'RB', 'WR', 'TE', 'FB'].includes(pp)) return false;
      if (qp === 'QB') return avgOf(rows.slice(-3), 'att') >= 15;
      if (!['RB', 'WR', 'TE'].includes(qp)) return false;
      return avgOf(rows.slice(-4), 'tshare') >= 15 || avgOf(rows.slice(-4), 'car') >= 10;
    });
  }
  function isKey(L, qi) {
    const rows = L.playerRows[qi].slice(-6), q = L.players[qi];
    if (L.lg === 'nba') return avgOf(rows, 'min') >= 28;
    const qp = q.pp || q.p;
    return qp === 'QB' || avgOf(rows, 'tshare') >= 20 || avgOf(rows, 'car') >= 14;
  }
  // with/without: this player's output in this season's games without the absent teammates
  PB.withoutAdj = function (L, pi, mates, ids, anyN) {
    const ti = L.players[pi].t;
    const rows = L.playerRows[pi].filter(r => r.t === ti);
    const mateGames = mates.map(m => new Set(L.playerRows[m].map(r => r.g)));
    const wo = rows.filter(r => mateGames.every(s => !s.has(r.g))), wi = rows.filter(r => mateGames.every(s => s.has(r.g)));
    const need = L.lg === 'nba' ? 3 : 2, k = L.lg === 'nba' ? 6 : 3;
    if (wi.length < need || (!anyN && wo.length < need)) return { ok: false, n: wo.length };
    if (!wo.length) return { ok: false, n: 0 };
    const adj = {};
    // ratio to his average over all games: the season baseline already contains the games without them
    ids.forEach(f => { const a = avgOf(rows, f), b = avgOf(wo, f); adj[f] = { f: a > 0 ? Math.min(1.6, Math.max(0.6, shrink(b / a, wo.length, k))) : 1, n: wo.length, wo: b, wi: avgOf(wi, f) }; });
    return { ok: true, n: wo.length, adj };
  };

  /* ---------- gates: when a projection and its percentages can be trusted ---------- */
  // inj=false skips the injury report (the backtest has no historical reports; it passes `absent` instead)
  PB.gate = function (L, pi, opt = {}) {
    const p = L.players[pi], rows = L.playerRows[pi], notes = [], soft = [];
    const st = opt.inj === false ? null : PB.status(L, pi);
    const play = opt.inj === false ? 1 : PB.playChance(L, pi);
    if (st && st.st !== 'cleared') notes.push(PB.STATUS[st.st] + (st.inj ? ' (' + st.inj.toLowerCase() + ')' : ''));
    const n = rows.length;
    if (n < (L.lg === 'nba' ? 8 : 4)) soft.push('only ' + n + ' games this season');
    const recent = teamLastGames(L, p.t, L.lg === 'nba' ? 3 : 1), missed = recent.size - playedCount(L, pi, recent);
    if (L.lg === 'nba' && missed >= 2) soft.push('missed ' + missed + ' of the last 3 games');
    if (L.lg === 'nfl' && missed >= 1 && n) soft.push('missed his team’s last game');
    if (L.lg === 'nba') {
      if (avgOf(rows, 'min') < 15) soft.push('bench minutes');
      const m = rows.slice(-8).map(r => r.min), mu = mean(m), sd = Math.sqrt(mean(m.map(x => (x - mu) ** 2)));
      if (m.length >= 4 && mu > 0 && sd / mu > 0.3) soft.push('minutes swinging (' + Math.round(Math.min(...m)) + ' to ' + Math.round(Math.max(...m)) + ')');
    }
    // just back from an absence: his minutes are usually still ramping up, so recent minutes count most
    let minF = 1, minNote = null;
    if (L.lg === 'nba' && n >= 6) {
      const tg = L.teamRows[p.t].slice(-12).map(r => r.g), mine = new Set(rows.map(r => r.g));
      const missed = tg.filter(g => !mine.has(g)).length, since = tg.filter(g => mine.has(g) && tg.indexOf(g) >= tg.length - 6);
      if (missed >= 4 && since.length >= 1 && since.length <= 4) {
        const recent = rows.filter(r => since.includes(r.g)), seasonMin = avgOf(rows.filter(r => !since.includes(r.g)), 'min'), recMin = avgOf(recent, 'min');
        const ratio = seasonMin > 0 ? recMin / seasonMin : 1;
        if (ratio < 0.9) { minF = (since.length * ratio + 0.5) / (since.length + 0.5); minNote = 'Has played ' + since.length + ' of his team’s last ' + Math.min(6, tg.length) + ' games after missing ' + missed + ' of 12: ' + Math.round(recMin) + ' minutes a game vs ' + Math.round(seasonMin) + ' before'; soft.push('minutes still ramping up'); }
      }
    }
    if (L.lg === 'nba') {
    } else if (['RB', 'WR', 'TE', 'QB'].includes(p.pp || p.p)) {
      const s = rows.slice(-3).map(r => r.opct); const mu = mean(s), sd = Math.sqrt(mean(s.map(x => (x - mu) ** 2)));
      if (s.length >= 3 && sd > 15) soft.push('snap share moving');
    }
    // teammates out (or, in the backtest, absent) shift his role; questionable ones shift it by their chance of sitting
    const sig = significantMates(L, pi);
    const mates = sig.map(i => ({ i, q: opt.absent ? (opt.absent.has(i) ? 0 : 1) : (opt.inj === false ? 1 : PB.playChance(L, i)) })).filter(x => x.q < 0.99);
    let adj = null; const used = [];
    if (mates.length) {
      const fields = L.playerFields.concat(['pra', 'pr', 'pa', 'ra', 'stocks', 'fp', 'scrim', 'tds', 'touches', 'opps', 'kpts']).filter((f, i, a) => a.indexOf(f) === i);
      const ti = p.t, mine = L.playerRows[pi].filter(r => r.t === ti);
      const without = mi => { const gs = new Set(L.playerRows[mi].map(r => r.g)); return new Set(mine.filter(r => !gs.has(r.g)).map(r => r.g)); };
      // most-measured absence first; skip one whose missed games mostly coincide with an absence already counted
      const order = mates.map(x => Object.assign(x, { wo: without(x.i) })).sort((a, b) => b.wo.size - a.wo.size);
      const counted = new Set();
      adj = {}; fields.forEach(f => adj[f] = { f: 1 });
      order.forEach(({ i: mi, q, wo }) => {
        const overlap = wo.size ? [...wo].filter(g => counted.has(g)).length / wo.size : 0;
        const w = PB.withoutAdj(L, pi, [mi], fields, true);
        const sitTxt = q > 0.02 ? ' (' + Math.round((1 - q) * 100) + '% to sit)' : '';
        if (overlap > 0.5) { used.push(L.players[mi].n + sitTxt + ', already reflected'); return; }
        wo.forEach(g => counted.add(g));
        used.push(L.players[mi].n + sitTxt + ', ' + w.n + ' game' + (w.n === 1 ? '' : 's') + ' without him');
        if (w.n < (L.lg === 'nba' ? 3 : 2)) soft.push('few games without ' + L.players[mi].n);
        fields.forEach(f => { const fw = w.adj ? w.adj[f].f : 1; adj[f].f *= q + (1 - q) * fw; });
      });
      fields.forEach(f => adj[f].f = Math.min(1.25, Math.max(0.8, adj[f].f)));
    }
    return { show: true, st, play, notes, soft, adj, minF, minNote, matesNote: used.length ? 'Teammates out or doubtful: ' + used.join('; ') : null };
  };
  /* ---------- probability ladders ---------- */
  const STEP = { pts: 5, reb: 2, ast: 2, tpm: 1, pra: 5, pr: 5, pa: 5, ra: 2, stl: 1, blk: 1, stocks: 1, tov: 1, fgm: 2, fga: 3, ftm: 2, fta: 2, tpa: 2, oreb: 1, dreb: 2, min: 4, fp: 5,
    pyds: 25, ptd: 1, cmp: 3, att: 3, int: 1, sk: 1, car: 3, ryds: 10, rtd: 1, tgt: 2, rec: 1, recyds: 10, rectd: 1, yac: 10, rair: 20, scrim: 10, tds: 1, touches: 3, fpts: 3, half: 3, ppr: 3,
    fgm_k: 1, fga_k: 1, xpm: 1, kpts: 2, tkl: 2, solo: 1, dsk: 1, dint: 1, pd: 1, ff: 1, qbh: 1, tfl: 1, punts: 1, in20: 1 };
  const CONT = new Set(['fp', 'fpts', 'half', 'ppr', 'dsk', 'min']);
  // P(stat >= t)
  PB.pAtLeast = (s, t) => CONT.has(s.f) ? s.D.over(t) : s.D.over(t - 0.5);
  PB.pOver = (s, line) => s.D.over(line);
  PB.ladder = function (L, s) {
    const step = STEP[s.f + (L.lg === 'nfl' && /^fg/.test(s.f) ? '_k' : '')] || STEP[s.f] || 1;
    const out = [];
    for (let t = step; t <= Math.max(step, s.proj + 4 * s.sd + step); t += step) { const p = PB.pAtLeast(s, t); if (p >= 0.08 && p <= 0.92) out.push({ t, p }); }
    out.sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5));
    return out.slice(0, 3).sort((a, b) => a.t - b.t);
  };


  /* ---------- prediction: mean from configurable factors, distribution from the player's own games ---------- */
  const Sv = z => 1 - PB.Phi(z);
  const clampF = x => Math.min(1.4, Math.max(0.7, x));
  PB.CONT = new Set(['fp', 'fpts', 'half', 'ppr', 'dsk', 'min', 'pepa', 'repa']);
  // cfg: {half, priorK, opp, kOpp, sit, kSit, h2h, kH2H, wPrev}; sc: per-stat {b, bw}
  PB.predict = function (s, cfg, sc = {}, mates = 1, mf = 1) {
    const xs = s.xs, n = xs.length;
    const wts = xs.map((x, i) => cfg.half ? Math.pow(0.5, (n - 1 - i) / cfg.half) : 1);
    const sw = wts.reduce((a, w) => a + w, 0), sx = xs.reduce((a, x, i) => a + wts[i] * x, 0);
    const base = s.prior != null && cfg.priorK ? (sx + cfg.priorK * s.prior) / (sw + cfg.priorK) : sx / sw;
    const fac = [];
    if (cfg.opp) fac.push(['opp', clampF(shrink(s.opp.raw, s.opp.n, cfg.kOpp))]);
    if (cfg.sit) { fac.push(['venue', shrink(s.ven.ratio, s.ven.n, cfg.kSit, s.priSit.ven || 1)]); if (s.rcOn) fac.push(['rest', shrink(s.rs.ratio, s.rs.n, cfg.kSit, s.priSit.rest || 1)]); }
    if (cfg.h2h) fac.push(['h2h', shrink(s.h2.ratio, s.h2.n, cfg.kH2H)]);
    if (mates !== 1) fac.push(['mates', mates]);
    const mk = typeof mf === 'object' ? mf : { k: 'matchup', f: mf };
    if (mk.f !== 1) fac.push([mk.k, mk.f]);
    if (sc.b && sc.b !== 1) fac.push(['cal', sc.b]);
    let mu = base; const steps = [];
    fac.forEach(([k, f]) => { const nx = mu * f; steps.push({ k, f, d: nx - mu }); mu = nx; });
    if (sc.muOnly) return { mu, base, steps };
    // the player's games (recency-weighted, last season at reduced weight), rescaled to the projected mean
    const sample = xs.map((x, i) => [x, wts[i]]).concat((s.prevXs || []).map(x => [x, (sc.wPrev ?? cfg.wPrev ?? 0) * (sw / Math.max(n, 1))]));
    const tw = sample.reduce((a, [, w]) => a + w, 0), sm = sample.reduce((a, [x, w]) => a + x * w, 0) / tw;
    const r = sm > 0 ? mu / sm : 1;
    const ys = sample.map(([x, w]) => [x * r, w]);
    const vm = ys.reduce((a, [y, w]) => a + w * y, 0) / tw, sd = Math.sqrt(ys.reduce((a, [y, w]) => a + w * (y - vm) ** 2, 0) / tw);
    const neff = tw * tw / sample.reduce((a, [, w]) => a + w * w, 0);
    const disc = !PB.CONT.has(s.f);
    const h = (sc.bw || 1) * Math.max(1.06 * sd * Math.pow(neff, -0.2), disc ? 0.35 : 0.5);
    const surv = x => ys.reduce((a, [y, w]) => a + w * Sv((x - y) / h), 0) / tw;
    // optional recalibration learned in the backtest: p' = logistic(pa + pc * logit(p))
    const cal = p => { if (sc.pc == null) return p; const c = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return 1 / (1 + Math.exp(-(sc.pa + sc.pc * Math.log(c / (1 - c))))); };
    const pGE = t => cal(surv(disc ? t - 0.5 : t));
    const pOver = line => cal(disc ? surv(Math.floor(line) + 0.5) : surv(line));
    const q = pr => { let lo = Math.min(...ys.map(y => y[0])) - 4 * h, hi = Math.max(...ys.map(y => y[0])) + 4 * h; for (let i = 0; i < 40; i++) { const md = (lo + hi) / 2; 1 - surv(md) < pr ? lo = md : hi = md; } return Math.max(0, (lo + hi) / 2); };
    return { mu, base, steps, sd, pGE, pOver, get lo() { return q(0.1); }, get hi() { return q(0.9); } };
  };
  PB.ladderFn = function (L, f, mu, sd, pGE) {
    const step = STEP[f + (L.lg === 'nfl' && /^fg/.test(f) ? '_k' : '')] || STEP[f] || 1;
    const out = [];
    for (let t = step; t <= mu + 4 * sd + step; t += step) { const p = pGE(t); if (p >= 0.08 && p <= 0.92) out.push({ t, p }); }
    out.sort((a, b) => Math.abs(a.p - 0.5) - Math.abs(b.p - 0.5));
    return out.slice(0, 3).sort((a, b) => a.t - b.t);
  };
  // three calls per stat: the line he clears about 80%, 50% and 25% of the time (whole-number thresholds)
  PB.calls = function (f, mu, sd, pGE) {
    const ts = []; for (let t = 1; t <= Math.ceil(mu + 5 * sd) + 1; t++) ts.push({ t, p: pGE(t) });
    const pick = target => ts.reduce((b, x) => Math.abs(x.p - target) < Math.abs(b.p - target) ? x : b, ts[0]);
    const out = []; [0.8, 0.5, 0.25].forEach(tg => { const x = pick(tg); if (x && !out.some(o => o.t === x.t)) out.push(x); });
    return out.sort((a, b) => a.t - b.t);
  };

  /* ---------- a player's full next-game projection ---------- */
  PB.playerOutlook = function (L, H, pi, game, ids, opt = {}) {
    const g = PB.gate(L, pi, opt);
    const pr = PB.project(L, H, pi, game, ids);
    if (!pr) return { gate: g, pr: null };
    const cal = L.cal || {}, cfg = cal.cfg || PB.MODEL[L.lg];
    pr.stats.forEach(s => {
      const c = cal.stats && cal.stats[s.f];
      // the blend of models where it earned its place in testing; otherwise the matchup factor where that did
      let mf = 1;
      if (PB.ensAdopted(L, s.f)) { const E = PB.estimators(L, pi, game, s, cfg); if (E && E.base > 0) { mf = { k: 'blend', f: PB.ensMu(L.cal.ens.w[s.f], E) / E.base }; s.ens = { E, w: L.cal.ens.w[s.f] }; } }
      else { const mu = PB.matchupAdopted(L, s.f) ? PB.matchupFor(L, pi, game, s.f) : null; s.mu = mu; if (mu) mf = 1 + mu.boost; }
      const P = PB.predict(s, cfg, c || {}, (g.adj && g.adj[s.f] ? g.adj[s.f].f : 1) * (g.minF || 1), mf);
      Object.assign(s, { proj: P.mu, base: P.base, steps: P.steps, sd: P.sd, pGE: P.pGE, pOver: P.pOver, lo: P.lo, hi: P.hi });
      const cx = { inj: g.st && g.st.st !== 'cleared' ? 1 : 0, mo: g.adj && g.adj[s.f] ? 1 : 0, road: game.h !== L.players[pi].t ? 1 : 0, short: PB.shortRest(L, pr.rest) ? 1 : 0 };
      const lr = PB.learnFor(L, s.f, cx);
      if (lr) { s.pGEraw = P.pGE; s.pOverRaw = P.pOver; s.pGE = t => lr.fn(P.pGE(t)); s.pOver = x => lr.fn(P.pOver(x)); s.learned = lr; }
      s.cx = cx;
      s.rel = PB.reliability(c, g.soft);
      s.calls = PB.calls(s.f, s.proj, s.sd, s.pGE);
    });
    return { gate: g, pr, play: g.play };
  };
  // how much to trust a stat's percentages, from its walk-forward test (average gap between stated and actual rates)
  PB.reliability = function (c, soft = []) {
    if (!c) return { grade: 'Untested', miss: null, note: 'not in the accuracy test' };
    const miss = c.cuts ? Math.max(...c.cuts.map(x => x.ece)) : c.test.ece;
    const grade = c.pass && !soft.length ? 'High' : miss <= 0.05 && !soft.length ? 'Good' : miss <= 0.08 ? 'Fair' : 'Rough';
    return { grade, miss, note: (c.pass ? 'passed every accuracy check' : 'within ' + (miss * 100).toFixed(1) + ' points in testing') + (soft.length ? '; lower for him: ' + soft.join(', ') : '') };
  };
  // starting configuration before any backtest has run
  PB.MODEL = { nba: { half: 20, priorK: 4, opp: 1, kOpp: 8, sit: 1, kSit: 40, h2h: 1, kH2H: 15, wPrev: 0.5 },
    nfl: { half: 8, priorK: 2, opp: 1, kOpp: 3, sit: 1, kSit: 12, h2h: 1, kH2H: 6, wPrev: 0.5 } };

  /* ---------- game odds ---------- */
  // NBA: model win %, with the team's ratings taken from games without newly-out key players.
  // NFL: win % implied by the market spread, checked against 20 seasons of results.
  PB.gameOdds = function (L, H, game) {
    const C = L.cal || {}, notes = [];
    const tc = C.team || {};
    const P = PB.teamProjection(L, H, game, {});
    let dm = 0, dt = 0; // shifts to home margin and total from key players who may sit
    [game.h, game.a].forEach(ti => {
      const sgn = ti === game.h ? 1 : -1;
      const keys = L.players.map((p, i) => i).filter(i => L.players[i].t === ti && L.playerRows[i].length && isKey(L, i) && playedCount(L, i, teamLastGames(L, ti, 5)) >= 2);
      keys.forEach(i => {
        const q = PB.playChance(L, i); if (q >= 0.99) return;
        const gs = new Set(L.playerRows[i].map(r => r.g)), R = L.teamRows[ti];
        const wo = R.filter(r => !gs.has(r.g)), wi = R.filter(r => gs.has(r.g));
        if (!wi.length) return;
        const k = L.lg === 'nba' ? 6 : 3;
        const mg = rr => mean(rr.map(r => r.pts - r.o_pts)), tt = rr => mean(rr.map(r => r.pts + r.o_pts));
        const dM = wo.length ? (mg(wo) - mg(wi)) * wo.length / (wo.length + k) : 0, dT = wo.length ? (tt(wo) - tt(wi)) * wo.length / (wo.length + k) : 0;
        dm += sgn * (1 - q) * dM; dt += (1 - q) * dT;
        notes.push(L.players[i].n + ' (' + L.teams[ti].a + ', ' + Math.round((1 - q) * 100) + '% to sit): team ' + (dM >= 0 ? '+' : '−') + Math.abs(dM).toFixed(1) + ' margin without him over ' + wo.length + ' game' + (wo.length === 1 ? '' : 's') + ', after shrinkage');
      });
    });
    const margin = P.margin + dm, total = P.total + dt;
    const res = { P, margin, total, notes, win: null, winSrc: null };
    if (L.lg === 'nba' || !(C.market && game.sp != null)) {
      res.win = tc.wc != null ? 1 / (1 + Math.exp(-(tc.wa + tc.wc * margin))) : PB.Phi(margin / (tc.sdMargin || L.C.sdMargin));
      res.winSrc = 'model'; res.winRel = tc.test ? tc.test.win : null;
    } else { res.win = PB.Phi(game.sp / C.market.s); res.winSrc = 'market'; res.winRel = C.market.test; res.model = PB.Phi(margin / (tc.sdMargin || L.C.sdMargin)); }
    res.pOverTotal = line => tc.tc != null ? 1 / (1 + Math.exp(-(tc.ta + tc.tc * (total - line)))) : 1 - PB.Phi((line - total) / (tc.sdTotal || 18));
    res.totRel = tc.test ? tc.test.total : null;
    return res;
  };
  /* ---------- who and what to predict (shared by the page and the ledger) ---------- */
  PB.posOf = (L, pi) => L.lg === 'nba' ? L.players[pi].p5 : (L.players[pi].pp || L.players[pi].p);
  PB.keyStats = function (L, pi) {
    if (L.lg === 'nba') return ['pts', 'reb', 'ast', 'tpm', 'pra', 'stocks'];
    const pp = PB.posOf(L, pi);
    return pp === 'QB' ? ['pyds', 'ptd', 'int', 'ryds'] : pp === 'RB' || pp === 'FB' ? ['ryds', 'car', 'rec', 'recyds', 'tds'] : pp === 'K' ? ['fgm', 'xpm', 'kpts'] : ['rec', 'recyds', 'rectd', 'tgt'];
  }
  PB.projStats = function (L, pi) {
    if (L.lg === 'nba') return ['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stocks', 'tov', 'fgm', 'fga', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'min', 'fp'];
    const pp = PB.posOf(L, pi);
    if (pp === 'QB') return ['pyds', 'ptd', 'cmp', 'att', 'int', 'car', 'ryds', 'ppr'];
    if (pp === 'RB' || pp === 'FB') return ['ryds', 'car', 'rtd', 'tgt', 'rec', 'recyds', 'scrim', 'tds', 'ppr'];
    if (pp === 'WR' || pp === 'TE') return ['rec', 'recyds', 'rectd', 'tgt', 'tds', 'ppr'];
    if (pp === 'K') return ['fgm', 'xpm', 'kpts'];
    return ['tkl', 'solo', 'tfl', 'dsk', 'qbh', 'dint', 'pd'];
  }
  PB.avgStat = (L, i, f) => { const r = L.playerRows[i]; return r.length ? r.reduce((s, x) => s + (x[f] || 0), 0) / r.length : 0; };
  // rotation players, including anyone on the injury report who has a real role this season
  PB.teamPlayers = function (L, ti) {
    const recent = new Set(L.teamRows[ti].slice(-(L.lg === 'nba' ? 5 : 3)).map(r => r.g));
    const listed = new Set(((L.inj && L.inj.byT.get(ti)) || []).map(e => e.p).filter(p => p != null));
    return L.players.map((p, i) => i).filter(i => {
      const p = L.players[i]; if (p.t !== ti) return false;
      const rows = L.playerRows[i].filter(r => r.t === ti), n = rows.length; if (!n) return false;
      if (!rows.some(r => recent.has(r.g)) && !(listed.has(i) && n >= 4)) return false;
      if (L.lg === 'nba') return rows.reduce((a, r) => a + r.min, 0) / n >= 14;
      const pp = PB.posOf(L, i), last = rows.slice(-3), av = f => last.reduce((a, r) => a + (r[f] || 0), 0) / last.length;
      if (pp === 'QB') return av('att') >= 10;
      if (pp === 'RB' || pp === 'FB') return av('car') + av('tgt') >= 5;
      if (pp === 'WR' || pp === 'TE') return av('tgt') >= 2.5;
      return pp === 'K';
    }).sort((a, b) => PB.playChance(L, b) - PB.playChance(L, a) || (L.lg === 'nba' ? PB.avgStat(L, b, 'min') - PB.avgStat(L, a, 'min') : PB.avgStat(L, b, 'ppr') - PB.avgStat(L, a, 'ppr')));
  }

  /* ---------- learning from results (learning.json, written by pipeline/learn.js) ----------
     Only corrections that have switched on (enough graded live calls, and proven on recent days) are applied. */
  const lgtL = p => { const c = Math.min(Math.max(p, 1e-4), 1 - 1e-4); return Math.log(c / (1 - c)); };
  PB.learnFor = function (L, f, cx) {
    const R = L.learn; if (!R) return null;
    const c = R.calib && R.calib[f], on = c && c.status === 'active';
    const shifts = Object.entries(R.ctx || {}).filter(([k, v]) => v.status === 'active' && cx && cx[k]).map(([k, v]) => [k, v.d]);
    if (!on && !shifts.length) return null;
    const a = on ? c.a : 0, b = on ? c.c : 1, d = shifts.reduce((t, [, v]) => t + v, 0);
    return { a, b, d, shifts: shifts.map(x => x[0]), calib: on, fn: p => 1 / (1 + Math.exp(-(a + b * lgtL(p) + d))) };
  };
  PB.shortRest = (L, rest) => rest != null && (L.lg === 'nba' ? rest <= 1 : rest <= 5);   // back-to-back; NFL short week

  /* ---------- the ensemble: several independent estimates of a player's average, blended ----------
     Each "mind" looks at the same player differently:
       base   recency-weighted season, blended with last season (the original model)
       flat   plain season average (no recency)
       l10    last 10 games (hot/cold)
       rate   his production per minute (NBA) or per snap (NFL), recency-weighted, times his recent minutes/snaps:
              catches role changes before the raw average does
       prior  last season's average (stable talent level)
       mu     base adjusted for the matchup (defense vs his position, his form)
     backtest.js learns, per stat, the blend weights (non-negative, summing to 1) on the first half of the season and
     keeps the blend only for stats where it lowers test log loss on the second half (calibration.json -> ens). */
  PB.ESTIMATORS = ['base', 'flat', 'l10', 'rate', 'prior', 'mu', 'usg'];
  /* usage shift: when rotation teammates are out (or may be, weighted by their chance of playing), the plays they use
     (shots, free-throw trips, turnovers) go to the players left, in proportion to the plays each already uses.
     The factor applies to scoring stats, and to the scoring part of combos. NBA only. */
  const SHOT = new Set(['pts', 'fga', 'fgm', 'tpm', 'tpa', 'ftm', 'fta', 'fg2m', 'fg2a']), COMBO = new Set(['pra', 'pr', 'pa', 'fp']);
  PB.usageFactor = function (L, pi, absentW) {
    if (L.lg !== 'nba') return 1;
    const p = L.players[pi], ti = p.t, recent = new Set(L.teamRows[ti].slice(-10).map(r => r.g));
    const plays = i => { const rs = L.playerRows[i].filter(r => r.t === ti); return rs.length ? rs.reduce((a, r) => a + (r.fga || 0) + 0.44 * (r.fta || 0) + (r.tov || 0), 0) / rs.length : 0; };
    let freed = 0, keep = 0;
    L.players.forEach((q, j) => {
      if (q.t !== ti) return;
      const inRotation = L.playerRows[j].filter(r => recent.has(r.g)).length >= Math.min(5, recent.size / 2);
      if (!inRotation && j !== pi) return;
      const a = j === pi ? 0 : Math.max(0, Math.min(1, absentW(j))), u = plays(j);
      freed += a * u; keep += (1 - a) * u;
    });
    return keep > 0 ? 1 + freed / keep : 1;
  };
  const shotShare = PB.shotShare = (f, rows) => SHOT.has(f) ? 1 : COMBO.has(f) ? (s => s.f > 0 ? s.p / s.f : 0)(rows.reduce((a, r) => ({ p: a.p + (r.pts || 0), f: a.f + (f === 'pra' ? r.pts + r.reb + r.ast : f === 'pr' ? r.pts + r.reb : f === 'pa' ? r.pts + r.ast : r.fp || 0) }), { p: 0, f: 0 })) : 0;
  const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
  PB.estimatorsFrom = function (s, cfg, ex) {
    const xs = s.xs, n = xs.length; if (!n) return null;
    const base = PB.predict(s, cfg, { muOnly: 1 }).base;
    const flat = avg(xs), l10 = n >= 5 ? avg(xs.slice(-10)) : flat;
    let rate = flat;
    const m = ex && ex.mins;
    if (m && m.length === n) {
      let sw = 0, sx = 0, sm = 0;
      xs.forEach((x, i) => { const w = Math.pow(0.5, (n - 1 - i) / 10); sx += w * x; sm += w * (m[i] || 0); sw += w; });
      const recent = avg(m.slice(-5));
      if (sm > 0 && recent > 0) rate = sx / sm * recent;
    }
    const prior = s.prior != null ? s.prior : base;
    const mu = base * (1 + ((ex && ex.mb) || 0));
    const usg = base * (1 + (((ex && ex.uf) || 1) - 1) * ((ex && ex.ush) || 0));
    return { base, flat, l10, rate, prior, mu, usg };
  };
  PB.SNAPF = { nba: 'min', nfl: 'osn' };
  PB.estimators = function (L, pi, game, s, cfg) {
    const rows = L.playerRows[pi], mf = PB.SNAPF[L.lg];
    const mins = rows.map(r => r[mf] || 0);
    const m = PB.matchupStats(L).includes(s.f) ? PB.matchupFor(L, pi, game, s.f) : null;
    const uf = PB.usageFactor(L, pi, j => 1 - PB.playChance(L, j));
    return PB.estimatorsFrom(s, cfg, { mins, mb: m ? m.boost : 0, uf, ush: shotShare(s.f, rows) });
  };
  PB.ensAdopted = (L, f) => !!(L.cal && L.cal.ens && L.cal.ens.adopt && L.cal.ens.adopt.includes(f) && L.cal.ens.w && L.cal.ens.w[f]);
  PB.ensMu = (w, E) => PB.ESTIMATORS.reduce((a, k, i) => a + (w[i] || 0) * (E[k] != null ? E[k] : E.base), 0);

  /* ---------- matchups ----------
     What the opponent gives up to a player's position group, against what he is good at and how he's playing now.
     O: the players of his group who faced this opponent produced O times their own usual output (each measured
        against his own average before that game, so a defense isn't called weak for having faced good players).
     boost = b(tier) * (O' - 1) + bForm * (last 5 / season - 1),  O' shrunk toward 1 by k games.
     Coefficients, the flag threshold and which stats/sides may be flagged come from matchup_model.json (fit on five
     past seasons, graded on two it never saw). */
  const G3 = p5 => (p5 === 'PG' || p5 === 'SG' || p5 === 'G') ? 'G' : p5 === 'C' ? 'C' : 'F';
  const NFLG = { QB: 'QB', RB: 'RB', FB: 'RB', WR: 'WR', TE: 'TE' };
  PB.GROUP_LABEL = { SG: 'starting guards', SF: 'starting forwards', SC: 'starting centers', BG: 'bench guards', BF: 'bench forwards', BC: 'bench centers', QB: 'quarterbacks', RB: 'running backs', WR: 'receivers', TE: 'tight ends' };
  function rowGroup(L, r) { const p = L.players[r.p]; return L.lg === 'nba' ? (r.st === 1 ? 'S' : 'B') + G3(p.p5 || p.p) : NFLG[p.p] || null; }
  PB.nextGroup = function (L, pi) {
    const p = L.players[pi];
    if (L.lg !== 'nba') return NFLG[p.p] || null;
    const last = L.playerRows[pi].slice(-10); if (!last.length) return null;
    return (last.filter(r => r.st === 1).length >= last.length / 2 ? 'S' : 'B') + G3(p.p5 || p.p);
  };
  const statOf = (r, f) => f === 'pra' ? (r.pts || 0) + (r.reb || 0) + (r.ast || 0) : r[f] || 0;
  PB.matchupPrep = function (L) {
    if (L._mu !== undefined) return L._mu;
    const M = L.mm; if (!M) return (L._mu = null);
    const out = {};
    Object.entries(M).forEach(([f, m]) => {
      if (!m || !m.minPrior) return;
      const agg = new Map(), players = new Map();
      L.players.forEach((p, pi) => {
        const rows = L.playerRows[pi]; if (!rows.length) return;
        let sum = 0;
        rows.forEach((r, i) => {
          const grp = rowGroup(L, r); if (!grp) { sum += statOf(r, f); return; }
          const k = r.o + '|' + grp; let a = agg.get(k); if (!a) agg.set(k, a = { ac: 0, ex: 0, g: new Set() });
          a.g.add(r.g);
          if (i >= 5 && sum > 0) { a.ac += statOf(r, f); a.ex += sum / i; }
          sum += statOf(r, f);
        });
        const n = rows.length, B = sum / n;
        if (n < m.minPrior || !(B > 0)) return;
        const grp = PB.nextGroup(L, pi); if (!grp) return;
        if (B < (m.minB || 0)) return;
        if (L.lg === 'nba') { if (rows.reduce((s, r) => s + (r.min || 0), 0) / n < 20) return; }
        else if (!(m.grps || []).includes(grp)) return;
        const l5 = n >= 5 ? rows.slice(-5).reduce((s, r) => s + statOf(r, f), 0) / 5 : null;
        players.set(pi, { B, L5: l5, n, grp });
      });
      // tier: top third of his group in this stat
      const byG = new Map(); players.forEach((v, pi) => { if (!byG.has(v.grp)) byG.set(v.grp, []); byG.get(v.grp).push(v.B); });
      byG.forEach(a => a.sort((x, y) => x - y));
      players.forEach(v => { const a = byG.get(v.grp); const below = a.filter(x => x < v.B).length; v.pct = a.length > 1 ? below / (a.length - 1) : 0.5; v.top = v.pct >= 2 / 3; });
      // each defense against each group, ranked (1 = gives up the most relative to what those players usually do)
      const opp = new Map(), groups = new Set(); agg.forEach((a, k) => { const [o, grp] = k.split('|'); groups.add(grp); if (a.g.size >= m.minPrior && a.ex > 0) opp.set(k, { O: a.ac / a.ex, n: a.g.size }); });
      groups.forEach(grp => {
        const list = L.teams.map((t, ti) => [ti, opp.get(ti + '|' + grp)]).filter(x => x[1]).sort((x, y) => y[1].O - x[1].O);
        list.forEach(([ti, v], i) => { v.rank = i + 1; v.of = list.length; });
      });
      out[f] = { m, players, opp };
    });
    return (L._mu = out);
  };
  // stats whose flags passed the test (others are computed for reference only)
  PB.matchupStats = (L, all) => { const P = PB.matchupPrep(L); return P ? Object.keys(P).filter(f => all || P[f].m.use) : []; };
  PB.matchupFor = function (L, pi, game, f) {
    const P = PB.matchupPrep(L); if (!P || !P[f]) return null;
    const { m, players, opp } = P[f];
    const v = players.get(pi); if (!v) return null;
    const p = L.players[pi], oT = game.h === p.t ? game.a : game.h;
    const o = opp.get(oT + '|' + v.grp); if (!o) return null;
    const adj = (o.n * o.O + m.k) / (o.n + m.k) - 1;
    const form = v.L5 != null ? Math.min(3, v.L5 / v.B) : 1;
    const oppPart = (v.top ? m.bTop : m.bRest) * adj, formPart = m.bForm * (form - 1);
    const boost0 = Math.max(-0.5, Math.min(0.6, oppPart + formPart));
    const lm = L.learn && L.learn.mu && L.learn.mu[f], lam = lm && lm.status === 'active' ? lm.lam : 1;   // learned from graded flags
    const boost = boost0 * lam;
    const T = (L.mmMeta && L.mmMeta.thresh) || 0.12, OM = (L.mmMeta && L.mmMeta.oppMin) || 0.04;
    const flag = boost >= T && oppPart >= OM && m.fav ? 'fav' : boost <= -T && oppPart <= -OM && m.unfav ? 'unfav' : null;
    return { f, opp: oT, grp: v.grp, B: v.B, L5: v.L5, n: v.n, form, top: v.top, pct: v.pct, O: o.O, oN: o.n, rank: o.rank, of: o.of, adj, oppPart: oppPart * lam, formPart: formPart * lam, boost, boost0, lam, proj: v.B * (1 + boost), flag };
  };
  // adopted into the main projections only for stats where it improved this season's walk-forward test
  PB.matchupAdopted = (L, f) => !!(L.cal && L.cal.matchup && L.cal.matchup.adopt && L.cal.matchup.adopt.includes(f) && L.mm && L.mm[f] && L.mm[f].use);
  // the stats stored in the prediction ledger and graded on the Record page
  PB.ledgerStats = (L, pi) => L.lg === 'nba' ? ['pts', 'reb', 'ast', 'tpm', 'pra', 'pr', 'pa', 'ra', 'stl', 'blk', 'stocks', 'tov', 'min'] : PB.projStats(L, pi);
})(PB);
