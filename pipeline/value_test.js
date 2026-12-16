/* Does the model add anything to the market's closing line?
   For each game market (moneyline, spread, total): logistic regression of the result on the market's de-vigged
   probability plus the model's disagreement with it. A positive, significant disagreement weight means the model
   carries information the line missed; otherwise its opinion gets no weight in locks for that market.
   Also a fit-early / bet-late simulation of betting the model's edges at the closing price.
   Usage: node value_test.js SITE_DIR RAW_DIR CACHE_DIR   -> adds "value" to SITE_DIR/data/calibration.json */
'use strict';
const fs = require('fs'), path = require('path');
const [SITE, RAW, CACHE] = process.argv.slice(2);
const calPath = path.join(SITE, 'data', 'calibration.json');
const cal = JSON.parse(fs.readFileSync(calPath));
const sig = x => 1 / (1 + Math.exp(-x)), lg = p => Math.log(Math.min(Math.max(p, 1e-4), 1 - 1e-4) / (1 - Math.min(Math.max(p, 1e-4), 1 - 1e-4)));
const imp = a => a == null || a === '' || isNaN(+a) ? null : (+a < 0 ? -a / (-a + 100) : 100 / (+a + 100));
const devig = (a, b) => { const x = imp(a), y = imp(b); return x == null || y == null ? null : x / (x + y); };
const Phi = z => { const t = 1 / (1 + 0.2316419 * Math.abs(z)), d = 0.3989423 * Math.exp(-z * z / 2), p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); return z > 0 ? 1 - p : p; };
function csv(file) {
  const L = fs.readFileSync(file, 'utf8').trim().split('\n'), h = L[0].split(',');
  return L.slice(1).map(l => { const c = l.split(','); const o = {}; h.forEach((k, i) => o[k] = c[i]); return o; });
}
// logistic regression with standard errors (IRLS)
function logit(X, y) {
  const k = X[0].length; let b = new Array(k).fill(0);
  let H = null;
  for (let it = 0; it < 50; it++) {
    const g = new Array(k).fill(0); H = Array.from({ length: k }, () => new Array(k).fill(0));
    X.forEach((x, i) => { const p = sig(x.reduce((s, v, j) => s + v * b[j], 0)), w = p * (1 - p); for (let j = 0; j < k; j++) { g[j] += (y[i] - p) * x[j]; for (let l = 0; l < k; l++) H[j][l] += w * x[j] * x[l]; } });
    const d = solve(H, g); b = b.map((v, j) => v + d[j]); if (d.reduce((s, v) => s + Math.abs(v), 0) < 1e-8) break;
  }
  const inv = invert(H);
  return { b, se: inv.map((r, j) => Math.sqrt(Math.max(r[j], 0))) };
}
function solve(A, v) { const n = v.length, M = A.map((r, i) => r.concat([v[i]])); for (let i = 0; i < n; i++) { let m = i; for (let j = i + 1; j < n; j++) if (Math.abs(M[j][i]) > Math.abs(M[m][i])) m = j; [M[i], M[m]] = [M[m], M[i]]; for (let j = i + 1; j < n; j++) { const f = M[j][i] / M[i][i]; for (let l = i; l <= n; l++) M[j][l] -= f * M[i][l]; } } const x = new Array(n).fill(0); for (let i = n - 1; i >= 0; i--) { x[i] = (M[i][n] - M.slice(i + 1).reduce((s, r, j) => s + M[i][i + 1 + j] * x[i + 1 + j], 0)) / M[i][i]; } return x; }
function invert(A) { const n = A.length; return A.map((_, j) => solve(A, A.map((__, i) => (i === j ? 1 : 0)))).map((c, j, all) => all.map(col => col[j])); }

function evaluate(name, rows, feat, priceOf) {
  // rows: {day, y, pm (market prob of the 'yes' side), x (model feature)}
  rows = rows.filter(r => r.y != null && r.pm != null && isFinite(r.x)).sort((a, b) => a.day.localeCompare(b.day));
  if (rows.length < 80) return { n: rows.length, use: false, note: 'too few games with lines' };
  const X = r => [1, lg(r.pm), feat(r)], fit = logit(rows.map(X), rows.map(r => r.y));
  const z = fit.b[2] / fit.se[2];
  // fit on the first 60%, bet the rest where the blended chance beats the price
  const cut = Math.floor(rows.length * 0.6), early = rows.slice(0, cut), late = rows.slice(cut);
  const f2 = logit(early.map(X), early.map(r => r.y));
  let bets = 0, won = 0, units = 0;
  late.forEach(r => {
    const p = sig(X(r).reduce((s, v, j) => s + v * f2.b[j], 0));
    [[p, r.y, priceOf(r, true)], [1 - p, 1 - r.y, priceOf(r, false)]].forEach(([q, y, price]) => {
      if (price && q - price > 0.03) { bets++; won += y; units += y ? (1 - price) / price : -1; }
    });
  });
  const base = rows.map(r => (r.pm - r.y) ** 2).reduce((a, b) => a + b, 0) / rows.length;
  return { n: rows.length, b: fit.b.map(v => +v.toFixed(4)), se: fit.se.map(v => +v.toFixed(4)), z: +z.toFixed(2), use: fit.b[2] > 0 && z > 1.64,
    sim: { games: late.length, bets, won, units: +units.toFixed(2), roi: bets ? +(units / bets).toFixed(3) : null }, marketBrier: +base.toFixed(4) };
}

const out = {};
// NBA: closing DraftKings lines from ESPN
{
  const L = csv(path.join(CACHE, 'nba_lines.csv'));
  const D = JSON.parse(fs.readFileSync(path.join(SITE, 'data', 'nba.json')));
  const tid = new Map(D.teams.map((t, i) => [String(t.id), i]));
  const res = new Map(D.games.map(g => [g.d + ':' + g.h + ':' + g.a, g]));
  const recs = new Map((cal.nba.team.recs || []).map(r => [r[0] + ':' + r[1] + ':' + r[2], r]));
  const rows = [];
  L.forEach(l => {
    const h = tid.get(l.team_id), a = tid.get(l.opponent_team_id), k = l.game_date + ':' + h + ':' + a;
    const g = res.get(k), r = recs.get(k); if (!g || !r || l.spread_home === '' || l.spread_home == null) return;
    const m = g.hs - g.as, t = g.hs + g.as, sp = +l.spread_home, tot = +l.total;
    rows.push({ day: l.game_date, margin: r[3], total: r[4], m, t, sp, tot, ml: devig(l.ml_home, l.ml_away), spP: devig(l.spread_odds_home, l.spread_odds_away), ouP: devig(l.over_odds, l.under_odds),
      mlH: imp(l.ml_home), mlA: imp(l.ml_away), spH: imp(l.spread_odds_home), spA: imp(l.spread_odds_away), ov: imp(l.over_odds), un: imp(l.under_odds) });
  });
  out.nba = {
    ml: evaluate('ml', rows.map(r => ({ ...r, y: r.m > 0 ? 1 : 0, pm: r.ml, x: r.margin })), r => lg(Phi(r.margin / 13)) - lg(r.pm), (r, yes) => yes ? r.mlH : r.mlA),
    spread: evaluate('spread', rows.map(r => ({ ...r, y: r.m + r.sp === 0 ? null : (r.m + r.sp > 0 ? 1 : 0), pm: r.spP, x: r.margin + r.sp })), r => (r.margin + r.sp) / 13, (r, yes) => yes ? r.spH : r.spA),
    total: evaluate('total', rows.map(r => ({ ...r, y: r.t === r.tot ? null : (r.t > r.tot ? 1 : 0), pm: r.ouP, x: r.total - r.tot })), r => (r.total - r.tot) / 18, (r, yes) => yes ? r.ov : r.un),
  };
}
// NFL: closing lines from nflverse schedules
{
  const G = csv(path.join(RAW, 'games.csv')).filter(g => g.season === '2026' && g.game_type === 'REG' && g.home_score !== '' && g.home_score !== 'NA');
  const D = JSON.parse(fs.readFileSync(path.join(SITE, 'data', 'nfl.json')));
  const ti = new Map(D.teams.map((t, i) => [t.a, i]));
  const recs = new Map(((cal.nfl.team || {}).recs || []).map(r => [r[0] + ':' + r[1] + ':' + r[2], r]));
  const rows = [];
  G.forEach(g => {
    const k = g.gameday + ':' + ti.get(g.home_team) + ':' + ti.get(g.away_team), r = recs.get(k); if (!r || g.spread_line === 'NA') return;
    const m = +g.home_score - +g.away_score, t = +g.home_score + +g.away_score, sp = -(+g.spread_line), tot = +g.total_line;
    rows.push({ day: g.gameday, margin: r[3], total: r[4], m, t, sp, tot, ml: devig(g.home_moneyline, g.away_moneyline), spP: devig(g.home_spread_odds, g.away_spread_odds), ouP: devig(g.over_odds, g.under_odds),
      mlH: imp(g.home_moneyline), mlA: imp(g.away_moneyline), spH: imp(g.home_spread_odds), spA: imp(g.away_spread_odds), ov: imp(g.over_odds), un: imp(g.under_odds) });
  });
  out.nfl = {
    ml: evaluate('ml', rows.map(r => ({ ...r, y: r.m > 0 ? 1 : r.m < 0 ? 0 : null, pm: r.ml, x: r.margin })), r => lg(Phi(r.margin / 13.5)) - lg(r.pm), (r, yes) => yes ? r.mlH : r.mlA),
    spread: evaluate('spread', rows.map(r => ({ ...r, y: r.m + r.sp === 0 ? null : (r.m + r.sp > 0 ? 1 : 0), pm: r.spP, x: r.margin + r.sp })), r => (r.margin + r.sp) / 13.5, (r, yes) => yes ? r.spH : r.spA),
    total: evaluate('total', rows.map(r => ({ ...r, y: r.t === r.tot ? null : (r.t > r.tot ? 1 : 0), pm: r.ouP, x: r.total - r.tot })), r => (r.total - r.tot) / 14, (r, yes) => yes ? r.ov : r.un),
  };
}
// player props: no market history to test against yet, so the model is blended partway toward the price,
// more for stats whose percentages tested well; daily prop prices are being saved to fit this properly
out.props = { High: 0.5, Good: 0.35, Fair: 0.2, Rough: 0 };
cal.value = out; cal.value.built = new Date().toISOString();
fs.writeFileSync(calPath, JSON.stringify(cal));
['nba', 'nfl'].forEach(l => Object.entries(out[l]).forEach(([k, v]) => console.log(l, k.padEnd(6), JSON.stringify(v))));
