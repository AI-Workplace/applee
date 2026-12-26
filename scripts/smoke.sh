#!/usr/bin/env bash
# Checks a running copy of the app.   bash scripts/smoke.sh [server address] [chat screen address]
# It records one thumbs up, so use it on test copies.
set -euo pipefail
API=${1:-http://localhost:3000}
PAGE=${2:-http://localhost:5173}
get() { curl -fsS --retry 10 --retry-connrefused --retry-delay 2 --max-time 10 "$@"; }

get "$API/ready" > /dev/null
get -X POST "$API/v1/chat?stream=0" -d '{"message":"What is the capital of France?","model":"geography"}' | grep -q 'Paris is the capital of France'
get -X POST "$API/v1/feedback" -d '{"model":"geography","question":"capital france","answer":"Paris is the capital of France.","rating":"up"}' | grep -q recorded
get "$PAGE/" | grep -q '<title>Applee</title>'
echo "Smoke test passed: ready, chat, feedback and chat screen."
