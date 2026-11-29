#!/usr/bin/env bash
# Runs the wowsims scenarios that feed src/baseline.json.
# Usage: tools/baseline/run-sims.sh /path/to/wowsims/wotlk
# Requires Go and a wowsims/wotlk checkout with tools/baseline/wowsims.patch applied.
set -euo pipefail
WOWSIMS="${1:?path to wowsims/wotlk checkout}"
OUT="$(cd "$(dirname "$0")" && pwd)/raw"
mkdir -p "$OUT"
cd "$WOWSIMS/sim/druid/feral"
go test -tags=with_db -c -o /tmp/acsim.test .
for mode in solo raid; do
  for phase in ${PHASES:-p1 p2 p3 p4}; do
    for dur in 120 180 300; do
      echo "== $mode $phase $dur s"
      env TAG="${mode}_${phase}_${dur}" ITERS=5000 AC_GEAR="$phase" AC_FF=1 GLYPHS=ooc,shred,roar ROT_BITEE=55 \
        DUR="$dur" DURVAR=0 JSONOUT="$OUT/${mode}_${phase}_${dur}.json" \
        $([ "$mode" = solo ] && echo SOLO=1) /tmp/acsim.test -test.run TestACScenario | grep RESULT
    done
  done
done
