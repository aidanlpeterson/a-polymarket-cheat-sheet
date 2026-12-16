"""Career game logs for current players + league-wide situational baselines.

Usage: python3 history.py HIST_DIR RAW_DIR OUT_DIR   (run after build.py)
"""
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HIST, RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2]), Path(sys.argv[3])
EPOCH = pd.Timestamp("2000-01-01")
PRIOR_FROM = 10  # seasons back used for league baselines


def table(df, fields, nd=None):
    nd = nd or {}
    out = []
    for rec in df[fields].itertuples(index=False):
        row = []
        for f, v in zip(fields, rec):
            v = 0 if pd.isna(v) else float(v)
            k = nd.get(f, 0)
            v = round(v, k) if k else int(round(v))
            row.append(int(v) if v == int(v) else v)
        out.append(row)
    return {"f": fields, "r": out}


def priors(df, stats, cats):
    """Ratio of observed totals to each player-season's own average, by situation.

    A value of 1.04 for 'home' means players produce 4% more of that stat at home than their
    own season average. Computing it against each player's own average removes who-plays-where bias."""
    out = {}
    key = ["pkey", "s"]
    for st in stats:
        mu = df.groupby(key)[st].transform("mean")
        ok = mu > 0
        res = {}
        for name, mask in cats.items():
            m = mask & ok
            den = mu[m].sum()
            if den > 0:
                res[name] = round(float(df.loc[m, st].sum() / den), 4)
        out[st] = res
    return out


def rest_days(dates_by_team, team, day):
    prev = dates_by_team.get(team)
    if prev is None:
        return 99
    i = np.searchsorted(prev, day)
    return 99 if i == 0 else int((day - prev[i - 1]) / np.timedelta64(1, "D"))


# ---------------------------------------------------------------- NBA
cur = json.load(open(OUT / "nba.json"))
tix = {t["id"]: i for i, t in enumerate(cur["teams"])}
pix = {pid: i for i, pid in enumerate(cur["pids"])}
NBA_STATS = ["min", "pts", "reb", "ast", "stl", "blk", "tov", "tpm", "tpa", "fgm", "fga", "ftm", "fta", "oreb", "dreb", "pf"]
ren = {"minutes": "min", "points": "pts", "rebounds": "reb", "assists": "ast", "steals": "stl", "blocks": "blk",
       "turnovers": "tov", "three_point_field_goals_made": "tpm", "three_point_field_goals_attempted": "tpa",
       "field_goals_made": "fgm", "field_goals_attempted": "fga", "free_throws_made": "ftm",
       "free_throws_attempted": "fta", "offensive_rebounds": "oreb", "defensive_rebounds": "dreb", "fouls": "pf"}
frames = []
cur_season = 2027
for y in range(2004, cur_season + 1):
    f = HIST / f"nba_pb_{y}.csv" if y < cur_season else RAW / "player_box_2027.csv"
    df = pd.read_csv(f, low_memory=False)
    df = df[df.season_type == 2].rename(columns=ren)
    for c in NBA_STATS:
        if c not in df:
            df[c] = 0
    dnp = df.get("did_not_play", pd.Series(False, index=df.index)).fillna(False).astype(str).str.lower().eq("true")
    df = df[~dnp & (pd.to_numeric(df["min"], errors="coerce").fillna(0) > 0)].copy()
    df["day"] = pd.to_datetime(df.game_date)
    tg = df.drop_duplicates(["game_id", "team_id"])
    dates = {t: np.array(sorted(g.day.unique()), dtype="datetime64[ns]") for t, g in tg.groupby("team_id")}
    tg_rest = {(r.game_id, r.team_id): rest_days(dates, r.team_id, np.datetime64(r.day)) for r in tg.itertuples()}
    df["r"] = [tg_rest[(g, t)] for g, t in zip(df.game_id, df.team_id)]
    df["h"] = (df.home_away == "home").astype(int)
    df["s"] = y
    keep = ["athlete_id", "team_id", "opponent_team_id", "game_id", "day", "s", "h", "r"] + NBA_STATS
    frames.append(df[keep])
    print("nba", y, len(df))
nba = pd.concat(frames, ignore_index=True)
for c in NBA_STATS:
    nba[c] = pd.to_numeric(nba[c], errors="coerce").fillna(0)
nba["pkey"] = nba.athlete_id
recent = nba[nba.s >= cur_season - PRIOR_FROM]
tp = recent.groupby(["game_id", "team_id", "s", "h", "r"], as_index=False).pts.sum().rename(columns={"team_id": "pkey"})
# rotation players only: stars sitting out back-to-backs would otherwise make role players look better on them
recent = recent[recent.groupby(["pkey", "s"])["min"].transform("mean") >= 24]
nba_cats = {"home": recent.h == 1, "away": recent.h == 0, "b2b": recent.r == 1, "rest1": recent.r == 2,
            "rest2": (recent.r >= 3) & (recent.r < 99)}
nba_pri = priors(recent, NBA_STATS, nba_cats)
# team scoring by situation (team points vs team-season average)
nba_team_pri = priors(tp, ["pts"], {"home": tp.h == 1, "away": tp.h == 0, "b2b": tp.r == 1, "rest1": tp.r == 2,
                                     "rest2": (tp.r >= 3) & (tp.r < 99)})
hist = nba[nba.athlete_id.isin(pix) & (nba.s < cur_season) & nba.team_id.isin(tix) & nba.opponent_team_id.isin(tix)].copy()
hist["p"] = hist.athlete_id.map(pix)
hist["t"] = hist.team_id.map(tix)
hist["o"] = hist.opponent_team_id.map(tix)
hist["d"] = (hist.day - EPOCH).dt.days
hist["r"] = hist.r.clip(upper=99)
hist = hist.sort_values(["p", "d"])
fields = ["p", "d", "s", "t", "o", "h", "r"] + NBA_STATS
out = {"league": "nba", "since": 2004, "priors": nba_pri, "teamPriors": nba_team_pri, "log": table(hist, fields)}
(OUT / "nba_hist.json").write_text(json.dumps(out, separators=(",", ":")))
print("nba_hist", len(hist), "rows", (OUT / "nba_hist.json").stat().st_size / 1e6, "MB")
print("nba priors sample", {k: nba_pri[k] for k in ["pts", "reb", "ast", "tpm"]}, nba_team_pri)

# ---------------------------------------------------------------- NFL
cur = json.load(open(OUT / "nfl.json"))
tix = {t["a"]: i for i, t in enumerate(cur["teams"])}
pix = {pid: i for i, pid in enumerate(cur["pids"])}
games = pd.read_csv(RAW / "games.csv", low_memory=False)
games = games[games.game_type == "REG"]
gdates = {}
for r in games.itertuples():
    gdates.setdefault((r.season, r.home_team), []).append(r.gameday)
    gdates.setdefault((r.season, r.away_team), []).append(r.gameday)
gdates = {k: sorted(v) for k, v in gdates.items()}
ginfo = {r.game_id: r for r in games.itertuples()}


def nfl_rest(season, team, day):
    prev = [d for d in gdates.get((season, team), []) if d < day]
    return 99 if not prev else (pd.Timestamp(day) - pd.Timestamp(prev[-1])).days


ren = {"completions": "cmp", "attempts": "att", "passing_yards": "pyds", "passing_tds": "ptd",
       "passing_interceptions": "int", "sacks_suffered": "sk", "passing_first_downs": "pfd", "carries": "car",
       "rushing_yards": "ryds", "rushing_tds": "rtd", "rushing_first_downs": "rfd", "targets": "tgt",
       "receptions": "rec", "receiving_yards": "recyds", "receiving_tds": "rectd", "receiving_first_downs": "recfd",
       "receiving_yards_after_catch": "yac", "receiving_air_yards": "rair", "fantasy_points": "fpts",
       "fantasy_points_ppr": "ppr", "def_tackles_solo": "solo", "def_tackles_for_loss": "tfl", "def_sacks": "dsk",
       "def_qb_hits": "qbh", "def_interceptions": "dint", "def_pass_defended": "pd", "def_fumbles_forced": "ff",
       "fg_made": "fgm", "fg_att": "fga", "pat_made": "xpm", "pat_att": "xpa", "pt_att": "punts", "pt_yards": "puntyds",
       "fumbles_lost_total": "fum_lost", "rushing_10": "r10", "receiving_20": "rec20", "def_tds": "dtd"}
NFL_STATS = ["cmp", "att", "pyds", "ptd", "int", "sk", "pfd", "car", "ryds", "rtd", "rfd", "r10", "tgt", "rec", "recyds",
             "rectd", "recfd", "yac", "rair", "rec20", "fpts", "half", "ppr", "tkl", "solo", "tfl", "dsk", "qbh", "dint",
             "pd", "ff", "dtd", "fgm", "fga", "xpm", "xpa", "punts", "puntyds", "fum_lost"]
frames = []
for y in range(2005, 2027):
    f = HIST / f"nfl_pw_{y}.csv" if y < 2026 else RAW / "stats_player_week_2026.csv"
    df = pd.read_csv(f, low_memory=False)
    df = df[(df.season_type == "REG") & df.game_id.isin(ginfo)].rename(columns=ren)
    for c in NFL_STATS + ["def_tackle_assists"]:
        if c not in df:
            df[c] = 0
        df[c] = pd.to_numeric(df[c], errors="coerce").fillna(0)
    df["tkl"] = df.solo + df.def_tackle_assists
    df["half"] = df.fpts + 0.5 * df.rec
    df["day"] = [ginfo[g].gameday for g in df.game_id]
    df["h"] = [int(ginfo[g].home_team == t) for g, t in zip(df.game_id, df.team)]
    rc = {}
    df["r"] = [rc.setdefault((y, t, d), nfl_rest(y, t, d)) for t, d in zip(df.team, df.day)]
    df["s"] = y
    frames.append(df[["player_id", "team", "opponent_team", "game_id", "day", "s", "h", "r", "position"] + NFL_STATS])
    print("nfl", y, len(df))
nfl = pd.concat(frames, ignore_index=True)
nfl["pkey"] = nfl.player_id
recent = nfl[nfl.s >= 2026 - PRIOR_FROM]
nfl_cats = {"home": recent.h == 1, "away": recent.h == 0, "short": recent.r <= 5,
            "normal": (recent.r >= 6) & (recent.r <= 8), "long": (recent.r >= 9) & (recent.r < 99)}
nfl_pri = priors(recent, NFL_STATS, nfl_cats)
g2 = games[(games.season >= 2026 - PRIOR_FROM) & games.home_score.notna()]
tp = pd.concat([
    pd.DataFrame({"pkey": g2.home_team, "s": g2.season, "pts": g2.home_score, "h": 1,
                  "r": [nfl_rest(s, t, d) for s, t, d in zip(g2.season, g2.home_team, g2.gameday)]}),
    pd.DataFrame({"pkey": g2.away_team, "s": g2.season, "pts": g2.away_score, "h": 0,
                  "r": [nfl_rest(s, t, d) for s, t, d in zip(g2.season, g2.away_team, g2.gameday)]})])
nfl_team_pri = priors(tp, ["pts"], {"home": tp.h == 1, "away": tp.h == 0, "short": tp.r <= 5,
                                     "normal": (tp.r >= 6) & (tp.r <= 8), "long": (tp.r >= 9) & (tp.r < 99)})
hist = nfl[nfl.player_id.isin(pix) & (nfl.s < 2026) & nfl.team.isin(tix) & nfl.opponent_team.isin(tix)].copy()
hist["p"] = hist.player_id.map(pix)
hist["t"] = hist.team.map(tix)
hist["o"] = hist.opponent_team.map(tix)
hist["d"] = (pd.to_datetime(hist.day) - EPOCH).dt.days
hist = hist.sort_values(["p", "d"])
fields = ["p", "d", "s", "t", "o", "h", "r"] + NFL_STATS
out = {"league": "nfl", "since": 2005, "priors": nfl_pri, "teamPriors": nfl_team_pri,
       "log": table(hist, fields, {"fpts": 1, "half": 1, "ppr": 1, "dsk": 1})}
(OUT / "nfl_hist.json").write_text(json.dumps(out, separators=(",", ":")))
print("nfl_hist", len(hist), "rows", (OUT / "nfl_hist.json").stat().st_size / 1e6, "MB")
print("nfl priors sample", {k: nfl_pri[k] for k in ["pyds", "ryds", "recyds", "ppr"]}, nfl_team_pri)
