# Scheduled refresh runbook

Each scheduled run does exactly this, then stops:

1. `pipeline/refresh.sh /tmp/pb-raw` (downloads season files, adds games ESPN has finished,
   rebuilds data, pulls injury reports, re-runs the accuracy test if it is over 20 hours old,
   pulls Polymarket prices, locks/updates predictions, the day's locks and the week's matchup flags in `site/data/ledger/`, writes `site/data/matchups.json` and `site/data/meta.json`).
2. Publish to the artifact `57f89ae3-3587-4677-aecd-64cc01b025e2` (A-Polymarket Cheat Sheet, shared publicly):
   `index.html`, `core.js`, `model.js`, `ui.js`, every file in `site/data/` except `*_hist.json` (now including `learning.json`)
   (those only change once a season), and every file in `site/data/ledger/`, each served at its path under `site/`.
   Take `base_version` from get_artifact; pass `shared_live: "public"` and `artifact_title: "A-Polymarket Cheat Sheet"`.
3. Commit `site/data/ledger/`, `site/data/proof/`, `site/data/calibration.json`, `site/data/markets.json`, `site/data/matchups.json`, `site/data/learning.json` and `pipeline/cache/` (closing lines, daily Polymarket snapshots, and `props/`: the saved prices the Locks learner grades) and push, so the next run keeps the locked predictions and locks.

If a step fails, publish nothing and report the error.
