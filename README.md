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

## Matchups of the week

A flag means a player's expected output moves 12%+ because of who he faces. Three inputs, each measured against the player himself:
what the defense gives up to his position group (the players at his spot who faced it produced X% more/less than their own
averages: starter/bench × guard/forward/center in the NBA, QB/RB/WR/TE in the NFL), his current form (last 5 vs season),
and what he's good at (top-third players in a stat are moved about a third as much). The defense alone must push the same way by 4%+.

`pipeline/matchup_fit.py HIST site/data` fits the weights and writes `site/data/matchup_model.json` (refit once a season;
HIST is the `--history` download). NBA: fit on 2021–24, graded on 2024–26. NFL: fit on 2012–19, graded on 2020–25.
A stat/side is flagged only if, in the graded seasons, flagged games beat (or fell short of) the player's average at least
4 points more often than neutral games, with z ≥ 3. Result: NBA points, rebounds, assists, threes and P+R+A both ways, steals
favorable only; blocks and every NFL stat fail (NFL defense-vs-position shows no effect beyond the player's own level and form),
so the NFL page lists the week's biggest gaps for reference only.

`backtest.js` re-checks the model on this season's walk-forward: adding the matchup boost to every projection did not lower
log loss by 0.001 or more for any stat, so projections are unchanged and matchups are a separate flag layer
(`calibration.json` → `matchup`).

`pipeline/matchups.js` (run by `refresh.sh`) flags every game in the next 7 days, compares each flag with Polymarket's props for
that player and stat (props appear on game day), at Polymarket's most central line: its chance vs ours with and without the
matchup. Verdicts: priced in, not moved, leans the other way; outlier = not moved or the other way and 6+ points from our matchup
chance; no verdict on lines priced under 20% or over 80%. Flags update every run, freeze at tip-off, are graded after the game
(`site/data/ledger/mu-nba-<date>.json`), and the page shows them in `site/data/matchups.json`.

## Player profile: matchup and down the line

Each player page has a **Matchup** section for his next game (every tested stat: what that defense has let his position group
do against their own averages and its rank, where he stands in his group, his form, the expected change and, when flagged,
the Polymarket check) and a **Down the line** grid for his team's next five weeks (NBA; the rest of the season in the NFL).
Tonight's rating includes his form; the grid rates each future opponent on the defense alone (form says little about games
weeks away). Grid colors: solid green/red at ±8% from the defense, light at ±4–8%; `matchup_fit.py` grades those bands on the
held-out seasons (P+R+A: players beat their average 62% / 54% / 48% / 41% / 28% from solid green to solid red) and the page
shows that evidence. Sides that failed the test (unfavorable steals, blocks, all NFL stats) stay uncolored. `build.py` writes
the five-week schedule as `ahead` in nba.json / nfl.json.

## The model blend ("several minds")

For every player and stat the model computes six estimates of his average: recent form (the original model), the plain season
average, his last 10, his production rate per minute (NBA) or per snap (NFL) times his recent minutes/snaps, last season, and
the matchup estimate. `backtest.js` learns non-negative weights summing to 1 per stat and grades the blend against the original at
the same three season cut points used for reliability. A stat switches to the blend only if it lowers test log loss by 0.001+ on
average, wins at least 2 of 3 cuts, passes at least as many accuracy checks, and doesn't lose skill. Weights refit daily
(`calibration.json` → `ens`). The two leagues' daily tests run as parallel processes (`backtest.js SITE RAW nba|nfl`, then `--merge`).

## Learning from results

`pipeline/learn.js` (each refresh, before new predictions) grades everything the site locked before tip-off and fits (every learner also needs 14+ different game days of results, and significance is computed with player-games as the unit, since one player's calls in a game move together):
per-stat recalibration of live percentages (on at 600+ graded calls and only if it beats the uncorrected numbers on the most
recent 30% of days), situation shifts (injury-listed player, teammates out, road, short rest; on at 400+ calls and |z| ≥ 2.5),
the Locks blend with Polymarket per reliability grade (from every priced prop saved at tip-off in `pipeline/cache/props/`;
replaces the fixed blend at 400+ graded props), and the strength of matchup flags (scale on the boost, at 150+ flags).
Learners fit on raw probabilities (the ledger stores raw values whenever a correction was applied), so corrections never feed on
themselves. Output `site/data/learning.json`; the Accuracy page shows each learner's progress, and where the model is strongest and
weakest once there are 200+ live calls in a stat.

## Official NBA injury report

`pipeline/nba_official_injuries.py` (each refresh, after `injuries.py`) reads the newest official NBA injury report published
today (ak-static.cms.nba.com, PDF, every 30 minutes; parsed with `pdftotext -layout`). For every player it lists, the league's
designation replaces ESPN's (Out, Doubtful, Questionable, Probable; Available clears him). Players it doesn't list keep ESPN's
status, so a parsing miss can't mark an injured player healthy. Rows that match no player are long-term absentees with no games
this season. `injuries.json` → `nba.official` records which report was used. stats.nba.com and cdn.nba.com refuse cloud servers,
so play-by-play and tracking data aren't available from the scheduled environment.

## Proof page (season replay against the lines)

`pipeline/proof.js` re-runs every NBA game this season with only the games played before its date (the players who sat stand in
for the injury report) and sets it against the lines that existed before tip-off: closing DraftKings spread and total for every
game (`pipeline/cache/nba_lines.csv`) and Polymarket's most central player-prop line from Dec 16 on (`pipeline/cache/markets/`).
Per game and per player/stat it stores projection, actual, his season and last-5 averages going in, and Polymarket's line and our
chance there (`site/data/proof/nba-<date>.json`); `index.json` summarizes winners, ATS and totals records against the closing lines,
average misses, and per-stat accuracy against simple baselines. The model's global settings were tuned on this season, so the
replay is close to, not exactly, what the site would have shown; the Record page holds the exact live predictions.

Usage rate, assist %, rebound % and turnover % are computed from box scores (Basketball-Reference definitions); the blend has a
seventh estimate, the usage shift: when rotation teammates sit, their plays go to the players left in proportion to the plays each
uses.

DraftKings player-prop lines for every finished game come from ESPN's odds service (`pipeline/espn_props.py`, cached per game in
`pipeline/cache/espn_props/`: closing and opening line per player and stat). ESPN doesn't label which side is over or under, so the
Proof page treats both as −110 (break-even 52.4%), reports our side's record at the closing line, who was closer (our projection or
the line), and how often DraftKings moved its line toward the side we would have taken.
