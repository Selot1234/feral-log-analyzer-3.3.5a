#!/usr/bin/env bash
# Runs the wowsims scenarios that feed src/baseline.json.
# Usage: tools/baseline/run-sims.sh /path/to/wowsims/wotlk
# Requires Go and a wowsims/wotlk checkout with tools/baseline/wowsims.patch applied.
# Env: PHASES (default "p1 p2 p3 p4"), DURATIONS (default 60..600 every 30 s), ITERS (default 3000), JOBS (default: CPU count).
set -euo pipefail
WOWSIMS="${1:?path to wowsims/wotlk checkout}"
OUT="$(cd "$(dirname "$0")" && pwd)/raw"
mkdir -p "$OUT"
cd "$WOWSIMS/sim/druid/feral"
go test -tags=with_db -c -o /tmp/acsim.test .
DURATIONS="${DURATIONS:-$(seq -s ' ' 60 30 600)}"
run_one() {
  local mode=$1 phase=$2 dur=$3
  env TAG="${mode}_${phase}_${dur}" ITERS="${ITERS:-3000}" AC_GEAR="$phase" AC_FF=1 GLYPHS=ooc,shred,roar ROT_BITEE=55 \
    DUR="$dur" DURVAR=0 JSONOUT="$OUT/${mode}_${phase}_${dur}.json" \
    $([ "$mode" = solo ] && echo SOLO=1) /tmp/acsim.test -test.run TestACScenario | grep RESULT
}
export -f run_one
export OUT ITERS
for mode in solo raid; do
  for phase in ${PHASES:-p1 p2 p3 p4}; do
    for dur in $DURATIONS; do echo "$mode $phase $dur"; done
  done
done | xargs -P "${JOBS:-$(nproc)}" -L 1 bash -c 'run_one "$0" "$1" "$2"'
