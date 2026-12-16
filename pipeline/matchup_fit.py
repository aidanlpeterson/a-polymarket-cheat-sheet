"""Matchup model: does a favorable matchup predict anything, and how much?  Walk-forward over five past seasons.

For every player-game, using only games played before it that season:
  B     the player's average in the stat so far (his own level)
  form  his last 5 games / B (current form)
  O     what the opponent has done to his position group so far: the players it faced produced O times their own
        usual output (relative, so a defense isn't called weak just for having faced good offenses)
  tier  is he in the top third of his position group in this stat (what he is inherently good at)?
Model:  actual / B - 1  =  bTop*(O'-1)*top + bRest*(O'-1)*(1-top) + bForm*(form-1),   O' = (n*O + k)/(n + k)
Fit on the early seasons, graded on later ones never seen by the fit (NBA: last two of five; NFL: 2020-25 of 2012-25); a stat is flagged only if,
in those two test seasons, the favorable and unfavorable flags (|boost| >= THRESH) both separate from neutral games.
Production coefficients are then refit on all seasons.

Usage: python3 matchup_fit.py HIST_DIR SITE_DATA_DIR      (writes matchup_model.json)
"""
import sys, json, os, datetime
import numpy as np, pandas as pd

HIST, OUT = sys.argv[1], sys.argv[2]
THRESH = 0.12          # flag when the expected boost is at least +-12%
SEP = 0.04             # ...and only on a side where, in the test seasons, flagged games beat their own average 4+ points more (less)
Z = 3.0                # often than neutral ones, at z >= 3 (strict, since ~30 stat/side combinations are tested)
OPPMIN = 0.04          # a flag is a matchup flag: the opponent part alone must point the same way by at least 4%
NBA_MINB = {'pts': 8, 'reb': 3, 'ast': 2, 'tpm': 1, 'stl': 0.8, 'blk': 0.8, 'pra': 15}
OPP1, OPP2 = 0.04, 0.08  # defense-only grades for the schedule ahead: lean at 4%, strong at 8%
KS = [0, 8, 16, 32, 64, 128, 256, 512]

NBA = {'pts': 'points', 'reb': 'rebounds', 'ast': 'assists', 'tpm': 'three_point_field_goals_made', 'stl': 'steals', 'blk': 'blocks'}
NFL = {'pyds': ('passing_yards', ['QB'], 150), 'ptd': ('passing_tds', ['QB'], 0.5), 'cmp': ('completions', ['QB'], 12),
       'ryds': ('rushing_yards', ['RB'], 30), 'car': ('carries', ['RB'], 7),
       'recyds': ('receiving_yards', ['WR', 'TE'], 30), 'rec': ('receptions', ['WR', 'TE'], 2.5), 'tgt': ('targets', ['WR', 'TE'], 4)}


def nba_frame():
    out = []
    for y in range(2022, 2027):
        d = pd.read_csv(os.path.join(HIST, f'nba_pb_{y}.csv'), low_memory=False)
        d = d[(d.season_type == 2) & (d.did_not_play != True)].copy()
        d['mins'] = pd.to_numeric(d.minutes, errors='coerce')
        d = d[d.mins > 0]
        pos = d.athlete_position_abbreviation.fillna('F')
        g3 = np.where(pos.isin(['PG', 'SG', 'G']), 'G', np.where(pos == 'C', 'C', 'F'))
        f = pd.DataFrame({'season': d.season, 'gid': d.game_id.astype(str), 'date': d.game_date, 'pid': d.athlete_id, 'opp': d.opponent_team_id,
                          'grp': np.where(d.starter == True, 'S', 'B') + pd.Series(g3, index=d.index), 'mins': d.mins})
        for k, c in NBA.items(): f[k] = pd.to_numeric(d[c], errors='coerce').fillna(0)
        f['pra'] = f.pts + f.reb + f.ast
        out.append(f)
    return pd.concat(out, ignore_index=True)


def nfl_frame():
    out = []
    for y in range(2012, 2026):
        d = pd.read_csv(os.path.join(HIST, f'nfl_pw_{y}.csv'), low_memory=False)
        d = d[(d.season_type == 'REG') & d.team.notna() & d.opponent_team.notna()].copy()
        d['team'] = d.team.astype(str); d['opponent_team'] = d.opponent_team.astype(str)
        grp = d.position.map({'QB': 'QB', 'RB': 'RB', 'FB': 'RB', 'WR': 'WR', 'TE': 'TE'})
        f = pd.DataFrame({'season': d.season, 'date': d.week, 'pid': d.player_id, 'opp': d.opponent_team, 'grp': grp})
        f['gid'] = f.season.astype(str) + '-' + f.date.astype(str) + '-' + pd.Series(np.where(d.team < d.opponent_team, d.team, d.opponent_team), index=d.index)
        for k, (c, _, _) in NFL.items(): f[k] = pd.to_numeric(d[c], errors='coerce').fillna(0)
        out.append(f[f.grp.notna()])
    return pd.concat(out, ignore_index=True)


def rows_for(df, f, min_prior, qual):
    g = df.sort_values(['season', 'date', 'gid']).reset_index(drop=True)
    gp = g.groupby(['season', 'pid'])[f]
    g['np'] = gp.cumcount()
    g['B'] = (gp.cumsum() - g[f]) / g.np.replace(0, np.nan)
    g['L5'] = gp.transform(lambda s: s.shift(1).rolling(5, min_periods=5).mean())
    ok = (g.np >= 5) & (g.B > 0)
    g['ex'] = np.where(ok, g.B, 0.0); g['ac'] = np.where(ok, g[f], 0.0)
    og = g.groupby(['season', 'opp', 'grp', 'gid', 'date'], as_index=False)[['ac', 'ex']].sum().sort_values(['season', 'date'])
    k = og.groupby(['season', 'opp', 'grp'])
    og['oN'] = k.cumcount(); og['oAc'] = k.ac.cumsum() - og.ac; og['oEx'] = k.ex.cumsum() - og.ex
    g = g.merge(og[['season', 'opp', 'grp', 'gid', 'oN', 'oAc', 'oEx']], on=['season', 'opp', 'grp', 'gid'])
    s = g[(g.np >= min_prior) & (g.oN >= min_prior) & (g.B > 0) & (g.oEx > 0) & qual(g)].copy()
    s['O'] = s.oAc / s.oEx
    s['form'] = (s.L5 / s.B).fillna(1).clip(0, 3)
    s['y'] = s[f] / s.B
    s['x'] = s[f]
    # top third of his position group in this stat (among qualified rows that season)
    s['top'] = (s.groupby(['season', 'grp']).B.rank(pct=True) >= 2 / 3).astype(float)
    return s


def design(s, k):
    a = (s.oN * s.O + k) / (s.oN + k) - 1
    return np.column_stack([a * s.top, a * (1 - s.top), s.form - 1])


def lsq(X, Y):
    return np.linalg.lstsq(X, Y, rcond=None)[0]


def fit(s, seasons_fit):
    a = s.season.isin(seasons_fit)
    best = None
    for k in KS:
        X = design(s, k); Y = (s.y - 1).values
        b = lsq(X[a.values], Y[a.values])
        # choose k by fit on the fit seasons via a held-out season inside them (last fit season)
        last = max(seasons_fit); inner = s.season.isin([x for x in seasons_fit if x != last]).values; val = (s.season == last).values
        bi = lsq(X[inner], Y[inner])
        e = float(((Y[val] - X[val] @ bi) ** 2).mean())
        if best is None or e < best['e']: best = {'k': k, 'b': b, 'e': e}
    return best


def summarise(s, boost, opp):
    def grp(m):
        n = int(m.sum())
        if n < 30: return {'n': n}
        return {'n': n, 'ratio': round(float(s.x[m].sum() / s.B[m].sum()), 3), 'beat': round(float((s.x[m] > s.B[m]).mean()), 3),
                'se': round(float(np.sqrt(0.25 / n)), 3)}
    fav = (boost >= THRESH) & (opp >= OPPMIN); unfav = (boost <= -THRESH) & (opp <= -OPPMIN)
    return {'fav': grp(fav), 'neutral': grp(boost.abs() < 0.04), 'unfav': grp(unfav),
            'form_only_fav': grp((boost >= THRESH) & ~fav), 'form_only_unfav': grp((boost <= -THRESH) & ~unfav),
            # the defense alone (used for games further ahead, where today's form says little)
            'opp': {'fav2': grp(opp >= OPP2), 'fav1': grp((opp >= OPP1) & (opp < OPP2)), 'neutral': grp(opp.abs() < OPP1),
                    'unf1': grp((opp <= -OPP1) & (opp > -OPP2)), 'unf2': grp(opp <= -OPP2)}}


def run(lg, df, stats, min_prior, qual_for, n_test):
    res = {}
    for f in stats:
        s = rows_for(df, f, min_prior, qual_for(f))
        seasons = sorted(s.season.unique())
        fitS, testS = seasons[:-n_test], seasons[-n_test:]
        best = fit(s, fitS)
        t = s[s.season.isin(testS)]
        Xt = design(t, best['k'])
        bt = pd.Series(Xt @ best['b'], index=t.index)
        ot = pd.Series(Xt[:, :2] @ best['b'][:2], index=t.index)
        ev = summarise(t, bt, ot)
        Y = (t.y - 1).values
        gain = 1 - float(((Y - bt.values) ** 2).mean()) / float((Y ** 2).mean())
        fv, nu, uf = ev['fav'], ev['neutral'], ev['unfav']
        def side_ok(x, sign):
            if 'beat' not in x or 'beat' not in nu or gain <= 0: return False, None
            d = sign * (x['beat'] - nu['beat']); z = d / np.sqrt(x['beat'] * (1 - x['beat']) / x['n'] + nu['beat'] * (1 - nu['beat']) / nu['n'])
            return bool(d >= SEP and z >= Z), round(float(z), 2)
        useFav, zf = side_ok(fv, 1); useUnfav, zu = side_ok(uf, -1)
        use = useFav or useUnfav
        # production: refit on all seasons with the chosen k
        bAll = lsq(design(s, best['k']), (s.y - 1).values)
        res[f] = {'use': bool(use), 'fav': useFav, 'unfav': useUnfav, 'z': [zf, zu], 'k': best['k'], 'bTop': round(float(bAll[0]), 4), 'bRest': round(float(bAll[1]), 4), 'bForm': round(float(bAll[2]), 4),
                  'test': {'seasons': [int(x) for x in testS], 'n': int(len(t)), 'gain': round(gain, 4), **ev},
                  'minPrior': min_prior}
        o = ev['opp']; print('   opp-only', {k: (v.get('beat'), v['n']) for k, v in o.items()})
        print(lg, f.ljust(7), ('fav ' if useFav else '    ') + ('unfav' if useUnfav else '     '), 'z', zf, zu, 'formonly', ev['form_only_fav'].get('beat'), ev['form_only_fav']['n'], ev['form_only_unfav'].get('beat'), ev['form_only_unfav']['n'], 'k', best['k'], 'b', np.round(bAll, 3), 'gain %.4f' % gain,
              ' fav', fv.get('beat'), fv.get('ratio'), fv['n'], ' neutral', nu.get('beat'), nu['n'], ' unfav', uf.get('beat'), uf.get('ratio'), uf['n'])
    return res


nba = nba_frame()
def nba_q(f):
    def q(g):
        m = g.groupby(['season', 'pid']).mins.transform(lambda x: x.shift(1).expanding().mean())
        return (m >= 20) & (g.B >= NBA_MINB[f])
    return q
resN = run('nba', nba, list(NBA) + ['pra'], 10, nba_q, 2)
nfl = nfl_frame()
def nfl_q(f):
    _, grps, mb = NFL[f]
    return lambda g: g.grp.isin(grps) & (g.B >= mb)
resF = run('nfl', nfl, list(NFL), 4, nfl_q, 6)
NFL_GRPS = {f: v[1] for f, v in NFL.items()}
NFL_MIN = {f: v[2] for f, v in NFL.items()}
for f in resN: resN[f]['minB'] = NBA_MINB[f]
for f in resF: resF[f]['grps'] = NFL_GRPS[f]; resF[f]['minB'] = NFL_MIN[f]
out = {'built': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'), 'thresh': THRESH, 'sep': SEP, 'z': Z, 'oppMin': OPPMIN, 'opp1': OPP1, 'opp2': OPP2,
       'seasons': {'nba': '2021-22 to 2025-26 (graded on the last two)', 'nfl': '2012 to 2025 (graded on 2020-2025)'}, 'nba': resN, 'nfl': resF,
       'groups': {'nba': 'starter/bench x guard/forward/center', 'nfl': 'QB, RB, WR, TE'}}
json.dump(out, open(os.path.join(OUT, 'matchup_model.json'), 'w'), indent=1)
