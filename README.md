# A-Polymarket Cheat Sheet

Personal stats cheat sheet for the current NBA (2026–27) and NFL (2026) regular seasons. Independent; not affiliated with Polymarket.

- `site/`: the app. `core.js` (stat catalogue, rankings, question parser), `model.js` (injuries, confidence gates, probabilities, game odds), `ui.js` (pages), `data/*.json`.
- `pipeline/`: rebuilds the data and re-runs the accuracy test.

## Refresh (season data + finished games + injury reports + predictions + accuracy test)

```bash
pipeline/refresh.sh /tmp/pb-raw
```

Then republish `site/`. The page hides all percentages when the injury report is more than 18 hours old.
Career logs (`data/*_hist.json`) only need rebuilding once a season: `pipeline/fetch.sh RAW HIST --history`, then `python3 pipeline/history.py HIST RAW site/data`.

## When a percentage is shown

1. The stat passed the walk-forward accuracy test (`pipeline/backtest.js`): every past game projected with only earlier data; settings fit on the early part of the season, graded on the rest. Pass = at least 300 tested thresholds, average calibration miss ≤ 3 points, no band off by more than 7, and better than the player's own hit rate, at all three season cut points (40/50/60%).
2. The player is not listed out, doubtful, questionable or day-to-day (ESPN injury feed; NBA day-to-day notes parsed for the official designation).
3. His role is settled: enough games, steady minutes/snaps, not just back from missed games, and any newly-out key teammate has enough games without him to measure the change.
4. The chance is between 8% and 92% (otherwise shown as "under 8%" / "over 92%").

NFL game win chances come from the market spread (conversion fit on 2005–2025, graded on 2026). NBA team win and total models are tested the same way and shown only if they pass.

## Findings from testing

Opponent, home/road, rest and head-to-head adjustments did not improve projection accuracy on unseen games, so projections use a recency-weighted season average blended with last season, adjusted for teammates who are out. Each stat's spread of outcomes comes from the player's own game log, with a learned recalibration.

## Prediction ledger and Record page

`pipeline/snapshot.js` writes `site/data/ledger/<league>-<date>.json`. Games that haven't tipped off are re-predicted on every run;
once a game starts its entry is never changed. Past games without a locked entry get a replay (predicted with only earlier games),
labelled as such. The Record page grades every entry against the box score: hit rates of the 80/50/25% calls, winners, totals,
accuracy by stat, and game-by-game detail.

`pipeline/espn_nba.py` adds NBA games ESPN has finished but the daily sportsdataverse files don't have yet, so results and
new predictions appear right after games end. See RUNBOOK.md for the scheduled run.

## Locks of the day

`pipeline/polymarket.py` pulls Polymarket prices (moneyline, spreads, totals, NBA player props) for games not yet started.
`pipeline/lines_nba.py` + `pipeline/value_test.js` test, against closing lines, whether the model's disagreement with the market
predicts results for each game-market type; types that don't pass get no model weight. `snapshot.js` prices every side
(blended chance vs ask plus fee), picks the five best by Kelly fraction (max two per game, one per player), freezes each pick
at its tip-off and writes `site/data/ledger/locks-<league>-<date>.json`. The Locks tab shows them and grades past locks.
