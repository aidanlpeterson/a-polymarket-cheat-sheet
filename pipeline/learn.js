/* Learning from results.
   Everything the site predicted live (locked before tip-off) is graded against what happened, and four learners are fit:
     1. calib  per stat: a recalibration curve on the live percentages (p' = logistic(a + c*logit p)), fit with a pull toward
               "no change"; switched on only once it has 600+ graded calls AND it improves log loss on the most recent 30% of days
     2. ctx    per situation (player on the injury report, teammates out, road game, short rest): a shift in log-odds,
               shrunk toward zero; on once 400+ graded calls and |z| >= 2.5
     3. locks  per reliability grade: how much the model's view should move Polymarket's price, from graded props
               (outcome ~ logit(market) + disagreement); replaces the fixed blend once 400+ graded props in that grade
     4. mu     per stat: how strong matchup flags really are (scale on the expected boost), shrunk toward 1; on at 150+ flags
   Learners fit on RAW (uncorrected) probabilities, so the site never learns from its own corrections.
   Also writes where the model is strongest and weakest, so the Accuracy page can show it.
   Usage: node learn.js SITE_DIR CACHE_DIR      -> SITE_DIR/data/learning.json */
'use strict';
const fs = require('fs'), path = require('path');
const SITE = process.argv[2], CACHE = process.argv[3];
global.window = {};
eval(fs.readFileSync(path.join(SITE, 'core.js'), 'utf8') + '\n' + fs.readFileSync(path.join(SITE, 'model.js'), 'utf8') + '\nglobal.PB = PB;');
const read = f => JSON.parse(fs.readFileSync(path.join(SITE, 'data', f)));
const LDIR = path.join(SITE, 'data', 'ledger');
// Every learner also needs results from at least 14 different game days: one night's calls move together (a player's
// ~40 calls in one game share his one performance), so a single slate must never be enough to switch anything on.
// Significance is computed with player-games as the unit (cluster-robust), not individual calls.
const RULES = {
  minDays: 14,
  calib: { minN: 600, holdout: 0.3, minGain: 0.001, ridge: 20 },
  ctx: { minN: 400, z: 2.5, shrinkN: 300 },
  locks: { minN: 400, ridge: 20 },
  mu: { minN: 150, shrinkN: 150, lo: 0.3, hi: 1.5 },
};
const nDays = es => new Set(es.map(e => e.d)).size;
// cluster-robust z for sum(y - p): clusters are player-games
const zClustered = es => { const m = new Map(); es.forEach(e => { const k = e.d + '|' + e.pid; m.set(k, (m.get(k) || 0) + e.y - e.p); }); let s = 0, v = 0; m.forEach(r => { s += r; v += r * r; }); return v ? s / Math.sqrt(v) : 0; };
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const clip = p => Math.min(Math.max(p, 1e-4), 1 - 1e-4);
const lgt = p => { const c = clip(p); return Math.log(c / (1 - c)); };
const sig = x => 1 / (1 + Math.exp(-x));
const ll = ev => mean(ev.map(e => -(e.y ? Math.log(clip(e.p)) : Math.log(1 - clip(e.p)))));
const r4 = x => +x.toFixed(4);

// logistic regression with a ridge pull toward a prior (IRLS); X rows include the intercept column
function logit(rows, y, prior, lam) {
  const k = prior.length; let b = prior.slice();
  for (let it = 0; it < 60; it++) {
    const g = new Array(k).fill(0), H = Array.from({ length: k }, () => new Array(k).fill(0));
    rows.forEach((x, j) => { const q = sig(x.reduce((a, v, i) => a + v * b[i], 0)), w = Math.max(q * (1 - q), 1e-9); for (let i = 0; i < k; i++) { g[i] += (y[j] - q) * x[i]; for (let l = 0; l < k; l++) H[i][l] += w * x[i] * x[l]; } });
    for (let i = 0; i < k; i++) { g[i] -= lam * (b[i] - prior[i]); H[i][i] += lam; }
    const d = solve(H, g); if (!d) break;
    b = b.map((v, i) => v + d[i]); if (d.reduce((a, v) => a + Math.abs(v), 0) < 1e-8) break;
  }
  return b;
}
function solve(A, v) {
  const n = v.length, M = A.map((r, i) => r.concat([v[i]]));
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-12) return null; [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < n; r++) if (r !== c) { const f = M[r][c] / M[c][c]; for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}

const out = { built: new Date().toISOString(), rules: RULES };
['nba', 'nfl'].forEach(lg => {
  const L = PB.prepare(read(lg + '.json'));
  const gIndex = new Map(L.games.map((g, i) => [g.d + ':' + L.teams[g.a].a + '@' + L.teams[g.h].a, i]));
  const rowOf = (pid, gi) => { const pi = L.pidIndex.get(String(pid)); return pi == null ? null : L.playerRows[pi].find(r => r.g === gi) || null; };
  const val = (r, f) => f === 'pra' ? r.pts + r.reb + r.ast : f === 'pr' ? r.pts + r.reb : f === 'pa' ? r.pts + r.ast : f === 'ra' ? r.reb + r.ast : f === 'stocks' ? r.stl + r.blk
    : f === 'scrim' ? (r.ryds || 0) + (r.recyds || 0) : f === 'tds' ? (r.rtd || 0) + (r.rectd || 0) : f === 'kpts' ? 3 * (r.fgm || 0) + (r.xpm || 0) : r[f] || 0;
  // ---- 1+2: graded live calls (raw probability, outcome, context)
  const ev = [];
  fs.readdirSync(LDIR).filter(f => new RegExp('^' + lg + '-\\d{4}-\\d\\d-\\d\\d\\.json$').test(f)).forEach(f => {
    const book = JSON.parse(fs.readFileSync(path.join(LDIR, f)));
    Object.entries(book).forEach(([k, e]) => {
      if (e.src !== 'live') return;
      const gi = gIndex.get(k); if (gi == null) return;           // not final yet
      const g = L.games[gi];
      e.players.forEach(pl => {
        const row = rowOf(pl.p, gi); if (!row) return;           // didn't play: calls are "if he plays"
        const cx = pl.cx || {};
        Object.entries(pl.s).forEach(([f, a]) => {
          const raw = pl.r && pl.r[f];
          for (let i = 1, j = 0; i < a.length; i += 2, j++) {
            const p = raw ? raw[j] : a[i + 1];
            ev.push({ d: e.d, pid: pl.p, f, p, y: val(row, f) >= a[i] ? 1 : 0, rel: pl.rel ? pl.rel[f] : null, inj: cx.i ? 1 : 0, mo: cx.m && cx.m.includes(f) ? 1 : 0, road: cx.r ? 1 : 0, short: cx.b ? 1 : 0 });
          }
        });
      });
    });
  });
  const days = [...new Set(ev.map(e => e.d))].sort();
  const R = { events: ev.length, days: days.length, first: days[0] || null, last: days[days.length - 1] || null, calib: {}, ctx: {}, bands: {}, stats: {}, strong: [], weak: [] };
  // calibration by stat
  const byF = {}; ev.forEach(e => (byF[e.f] = byF[e.f] || []).push(e));
  Object.entries(byF).forEach(([f, es]) => {
    const c = RULES.calib, n = es.length;
    const fitOn = set => logit(set.map(e => [1, lgt(e.p)]), set.map(e => e.y), [0, 1], c.ridge);
    const days = nDays(es);
    let status = n < c.minN || days < RULES.minDays ? 'collecting' : 'checked', gain = null, ab = null;
    if (status === 'checked') {
      const ds = [...new Set(es.map(e => e.d))].sort(), cut = ds[Math.floor(ds.length * (1 - c.holdout))];
      const tr = es.filter(e => e.d < cut), te = es.filter(e => e.d >= cut);
      if (tr.length >= 200 && te.length >= 100) {
        const b = fitOn(tr); gain = ll(te) - ll(te.map(e => ({ y: e.y, p: sig(b[0] + b[1] * lgt(e.p)) })));
        if (gain >= c.minGain) { status = 'active'; ab = fitOn(es); }
      }
    }
    R.calib[f] = { n, need: c.minN, days, needDays: RULES.minDays, status, gain: gain == null ? null : r4(gain), a: ab ? r4(ab[0]) : 0, c: ab ? r4(ab[1]) : 1 };
    // bands, and an overall "runs hot / cold" score
    const B = [[0, .2], [.2, .35], [.35, .5], [.5, .65], [.65, .8], [.8, 1.01]].map(([lo, hi]) => { const s = es.filter(e => e.p >= lo && e.p < hi); return { lo, hi, n: s.length, p: s.length ? r4(mean(s.map(e => e.p))) : null, y: s.length ? r4(mean(s.map(e => e.y))) : null }; });
    R.bands[f] = B;
    const z = zClustered(es);
    const ece = B.reduce((a, b) => a + (b.n ? b.n / n * Math.abs(b.p - b.y) : 0), 0);
    const brier = mean(es.map(e => (e.p - e.y) ** 2)), brier0 = mean(es.map(e => (mean(es.map(x => x.y)) - e.y) ** 2));
    R.stats[f] = { n, hit: r4(mean(es.map(e => e.y))), said: r4(mean(es.map(e => e.p))), z: r4(z), ece: r4(ece), skill: brier0 ? r4(1 - brier / brier0) : null };
  });
  // situations: shift in log-odds after the stat's own recalibration, pooled across stats
  ['inj', 'mo', 'road', 'short'].forEach(k => {
    const c = RULES.ctx;
    const es = ev.filter(e => e[k]).map(e => { const cb = R.calib[e.f]; const p = cb && cb.status === 'active' ? sig(cb.a + cb.c * lgt(e.p)) : e.p; return { p, y: e.y, d: e.d, pid: e.pid }; });
    const n = es.length, num = es.reduce((a, e) => a + e.y - e.p, 0), den = es.reduce((a, e) => a + e.p * (1 - e.p), 0);
    const z = zClustered(es), d = den ? num / (den + c.shrinkN * 0.25) : 0, days = nDays(es);
    R.ctx[k] = { n, need: c.minN, days, needDays: RULES.minDays, z: r4(z), d: r4(d), status: n < c.minN || days < RULES.minDays ? 'collecting' : Math.abs(z) >= c.z ? 'active' : 'checked', hit: n ? r4(mean(es.map(e => e.y))) : null, said: n ? r4(mean(es.map(e => e.p))) : null };
  });
  // strongest and weakest stats (enough calls to say)
  const rated = Object.entries(R.stats).filter(([, s]) => s.n >= 200);
  R.strong = rated.filter(([, s]) => Math.abs(s.z) < 2 && s.ece <= 0.03).sort((a, b) => (b[1].skill || 0) - (a[1].skill || 0)).slice(0, 6).map(([f, s]) => Object.assign({ f }, s));
  R.weak = rated.filter(([, s]) => Math.abs(s.z) >= 2.5 || s.ece > 0.05).sort((a, b) => Math.abs(b[1].z) - Math.abs(a[1].z)).slice(0, 6).map(([f, s]) => Object.assign({ f }, s));

  // ---- 3: locks blend from graded Polymarket props (saved by snapshot.js before each game tipped)
  const PDIR = path.join(CACHE, 'props');
  const props = [];
  if (fs.existsSync(PDIR)) fs.readdirSync(PDIR).filter(f => f.startsWith(lg + '-')).forEach(f => {
    const doc = JSON.parse(fs.readFileSync(path.join(PDIR, f)));
    Object.values(doc).forEach(x => {
      const gi = gIndex.get(x.g); if (gi == null) return;
      const row = rowOf(x.p, gi);
      props.push({ d: x.g.slice(0, 10), rel: x.rel, pm: x.pm, mp: x.mp, y: row && val(row, x.f) > x.l ? 1 : 0 });   // sat out -> "No"
    });
  });
  R.locks = {};
  ['H', 'G', 'F', 'R'].forEach(gr => {
    const es = props.filter(e => (e.rel || '')[0] === gr && e.pm > 0.02 && e.pm < 0.98);
    const c = RULES.locks, n = es.length;
    const days = nDays(es);
    let res = { n, need: c.minN, days, needDays: RULES.minDays, status: n < c.minN || days < RULES.minDays ? 'collecting' : 'active' };
    if (n >= 50) {
      const X = es.map(e => [1, lgt(e.pm), lgt(e.mp) - lgt(e.pm)]), Y = es.map(e => e.y);
      const b = logit(X, Y, [0, 1, 0], c.ridge);
      // standard error of the disagreement term (from the Hessian), for a z-score
      let h = 0; X.forEach(x => { const q = sig(b[0] + b[1] * x[1] + b[2] * x[2]); h += q * (1 - q) * x[2] * x[2]; });
      res = Object.assign(res, { a: r4(b[0]), b: r4(b[1]), c: r4(Math.max(0, b[2])), cRaw: r4(b[2]), z: h ? r4(b[2] * Math.sqrt(h)) : null,
        llMarket: r4(ll(es.map(e => ({ p: e.pm, y: e.y })))), llModel: r4(ll(es.map(e => ({ p: e.mp, y: e.y })))) });
    }
    R.locks[gr] = res;
  });
  R.props = props.length;

  // ---- 4: matchup strength, from graded matchup flags
  R.mu = {};
  if (lg === 'nba') {
    const fl = [];
    fs.readdirSync(LDIR).filter(f => f.startsWith('mu-nba-')).forEach(f => JSON.parse(fs.readFileSync(path.join(LDIR, f))).flags.forEach(e => { if (e.res && !e.res.dnp && e.B > 0) fl.push(e); }));
    const byS = {}; fl.forEach(e => (byS[e.f] = byS[e.f] || []).push(e));
    Object.entries(byS).forEach(([f, es]) => {
      const c = RULES.mu, n = es.length;
      const bz = e => e.boost0 != null ? e.boost0 : e.boost;
      const num = es.reduce((a, e) => a + bz(e) * (e.res.x / e.B - 1), 0), den = es.reduce((a, e) => a + bz(e) ** 2, 0);
      const lam = den ? num / den : 1, shr = (n * lam + c.shrinkN) / (n + c.shrinkN);
      const days = nDays(es);
      R.mu[f] = { n, need: c.minN, days, needDays: RULES.minDays, raw: r4(lam), lam: r4(Math.min(c.hi, Math.max(c.lo, shr))), status: n < c.minN || days < RULES.minDays ? 'collecting' : 'active', beat: r4(mean(es.map(e => e.res.beat))) };
    });
  }
  out[lg] = R;
  console.log(lg, 'learning: graded calls', ev.length, 'days', days.length, '| calib active', Object.entries(R.calib).filter(([, x]) => x.status === 'active').map(([f]) => f).join(',') || 'none',
    '| situations', Object.entries(R.ctx).map(([k, x]) => k + ':' + x.n + '/' + x.status).join(' '), '| props graded', props.length, '| matchup flags', Object.values(R.mu).reduce((a, x) => a + x.n, 0));
});
fs.writeFileSync(path.join(SITE, 'data', 'learning.json'), JSON.stringify(out));
