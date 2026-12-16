"""Fetch the current NBA and NFL injury reports (ESPN) and match them to Press Box player ids.

Usage: python3 injuries.py RAW_DIR OUT_DIR   (run after build.py; RAW_DIR needs roster_2026.csv)
Writes OUT_DIR/injuries.json.
"""
import json
import re
import sys
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd

RAW, OUT = Path(sys.argv[1]), Path(sys.argv[2])
URL = "https://site.api.espn.com/apis/site/v2/sports/{}/injuries"

# Normalised statuses, most to least serious. "out" removes a player from projections.
OUT_WORDS = ("out", "injured reserve", "suspension", "physically unable", "pup", "non-football", "nfi", "reserve")


def fetch(path):
    req = urllib.request.Request(URL.format(path), headers={"User-Agent": "stats-refresh/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def from_note(c):
    """The designation the latest note gives for the upcoming game, if it names one."""
    if re.search(r"\b(ruled out|won't play|will not play|won't suit up|will miss|is out for|been ruled out|won't be available|not be available|unavailable)\b", c):
        return "out"
    if "doubtful" in c:
        return "doubtful"
    if "questionable" in c:
        return "questionable"
    if re.search(r"\b(probable|is available|will play|cleared to play|good to go|expected to play|will be available|will return|set to return)\b", c):
        return "probable"
    return None


def norm_status(raw, comment):
    s = (raw or "").lower()
    c = (comment or "").lower()
    if s == "active":
        return None
    # ESPN's status field can lag its newest note ("Out" while the note says questionable for tonight): the note wins
    if "injured reserve" not in s and "suspension" not in s:
        n = from_note(c)
        if n:
            return n
    if any(w in s for w in OUT_WORDS):
        return "out"
    if "doubtful" in s:
        return "doubtful"
    if "questionable" in s:
        return "questionable"
    if "probable" in s:
        return "probable"
    if "day-to-day" in s or "day to day" in s:
        # ESPN's NBA feed says Day-To-Day; the comment usually carries the official designation
        if re.search(r"\b(ruled out|won't play|will not play|won't suit up|will miss|is out|been ruled out|sidelined for|won't be available|not be available|unavailable)\b", c):
            return "out"
        if re.search(r"\b(is available|will play|cleared to play|good to go|expected to play|will be available)\b", c):
            return "probable"
        if "doubtful" in c:
            return "doubtful"
        if "questionable" in c:
            return "questionable"
        if "probable" in c:
            return "probable"
        return "dtd"
    return "questionable" if s else None


def athlete_id(a):
    for l in a.get("links", []):
        m = re.search(r"/id/(\d+)", l.get("href", ""))
        if m:
            return m.group(1)
    return None


def build(league, path, pid_of, team_index):
    d = fetch(path)
    rows, unmatched = [], 0
    for t in d.get("injuries", []):
        ti = team_index.get(t.get("displayName", "").lower())
        for i in t.get("injuries", []):
            st = norm_status(i.get("status"), i.get("shortComment"))
            if not st:
                continue
            a = i.get("athlete", {})
            pi = pid_of(athlete_id(a))
            if pi is None:
                unmatched += 1
            det = i.get("details") or {}
            rows.append({"p": pi, "n": a.get("displayName", ""), "t": ti, "st": st, "raw": i.get("status", ""),
                         "date": (i.get("date") or "")[:10], "inj": det.get("type") or "",
                         "ret": (det.get("returnDate") or "")[:10], "note": i.get("shortComment") or ""})
    print(league, len(rows), "listed,", unmatched, "not in this season's stats (no games played)")
    return {"checked": d.get("timestamp") or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "list": rows}


nba = json.load(open(OUT / "nba.json"))
nfl = json.load(open(OUT / "nfl.json"))
nba_pid = {str(p): i for i, p in enumerate(nba["pids"])}
roster = pd.read_csv(RAW / "roster_2026.csv", low_memory=False)
espn2gsis = {str(int(e)): g for e, g in zip(roster.espn_id, roster.gsis_id) if pd.notna(e) and pd.notna(g)}
nfl_pid = {str(p): i for i, p in enumerate(nfl["pids"])}
out = {
    "nba": build("nba", "basketball/nba", lambda a: nba_pid.get(a), {t["n"].lower(): i for i, t in enumerate(nba["teams"])}),
    "nfl": build("nfl", "football/nfl", lambda a: nfl_pid.get(espn2gsis.get(a)), {t["n"].lower(): i for i, t in enumerate(nfl["teams"])}),
}
(OUT / "injuries.json").write_text(json.dumps(out, separators=(",", ":"), allow_nan=False))
print("wrote injuries.json")
