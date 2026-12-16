"""Closing DraftKings lines (moneyline, spread, total) for every completed NBA game, from ESPN game summaries.

Usage: python3 lines_nba.py RAW_DIR CACHE_CSV
Only games missing from CACHE_CSV are fetched, so later runs are quick.
"""
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pandas as pd

RAW, CACHE = Path(sys.argv[1]), Path(sys.argv[2])
URL = "https://site.api.espn.com/apis/site/v2/sports/basketball/nba/summary?event=%d"
tb = pd.read_csv(RAW / "team_box_2027.csv", low_memory=False)
tb = tb[tb.season_type == 2]
games = tb[tb.team_home_away == "home"][["game_id", "game_date", "team_id", "opponent_team_id"]].drop_duplicates("game_id")
have = pd.read_csv(CACHE) if CACHE.exists() else pd.DataFrame(columns=["game_id"])
todo = games[~games.game_id.isin(have.game_id)]


def fetch(gid):
    try:
        req = urllib.request.Request(URL % int(gid), headers={"User-Agent": "stats-refresh/1.0"})
        with urllib.request.urlopen(req, timeout=60) as r:
            pc = json.load(r).get("pickcenter") or []
    except Exception:
        return None
    pc = sorted(pc, key=lambda x: (x.get("provider") or {}).get("priority", 99))
    if not pc:
        return {"game_id": gid}
    p = pc[0]
    h, a = p.get("homeTeamOdds") or {}, p.get("awayTeamOdds") or {}
    return {"game_id": gid, "book": (p.get("provider") or {}).get("name"), "spread_home": p.get("spread"), "total": p.get("overUnder"),
            "ml_home": h.get("moneyLine"), "ml_away": a.get("moneyLine"), "spread_odds_home": h.get("spreadOdds"), "spread_odds_away": a.get("spreadOdds"),
            "over_odds": p.get("overOdds"), "under_odds": p.get("underOdds")}


with ThreadPoolExecutor(8) as ex:
    rows = [r for r in ex.map(fetch, todo.game_id) if r]
new = pd.DataFrame(rows)
if len(new):
    new = new.merge(todo, on="game_id", how="left")
out = pd.concat([have, new], ignore_index=True) if len(have) else new
CACHE.parent.mkdir(parents=True, exist_ok=True)
out.to_csv(CACHE, index=False)
print("closing lines:", len(new), "fetched,", int(out.spread_home.notna().sum()) if "spread_home" in out else 0, "games with lines of", len(out))
