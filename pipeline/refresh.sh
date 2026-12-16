#!/usr/bin/env bash
# One refresh: latest season files, games ESPN has finished since, today's injury reports,
# locked/updated predictions (ledger), and, once a day, the accuracy test.
# Usage: pipeline/refresh.sh [RAW_DIR]   then publish site/ (see README).
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
RAW=${1:-/tmp/pb-raw}
"$ROOT/pipeline/fetch.sh" "$RAW"
python3 -I "$ROOT/pipeline/espn_nba.py" "$RAW"
python3 -I "$ROOT/pipeline/build.py" "$RAW" "$ROOT/site/data"
python3 -I "$ROOT/pipeline/injuries.py" "$RAW" "$ROOT/site/data"
# the accuracy test takes a few minutes; rerun it when it is more than 20 hours old
CAL="$ROOT/site/data/calibration.json"
if [ ! -f "$CAL" ] || [ $(( $(date +%s) - $(stat -c %Y "$CAL") )) -gt 72000 ]; then
  node "$ROOT/pipeline/backtest.js" "$ROOT/site" "$RAW"
  python3 -I "$ROOT/pipeline/lines_nba.py" "$RAW" "$ROOT/pipeline/cache/nba_lines.csv"
  node "$ROOT/pipeline/value_test.js" "$ROOT/site" "$RAW" "$ROOT/pipeline/cache"
fi
python3 -I "$ROOT/pipeline/polymarket.py" "$ROOT/site" "$ROOT/pipeline/cache"
node "$ROOT/pipeline/snapshot.js" "$ROOT/site" 10
node "$ROOT/pipeline/matchups.js" "$ROOT/site"
python3 -I - "$ROOT/site/data" <<'PY'
import json, sys, datetime, pathlib
d = pathlib.Path(sys.argv[1])
inj = json.load(open(d / "injuries.json"))
meta = {"updated": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "nba": json.load(open(d / "nba.json"))["asof"], "nfl": json.load(open(d / "nfl.json"))["asof"],
        "injuries": {k: inj[k]["checked"] for k in ("nba", "nfl")}}
(d / "meta.json").write_text(json.dumps(meta))
print("meta", meta)
PY
