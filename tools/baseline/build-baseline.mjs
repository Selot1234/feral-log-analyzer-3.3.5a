// Aggregates raw wowsims JSON dumps (from run-sims.sh) into src/baseline.json.
// Usage: node tools/baseline/build-baseline.mjs [rawDir]   (default rawDir: tools/baseline/raw)
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, basename } from 'node:path';

const rawDir = process.argv[2] ?? 'tools/baseline/raw';
const ID = { shred: 48572, mangle: 48566, rake: 48574, rip: 49800, roar: 52610, bite: 48577, ff: 16857, tf: 50213, berserk: 50334 };
const SKILL_BY_ID = Object.fromEntries(Object.entries(ID).map(([k, v]) => [String(v), k]));
const r2 = (x) => Math.round(x * 100) / 100;
const r3 = (x) => Math.round(x * 1000) / 1000;

const out = {};
for (const file of readdirSync(rawDir).filter((f) => f.endsWith('.json')).sort()) {
  const d = JSON.parse(readFileSync(join(rawDir, file), 'utf8'));
  // file names: solo_p3_180.json or raid_p3_180.json
  const [mode, phase, durStr] = basename(file, '.json').split('_');
  const dur = Number(durStr);
  const min = dur / 60;
  const casts = (id) => r2((d.casts[String(id)] ?? 0) / min);
  const target = Object.fromEntries(Object.entries(d.targetAuras).map(([k, v]) => [k.split('|')[0], v]));
  out[`${mode}_${phase}_${dur}`] = {
    dps: Math.round(d.dps),
    dur,
    cpm: Object.fromEntries(Object.entries(ID).map(([k, id]) => [k, casts(id)])),
    up: {
      roar: r3((d.auras['52610'] ?? 0) / dur),
      rip: r3((target['49800'] ?? 0) / dur),
      rake: r3((target['48574'] ?? 0) / dur),
      mangle: r3(Math.max(target['48566'] ?? 0, target['46857'] ?? 0) / dur),
    },
    cc: {
      procs: r2(d.ccProcs / min),
      overwrite: r2(d.ccOverwrite / min),
      expired: r2(d.ccExpired / min),
      use: Object.fromEntries(Object.entries(d.ccUse).map(([id, v]) => [SKILL_BY_ID[id] ?? id, r2(v / min)])),
    },
    // casts of Rip/Rake while the bleed was still up, per minute, and seconds of bleed thrown away per minute
    clip: {
      rip: r2((d.clip?.rip ?? 0) / min), ripTime: r2((d.clip?.ripTime ?? 0) / min),
      rake: r2((d.clip?.rake ?? 0) / min), rakeTime: r2((d.clip?.rakeTime ?? 0) / min),
    },
    waste: Math.round((d.energyWaste / min) * 10) / 10,
    gain: Math.round((d.energyGain / min) * 10) / 10,
  };
}
writeFileSync('src/baseline.json', JSON.stringify(out, null, 2) + '\n');
console.log(`wrote src/baseline.json with ${Object.keys(out).length} baselines`);
