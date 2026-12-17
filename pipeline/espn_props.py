"""DraftKings player-prop lines for every finished NBA game this season, from ESPN's odds service.

For each game in pipeline/cache/nba_lines.csv not cached yet, fetch its prop bets and keep, per player and stat, the closing
line ("current") and the opening line. ESPN doesn't say which of each pair is the over and which the under, so only the lines
are kept (both sides are usually priced near -110).
Writes pipeline/cache/espn_props/<game_id>.json  {athlete_id: {stat: [close, open]}}.

Usage: python3 espn_props.py CACHE_DIR [MAX_GAMES]
"""
import csv
import json
import sys
import time
import urllib.request
from pathlib import Path

CACHE = Path(sys.argv[1])
MAX = int(sys.argv[2]) if len(sys.argv) > 2 else 10000
OUT = CACHE / "espn_props"
OUT.mkdir(parents=True, exist_ok=True)
URL = "https://sports.core.api.espn.com/v2/sports/basketball/leagues/nba/events/{g}/competitions/{g}/odds/100/propBets?lang=en&region=us&limit=1000"
TYPES = {"Total Points": "pts", "Total Rebounds": "reb", "Total Assists": "ast", "Total 3-Point Field Goals": "tpm",
         "Total Points and Rebounds": "pr", "Total Points and Assists": "pa", "Total Assists and Rebounds": "ra",
         "Total Points, Rebounds, and Assists": "pra", "Total Steals": "stl", "Total Blocks": "blk"}


def fetch(gid):
    req = urllib.request.Request(URL.format(g=gid), headers={"User-Agent": "stats-refresh/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


games = [r["game_id"] for r in csv.DictReader(open(CACHE / "nba_lines.csv"))]
todo = [g for g in games if not (OUT / f"{g}.json").exists()][:MAX]
got = empty = failed = 0
for gid in todo:
    try:
        d = fetch(gid)
    except Exception:
        failed += 1
        continue
    out = {}
    for x in d.get("items", []):
        f = TYPES.get((x.get("type") or {}).get("name"))
        if not f:
            continue
        a = ((x.get("athlete") or {}).get("$ref") or "").split("/athletes/")[-1].split("?")[0]
        try:
            close = float(x["current"]["target"]["value"])
            op = float(x["open"]["target"]["value"]) if x.get("open") else close
        except (KeyError, TypeError, ValueError):
            continue
        if a:
            out.setdefault(a, {})[f] = [close, op]
    (OUT / f"{gid}.json").write_text(json.dumps(out, separators=(",", ":")))
    if out:
        got += 1
    else:
        empty += 1
    time.sleep(0.15)
print("espn props:", len(todo), "games fetched;", got, "with lines,", empty, "without,", failed, "failed;", len(list(OUT.glob("*.json"))), "cached")
