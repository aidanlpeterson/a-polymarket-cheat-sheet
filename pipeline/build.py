"""Build Press Box data files from nflverse + sportsdataverse (ESPN) releases.

Usage: python3 build.py RAW_DIR OUT_DIR
RAW_DIR holds the files fetched by fetch.sh; OUT_DIR receives nba.json and nfl.json.
"""
import json
import re
import sys
from pathlib import Path

import numpy as np
import pandas as pd

RAW = Path(sys.argv[1])
OUT = Path(sys.argv[2])
OUT.mkdir(parents=True, exist_ok=True)


def num(v, nd=0):
    if v is None or (isinstance(v, float) and np.isnan(v)):
        return 0
    v = float(v)
    if nd == 0:
        return int(round(v))
    r = round(v, nd)
    return int(r) if r == int(r) else r


def table(df, fields, nd=None):
    nd = nd or {}
    rows = []
    for rec in df[fields].itertuples(index=False):
        rows.append([num(v, nd.get(f, 0)) if not isinstance(v, str) else v for f, v in zip(fields, rec)])
    return {"f": fields, "r": rows}


def dump(obj, name):
    path = OUT / name
    path.write_text(json.dumps(obj, separators=(",", ":"), allow_nan=False))
    print(f"wrote {path} {path.stat().st_size/1e6:.2f} MB")


# ---------------------------------------------------------------- NBA
def height_in(h):
    m = re.match(r"(\d+)' (\d+)", str(h))
    return int(m.group(1)) * 12 + int(m.group(2)) if m else 0


def build_nba():
    pb = pd.read_csv(RAW / "player_box_2027.csv", low_memory=False)
    tb = pd.read_csv(RAW / "team_box_2027.csv", low_memory=False)
    sc = pd.read_csv(RAW / "nba_schedule_2027.csv", low_memory=False)
    ro = pd.read_csv(RAW / "nba_rosters_2027.csv", low_memory=False)
    pb = pb[pb.season_type == 2]
    tb = tb[tb.season_type == 2]

    teams = (tb.drop_duplicates("team_id")
             .sort_values("team_display_name")[["team_id", "team_abbreviation", "team_display_name", "team_location", "team_name", "team_color", "team_alternate_color"]])
    teams = teams[teams.team_abbreviation.str.len() <= 4]
    tix = {tid: i for i, tid in enumerate(teams.team_id)}
    team_list = [{"id": int(r.team_id), "a": r.team_abbreviation, "n": r.team_display_name, "loc": r.team_location, "nick": r.team_name,
                  "c": "#" + str(r.team_color), "c2": "#" + str(r.team_alternate_color)} for r in teams.itertuples()]

    # games
    g = tb[tb.team_home_away == "home"][["game_id", "game_date", "team_id", "opponent_team_id", "team_score", "opponent_team_score"]]
    g = g[g.team_id.isin(tix) & g.opponent_team_id.isin(tix)].sort_values(["game_date", "game_id"]).reset_index(drop=True)
    gix = {gid: i for i, gid in enumerate(g.game_id)}
    lines = {}
    for r in sc.itertuples():
        def parse(s):
            return [num(v) for v, p in re.findall(r"'value': ([\d.]+).*?'period': ([\d.]+)", str(s))]
        lines[r.game_id] = (parse(r.home_linescores), parse(r.away_linescores))
    # rest days: days since the team's previous scheduled game (99 = season opener)
    sc = sc[(sc.season_type == 2) & sc.home_id.isin(tix) & sc.away_id.isin(tix)]
    sched = {}
    for r in sc.itertuples():
        sched.setdefault(r.home_id, set()).add(r.game_date)
        sched.setdefault(r.away_id, set()).add(r.game_date)
    sched = {k: sorted(v) for k, v in sched.items()}

    def rest(team_id, day):
        prev = [d for d in sched.get(team_id, []) if d < day]
        return 99 if not prev else (pd.Timestamp(day) - pd.Timestamp(prev[-1])).days
    games = []
    for r in g.itertuples():
        hl, al = lines.get(r.game_id, ([], []))
        games.append({"d": r.game_date, "h": tix[r.team_id], "a": tix[r.opponent_team_id],
                      "hs": num(r.team_score), "as": num(r.opponent_team_score), "hq": hl, "aq": al,
                      "hr": rest(r.team_id, r.game_date), "ar": rest(r.opponent_team_id, r.game_date)})
    asof0 = max(x["d"] for x in games)
    # games not played yet: later days, plus today's games that have not finished (a day's late games stay listed after its early ones end)
    done = set(g.game_id.astype(str))
    fut = sc[(sc.status_type_completed != True) & (sc.game_date >= asof0) & ~sc.game_id.astype(str).isin(done)].sort_values(["game_date", "game_date_time"])
    days = sorted(fut.game_date.unique())[:7]
    upcoming = [{"d": r.game_date, "t": pd.Timestamp(r.game_date_time).tz_convert("UTC").strftime("%Y-%m-%dT%H:%MZ"), "h": tix[r.home_id], "a": tix[r.away_id],
                 "hr": rest(r.home_id, r.game_date), "ar": rest(r.away_id, r.game_date)} for r in fut[fut.game_date.isin(days)].itertuples()]
    # further ahead (for the player page's matchups down the line): the next five weeks of each team's games
    ahead = [[r.game_date, tix[r.home_id], tix[r.away_id]] for r in fut[fut.game_date.isin(sorted(fut.game_date.unique())[:35])].itertuples()
             if r.home_id in tix and r.away_id in tix]

    # team logs
    tb = tb[tb.game_id.isin(gix)].copy()
    tb["g"] = tb.game_id.map(gix)
    tb["t"] = tb.team_id.map(tix)
    tb["o"] = tb.opponent_team_id.map(tix)
    tb["h"] = (tb.team_home_away == "home").astype(int)
    tb["r"] = [games[gi]["hr"] if h else games[gi]["ar"] for gi, h in zip(tb.g, tb.h)]
    tb["w"] = tb.team_winner.astype(str).str.lower().eq("true").astype(int)
    hq = {}
    for gi, gm in enumerate(games):
        hq[(gi, 1)] = gm["hq"]
        hq[(gi, 0)] = gm["aq"]
    for q in range(1, 5):
        tb[f"q{q}"] = [hq.get((gi, h), [])[q - 1] if len(hq.get((gi, h), [])) >= q else 0 for gi, h in zip(tb.g, tb.h)]
    tb["ot"] = [sum(hq.get((gi, h), [])[4:]) for gi, h in zip(tb.g, tb.h)]
    tb = tb.rename(columns={
        "team_score": "pts", "field_goals_made": "fgm", "field_goals_attempted": "fga",
        "three_point_field_goals_made": "tpm", "three_point_field_goals_attempted": "tpa",
        "free_throws_made": "ftm", "free_throws_attempted": "fta", "offensive_rebounds": "oreb",
        "defensive_rebounds": "dreb", "total_rebounds": "reb", "assists": "ast", "steals": "stl",
        "blocks": "blk", "total_turnovers": "tov", "fouls": "pf", "fast_break_points": "fbp",
        "points_in_paint": "pitp", "turnover_points": "potov", "largest_lead": "lead",
        "total_technical_fouls": "tech"})
    tb["poss"] = tb.fga - tb.oreb + tb.tov + 0.44 * tb.fta
    tfields = ["g", "t", "o", "h", "r", "w", "pts", "q1", "q2", "q3", "q4", "ot", "fgm", "fga", "tpm", "tpa", "ftm", "fta",
               "oreb", "dreb", "reb", "ast", "stl", "blk", "tov", "pf", "fbp", "pitp", "potov", "lead", "tech", "poss"]
    team_logs = table(tb.sort_values(["g", "t"]), tfields, {"poss": 1})

    # players
    pb = pb[pb.game_id.isin(gix) & ~pb.did_not_play.fillna(False).astype(bool) & (pb.minutes.fillna(0) > 0)].copy()
    pb["g"] = pb.game_id.map(gix)
    pb["t"] = pb.team_id.map(tix)
    pb["o"] = pb.opponent_team_id.map(tix)
    pb["h"] = (pb.home_away == "home").astype(int)
    pb["r"] = [games[gi]["hr"] if h else games[gi]["ar"] for gi, h in zip(pb.g, pb.h)]
    pb["st"] = pb.starter.astype(str).str.lower().eq("true").astype(int)
    pb = pb.sort_values(["game_date", "game_id"])

    meta = ro.drop_duplicates("athlete_id", keep="last").set_index("athlete_id")
    latest = pb.drop_duplicates("athlete_id", keep="last").set_index("athlete_id")
    agg = pb.groupby("athlete_id")[["minutes", "assists", "rebounds", "points"]].sum()
    # each team's primary ball-handler (most assists among its guards) is its point guard
    gl = pb[pb.athlete_position_abbreviation == "G"].groupby(["team_id", "athlete_id"])["assists"].sum().reset_index()
    lead_pg = set(gl.sort_values("assists").drop_duplicates("team_id", keep="last").athlete_id)
    players, pix = [], {}
    for aid, r in latest.iterrows():
        m = meta.loc[aid] if aid in meta.index else None
        pos = (m.position_abbreviation if m is not None and isinstance(m.position_abbreviation, str) else r.athlete_position_abbreviation) or "F"
        ht = height_in(m.height) if m is not None else 0
        a = agg.loc[aid]
        mins = max(a.minutes, 1)
        ast36, reb36 = a.assists / mins * 36, a.rebounds / mins * 36
        # Five-position split. ESPN only publishes G / F / C, so guards and forwards are split by
        # role: guards who run the offence (high assist rate, or a smaller playmaker) are point guards;
        # forwards with power-forward size or rebounding are power forwards.
        if pos == "C":
            p5 = "C"
        elif pos == "G":
            p5 = "PG" if (ast36 >= 6.5 or (ast36 >= 4.8 and 0 < ht <= 76) or (aid in lead_pg and ast36 >= 4.5 and a.minutes >= 200)) else "SG"
        else:
            p5 = "PF" if (ht >= 81 or (ht >= 80 and reb36 >= 8) or reb36 >= 10.5) else "SF"
        pix[aid] = len(players)
        players.append({"n": r.athlete_display_name, "t": int(tix[r.team_id]), "p": pos, "p5": p5, "ht": ht,
                        "j": str(r.athlete_jersey).replace(".0", "") if str(r.athlete_jersey) != "nan" else "",
                        "age": num(m.age) if m is not None else 0,
                        "exp": num(m.experience_years) if m is not None else 0})
    pb["p"] = pb.athlete_id.map(pix)
    pb = pb.rename(columns={
        "minutes": "min", "points": "pts", "field_goals_made": "fgm", "field_goals_attempted": "fga",
        "three_point_field_goals_made": "tpm", "three_point_field_goals_attempted": "tpa",
        "free_throws_made": "ftm", "free_throws_attempted": "fta", "offensive_rebounds": "oreb",
        "defensive_rebounds": "dreb", "rebounds": "reb", "assists": "ast", "steals": "stl", "blocks": "blk",
        "turnovers": "tov", "fouls": "pf", "plus_minus": "pm"})
    pfields = ["g", "p", "t", "o", "h", "r", "st", "min", "pts", "fgm", "fga", "tpm", "tpa", "ftm", "fta", "oreb", "dreb",
               "reb", "ast", "stl", "blk", "tov", "pf", "pm"]
    player_logs = table(pb, pfields)
    asof = max(x["d"] for x in games)
    dump({"league": "nba", "season": "2026–27", "asof": asof, "teams": team_list, "games": games,
          "players": players, "tl": team_logs, "pl": player_logs, "next": upcoming, "ahead": ahead,
          "pids": [int(a) for a in pix]}, "nba.json")
    print("NBA", len(games), "games", len(players), "players", len(pb), "player-games; p5:",
          pd.Series([p["p5"] for p in players]).value_counts().to_dict())


# ---------------------------------------------------------------- NFL
def build_nfl():
    allg = pd.read_csv(RAW / "games.csv", low_memory=False)
    season = allg[(allg.season == 2026) & (allg.game_type == "REG")]
    sched = {}
    for r in season.itertuples():
        sched.setdefault(r.home_team, []).append(r.gameday)
        sched.setdefault(r.away_team, []).append(r.gameday)

    def rest(team, day):
        prev = [d for d in sorted(sched.get(team, [])) if d < day]
        return 99 if not prev else (pd.Timestamp(day) - pd.Timestamp(prev[-1])).days
    games = season[season.home_score.notna()]
    games = games.sort_values(["gameday", "gametime", "game_id"]).reset_index(drop=True)
    colors = pd.read_csv(RAW / "teams_colors_logos.csv")
    abbrs = sorted(set(games.home_team) | set(games.away_team))
    colors = colors[colors.team_abbr.isin(abbrs)].set_index("team_abbr")
    tix = {a: i for i, a in enumerate(abbrs)}
    team_list = [{"a": a, "n": colors.loc[a, "team_name"], "nick": colors.loc[a, "team_nick"],
                  "conf": colors.loc[a, "team_conf"], "div": colors.loc[a, "team_division"],
                  "c": colors.loc[a, "team_color"], "c2": colors.loc[a, "team_color2"]} for a in abbrs]
    gix = {gid: i for i, gid in enumerate(games.game_id)}
    game_list = [{"d": r.gameday, "wk": int(r.week), "h": tix[r.home_team], "a": tix[r.away_team],
                  "hs": num(r.home_score), "as": num(r.away_score), "sp": num(r.spread_line, 1),
                  "tot": num(r.total_line, 1), "div": num(r.div_game), "roof": str(r.roof),
                  "ot": num(r.overtime), "hr": rest(r.home_team, r.gameday), "ar": rest(r.away_team, r.gameday)}
                 for r in games.itertuples()]
    fut = season[season.home_score.isna()]
    nxt = fut[fut.week == fut.week.min()] if len(fut) else fut
    ahead = [[r.gameday, tix[r.home_team], tix[r.away_team]] for r in fut.sort_values(["gameday", "gametime"]).itertuples()
             if r.home_team in tix and r.away_team in tix]
    from zoneinfo import ZoneInfo
    def utc(day, hm):
        try:
            return pd.Timestamp(day + " " + hm, tz=ZoneInfo("America/New_York")).tz_convert("UTC").strftime("%Y-%m-%dT%H:%MZ")
        except Exception:
            return day + "T17:00Z"
    upcoming = [{"d": r.gameday, "t": utc(r.gameday, str(r.gametime)), "wk": int(r.week), "time": str(r.gametime), "wd": str(r.weekday), "h": tix[r.home_team],
                 "a": tix[r.away_team], "sp": num(r.spread_line, 1), "tot": num(r.total_line, 1),
                 "hr": rest(r.home_team, r.gameday), "ar": rest(r.away_team, r.gameday), "roof": str(r.roof)}
                for r in nxt.sort_values(["gameday", "gametime"]).itertuples()]

    # ---- play by play aggregates per team-game (offense perspective)
    pbp = pd.read_csv(RAW / "play_by_play_2026.csv.gz", low_memory=False)
    pbp = pbp[pbp.game_id.isin(gix) & pbp.posteam.notna()].copy()
    ftn = pd.read_csv(RAW / "ftn_charting_2026.csv", low_memory=False)
    ftn = ftn.rename(columns={"nflverse_game_id": "game_id", "nflverse_play_id": "play_id"})
    for c in ["is_play_action", "is_screen_pass", "is_motion", "is_no_huddle", "is_rpo", "is_drop"]:
        ftn[c] = ftn[c].astype(str).str.lower().eq("true").astype(int)
    pbp = pbp.merge(ftn[["game_id", "play_id", "is_play_action", "is_screen_pass", "is_motion", "is_no_huddle",
                         "is_rpo", "is_drop", "n_blitzers", "n_pass_rushers", "n_defense_box"]],
                    on=["game_id", "play_id"], how="left")
    scrim = pbp[pbp.play_type.isin(["pass", "run"]) & (pbp.two_point_attempt.fillna(0) == 0)].copy()
    P = scrim.pass_attempt.fillna(0).eq(1) | scrim.sack.fillna(0).eq(1) | scrim.qb_scramble.fillna(0).eq(1)
    scrim["isdb"] = P.astype(int)
    scrim["isrun"] = (scrim.play_type == "run").astype(int) * (1 - scrim.qb_scramble.fillna(0)).astype(int)
    scrim["isatt"] = scrim.pass_attempt.fillna(0).eq(1) & scrim.sack.fillna(0).eq(0)
    y = scrim.yards_gained.fillna(0)
    ay = scrim.air_yards
    scrim["exp_p"] = (scrim.isatt & (y >= 20)).astype(int)
    scrim["exp_r"] = ((scrim.isrun == 1) & (y >= 10)).astype(int)
    scrim["deep_att"] = (scrim.isatt & (ay >= 20)).astype(int)
    scrim["deep_cmp"] = (scrim.isatt & (ay >= 20) & scrim.complete_pass.eq(1)).astype(int)
    scrim["deep_yds"] = np.where(scrim.isatt & (ay >= 20), y, 0)
    scrim["short_yds"] = np.where(scrim.isatt & (ay < 20), y, 0)
    for loc in ["left", "middle", "right"]:
        scrim[f"p{loc[0]}_att"] = (scrim.isatt & (scrim.pass_location == loc)).astype(int)
        scrim[f"p{loc[0]}_yds"] = np.where(scrim.isatt & (scrim.pass_location == loc), y, 0)
        scrim[f"r{loc[0]}_att"] = ((scrim.isrun == 1) & (scrim.run_location == loc)).astype(int)
        scrim[f"r{loc[0]}_yds"] = np.where((scrim.isrun == 1) & (scrim.run_location == loc), y, 0)
    scrim["epa0"] = scrim.epa.fillna(0)
    scrim["succ"] = scrim.success.fillna(0)
    scrim["p_epa"] = scrim.epa0 * scrim.isdb
    scrim["r_epa"] = scrim.epa0 * scrim.isrun
    scrim["p_succ"] = scrim.succ * scrim.isdb
    scrim["r_succ"] = scrim.succ * scrim.isrun
    d3 = scrim.down.eq(3)
    d4 = scrim.down.eq(4)
    scrim["d3a"] = d3.astype(int)
    scrim["d3c"] = (d3 & scrim.first_down.fillna(0).eq(1) | d3 & scrim.touchdown.fillna(0).eq(1)).astype(int)
    scrim["d4a"] = d4.astype(int)
    scrim["d4c"] = (d4 & scrim.first_down.fillna(0).eq(1) | d4 & scrim.touchdown.fillna(0).eq(1)).astype(int)
    scrim["fd"] = scrim.first_down.fillna(0)
    scrim["stuff"] = ((scrim.isrun == 1) & (y <= 0)).astype(int)
    scrim["pa"] = scrim.is_play_action.fillna(0) * scrim.isdb
    scrim["pa_yds"] = np.where(scrim.pa == 1, y, 0)
    scrim["scr"] = scrim.is_screen_pass.fillna(0)
    scrim["scr_yds"] = np.where(scrim.scr == 1, y, 0)
    scrim["mot"] = scrim.is_motion.fillna(0)
    scrim["nhud"] = scrim.is_no_huddle.fillna(0)
    scrim["blz"] = (scrim.n_blitzers.fillna(0) > 0).astype(int) * scrim.isdb
    scrim["blz_db"] = scrim.n_blitzers.notna().astype(int) * scrim.isdb
    scrim["blz_yds"] = np.where(scrim.blz == 1, y, 0)
    scrim["box"] = scrim.n_defense_box.fillna(0) * scrim.isrun
    scrim["box_n"] = scrim.n_defense_box.notna().astype(int) * scrim.isrun
    scrim["drops"] = scrim.is_drop.fillna(0)
    scrim["yds"] = y
    scrim["plays"] = 1
    scrim["qbh"] = scrim.qb_hit.fillna(0)
    scrim["pen_fd"] = 0
    agg_cols = ["plays", "yds", "isdb", "isrun", "exp_p", "exp_r", "deep_att", "deep_cmp", "deep_yds", "short_yds",
                "pl_att", "pl_yds", "pm_att", "pm_yds", "pr_att", "pr_yds", "rl_att", "rl_yds", "rm_att", "rm_yds",
                "rr_att", "rr_yds", "epa0", "succ", "p_epa", "r_epa", "p_succ", "r_succ", "d3a", "d3c", "d4a", "d4c",
                "fd", "stuff", "pa", "pa_yds", "scr", "scr_yds", "mot", "nhud", "blz", "blz_db", "blz_yds", "box",
                "box_n", "drops", "qbh"]
    tg = scrim.groupby(["game_id", "posteam"])[agg_cols].sum().reset_index()

    # drives
    dr = pbp[pbp.drive.notna()].groupby(["game_id", "posteam", "drive"]).agg(
        res=("fixed_drive_result", "first"), in20=("drive_inside20", "max"), top=("drive_time_of_possession", "first"),
        nplays=("drive_play_count", "max")).reset_index()

    def secs(s):
        m = re.match(r"(\d+):(\d+)", str(s))
        return int(m.group(1)) * 60 + int(m.group(2)) if m else 0
    dr["top_s"] = dr.top.map(secs)
    dr["drives"] = 1
    dr["rz"] = dr.in20.fillna(0).astype(int)
    dr["rztd"] = ((dr.rz == 1) & (dr.res == "Touchdown")).astype(int)
    dr["td_dr"] = (dr.res == "Touchdown").astype(int)
    dr["sc_dr"] = dr.res.isin(["Touchdown", "Field goal"]).astype(int)
    dr["three_out"] = ((dr.nplays.fillna(0) <= 3) & (dr.res == "Punt")).astype(int)
    dg = dr.groupby(["game_id", "posteam"])[["drives", "rz", "rztd", "td_dr", "sc_dr", "three_out", "top_s"]].sum().reset_index()

    st = pd.read_csv(RAW / "stats_team_week_2026.csv", low_memory=False)
    st = st[(st.season_type == "REG") & st.game_id.isin(gix)]
    tl = st.merge(tg, left_on=["game_id", "team"], right_on=["game_id", "posteam"], how="left") \
           .merge(dg, left_on=["game_id", "team"], right_on=["game_id", "posteam"], how="left")
    tl["g"] = tl.game_id.map(gix)
    tl["t"] = tl.team.map(tix)
    tl["o"] = tl.opponent_team.map(tix)
    gm = games.set_index("game_id")
    tl["h"] = [int(gm.loc[gid, "home_team"] == t) for gid, t in zip(tl.game_id, tl.team)]
    tl["r"] = [game_list[gi]["hr"] if h else game_list[gi]["ar"] for gi, h in zip(tl.g, tl.h)]
    tl["pts"] = [gm.loc[gid, "home_score"] if h else gm.loc[gid, "away_score"] for gid, h in zip(tl.game_id, tl.h)]
    # points by quarter from the running score
    qs = pbp.groupby(["game_id", "qtr"])[["total_home_score", "total_away_score"]].max().reset_index()
    qd = {}
    for gid, grp in qs.groupby("game_id"):
        hp = ap = 0
        for r in grp.sort_values("qtr").itertuples():
            q = min(int(r.qtr), 5)
            qd[(gid, 1, q)] = qd.get((gid, 1, q), 0) + r.total_home_score - hp
            qd[(gid, 0, q)] = qd.get((gid, 0, q), 0) + r.total_away_score - ap
            hp, ap = r.total_home_score, r.total_away_score
    for q in range(1, 6):
        tl[f"q{q}"] = [qd.get((gid, h, q), 0) for gid, h in zip(tl.game_id, tl.h)]
    # fix: quarter sums must equal the final (pbp running score can trail on final PAT)
    diff = tl.pts - tl[["q1", "q2", "q3", "q4", "q5"]].sum(axis=1)
    tl["q4"] = tl.q4 + np.where(tl.q5 > 0, 0, diff)
    tl["q5"] = tl.q5 + np.where(tl.q5 > 0, diff, 0)
    tl["to"] = tl.passing_interceptions + tl.fumbles_lost_total
    sp = []
    for gid, h in zip(tl.game_id, tl.h):
        line = gm.loc[gid, "spread_line"]
        sp.append(line if h else -line)
    tl["xm"] = sp  # expected margin from the closing spread
    tl["tot_line"] = [gm.loc[gid, "total_line"] for gid in tl.game_id]
    ren = {"completions": "cmp", "attempts": "att", "passing_yards": "pyds", "passing_tds": "ptd",
           "passing_interceptions": "int", "sacks_suffered": "sk", "sack_yards_lost": "skyds", "carries": "car",
           "rushing_yards": "ryds", "rushing_tds": "rtd", "fumbles_lost_total": "fuml", "penalties": "pen",
           "penalty_yards": "peny", "passing_air_yards": "pair", "passing_yards_after_catch": "pyac",
           "def_sacks": "dsk", "def_interceptions": "dint", "def_tackles_for_loss": "dtfl", "def_qb_hits": "dqbh",
           "def_tds": "dtd", "def_fumbles_forced": "dff", "def_pass_defended": "dpd", "fg_made": "fgm", "fg_att": "fga",
           "pat_made": "xpm", "pat_att": "xpa", "pt_att": "punts", "punt_return_yards": "pryds",
           "kickoff_return_yards": "kryds", "special_teams_tds": "sttd", "def_safeties": "sfty"}
    tl = tl.rename(columns=ren)
    tfields = ["g", "t", "o", "h", "r", "pts", "q1", "q2", "q3", "q4", "q5", "cmp", "att", "pyds", "ptd", "int", "sk",
               "skyds", "car", "ryds", "rtd", "fuml", "to", "pen", "peny", "pair", "pyac", "dsk", "dint", "dtfl",
               "dqbh", "dtd", "dff", "dpd", "fgm", "fga", "xpm", "xpa", "punts", "pryds", "kryds", "sttd", "sfty",
               "xm", "tot_line"] + agg_cols + ["drives", "rz", "rztd", "td_dr", "sc_dr", "three_out", "top_s"]
    nd = {f: 1 for f in ["xm", "tot_line"]}
    nd.update({f: 2 for f in ["epa0", "p_epa", "r_epa"]})
    nd.update({"box": 0})
    team_logs = table(tl.sort_values(["g", "t"]), tfields, nd)

    # ---- players
    ps = pd.read_csv(RAW / "stats_player_week_2026.csv", low_memory=False)
    ps = ps[(ps.season_type == "REG") & ps.game_id.isin(gix)].copy()
    roster = pd.read_csv(RAW / "roster_2026.csv", low_memory=False).drop_duplicates("gsis_id", keep="last")
    snaps = pd.read_csv(RAW / "snap_counts_2026.csv", low_memory=False)
    snaps = snaps[snaps.game_type == "REG"]
    pfr2gsis = dict(zip(roster.pfr_id, roster.gsis_id))
    snaps["player_id"] = snaps.pfr_player_id.map(pfr2gsis)
    snaps = snaps[snaps.player_id.notna()][["game_id", "player_id", "offense_snaps", "offense_pct", "defense_snaps",
                                            "defense_pct", "st_snaps"]].drop_duplicates(["game_id", "player_id"])
    ps = ps.merge(snaps, on=["game_id", "player_id"], how="outer", indicator=True)
    # players who only appear in snap counts (blockers, special teams): fill identity from the roster
    rmeta = roster.set_index("gsis_id")
    only = ps["_merge"] == "right_only"
    if only.any():
        sn_team = pd.read_csv(RAW / "snap_counts_2026.csv", low_memory=False)
        sn_team["player_id"] = sn_team.pfr_player_id.map(pfr2gsis)
        tm = sn_team.drop_duplicates(["game_id", "player_id"]).set_index(["game_id", "player_id"])
        for i in ps.index[only]:
            key = (ps.at[i, "game_id"], ps.at[i, "player_id"])
            if key in tm.index:
                ps.at[i, "team"] = tm.loc[key, "team"]
                ps.at[i, "opponent_team"] = tm.loc[key, "opponent"]
                ps.at[i, "position"] = tm.loc[key, "position"]
            pid = ps.at[i, "player_id"]
            if pid in rmeta.index:
                ps.at[i, "player_display_name"] = rmeta.loc[pid, "full_name"]
    ps = ps[ps.team.isin(tix) & ps.opponent_team.isin(tix) & ps.player_id.notna()].copy()

    # pbp-based usage extras
    tgt = scrim[scrim.receiver_player_id.notna() & scrim.isatt]
    ex_t = tgt.assign(rzt=(tgt.yardline_100 <= 20).astype(int),
                      ezt=(tgt.air_yards >= tgt.yardline_100).astype(int),
                      dpt=(tgt.air_yards >= 20).astype(int)) \
        .groupby(["game_id", "receiver_player_id"])[["rzt", "ezt", "dpt"]].sum().reset_index() \
        .rename(columns={"receiver_player_id": "player_id"})
    car = scrim[scrim.rusher_player_id.notna() & (scrim.isrun == 1)]
    ex_r = car.assign(rzc=(car.yardline_100 <= 20).astype(int), glc=(car.yardline_100 <= 5).astype(int),
                      stf=(car.yards_gained <= 0).astype(int)) \
        .groupby(["game_id", "rusher_player_id"])[["rzc", "glc", "stf"]].sum().reset_index() \
        .rename(columns={"rusher_player_id": "player_id"})
    ps = ps.merge(ex_t, on=["game_id", "player_id"], how="left").merge(ex_r, on=["game_id", "player_id"], how="left")

    # depth-chart roles: slot vs outside receivers, and WR1/2/3, RB1/2, TE1/2, QB1
    dc = pd.read_csv(RAW / "depth_charts_2026.csv", low_memory=False,
                     usecols=["dt", "team", "gsis_id", "pos_grp", "pos_abb", "pos_slot", "pos_rank"])
    dc = dc[(dc.pos_grp == "3WR 1TE") & dc.pos_abb.isin(["WR", "RB", "TE", "QB"])].copy()
    dc["day"] = dc.dt.str[:10]
    snapdays = {t: sorted(g.day.unique()) for t, g in dc.groupby("team")}
    dcix = {k: g for k, g in dc.groupby(["team", "day"])}
    gday = dict(zip(games.game_id, games.gameday))
    role_cache = {}

    def roles_for(team, day):
        key = (team, day)
        if key in role_cache:
            return role_cache[key]
        days = snapdays.get(team, [])
        before = [d for d in days if d <= day]
        pick = before[-1] if before else (days[0] if days else None)
        out = {}
        if pick:
            snap = dcix[(team, pick)]
            for pos, grp in snap.groupby("pos_abb"):
                grp = grp.sort_values("pos_rank").drop_duplicates("gsis_id")
                for rank, r in enumerate(grp.itertuples(), 1):
                    slot = "S" if (pos == "WR" and r.pos_slot == 8) else ("O" if pos == "WR" else "")
                    out[r.gsis_id] = (slot, rank)
        role_cache[key] = out
        return out
    ro_s, ro_r = [], []
    for gid, team, pid in zip(ps.game_id, ps.team, ps.player_id):
        s, r = roles_for(team, gday[gid]).get(pid, ("", 0))
        ro_s.append(s)
        ro_r.append(r)
    ps["role"] = ro_s
    ps["dr"] = ro_r

    pos_map = {"OLB": "LB", "MLB": "LB", "ILB": "LB", "FS": "SAF", "SS": "SAF", "NT": "DT", "HB": "RB", "DB": "CB",
               "T": "OT", "OL": "OT"}
    ps["position"] = ps.position.fillna("").replace(pos_map)
    ps["tkl"] = ps.def_tackles_solo.fillna(0) + ps.def_tackle_assists.fillna(0)
    ps["fum_lost"] = ps.fumbles_lost_total.fillna(0)
    ps["fg50"] = ps.fg_made_50_59.fillna(0) + ps.fg_made_60_.fillna(0)
    ps["half"] = ps.fantasy_points.fillna(0) + 0.5 * ps.receptions.fillna(0)
    ren = {"completions": "cmp", "attempts": "att", "passing_yards": "pyds", "passing_tds": "ptd",
           "passing_interceptions": "int", "sacks_suffered": "sk", "passing_air_yards": "pair",
           "passing_first_downs": "pfd", "passing_epa": "pepa", "carries": "car", "rushing_yards": "ryds",
           "rushing_tds": "rtd", "rushing_first_downs": "rfd", "rushing_epa": "repa", "rushing_10": "r10",
           "targets": "tgt", "receptions": "rec", "receiving_yards": "recyds", "receiving_tds": "rectd",
           "receiving_first_downs": "recfd", "receiving_air_yards": "rair", "receiving_yards_after_catch": "yac",
           "receiving_epa": "cepa", "receiving_20": "rec20", "target_share": "tshare", "air_yards_share": "ashare",
           "fantasy_points": "fpts", "fantasy_points_ppr": "ppr", "def_tackles_solo": "solo",
           "def_tackles_for_loss": "tfl", "def_sacks": "dsk", "def_qb_hits": "qbh", "def_interceptions": "dint",
           "def_pass_defended": "pd", "def_fumbles_forced": "ff", "def_tds": "dtd", "fg_made": "fgm",
           "fg_att": "fga", "fg_long": "fglong", "pat_made": "xpm", "pat_att": "xpa", "pt_att": "punts",
           "pt_yards": "puntyds", "pt_inside_20": "in20", "kickoff_return_yards": "kryds",
           "punt_return_yards": "pryds", "offense_snaps": "osn", "offense_pct": "opct", "defense_snaps": "dsn",
           "defense_pct": "dpct", "st_snaps": "stsn", "passing_2pt_conversions": "p2pt", "rushing_2pt_conversions": "r2pt",
           "receiving_2pt_conversions": "c2pt"}
    ps = ps.rename(columns=ren)
    ps["opct"] = ps.opct.fillna(0) * 100
    ps["dpct"] = ps.dpct.fillna(0) * 100
    ps["tshare"] = ps.tshare.fillna(0) * 100
    ps["ashare"] = ps.ashare.fillna(0) * 100
    ps["g"] = ps.game_id.map(gix)
    ps["t"] = ps.team.map(tix)
    ps["o"] = ps.opponent_team.map(tix)
    ps["h"] = [int(gm.loc[gid, "home_team"] == t) for gid, t in zip(ps.game_id, ps.team)]
    ps["r"] = [game_list[gi]["hr"] if h else game_list[gi]["ar"] for gi, h in zip(ps.g, ps.h)]
    ps = ps.sort_values(["g"])

    latest = ps.drop_duplicates("player_id", keep="last")
    players, pix = [], {}
    for r in latest.itertuples():
        m = rmeta.loc[r.player_id] if r.player_id in rmeta.index else None
        pix[r.player_id] = len(players)
        pos = r.position or (m.position if m is not None else "")
        players.append({"n": r.player_display_name if isinstance(r.player_display_name, str) else (m.full_name if m is not None else "Unknown"),
                        "t": int(tix[r.team]), "p": pos,
                        "j": str(num(m.jersey_number)) if m is not None and not pd.isna(m.jersey_number) else "",
                        "ht": num(m.height) if m is not None else 0, "wt": num(m.weight) if m is not None else 0,
                        "col": str(m.college) if m is not None and isinstance(m.college, str) else "",
                        "exp": num(m.years_exp) if m is not None else 0})
    ps["p"] = ps.player_id.map(pix)
    ps["pp"] = ps.position  # position that week
    pfields = ["g", "p", "t", "o", "h", "r", "role", "dr", "pp", "cmp", "att", "pyds", "ptd", "int", "sk", "pair", "pfd", "pepa",
               "car", "ryds", "rtd", "rfd", "repa", "r10", "tgt", "rec", "recyds", "rectd", "recfd", "rair", "yac",
               "cepa", "rec20", "tshare", "ashare", "fum_lost", "fpts", "half", "ppr", "tkl", "solo", "tfl", "dsk",
               "qbh", "dint", "pd", "ff", "dtd", "fgm", "fga", "fglong", "fg50", "xpm", "xpa", "punts", "puntyds",
               "in20", "kryds", "pryds", "osn", "opct", "dsn", "dpct", "stsn", "rzt", "ezt", "dpt", "rzc", "glc", "stf"]
    nd = {f: 1 for f in ["fpts", "half", "ppr", "tshare", "ashare", "dsk", "opct", "dpct"]}
    nd.update({f: 2 for f in ["pepa", "repa", "cepa"]})
    for f in pfields:
        if f not in ("role", "pp"):
            ps[f] = pd.to_numeric(ps[f], errors="coerce").fillna(0)
    ps["role"] = ps.role.fillna("")
    ps["pp"] = ps.pp.fillna("")
    player_logs = table(ps, pfields, nd)
    asof = games.gameday.max()
    dump({"league": "nfl", "season": "2026", "asof": asof, "week": int(games.week.max()), "teams": team_list,
          "games": game_list, "players": players, "tl": team_logs, "pl": player_logs, "next": upcoming, "ahead": ahead,
          "pids": list(pix)}, "nfl.json")
    print("NFL", len(game_list), "games", len(players), "players", len(ps), "player-games;",
          "slot rows", int((ps.role == "S").sum()), "outside rows", int((ps.role == "O").sum()),
          "WR rows w/o role", int(((ps.pp == "WR") & (ps.role == "")).sum()))


build_nba()
build_nfl()
