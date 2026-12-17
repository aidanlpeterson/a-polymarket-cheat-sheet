"""Merge the NBA's official injury report into injuries.json.

The league publishes the report every 30 minutes (ak-static.cms.nba.com, PDF). For every player it lists, its designation
(Out / Doubtful / Questionable / Probable / Available) replaces ESPN's: it is the league's own and usually newer.
"Available" clears the player. Players it doesn't list keep their ESPN status, so a parsing miss can never quietly mark
an injured player healthy. If no report for today (Eastern time) can be read, nothing changes.

Usage: python3 nba_official_injuries.py SITE_DATA_DIR     (run after injuries.py; needs pdftotext)
"""
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unicodedata
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

OUT = Path(sys.argv[1])
URL = "https://ak-static.cms.nba.com/referee/injury/Injury-Report_{d}_{h:02d}_{m:02d}{ap}.pdf"
ET = ZoneInfo("America/New_York")
STATUS = {"Out": "out", "Doubtful": "doubtful", "Questionable": "questionable", "Probable": "probable", "Available": None}
ROW = re.compile(r"^\s*(?P<last>[A-Za-z][A-Za-z'.\- ]*?), (?P<first>[A-Za-z][A-Za-z'.\- ]*?)\s{2,}(?P<st>Out|Doubtful|Questionable|Probable|Available)\b(?P<rest>.*)$")
GAME = re.compile(r"\b([A-Z]{2,4})@([A-Z]{2,4})\b")


def plain(s):
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"\b(jr|sr|ii|iii|iv)\b\.?", "", s)
    return re.sub(r"[^a-z]", "", s)


def latest_report():
    """Newest report published today (ET): try each half-hour slot back to 6 am."""
    if not shutil.which("pdftotext"):
        print("official injury report: pdftotext not installed, skipped")
        return None, None
    now = datetime.now(ET)
    t = now.replace(minute=0 if now.minute < 30 else 30, second=0, microsecond=0)
    while t.date() == now.date() and t.hour >= 6:
        h12 = t.hour % 12 or 12
        url = URL.format(d=t.strftime("%Y-%m-%d"), h=h12, m=t.minute, ap="AM" if t.hour < 12 else "PM")
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (stats-refresh)"})
            with urllib.request.urlopen(req, timeout=30) as r:
                data = r.read()
            if data[:4] == b"%PDF":
                with tempfile.TemporaryDirectory() as td:
                    p = Path(td) / "r.pdf"
                    p.write_bytes(data)
                    txt = subprocess.run(["pdftotext", "-layout", str(p), "-"], capture_output=True, text=True, timeout=60).stdout
                return t, txt
        except Exception:
            pass
        t -= timedelta(minutes=30)
    print("official injury report: none published yet today")
    return None, None


def parse(txt, teams):
    """Rows of (team index, last, first, status, reason). Team names and matchups carry down to the rows below them."""
    names = sorted(((plain(t["n"]), i) for i, t in enumerate(teams)), key=lambda x: -len(x[0]))
    rows, team, pending_reason, not_submitted = [], None, [], set()
    lines = txt.splitlines()
    team_names = sorted((re.escape(t["n"]).replace("\\ ", "\\s+") for t in teams), key=len, reverse=True)
    for k, line in enumerate(lines):
        if not line.strip() or line.strip().startswith(("Injury Report", "Game Date", "Page")):
            continue
        squash = plain(line)
        for nm, i in names:
            if nm and nm in squash:
                team = i
                break
        if "NOT YET SUBMITTED" in line.upper() and team is not None:
            not_submitted.add(team)
        # strip the leading game fields (date, time, matchup, team name) so only the player row is left
        body = re.sub(r"^\s*(\d{2}/\d{2}/\d{4})?\s*(\d{2}:\d{2}\s*\(ET\))?\s*([A-Z]{2,4}@[A-Z]{2,4})?", "", line)
        for t in team_names:
            body = re.sub(r"^\s*" + t + r"(?=\s{2,})", "", body)
        m = ROW.search(body.strip() and "  " + body.strip()) if body.strip() else None
        if m and not re.match(r"^\s*" + re.escape(m.group("last")), body):
            m = None
        if not m:
            if line.strip() and not GAME.search(line):
                pending_reason.append(line.strip())
            continue
        reason = m.group("rest").strip()
        if not reason:
            # the reason wraps around the name line: take the text lines just above and below it
            above = [l.strip() for l in lines[max(0, k - 1):k] if l.strip() and not ROW.search(l)]
            below = [l.strip() for l in lines[k + 1:k + 2] if l.strip() and not ROW.search(l)]
            reason = " ".join(above + below)
        pending_reason = []
        rows.append((team, m.group("last").strip(), m.group("first").strip(), m.group("st"), re.sub(r"\s+", " ", reason)))
    return rows, not_submitted


def main():
    inj = json.load(open(OUT / "injuries.json"))
    nba = json.load(open(OUT / "nba.json"))
    when, txt = latest_report()
    if not txt:
        return
    teams = nba["teams"]
    rows, not_sub = parse(txt, teams)
    # players of each team, by plain full name and by last name
    by_team = {}
    for i, p in enumerate(nba["players"]):
        by_team.setdefault(p["t"], []).append((plain(p["n"]), plain(p["n"].split(" ")[-1]) if " " in p["n"] else plain(p["n"]), i, p["n"]))
    def find(ti, last, first):
        full = plain(first + " " + last)
        pool = by_team.get(ti, []) if ti is not None else [x for v in by_team.values() for x in v]
        hit = [x for x in pool if x[0] == full]
        if not hit:
            ln = plain(last)
            hit = [x for x in pool if x[0].endswith(ln) and x[0].startswith(plain(first)[:1])]
        if not hit:   # traded since our roster data: unique exact name anywhere in the league
            hit = [x for v in by_team.values() for x in v if x[0] == full]
        return hit[0] if len(hit) == 1 else None
    official, unmatched = {}, 0
    gdate = when.strftime("%Y-%m-%d")
    for ti, last, first, st, reason in rows:
        f = find(ti, last, first)
        if not f:
            unmatched += 1
            continue
        official[f[2]] = {"p": f[2], "n": f[3], "t": ti, "st": STATUS[st], "raw": st + " (NBA official)", "date": gdate,
                          "inj": reason.replace("Injury/Illness - ", ""), "ret": "",
                          "note": "NBA official injury report, " + when.strftime("%-I:%M %p") + " ET: " + st + (" (" + reason + ")" if reason else ""), "src": "nba"}
    lst = inj["nba"]["list"]
    keep = [e for e in lst if e.get("p") not in official]
    merged = keep + [e for e in official.values() if e["st"]]
    cleared = sum(1 for e in official.values() if not e["st"])
    inj["nba"]["list"] = merged
    inj["nba"]["official"] = {"report": when.isoformat(), "listed": len(official), "cleared": cleared, "unmatched": unmatched,
                              "notSubmitted": [teams[t]["a"] for t in sorted(not_sub)]}
    rep_utc = when.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    if rep_utc > inj["nba"].get("checked", ""):
        inj["nba"]["checked"] = rep_utc
    (OUT / "injuries.json").write_text(json.dumps(inj, separators=(",", ":"), allow_nan=False))
    print("official injury report", when.strftime("%Y-%m-%d %I:%M %p ET") + ":", len(rows), "rows,", len(official), "matched (", cleared, "available ),", unmatched, "unmatched; not submitted:", inj["nba"]["official"]["notSubmitted"] or "none")


main()
