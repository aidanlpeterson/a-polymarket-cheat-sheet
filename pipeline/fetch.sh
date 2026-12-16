#!/usr/bin/env bash
# Download the current-season source files (and, with --history, every past season for career logs).
# Usage: pipeline/fetch.sh RAW_DIR [HIST_DIR --history]
set -euo pipefail
RAW=${1:?raw dir}; mkdir -p "$RAW"
NFLV=https://github.com/nflverse/nflverse-data/releases/download
SDV=https://github.com/sportsdataverse/sportsdataverse-data/releases/download
get() { curl -sfL --retry 3 -o "$2" "$1"; echo "ok $(basename "$2")"; }
get $NFLV/stats_player/stats_player_week_2026.csv "$RAW/stats_player_week_2026.csv"
get $NFLV/stats_team/stats_team_week_2026.csv "$RAW/stats_team_week_2026.csv"
get $NFLV/rosters/roster_2026.csv "$RAW/roster_2026.csv"
get $NFLV/schedules/games.csv "$RAW/games.csv"
get $NFLV/pbp/play_by_play_2026.csv.gz "$RAW/play_by_play_2026.csv.gz"
get $NFLV/snap_counts/snap_counts_2026.csv "$RAW/snap_counts_2026.csv"
get $NFLV/depth_charts/depth_charts_2026.csv "$RAW/depth_charts_2026.csv"
get $NFLV/ftn_charting/ftn_charting_2026.csv "$RAW/ftn_charting_2026.csv"
get https://raw.githubusercontent.com/nflverse/nflverse-pbp/master/teams_colors_logos.csv "$RAW/teams_colors_logos.csv"
get $SDV/espn_nba_player_boxscores/player_box_2027.csv "$RAW/player_box_2027.csv"
get $SDV/espn_nba_team_boxscores/team_box_2027.csv "$RAW/team_box_2027.csv"
get $SDV/espn_nba_schedules/nba_schedule_2027.csv "$RAW/nba_schedule_2027.csv"
get $SDV/espn_nba_rosters/rosters_2027.csv "$RAW/nba_rosters_2027.csv"
if [[ "${3:-}" == "--history" ]]; then
  HIST=${2:?hist dir}; mkdir -p "$HIST"
  for y in $(seq 2004 2026); do get $SDV/espn_nba_player_boxscores/player_box_$y.csv "$HIST/nba_pb_$y.csv"; done
  for y in $(seq 2005 2025); do get $NFLV/stats_player/stats_player_week_$y.csv "$HIST/nfl_pw_$y.csv"; done
fi
