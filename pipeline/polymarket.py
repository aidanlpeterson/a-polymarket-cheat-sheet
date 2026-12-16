"""Polymarket prices for upcoming NBA and NFL games: moneyline, spreads, totals and player props.

Usage: python3 polymarket.py SITE_DIR CACHE_DIR
Writes SITE_DIR/data/markets.json and keeps one snapshot per league per day in CACHE_DIR/markets/
(prop prices to fit, later, how much the model should be trusted against the market).
Prices: "ask" is what buying that side costs now; the other side costs 1 - bid.
"""
import gzip
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

SITE, CACHE = Path(sys.argv[1]), Path(sys.argv[2])
API = "https://gamma-api.polymarket.com/events?series_id=%s&closed=false&limit=100&order=startDate&ascending=true"
SERIES = {"nba": "10345", "nfl": "12185"}
PROPS = {"points": "pts", "rebounds": "reb", "assists": "ast", "threes": "tpm", "steals": "stl", "blocks": "blk"}
now = datetime.now(timezone.utc)


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "stats-refresh/1.0", "Accept-Encoding": "gzip"})
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            raw = gzip.decompress(raw)
        return json.loads(raw)


def f(x):
    try:
        return round(float(x), 4)
    except (TypeError, ValueError):
        return None


out = {"fetched": now.strftime("%Y-%m-%dT%H:%M:%SZ")}
for lg, sid in SERIES.items():
    data = json.load(open(SITE / "data" / (lg + ".json")))
    nick = {t["nick"].lower(): t["a"] for t in data["teams"]}
    nick.update({t["n"].lower(): t["a"] for t in data["teams"]})
    games = {}
    for e in fetch(API % sid):
        teams = e.get("teams") or []
        if len(teams) != 2:
            continue
        side = {t.get("ordering"): nick.get((t.get("name") or "").lower()) or nick.get((t.get("alias") or "").lower()) for t in teams}
        if not side.get("home") or not side.get("away"):
            continue
        m = re.search(r"(\d{4}-\d\d-\d\d)$", e.get("slug", ""))
        if not m:
            continue
        name2abbr = {(t.get("name") or "").lower(): side[t.get("ordering")] for t in teams}
        g = {"t": None, "ml": None, "spreads": [], "totals": [], "props": []}
        for mk in e.get("markets", []):
            if mk.get("closed") or not mk.get("acceptingOrders"):
                continue
            typ, q = mk.get("sportsMarketType"), mk.get("question", "")
            try:
                outs = json.loads(mk.get("outcomes") or "[]")
            except ValueError:
                continue
            bid, ask, liq = f(mk.get("bestBid")), f(mk.get("bestAsk")), f(mk.get("liquidityNum"))
            g["t"] = g["t"] or mk.get("gameStartTime")
            px = {"bid": bid, "ask": ask, "liq": liq}
            if typ == "moneyline" and len(outs) == 2:
                g["ml"] = dict(px, team=name2abbr.get(outs[0].lower()), other=name2abbr.get(outs[1].lower()))
            elif typ == "spreads" and len(outs) == 2:
                g["spreads"].append(dict(px, team=name2abbr.get(outs[0].lower()), line=f(mk.get("line"))))
            elif typ == "totals":
                g["totals"].append(dict(px, line=f(mk.get("line"))))
            elif typ in PROPS:
                who = q.split(":")[0].strip()
                g["props"].append(dict(px, player=who, stat=PROPS[typ], line=f(mk.get("line"))))
        if g["t"]:
            start = datetime.fromisoformat(g["t"].replace(" ", "T").replace("Z", "+00:00").split("+")[0]).replace(tzinfo=timezone.utc)
            if start <= now:
                continue  # started: prices are live-game prices, not pre-game
        games[m.group(1) + ":" + side["away"] + "@" + side["home"]] = g
    out[lg] = games
    print(lg, len(games), "upcoming games,", sum(len(g["props"]) for g in games.values()), "player props,",
          sum(len(g["spreads"]) + len(g["totals"]) + (1 if g["ml"] else 0) for g in games.values()), "game markets")
    snap = CACHE / "markets"
    snap.mkdir(parents=True, exist_ok=True)
    for k, g in games.items():
        d = k[:10]
        p = snap / (lg + "-" + d + ".json")
        cur = json.load(open(p)) if p.exists() else {}
        cur[k] = dict(g, fetched=out["fetched"])
        p.write_text(json.dumps(cur))
(SITE / "data" / "markets.json").write_text(json.dumps(out, separators=(",", ":")))
print("wrote markets.json")
