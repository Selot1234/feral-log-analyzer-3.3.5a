import './style.css';
import baselineJson from './baseline.json';
import {
  analyze, DEFAULT_COSTS, GEAR_PHASES, fightsFor, findings, fmtT, LABEL, LogLoader, matchFight, pickBaseline, simGcdPerMin,
  type Analysis, type Baseline, type Clip, type Baselines, type Cat, type Costs, type Drop, type Fight, type GearPhase,
  type SimMode, type Skill,
} from './analyzer';
import { loadFile } from './reader';
import { potential, type Potential } from './potential';
import { drawTimeline } from './timeline';
import { esc } from './util';

const BASE = baselineJson as unknown as Baselines;

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const pct = (x: number) => `${Math.round(x * 100)}%`;
const pct1 = (x: number) => `${(Math.round(x * 1000) / 10).toFixed(1)}%`;
const f1 = (x: number) => (Math.round(x * 10) / 10).toLocaleString('en-US');
const f0 = (x: number) => Math.round(x).toLocaleString('en-US');
const sgn = (x: number) => (Math.abs(x) < 0.05 ? '' : x > 0 ? '+' : '−') + f1(Math.abs(x));

const selPlayer = $<HTMLSelectElement>('selPlayer');
const selFight = $<HTMLSelectElement>('selFight');
const selMode = $<HTMLSelectElement>('selMode');
const selPhase = $<HTMLSelectElement>('selPhase');

let loader: LogLoader | null = null;
let cats: Cat[] = [];
let fights: Fight[] = [];
let result: Analysis | null = null;
/** analysis of every cat for the selected fight, for the comparison table */
let everyone: { cat: Cat; index: number; a: Analysis; fight: Fight; pot?: Potential | null }[] = [];
const fightCache = new Map<string, Fight[]>();
const fightsOf = (c: Cat) => {
  if (!fightCache.has(c.guid)) fightCache.set(c.guid, fightsFor(loader!.events, loader!.lean, c.guid));
  return fightCache.get(c.guid)!;
};
const costs: Costs = { ...DEFAULT_COSTS };

function setStatus(text: string) {
  $('out').innerHTML = `<div class="band"><div class="wrap empty">${esc(text)}</div></div>`;
}

function useLoader(l: LogLoader, label: string) {
  loader = l;
  fightCache.clear();
  cats = l.cats;
  if (!cats.length) {
    $('controls').hidden = true;
    setStatus(`No feral druid using Shred, Rake, Rip or Savage Roar was found in ${label}.`);
    return;
  }
  selPlayer.innerHTML = cats.map((c, i) => `<option value="${i}">${esc(c.name)}${c.mine ? ' (you)' : ''}</option>`).join('');
  $('controls').hidden = false;
  pickPlayer(0);
}

const fightLabel = (f: Fight) =>
  f.kind === 'boss'
    ? `${f.encounter}${f.pull && f.pull > 1 ? ` · pull ${f.pull}` : ''} · ${f.died ? 'kill' : 'wipe'} · ${fmtT(f.duration)}${f.playerDied ? ' · you died' : ''}`
    : `${f.targetName} · ${fmtT(f.duration)}`;

function pickPlayer(i: number) {
  if (!loader) return;
  const previous = fights[+selFight.value] as Fight | undefined;
  selPlayer.value = String(i);
  fights = fightsOf(cats[i]);
  if (!fights.length) { selFight.innerHTML = ''; setStatus('No fights longer than 10 seconds for this player.'); return; }
  // group bosses by raid and wing, trash last
  const groups = new Map<string, number[]>();
  fights.forEach((f, j) => {
    const g = f.kind === 'boss' ? `${f.raid} · ${f.wing}` : 'Trash and other fights';
    groups.set(g, [...(groups.get(g) ?? []), j]);
  });
  const order = [...groups.keys()].sort((a, b) => Number(a.startsWith('Trash')) - Number(b.startsWith('Trash')));
  selFight.innerHTML = order
    .map((g) => `<optgroup label="${esc(g)}">${groups.get(g)!.map((j) => `<option value="${j}">${esc(fightLabel(fights[j]))}</option>`).join('')}</optgroup>`)
    .join('');
  // default: the longest boss kill, else the longest fight
  const score = (f: Fight) => (f.kind === 'boss' && f.died ? 1e6 : 0) + f.duration;
  const same = previous ? matchFight(previous, fights) : -1;
  const best = same >= 0 ? same : fights.reduce((b, f, j) => (score(f) > score(fights[b]) ? j : b), 0);
  selFight.value = String(best);
  pickFight(true);
}

function pickFight(autoBaseline: boolean) {
  const f = fights[+selFight.value];
  if (!loader || !f) return;
  result = analyze(loader.events, cats[+selPlayer.value].guid, f, { costs });
  everyone = cats.flatMap((cat, index) => {
    if (index === +selPlayer.value) return [{ cat, index, a: result!, fight: f }];
    const list = fightsOf(cat);
    const j = matchFight(f, list);
    return j >= 0 ? [{ cat, index, a: analyze(loader!.events, cat.guid, list[j], { costs }), fight: list[j] }] : [];
  });
  if (autoBaseline) {
    selMode.value = f.kind === 'boss' || !/dummy/i.test(f.targetName) ? 'raid' : 'solo';
    // gear phase whose simulated DPS is closest to the player's
    let bestPhase: GearPhase = 'p1';
    let bestDiff = Infinity;
    for (const p of GEAR_PHASES) {
      const d = Math.abs(pickBaseline(BASE, selMode.value as SimMode, p, f.duration).dps - result.dps);
      if (d < bestDiff) { bestDiff = d; bestPhase = p; }
    }
    selPhase.value = bestPhase;
  }
  render();
}

function fightTitle(a: Analysis) {
  const f = a.fight;
  if (f.kind !== 'boss') return `${f.target} · ${fmtT(f.fullDuration)}`;
  return `${f.encounter}${f.pull && f.pull > 1 ? ` (pull ${f.pull})` : ''} · ${f.died ? 'kill' : 'wipe'} · ${fmtT(f.fullDuration)}` + (f.encounter !== f.target ? ` · main target ${f.target}` : '');
}

function fightNotes(a: Analysis) {
  const f = a.fight;
  const notes: string[] = [];
  if (f.start - f.pullStart > 3) notes.push(`Your first action came ${fmtT(f.start - f.pullStart)} into the pull; the analysis starts there (DPS uses the whole pull).`);
  if (f.playerDied !== undefined) notes.push(`You died at ${fmtT(f.playerDied - f.pullStart)}; everything except DPS is measured up to that point.`);
  if (f.onTargetTime < f.duration - 10) notes.push(`Rip, Rake and Mangle uptime is measured over the ${fmtT(f.onTargetTime)} you were hitting ${f.target}.`);
  return notes.length ? `<p class="small note">${notes.map(esc).join(' ')}</p>` : '';
}

const tag = (d: number, good: number, bad: number) =>
  d >= good ? '<span class="tag good">OK</span>' : d <= bad ? '<span class="tag bad">poor</span>' : '<span class="tag warn">needs work</span>';

function headline(n: number, important: number) {
  if (n === 0) return 'Rotation matches the sim';
  const things = n === 1 ? '1 thing' : `${n} things`;
  return important ? `${things} to fix, ${important} important` : `${things} to polish`;
}

function render() {
  if (!result) return;
  const a = result;
  const b: Baseline = pickBaseline(BASE, selMode.value as SimMode, selPhase.value as GearPhase, a.fight.duration);
  const dur = a.fight.duration;
  const fx = findings(a, b);
  const important = fx.filter((x) => x.sev === 2).length;
  const waste = (a.energy.waste / dur) * 60;
  const simGcd = simGcdPerMin(b);
  const modeText = selMode.value === 'solo' ? 'solo' : 'raid';
  // potential for every cat in the fight (the others count as reference for forced downtime)
  for (const x of everyone) {
    const others = everyone.filter((y) => y !== x).map((y) => y.cat.guid);
    x.pot = potential(loader!.events, loader!.lean, x.cat.guid, others, x.fight, x.a, b);
  }
  const pot = everyone.find((x) => x.index === +selPlayer.value)?.pot ?? null;

  $('out').innerHTML = `
  <section class="band"><div class="wrap verdict">
    <div><p class="muted small" style="margin:0 0 6px">${esc(fightTitle(a))} · compared with: ${modeText} sim, ${selPhase.value.toUpperCase()} gear, ${b.dur} s fight</p>${fightNotes(a)}
      <h1 class="headline">${esc(headline(fx.length, important))}</h1></div>
    <div class="kpis">
      <div class="kpi"><span>DPS ${pot ? tag(pot.accuracy - 1, -0.04, -0.12) : ''}</span><b>${f0(a.dps)}</b><span>${pot ? `achievable ${f0(pot.achievableDps)} · ${pct1(pot.accuracy)}` : `sim ${f0(b.dps)} (different gear)`}</span></div>
      <div class="kpi"><span>GCDs per minute ${tag(a.gcd.perMin - simGcd, -1.5, -4)}</span><b>${f1(a.gcd.perMin)}</b><span>sim ${f1(simGcd)}</span></div>
      <div class="kpi"><span>Rip / Rake uptime ${tag(Math.min(a.uptime.rip - b.up.rip, a.uptime.rake - b.up.rake), -0.04, -0.12)}</span><b>${pct(a.uptime.rip)} / ${pct(a.uptime.rake)}</b><span>sim ${pct(b.up.rip)} / ${pct(b.up.rake)}</span></div>
      <div class="kpi"><span>Energy over cap ${tag(b.waste - waste, -10, -30)}</span><b>${f0(waste)}/min</b><span>sim ${f0(b.waste)}/min</span></div>
    </div>
  </div></section>

  ${pot ? potentialHtml(pot) : ''}

  <section class="band tight"><div class="wrap">
    <div class="figwrap"><div class="fig" id="fig"><svg id="svg" role="img" aria-label="Fight timeline: energy, buffs, debuffs and ability uses"></svg><div class="tip" id="tip"></div></div>
    <div class="legend"><span><i class="sw" style="background:var(--gold)"></i>energy (modelled from the log)</span><span><i class="sw" style="background:var(--red)"></i>debuff on target</span><span><i class="sw" style="background:#c9a24a"></i>buff on you</span><span><i class="sw" style="background:var(--blue)"></i>Clearcasting</span><span><i class="sw" style="background:var(--violet)"></i>haste effects</span><span>| tick = ability used (blue: on Clearcasting, red: clipped bleed), ✕ = overwritten proc (red: avoidable, grey: GCD was locked)</span></div></div>
  </div></section>

  <section class="band tight"><div class="wrap">
    <h2>What to fix</h2>
    <ul class="fixes">${fx.length ? fx.map((x) => `<li class="s${x.sev}">${esc(x.text)}</li>`).join('') : '<li class="ok">Nothing significant: every deviation from the sim is within normal range.</li>'}</ul>
  </div></section>

  <section class="band tight"><div class="wrap grid2">
    ${everyone.length > 1 ? allFeralsCard(b, simGcd) : ''}
    ${usageCard(a, b, simGcd)}
    ${uptimeCard(a, b)}
    ${ccCard(a, b)}
    ${energyCard(a, b, waste)}
    ${cooldownCard(a)}
    <div class="card"><h2>Potions and haste</h2>${potionHtml(a)}</div>
  </div></section>

  <section class="band tight"><div class="wrap">
    <details><summary>Energy model settings (ability costs)</summary>
      <div class="cost">${(['shred', 'mangle', 'rake', 'rip', 'bite', 'roar'] as const).map((k) => `<label>${esc(LABEL[k])}<input type="number" min="0" max="100" step="1" data-cost="${k}" value="${costs[k]}"></label>`).join('')}</div>
      <p class="small muted">Defaults: Shred 42 (Shredding Attacks 2/2), Mangle 40 (Ferocity 5/5), Rake 35, Rip 30 (20 with T10 2-piece), Ferocious Bite 35 plus up to 30 extra energy, Savage Roar 25.</p>
    </details>
    <details><summary>How the sim baseline is made</summary>
      <p class="small muted">wowsims WotLK, cat APL rotation with the Omen of Clarity glyph changed so Faerie Fire always procs Clearcasting (as on your server), plus Shred and Savage Roar glyphs; 5000 iterations for 120, 180 and 300 s fights; P1–P4 preset gear (Naxxramas, Ulduar, ToC, ICC). Per-minute numbers come from the duration closest to your fight. Sim DPS is only indicative because your gear and buffs differ; what matters are the proportions of ability use, uptimes and wasted resources.</p>
    </details>
  </div></section>`;

  for (const input of document.querySelectorAll<HTMLInputElement>('[data-cost]')) {
    input.addEventListener('change', () => {
      costs[input.dataset.cost as keyof Costs] = Math.max(0, +input.value || 0);
      pickFight(false);
    });
  }
  for (const btn of document.querySelectorAll<HTMLButtonElement>('[data-player]')) {
    btn.addEventListener('click', () => pickPlayer(+btn.dataset.player!));
  }
  drawTimeline($<HTMLElement>('fig'), a);
}

function usageRow(label: string, you: number, sim: number) {
  const max = Math.max(you, sim, 0.01) * 1.15;
  const d = you - sim;
  const rel = sim > 0.3 && Math.abs(d) >= 0.15 ? d / sim : 0;
  const cls = Math.abs(rel) < 0.1 ? '' : d < 0 ? 'neg' : 'pos';
  return `<tr><td>${esc(label)}</td><td class="n">${f1(you)}</td><td class="n">${f1(sim)}</td><td class="n ${cls}">${sgn(d)}</td>
    <td><div class="bar"><i style="width:${((you / max) * 100).toFixed(1)}%"></i><u style="left:${((sim / max) * 100).toFixed(1)}%" title="sim"></u></div></td></tr>`;
}

const PROFILE_TEXT: Record<Potential['profile'], string> = {
  stand: 'Stand-and-hit boss: the most reliable accuracy.',
  movement: 'Boss with movement or phases: breaks where no cat could hit are left out, but treat accuracy as approximate.',
  adds: 'Fight with adds: only the main target\'s bleeds are modelled and cats are often split across sides, so accuracy is approximate.',
  trash: 'Not a boss: the whole fight counts as time you could hit.',
};

function potentialHtml(p: Potential) {
  // waterfall: achievable → each cause → your DPS
  const rows = [...p.rows].filter((r) => Math.abs(r.dps) >= 0.5).sort((x, y) => Math.abs(y.dps) - Math.abs(x.dps));
  const steps: { label: string; detail: string; from: number; to: number; kind: 'total' | 'loss' | 'gain' }[] = [];
  let run = p.achievableDps;
  steps.push({ label: 'Achievable DPS', detail: 'sim usage and uptimes × your own damage per ability, over the time the boss could be hit', from: 0, to: run, kind: 'total' });
  for (const r of rows) {
    steps.push({ label: r.label, detail: r.detail, from: run, to: run - r.dps, kind: r.dps > 0 ? 'loss' : 'gain' });
    run -= r.dps;
  }
  steps.push({ label: 'Your DPS', detail: '', from: 0, to: p.actualDps, kind: 'total' });
  const vals = steps.flatMap((s) => (s.kind === 'total' ? [s.to] : [s.from, s.to]));
  const hi = Math.max(...vals) * 1.01;
  const lo = Math.max(0, Math.min(...steps.filter((s) => s.kind !== 'total').flatMap((s) => [s.from, s.to]), p.actualDps) * 0.97);
  const x = (v: number) => (((Math.max(lo, v) - lo) / (hi - lo)) * 100).toFixed(2);
  const bars = steps.map((s) => {
    const a = s.kind === 'total' ? lo : Math.min(s.from, s.to);
    const b = s.kind === 'total' ? s.to : Math.max(s.from, s.to);
    const val = s.kind === 'total' ? f0(s.to) : `${s.kind === 'loss' ? '−' : '+'}${f0(Math.abs(s.from - s.to))}`;
    return `<div class="wf-row ${s.kind}"><div class="wf-label">${esc(s.label)}${s.detail ? `<span>${esc(s.detail)}</span>` : ''}</div>
      <div class="wf-track"><i style="left:${x(a)}%;width:${Math.max(0.4, +x(b) - +x(a)).toFixed(2)}%"></i></div><div class="wf-val">${val}</div></div>`;
  }).join('');
  const t = p.times;
  const est = p.baseline.estimated.length ? ` Estimated from the sim's damage ratios (you never used them): ${p.baseline.estimated.map((k) => LABEL[k]).join(', ')}.` : '';
  return `<section class="band tight"><div class="wrap"><div class="card">
    <h2>Potential: ${f0(p.actualDps)} of ${f0(p.achievableDps)} achievable DPS · ${pct1(p.accuracy)}</h2>
    <div class="wf">${bars}</div>
    <p class="small muted">Red lowers your DPS, green is where you did more than the sim. Using an ability more than the sim (green) costs energy and GCDs elsewhere, so it usually shows up again as fewer Shreds or lower uptime (red).</p>
    <p class="small muted">${esc(PROFILE_TEXT[p.profile])} Time the boss could be hit: ${fmtT(t.attackable)} of ${fmtT(t.fight)}${t.forcedDowntime > 3 ? ` (${fmtT(t.forcedDowntime)} where no cat could, not counted)` : ''}. Combo points rebuilt from hits and crits: ${p.combo.failN ? `${p.combo.failN - p.combo.failBad} of ${p.combo.failN} "requires combo points" messages agree with the model.` : 'no "requires combo points" messages to check against in this log.'} ${p.combo.wasted} points were generated at 5 (wasted).${esc(est)}</p>
  </div></div></section>`;
}

function allFeralsCard(b: Baseline, simGcd: number) {
  const skills: Skill[] = ['shred', 'ff', 'rake', 'rip', 'roar', 'bite', 'mangle', 'tf', 'berserk'];
  const sel = +selPlayer.value;
  const head = everyone.map(({ cat, index }) =>
    `<th class="n${index === sel ? ' me' : ''}"><button class="linkish" data-player="${index}" type="button">${esc(cat.name)}</button></th>`).join('');
  const cell = (v: number, sim: number, me: boolean) => {
    const rel = sim > 0.3 && Math.abs(v - sim) >= 0.15 ? (v - sim) / sim : 0;
    const cls = Math.abs(rel) < 0.1 ? '' : rel < 0 ? 'neg' : 'pos';
    return `<td class="n ${cls}${me ? ' me' : ''}">${f1(v)}</td>`;
  };
  const rows = skills.map((k) => `<tr><td>${esc(LABEL[k])}</td>${everyone.map(({ a, index }) => cell(a.cpm[k], b.cpm[k], index === sel)).join('')}<td class="n muted">${f1(b.cpm[k])}</td></tr>`).join('');
  return `<div class="card wide"><h2>Uses per minute · every feral in this fight</h2><div class="scroll"><table>
    <thead><tr><th>Ability</th>${head}<th class="n">Sim</th></tr></thead><tbody>
    <tr><td><b>DPS</b></td>${everyone.map(({ a, index }) => `<td class="n${index === sel ? ' me' : ''}"><b>${f0(a.dps)}</b></td>`).join('')}<td class="n muted">${f0(b.dps)}</td></tr>
    <tr><td>Achievable DPS</td>${everyone.map(({ pot, index }) => `<td class="n${index === sel ? ' me' : ''}">${pot ? f0(pot.achievableDps) : '–'}</td>`).join('')}<td class="n muted"></td></tr>
    <tr><td><b>Accuracy</b></td>${everyone.map(({ pot, index }) => `<td class="n${index === sel ? ' me' : ''} ${pot ? (pot.accuracy >= 0.96 ? 'pos' : pot.accuracy < 0.88 ? 'neg' : '') : ''}"><b>${pot ? pct1(pot.accuracy) : '–'}</b></td>`).join('')}<td class="n muted"></td></tr>
    ${rows}
    <tr><td><b>All GCDs</b></td>${everyone.map(({ a, index }) => cell(a.gcd.perMin, simGcd, index === sel)).join('')}<td class="n muted">${f1(simGcd)}</td></tr>
    </tbody></table></div>
    <p class="small muted">Green/red: more than 10% above/below the sim. Click a name to analyse that player; the rest of the page is for the selected one.</p></div>`;
}

function usageCard(a: Analysis, b: Baseline, simGcd: number) {
  const skills: Skill[] = ['shred', 'ff', 'rake', 'rip', 'roar', 'bite', 'mangle', 'tf', 'berserk'];
  return `<div class="card"><h2>Uses per minute</h2><div class="scroll"><table>
    <thead><tr><th>Ability</th><th class="n">You</th><th class="n">Sim</th><th class="n">Diff</th><th style="width:30%"></th></tr></thead><tbody>
    ${skills.map((k) => usageRow(LABEL[k], a.cpm[k], b.cpm[k])).join('')}
    <tr><td><b>All GCDs</b></td><td class="n"><b>${f1(a.gcd.perMin)}</b></td><td class="n">${f1(simGcd)}</td><td class="n ${a.gcd.perMin < simGcd ? 'neg' : 'pos'}">${sgn(a.gcd.perMin - simGcd)}</td><td></td></tr>
    </tbody></table></div>
    <p class="small muted">The raid sim assumes Mangle comes from another player (e.g. a bear tank), hence ~0 Mangle per minute.</p></div>`;
}

function uptimeRow(label: string, you: number, sim: number | null, drops: Drop[] | null, clips?: Clip[]) {
  const d = drops ? drops.filter((x) => !x.tail) : null;
  const dropText = d ? (d.length ? `${d.length}× · ${f1(d.reduce((s, x) => s + x.len, 0) / d.length)} s` : '0') : '–';
  const lost = clips ? clips.reduce((s, c) => s + c.remaining, 0) : 0;
  const clipText = clips ? (clips.length ? `<span class="neg">${clips.length}× · ${f1(lost)} s</span>` : '0') : '–';
  return `<tr><td>${esc(label)}</td><td class="n">${pct(you)}</td><td class="n">${sim == null ? '–' : pct(sim)}</td>
    <td><div class="bar"><i style="width:${(you * 100).toFixed(1)}%;background:var(--red)"></i>${sim == null ? '' : `<u style="left:${(sim * 100).toFixed(1)}%"></u>`}</div></td><td class="n">${dropText}</td><td class="n">${clipText}</td></tr>`;
}

function uptimeCard(a: Analysis, b: Baseline) {
  return `<div class="card"><h2>Uptime</h2><table>
    <thead><tr><th>Effect</th><th class="n">You</th><th class="n">Sim</th><th style="width:30%"></th><th class="n">Drops</th><th class="n">Clipped</th></tr></thead><tbody>
    ${uptimeRow('Savage Roar', a.uptime.roar, b.up.roar, a.drops.roar)}
    ${uptimeRow('Rip', a.uptime.rip, b.up.rip, a.drops.rip, a.clips.rip.clips)}
    ${uptimeRow('Rake', a.uptime.rake, b.up.rake, a.drops.rake, a.clips.rake.clips)}
    ${uptimeRow('Mangle / Trauma', a.uptime.mangle, b.up.mangle, null)}
    ${uptimeRow('Faerie Fire (debuff)', a.uptime.ff, null, null)}
    </tbody></table>
    <p class="small muted">Drops = how many times the effect fell off during the fight, and for how long on average. Clipped = re-applied while at least 1 s was still left (the rest of the bleed is lost; the sim never does it).</p></div>`;
}

function ccCard(a: Analysis, b: Baseline) {
  const dur = a.fight.duration;
  const simUsed = Object.values(b.cc.use).reduce((s, v) => s + (v ?? 0), 0);
  const youOther = (Object.entries(a.cc.use) as [Skill, number][]).filter(([k]) => k !== 'shred').map(([k, v]) => `${esc(LABEL[k])} ×${v}`).join(', ');
  const simOther = (Object.entries(b.cc.use) as [Skill, number][]).filter(([k]) => k !== 'shred').map(([k, v]) => `${esc(LABEL[k])} ${f1(v)}/min`).join(', ');
  return `<div class="card"><h2>Clearcasting</h2><table><tbody>
    <tr><th>Procs per minute</th><td class="n">${f1(a.cc.perMin)}</td><td class="n muted">sim ${f1(b.cc.procs)}</td></tr>
    <tr><th>Spent on Shred</th><td class="n">${a.cc.use.shred ?? 0} of ${a.cc.used} (${a.cc.used ? pct((a.cc.use.shred ?? 0) / a.cc.used) : '–'})</td><td class="n muted">sim ${simUsed ? pct((b.cc.use.shred ?? 0) / simUsed) : '–'}</td></tr>
    <tr><th>Spent on other</th><td class="n">${youOther || '–'}</td><td class="n muted">${simOther || '–'}</td></tr>
    <tr><th>Overwritten by a new proc</th><td class="n">${a.cc.overwrite}${a.cc.overwrite ? ` (${a.cc.overwriteAvoidable} avoidable)` : ''}</td><td class="n muted">sim ${f1((b.cc.overwrite * dur) / 60)}</td></tr>
    <tr><th>Expired unused</th><td class="n">${a.cc.expired}</td><td class="n muted">sim ${f1((b.cc.expired * dur) / 60)}</td></tr>
    </tbody></table>${overwriteList(a)}
    <p class="small muted">A new proc on an unused one wastes the old proc. It's avoidable if the GCD was free for more than 0.3 s in between, or you pressed Faerie Fire or Savage Roar instead of spending it. Procs that land while the GCD is locked happen in the sim too.</p></div>`;
}

function overwriteList(a: Analysis) {
  if (!a.cc.overwrites.length) return '';
  const rows = a.cc.overwrites.map((o) => `<tr><td class="n">${fmtT(o.t - a.fight.start)}</td><td class="n">${o.gap === null ? '–' : `${f1(o.gap)} s`}</td><td>${o.avoidable ? '<span class="tag bad">lost</span>' : '<span class="tag good">unavoidable</span>'} <span class="small">${esc(o.reason)}</span></td></tr>`).join('');
  return `<table class="sub"><thead><tr><th class="n">At</th><th class="n">After previous</th><th>Verdict</th></tr></thead><tbody>${rows}</tbody></table>`;
}

function energyCard(a: Analysis, b: Baseline, waste: number) {
  const e = a.energy;
  return `<div class="card"><h2>Energy</h2><table><tbody>
    <tr><th>Wasted over cap</th><td class="n">${f0(e.waste)} (${f0(waste)}/min)</td><td class="n muted">sim ${f0(b.waste)}/min</td></tr>
    <tr><th>Time at max energy</th><td class="n">${f1(e.capTime)} s</td><td></td></tr>
    <tr><th>Average energy</th><td class="n">${f0(e.avgEnergy)}</td><td class="muted small">high = hoarding</td></tr>
    <tr><th>Reaction delays (over 0.5 s)</th><td class="n">${f1(a.gcd.idleBig)} s in ${a.gcd.idleList.length} spots</td><td class="muted small">no loss unless energy caps</td></tr>
    <tr><th>Idle GCD during Berserk</th><td class="n">${f1(a.gcd.idleBerserk)} s</td><td class="muted small">real loss</td></tr>
    <tr><th>Tiger's Fury: lost from +60</th><td class="n">${f0(a.cds.tf.energyWasted)}</td><td></td></tr>
    </tbody></table>
    <p class="small muted">The log has no energy values, so energy is rebuilt: 10/s, costs from the settings below, Clearcasting = 0, Berserk = half, +60 from Tiger's Fury, 80% refund on dodge/miss. Energy at the start of the fight: ${e.E0}. Check: ${e.failN} "Not enough energy" messages, ${e.failBad} inconsistent with the model; ${e.neg} uses the model had no energy for.</p></div>`;
}

function cooldownCard(a: Analysis) {
  const c = a.cds;
  return `<div class="card"><h2>Cooldowns</h2><table>
    <thead><tr><th>Cooldown</th><th class="n">Uses</th><th class="n">Possible</th><th class="n">Avg delay</th></tr></thead><tbody>
    <tr><td>Faerie Fire (Feral) · 6 s</td><td class="n">${c.ff.n}</td><td class="n">${c.ff.possible}</td><td class="n">${f1(c.ff.avgLate)} s</td></tr>
    <tr><td>Tiger's Fury · 30 s</td><td class="n">${c.tf.n}</td><td class="n">${c.tf.possible}</td><td class="n">${f1(c.tf.avgLate)} s</td></tr>
    <tr><td>Berserk · 3 min</td><td class="n">${c.berserk.n}</td><td class="n">${c.berserk.possible}</td><td class="n">–</td></tr>
    </tbody></table>
    <p class="small muted">Delaying Tiger's Fury is often intended (pressed below ~40 energy, lined up with Berserk). For Faerie Fire every second of delay means fewer free Shreds.</p></div>`;
}

function potionHtml(a: Analysis) {
  const S = a.fight.start;
  let h = a.potions.length ? '' : '<p class="muted">No haste potion (Potion of Speed / Wild Magic) found in this fight.</p>';
  for (const p of a.potions) {
    const ov = Object.entries(p.overlaps).map(([k, v]) => `${esc(k)} (${f1(v)} s)`).join(', ');
    const near = Object.entries(p.near).map(([k, v]) => `${esc(k)} ${v < 0 ? `ended ${f1(-v)} s before` : `started ${f1(v)} s after`}`).join(', ');
    h += `<p class="potion"><b>${esc(p.name)}</b> ${p.prepot ? '(pre-pot)' : `at ${fmtT(p.t - S)}`}<br><span class="small">${ov ? `Overlapped: ${ov}.` : 'No overlap with another haste effect.'}${near ? ` Just missed: ${near}.` : ''}</span></p>`;
  }
  const uses = a.cdUses.filter((u) => u.t >= S - 5);
  if (uses.length) {
    h += `<table><thead><tr><th>Effect</th><th class="n">Start</th><th class="n">Length</th></tr></thead><tbody>${uses
      .map((u) => `<tr><td>${esc(u.name)}</td><td class="n">${fmtT(Math.max(0, u.t - S))}</td><td class="n">${f1(u.len)} s</td></tr>`)
      .join('')}</tbody></table>`;
  }
  return h + '<p class="small muted">The second potion of a fight (after the pre-pot) should go together with Hyperspeed Accelerators, the Berserking racial and ideally Bloodlust/Heroism, so the haste stacks in one window with Berserk.</p>';
}

// ---------------------------------------------------------------- loading
let loading = false;
async function readFile(f: File) {
  if (loading) return;
  loading = true;
  const mb = (f.size / 1048576).toFixed(0);
  setStatus(`Reading ${f.name} (${mb} MB)…`);
  try {
    const l = await loadFile(f, (p) => setStatus(`Reading ${f.name} (${mb} MB)… ${Math.round(p * 100)}%`));
    useLoader(l, f.name);
  } catch (err) {
    setStatus(`Could not read ${f.name}: ${String(err)}`);
  } finally {
    loading = false;
  }
}

$<HTMLInputElement>('file').addEventListener('change', (e) => {
  const f = (e.target as HTMLInputElement).files?.[0];
  if (f) void readFile(f);
});
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', (e) => {
  e.preventDefault();
  drop.classList.remove('over');
  const f = e.dataTransfer?.files[0];
  if (f) void readFile(f);
});
selPlayer.addEventListener('change', () => pickPlayer(+selPlayer.value));
selFight.addEventListener('change', () => pickFight(true));
selMode.addEventListener('change', render);
selPhase.addEventListener('change', render);

async function loadSample(file: string, label: string) {
  setStatus(`Loading ${label}…`);
  try {
    const r = await fetch(`${import.meta.env.BASE_URL}${file}`);
    if (!r.ok) throw new Error(String(r.status));
    useLoader(LogLoader.fromText(await r.text()), label);
  } catch {
    setStatus('Load a WoWCombatLog.txt file above.');
  }
}
$('sample').addEventListener('click', () => void loadSample('sample-log.txt', 'the dummy sample'));
$('sampleRaid').addEventListener('click', () => void loadSample('sample-t7-raid.txt', 'the T7 raid sample'));
void loadSample('sample-t7-raid.txt', 'the T7 raid sample');
