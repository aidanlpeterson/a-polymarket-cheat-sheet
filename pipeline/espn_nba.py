"""Append NBA games ESPN has finished but the daily sportsdataverse files don't have yet.

Usage: python3 espn_nba.py RAW_DIR
Reads/updates RAW_DIR/player_box_2027.csv, team_box_2027.csv and nba_schedule_2027.csv in place,
using ESPN's scoreboard and box score endpoints, so results exist minutes after the final buzzer.
"""
import json
import sys
import time
import urllib.request
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

import pandas as pd

RAW = Path(sys.argv[1])
BASE = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/"


def get(path):
    for attempt in range(4):
        try:
            req = urllib.request.Request(BASE + path, headers={"User-Agent": "stats-refresh/1.0"})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.load(r)
        except Exception:
            if attempt == 3:
                raise
            time.sleep(2 * (attempt + 1))


def split(v):
    a, b = (v or "0-0").split("-")
    return int(a or 0), int(b or 0)


def num(v):
    try:
        return float(str(v).replace("+", ""))
    except ValueError:
        return 0.0


pb = pd.read_csv(RAW / "player_box_2027.csv", low_memory=False)
tb = pd.read_csv(RAW / "team_box_2027.csv", low_memory=False)
sc = pd.read_csv(RAW / "nba_schedule_2027.csv", low_memory=False)
have = set(tb.game_id.astype(int))
team_meta = tb.drop_duplicates("team_id").set_index("team_id")
last = pd.to_datetime(tb.game_date).max().date()
today = datetime.now(timezone.utc).date()
new_p, new_t, finals = [], [], {}
day = last - timedelta(days=1)  # re-check the last day in case it was partial
while day <= today:
    sb = get("scoreboard?dates=" + day.strftime("%Y%m%d"))
    for e in sb.get("events", []):
        gid = int(e["id"])
        if e["status"]["type"]["name"] != "STATUS_FINAL" or gid in have:
            continue
        s = get("summary?event=%d" % gid)
        comp = s["header"]["competitions"][0]
        if comp.get("season", {}).get("type", 2) not in (2, None) and s["header"].get("season", {}).get("type") != 2:
            continue
        side = {c["team"]["id"]: c for c in comp["competitors"]}
        ids = list(side)
        lines = {}
        for tid, c in side.items():
            lines[tid] = [num(l.get("displayValue")) for l in c.get("linescores", [])]
        for t in s["boxscore"]["teams"]:
            tid = t["team"]["id"]
            opp = [x for x in ids if x != tid][0]
            st = {x["name"]: x["displayValue"] for x in t["statistics"]}
            me, ot = side[tid], side[opp]
            m = team_meta.loc[int(tid)] if int(tid) in team_meta.index else None
            fgm, fga = split(st.get("fieldGoalsMade-fieldGoalsAttempted"))
            tpm, tpa = split(st.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"))
            ftm, fta = split(st.get("freeThrowsMade-freeThrowsAttempted"))
            new_t.append({
                "game_id": gid, "season": 2027, "season_type": 2, "game_date": day.isoformat(), "team_id": int(tid),
                "team_abbreviation": m.team_abbreviation if m is not None else t["team"]["abbreviation"],
                "team_display_name": m.team_display_name if m is not None else t["team"]["displayName"],
                "team_location": m.team_location if m is not None else "", "team_name": m.team_name if m is not None else "",
                "team_color": m.team_color if m is not None else "", "team_alternate_color": m.team_alternate_color if m is not None else "",
                "team_home_away": me["homeAway"], "team_score": int(me["score"]), "team_winner": bool(me.get("winner")),
                "opponent_team_id": int(opp), "opponent_team_score": int(ot["score"]),
                "field_goals_made": fgm, "field_goals_attempted": fga, "three_point_field_goals_made": tpm,
                "three_point_field_goals_attempted": tpa, "free_throws_made": ftm, "free_throws_attempted": fta,
                "offensive_rebounds": num(st.get("offensiveRebounds")), "defensive_rebounds": num(st.get("defensiveRebounds")),
                "total_rebounds": num(st.get("totalRebounds")), "assists": num(st.get("assists")), "steals": num(st.get("steals")),
                "blocks": num(st.get("blocks")), "total_turnovers": num(st.get("totalTurnovers")), "turnovers": num(st.get("turnovers")),
                "fouls": num(st.get("fouls")), "fast_break_points": num(st.get("fastBreakPoints")), "points_in_paint": num(st.get("pointsInPaint")),
                "turnover_points": num(st.get("turnoverPoints")), "largest_lead": num(st.get("largestLead")),
                "total_technical_fouls": num(st.get("totalTechnicalFouls")),
            })
        for p in s["boxscore"]["players"]:
            tid = p["team"]["id"]
            opp = [x for x in ids if x != tid][0]
            blk = p["statistics"][0]
            keys = blk["keys"]
            for a in blk["athletes"]:
                ath = a["athlete"]
                dnp = bool(a.get("didNotPlay")) or not a.get("stats")
                v = dict(zip(keys, a.get("stats") or []))
                fgm, fga = split(v.get("fieldGoalsMade-fieldGoalsAttempted"))
                tpm, tpa = split(v.get("threePointFieldGoalsMade-threePointFieldGoalsAttempted"))
                ftm, fta = split(v.get("freeThrowsMade-freeThrowsAttempted"))
                new_p.append({
                    "game_id": gid, "season": 2027, "season_type": 2, "game_date": day.isoformat(),
                    "athlete_id": int(ath["id"]), "athlete_display_name": ath["displayName"], "team_id": int(tid),
                    "opponent_team_id": int(opp), "home_away": side[tid]["homeAway"],
                    "minutes": None if dnp else num(v.get("minutes")), "points": num(v.get("points")),
                    "field_goals_made": fgm, "field_goals_attempted": fga, "three_point_field_goals_made": tpm,
                    "three_point_field_goals_attempted": tpa, "free_throws_made": ftm, "free_throws_attempted": fta,
                    "offensive_rebounds": num(v.get("offensiveRebounds")), "defensive_rebounds": num(v.get("defensiveRebounds")),
                    "rebounds": num(v.get("rebounds")), "assists": num(v.get("assists")), "steals": num(v.get("steals")),
                    "blocks": num(v.get("blocks")), "turnovers": num(v.get("turnovers")), "fouls": num(v.get("fouls")),
                    "plus_minus": num(v.get("plusMinus")), "starter": bool(a.get("starter")), "did_not_play": dnp,
                    "athlete_jersey": ath.get("jersey"), "athlete_position_abbreviation": (ath.get("position") or {}).get("abbreviation"),
                })
        finals[gid] = {str(k): (int(c["score"]), lines[k]) for k, c in side.items()}
        print("added", day, gid, " vs ".join(c["team"]["abbreviation"] + " " + c["score"] for c in comp["competitors"]))
    day += timedelta(days=1)

if new_t:
    pb = pd.concat([pb, pd.DataFrame(new_p)], ignore_index=True)
    tb = pd.concat([tb, pd.DataFrame(new_t)], ignore_index=True)
    fmt = lambda ls: "[" + "\n ".join("{'value': %.1f, 'displayValue': '%d', 'period': %.1f}" % (v, v, i + 1) for i, v in enumerate(ls)) + "]"
    for gid, sides in finals.items():
        i = sc.index[sc.game_id.astype(int) == gid]
        if not len(i):
            continue
        i = i[0]
        h, a = str(int(sc.at[i, "home_id"])), str(int(sc.at[i, "away_id"]))
        sc.at[i, "status_type_completed"] = True
        sc.at[i, "home_score"], sc.at[i, "home_linescores"] = sides[h][0], fmt(sides[h][1])
        sc.at[i, "away_score"], sc.at[i, "away_linescores"] = sides[a][0], fmt(sides[a][1])
    pb.to_csv(RAW / "player_box_2027.csv", index=False)
    tb.to_csv(RAW / "team_box_2027.csv", index=False)
    sc.to_csv(RAW / "nba_schedule_2027.csv", index=False)
print("ESPN patch:", len(new_t) // 2, "games added")
