# Feral Log Analyzer

Upload a World of Warcraft **3.3.5a** combat log (`WoWCombatLog.txt`) and see how your feral (cat) druid rotation compares with a [wowsims](https://github.com/wowsims/wotlk) simulation:

- ability uses and GCDs per minute vs the sim
- energy over cap, time at cap, average energy (hoarding), reaction delays
- Savage Roar / Rip / Rake / Mangle uptime and how often each one dropped
- clipped bleeds: Rip or Rake re-applied while still ticking, and how many seconds of bleed that threw away
- Clearcasting: procs, what consumed them, overwrites (including by Faerie Fire), expiries
- Faerie Fire / Tiger's Fury / Berserk usage vs possible uses
- whether the haste potion lined up with Hyperspeed Accelerators, the Berserking racial, Bloodlust/Heroism and Berserk
- a timeline of the fight with modelled energy, buffs, debuffs and every cast
- every feral in the fight side by side: DPS and uses per minute per ability vs the sim (click a name to switch player; the selected boss stays)
- boss pulls detected automatically and grouped by raid and wing (Naxxramas, Obsidian Sanctum, Eye of Eternity, Vault of Archavon, Ulduar), with kill/wipe, your death, and trash fights listed separately

Everything runs in the browser. The log file is never uploaded anywhere.

The sim baseline assumes a server-side change where the Omen of Clarity glyph makes **Faerie Fire (Feral) always proc Clearcasting**.

## Stack

- TypeScript + [Vite](https://vite.dev) (no UI framework, no runtime dependencies)
- [Vitest](https://vitest.dev) for the analyzer tests
- GitHub Actions → GitHub Pages for deployment
- The sim baseline (`src/baseline.json`) comes from wowsims (Go). You only need Go if you want to regenerate it.

```
src/
  analyzer.ts   log parser, boss pull detection and all metrics (pure functions, no DOM)
  encounters.ts raid bosses by name and fight profile: add raids here
  combo.ts      combo point reconstruction
  potential.ts  achievable DPS, accuracy and loss breakdown
  reader.ts     streams a File line by line (two passes) so 250 MB raid logs load in a few seconds
  timeline.ts   SVG fight timeline
  main.ts       UI
  baseline.json sim reference numbers (152 scenarios)
  style.css
public/
  sample-t7-raid.txt  trimmed T7 raid night (Naxxramas, Obsidian Sanctum, Eye of Eternity, 3 ferals), loaded on start
  sample-log.txt   training dummy log
tests/
  analyzer.test.ts tests against the dummy log
  raid.test.ts     boss detection and analysis on the raid sample
  potential.test.ts combo points, sim-model consistency and the potential breakdown
  ulduar.test.ts   Ulduar boss detection (bosses that don't die, Mimiron, wipes) on fixtures/ulduar-sample.txt.gz
  fixtures/ulduar-sample.txt.gz  trimmed Ulduar raid night (~0.6 MB, 9 MB unpacked), tests only
tools/baseline/
  wowsims.patch       changes to wowsims used to produce the baseline
  run-sims.sh         runs the 152 sim scenarios (solo/raid × P1–P4 × 60–600 s every 30 s), in parallel
  build-baseline.mjs  turns the raw sim output into src/baseline.json
  raw/                raw sim output used for the current baseline
```

## Run locally

Requires **Node 22 LTS** (or 20.19+). Vite 8 does not start on Node 21 or older 20.x releases. With nvm / nvm-windows / fnm: `nvm install 22 && nvm use 22` (the repo has an `.nvmrc`).

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # analyzer tests
npm run build      # production build into dist/
npm run preview    # serve dist/ locally
```

## Publish on GitHub Pages, step by step

1. **Create an empty repository on GitHub**, e.g. `feral-log-analyzer`. Don't add a README, .gitignore or license there; this folder already has them.

2. **Initialise git and push** (from this folder):

   ```bash
   git init -b main
   git add .
   git commit -m "Feral log analyzer"
   git remote add origin git@github.com:<your-user>/feral-log-analyzer.git
   git push -u origin main
   ```

   Using HTTPS instead of SSH: `https://github.com/<your-user>/feral-log-analyzer.git`.

3. **Turn on Pages with GitHub Actions as the source**: repository → *Settings* → *Pages* → *Build and deployment* → *Source*: **GitHub Actions**. Nothing else needs configuring; the workflow is `.github/workflows/deploy.yml`.

4. **Run the deploy**: the push in step 2 already started it, but if Pages wasn't enabled yet it may have failed. Go to *Actions* → *Deploy to GitHub Pages* → *Run workflow* (or push any commit).

5. **Open the site** at `https://<your-user>.github.io/feral-log-analyzer/`. The URL is also shown in the workflow run and under *Settings* → *Pages*.

Every push to `main` runs the tests, builds, and redeploys. `vite.config.ts` uses `base: './'`, so the build works under any repository name without changes.

> **Privacy note:** `public/sample-log.txt` and `public/sample-t7-raid.txt` are real logs with character names (yours and your raid's). Replace or remove them before making the repository public if you'd rather not publish them. Without them, the page simply asks for a file on load.
>
> **Don't commit full raid logs.** A raid night is ~250 MB and GitHub rejects files over 100 MB. `.gitignore` excludes `WoWCombatLog*` and `public/sample-log-raid.txt`; the committed `sample-t7-raid.txt` is a trimmed copy (~15 MB of the original 152 MB) containing only what the analyzer reads; the analysis is identical to the full log.

## How the energy model works

The 3.3.5a combat log doesn't record energy, so it is rebuilt from events:

- 10 energy per second, capped at 100 (haste does not change energy regen in WotLK)
- costs from the settings panel (defaults: Shred 42, Mangle 40, Rake 35, Rip 30, Ferocious Bite 35 + up to 30 extra, Savage Roar 25)
- a cast at the same moment Clearcasting is removed costs 0; Berserk halves costs
- `SPELL_ENERGIZE` with power type 3 adds energy (King of the Jungle +60 from Tiger's Fury)
- dodge, parry or miss on Shred, Mangle or Bite refunds 80% (Primal Precision)
- the starting energy is unknown, so the model tries 0–100 and keeps the value that best agrees with the log: every `SPELL_CAST_FAILED … "Not enough energy"` must have less energy than the cost, and every successful cast must have enough

Clipping: in 3.3.5a re-applying Rip or Rake restarts its duration, so whatever was left is lost. The analyzer learns each bleed's base duration from applications that ran out on their own (Rake ≈ 9 s, Rip ≈ 16 s with the Rip glyph), adds 2 s per Glyph of Shred extension (a Rip refresh without a Rip cast, up to 3), and reports casts that landed with at least 1 s left.

Combo points are not in the log either, so finisher timing (Rip, Ferocious Bite, Savage Roar) is not scored for reaction delays.

## Regenerating the sim baseline

Only needed if you change the rotation, gear sets or glyph assumptions.

```bash
git clone https://github.com/wowsims/wotlk.git ../wotlk
cd ../wotlk && git checkout 563e4a08cb15729f1fdcbcf68e6d68224553bfef
git apply ../feral-log-analyzer/tools/baseline/wowsims.patch
cd ../feral-log-analyzer
tools/baseline/run-sims.sh ../wotlk     # a few minutes on 4 cores, writes tools/baseline/raw/*.json
npm run baseline                         # writes src/baseline.json
```

What the patch adds to wowsims:

- `AC_FF=1`: Faerie Fire (Feral) always procs Clearcasting (the server's glyph)
- counters for what consumed each Clearcasting proc, overwrites and expiries, and for Rip/Rake casts on an active bleed
- `TestACScenario`: a configurable single-player sim (gear phase, glyphs, duration, `SOLO=1` for no raid buffs/debuffs) that dumps casts, uptimes, Clearcasting use and energy waste as JSON
- `ROT_*` environment overrides for rotation parameters (used for experiments, defaults unchanged except `ROT_BITEE=55` in the runs)

## Potential: how much DPS was there to get

For every cat in every fight the page estimates the **achievable DPS** and your **accuracy** (your DPS / achievable), and splits the difference into causes.

- **Baseline = your own damage in this fight.** Average damage per Shred, Mangle, Rake (initial hit) and Ferocious Bite (normalised to 5 combo points), Rip damage per second of uptime (normalised to 5 combo points), Rake damage per second of uptime, auto-attack damage per second with and without Savage Roar, and everything else (procs) per second. These already contain your gear, buffs, crits and the boss's armor.
- **Usage = the sim.** Uses per minute, Rip/Rake/Savage Roar uptime for the same fight length (interpolated on a 30 s grid from 60 to 600 s). Shreds are adjusted for your Clearcasting luck: fewer procs than the sim's average means fewer expected Shreds.
- **Achievable damage** = Σ (sim uses × your damage per use) + sim uptimes × your bleed and auto-attack damage per second, over the time the boss could be hit.
- **Time the boss could be hit:** on bosses, when the raid was damaging the encounter and at least one cat (you or another) was hitting. When every cat stops (Sapphiron air phase, Heigan dance) it's the encounter's fault and doesn't count. Time you weren't hitting while other cats were is your downtime; time after you died is its own loss.
- **Combo points** are rebuilt from the log: Shred, Mangle and Rake give 1 point on a hit and 2 on a crit (Primal Fury), finishers spend them, a missed finisher keeps them, switching targets loses them. On the T7 sample this agrees with 99.4% of the game's "That ability requires combo points" messages.
- **Model check:** feeding the sim's own damage numbers into the same formula reproduces the sim's DPS within 0.05% for all 152 scenarios (a test).

Fights are labelled stand-and-hit (Patchwerk, Loatheb, …: most reliable), movement/phases, or adds (approximate).

## Boss fights

A pull is found from damage taken by the encounter's creatures (anyone's damage, not just yours) and ends when every boss in it is defeated (kill) or when it stops taking damage for 30 s (wipe; 60 s for Mimiron, whose phase transitions are longer). Within a pull:

- the analysis starts at your first action (DPS still divides by the whole pull) and stops if you die
- the main target is the boss you hit the most (one of the Four Horsemen, for example)
- Rip/Rake/Mangle uptime is measured over the time you were actually hitting the main target, so phases on adds (Gothik, Sartharion drakes) and target swaps don't count against you

Ulduar bosses that don't die are handled too:

- **Hodir, Thorim, Freya, Algalon**: no `UNIT_DIED`; the boss turns from hostile to friendly when defeated (its unit flags change, e.g. `0x10a48` → `0x10a18`), and that moment ends the pull as a kill. A boss that was never hostile (Algalon before the pull, the keepers in the Yogg-Saron fight) doesn't count.
- **Mimiron**: one pull from Leviathan Mk II to phase 4. It's a kill when all three parts are down at once, i.e. Leviathan Mk II, VX-001 and the Aerial Command Unit each start *Self Repair* within 15 s of each other. One part repairing on its own is not a kill.
- **Thorim**: only the arena and gauntlet adds start the pull. The pre-event (Jormungar Behemoth, Captured Mercenary …, Dark Rune Acolyte) is often fought long before Thorim is engaged, so it stays trash.
- **Yogg-Saron**: Guardians, tentacles and the Brain are part of the pull, so phases 1 and 2 count. On a wipe before Yogg-Saron is up, the main target is the add you hit most.
- The Freya elders are listed as their own optional bosses.

To add a raid, append its bosses to `src/encounters.ts` (English creature names; `adds` start the pull, `units` must all be defeated for a kill; `defeat` says how: `death` by default, `friendly` or `repair`; `gap` overrides the 30 s wipe gap).

## Limitations

- The sim uses preset P1–P4 gear, so its DPS is only indicative. The page picks the phase whose DPS is closest to yours. The proportions (uses per minute, uptimes, waste) are what to compare.
- Spell names are matched in English (with spell IDs where they're unambiguous), so logs from non-English clients may miss some events.
- One target per fight: the one you did the most damage to.
- Flame Leviathan is detected, but in vehicles there are no cat abilities to analyse.
