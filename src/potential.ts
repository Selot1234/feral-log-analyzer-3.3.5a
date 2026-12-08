// "How much DPS was there to get in this fight?"
//
// Your own average damage per ability in this fight is the baseline (it already contains your gear,
// buffs, crits and the boss's armor). The sim says how often an ideal cat uses each ability and how
// long it keeps its bleeds and Savage Roar up. Achievable damage = sim usage × your damage, over the
// time the boss could be hit. The gap is split into causes you can act on.

import { ENCOUNTERS, type FightProfile } from './encounters';
import { comboPoints, MAX_CP, type ComboResult } from './combo';
import {
  activeAt, isLeanHit, ivTotal, LABEL, skillOf, type Analysis, type Baseline, type Fight, type Interval, type LeanEvent, type LogEvent, type Skill,
} from './analyzer';

export type LossKind = 'ability' | 'uptime' | 'finisher' | 'downtime' | 'death' | 'model';

export interface LossRow {
  key: string;
  label: string;
  kind: LossKind;
  /** DPS lost (negative = you did better than the sim here) */
  dps: number;
  detail: string;
}

export interface Potential {
  actualDps: number;
  achievableDps: number;
  accuracy: number;
  /** DPS you would do while hitting, playing like the sim */
  potentialWhileHitting: number;
  rows: LossRow[];
  times: { fight: number; attackable: number; hitting: number; personalDowntime: number; afterDeath: number; forcedDowntime: number };
  baseline: {
    avg: Partial<Record<Skill, number>>;
    ripPerSec5: number;
    rakePerSec: number;
    whiteUp: number;
    whiteDown: number;
    otherPerSec: number;
    estimated: Skill[];
  };
  combo: ComboResult;
  ccAdjust: number;
  profile: FightProfile | 'trash';
}

const DIRECT: Skill[] = ['shred', 'mangle', 'rake', 'bite'];
const CC_AURA = 16870;
const JOIN_GAP = 5;
const SR_BONUS = 1.33; // Savage Roar +30% physical damage, +3% with the glyph

// ---------------------------------------------------------------- interval helpers

function join(times: number[], gap: number, pad: number, lo: number, hi: number): Interval[] {
  const out: Interval[] = [];
  for (const t of times) {
    const last = out[out.length - 1];
    if (last && t - last[1] < gap) last[1] = Math.min(hi, t + pad);
    else out.push([Math.max(lo, t), Math.min(hi, t + pad)]);
  }
  return out.filter(([a, b]) => b > a);
}

export function intersect(a: Interval[], b: Interval[]): Interval[] {
  const out: Interval[] = [];
  for (const [x, y] of a) for (const [p, q] of b) {
    const s = Math.max(x, p), e = Math.min(y, q);
    if (e > s) out.push([s, e]);
  }
  return out.sort((m, n) => m[0] - n[0]);
}

function union(a: Interval[], b: Interval[]): Interval[] {
  const all = [...a, ...b].sort((m, n) => m[0] - n[0]);
  const out: Interval[] = [];
  for (const [s, e] of all) {
    const last = out[out.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e); else out.push([s, e]);
  }
  return out;
}

const HIT_TYPES = new Set(['SWING_DAMAGE', 'SWING_MISSED', 'SPELL_DAMAGE', 'SPELL_MISSED']);
const FLAG_PLAYER = 0x400;

/** Periods where any of `srcs` was hitting a non-player target (joined across gaps under 5 s). */
function hitting(ev: LogEvent[], srcs: Set<string>, lo: number, hi: number): Interval[] {
  const ts: number[] = [];
  for (const e of ev) {
    if (e.t < lo) continue;
    if (e.t > hi) break;
    if (srcs.has(e.src) && HIT_TYPES.has(e.type) && !(e.dstFlags & FLAG_PLAYER)) ts.push(e.t);
  }
  return join(ts, JOIN_GAP, 1.5, lo, hi);
}

// ---------------------------------------------------------------- main

export function potential(
  ev: LogEvent[], lean: LeanEvent[], guid: string, otherCats: string[], fight: Fight, a: Analysis, b: Baseline,
): Potential | null {
  const P0 = fight.start;
  const P1 = fight.end;
  const fullDur = P1 - P0;
  const alive: Interval[] = [[P0, Math.min(P1, fight.playerDied ?? P1)]];
  const mine = (e: LogEvent) => e.src === guid;

  // ---- when could the boss be hit?
  let raidHitting: Interval[] = [[P0, P1]];
  let profile: Potential['profile'] = 'trash';
  if (fight.kind === 'boss') {
    const def = ENCOUNTERS.find((d) => d.name === fight.encounter);
    const names = new Set([...(def?.units ?? []), ...(def?.adds ?? [])]);
    const ts = lean.filter((e) => e.t >= P0 && e.t <= P1 && isLeanHit(e) && names.has(e.dstName)).map((e) => e.t);
    raidHitting = ts.length ? join(ts, 6, 3, P0, P1) : [[P0, P1]];
    profile = def?.profile ?? 'stand';
  }
  const me = hitting(ev, new Set([guid]), P0, P1);
  // With other cats in the fight, a moment counts as "the boss could be hit by melee" only if
  // at least one cat (you or another) was hitting. When every cat stops, it's the encounter's fault.
  const others = otherCats.length ? hitting(ev, new Set(otherCats), P0, P1) : null;
  const attackable = others ? intersect(raidHitting, union(me, others)) : raidHitting;
  const attackableAlive = intersect(attackable, alive);
  const hit = intersect(me, attackableAlive);
  const T = {
    fight: fullDur,
    attackable: ivTotal(attackable),
    hitting: Math.max(1, ivTotal(hit)),
    personalDowntime: Math.max(0, ivTotal(attackableAlive) - ivTotal(hit)),
    afterDeath: ivTotal(attackable) - ivTotal(attackableAlive),
    forcedDowntime: Math.max(0, fullDur - ivTotal(attackable)),
  };

  // ---- your damage in this fight
  const combo = comboPoints(ev, guid, P0 - 1, P1, skillOf);
  const dmgBy: Partial<Record<Skill, number>> = {};
  const castsBy: Partial<Record<Skill, number>> = {};
  let white = 0, whiteUp = 0, other = 0, ripTicks = 0, ripTicks5 = 0, rakeTicks = 0, biteRaw = 0, bite5 = 0;
  const srIv = a.intervals.roar;
  const ripCasts = combo.finishers.filter((f) => f.skill === 'rip' && !f.missed);
  const ripCpAt = (t: number, target: string) => {
    let cp = MAX_CP;
    for (const r of ripCasts) { if (r.t > t) break; if (r.target === target) cp = r.cp || MAX_CP; }
    return cp;
  };
  for (const e of ev) {
    if (e.t < P0) continue;
    if (e.t > P1) break;
    if (!mine(e)) continue;
    if (e.type === 'SPELL_CAST_SUCCESS') {
      const sk = skillOf(e);
      if (sk) castsBy[sk] = (castsBy[sk] ?? 0) + 1;
      continue;
    }
    const amount = +e.args[0] || 0;
    if (e.type === 'SWING_DAMAGE') {
      white += amount;
      if (activeAt(srIv, e.t)) whiteUp += amount;
    } else if (e.type === 'SPELL_DAMAGE' || e.type === 'SPELL_PERIODIC_DAMAGE') {
      const sk = skillOf(e);
      if (e.type === 'SPELL_PERIODIC_DAMAGE' && sk === 'rip') {
        if (e.dst === fight.target) {
          const cp = ripCpAt(e.t, e.dst);
          ripTicks += amount;
          ripTicks5 += (amount * MAX_CP) / cp;
        } else other += amount;
      } else if (e.type === 'SPELL_PERIODIC_DAMAGE' && sk === 'rake') {
        if (e.dst === fight.target) rakeTicks += amount; else other += amount;
      } else if (e.type === 'SPELL_DAMAGE' && sk && DIRECT.includes(sk)) {
        // Ferocious Bite normalised to 5 combo points
        let v = amount;
        if (sk === 'bite') {
          const f = combo.finishers.find((x) => x.skill === 'bite' && Math.abs(x.t - e.t) < 0.3);
          if (f && f.cp > 0) v = (amount * MAX_CP) / f.cp;
          biteRaw += amount;
          bite5 += v;
        }
        dmgBy[sk] = (dmgBy[sk] ?? 0) + v;
      } else other += amount;
    } else if (e.type === 'RANGE_DAMAGE' || e.type === 'DAMAGE_SHIELD') other += amount;
  }
  const actualDmg = a.dmg;

  // averages, falling back to the sim's damage ratio against Shred for abilities you never used
  const avg: Partial<Record<Skill, number>> = {};
  const estimated: Skill[] = [];
  for (const k of DIRECT) if (castsBy[k]) avg[k] = (dmgBy[k] ?? 0) / castsBy[k]!;
  const shredRef = avg.shred ?? 0;
  const simShred = b.dmg?.shred || 1;
  for (const k of DIRECT) {
    if (avg[k] === undefined && shredRef && b.dmg?.[k as keyof NonNullable<Baseline['dmg']>]) {
      avg[k] = (shredRef * (b.dmg[k as 'shred'] as number)) / simShred;
      estimated.push(k);
    }
  }
  if (!shredRef) return null; // no Shred at all: no baseline to scale from

  const ripUpSec = ivTotal(a.intervals.rip);
  const rakeUpSec = ivTotal(a.intervals.rake);
  let ripPerSec5 = ripUpSec > 5 ? ripTicks5 / ripUpSec : 0;
  let rakePerSec = rakeUpSec > 5 ? rakeTicks / rakeUpSec : 0;
  if (!ripPerSec5 && b.dmg) { ripPerSec5 = (b.dmg.ripPerSec * shredRef) / simShred; estimated.push('rip'); }
  if (!rakePerSec && b.dmg) { rakePerSec = (b.dmg.rakePerSec * shredRef) / simShred; estimated.push('rake'); }

  const hitTime = T.hitting;
  const srUpHit = ivTotal(intersect(srIv, hit));
  const srDownHit = Math.max(0, hitTime - srUpHit);
  const whiteUpPerSec = srUpHit > 5 ? whiteUp / srUpHit : (white / hitTime) * SR_BONUS;
  const whiteDownPerSec = srDownHit > 10 ? (white - whiteUp) / srDownHit : whiteUpPerSec / SR_BONUS;
  const otherPerSec = other / hitTime;

  // ---- sim usage, with Shreds adjusted for your Clearcasting luck.
  // Only procs from auto-attacks are luck. With the glyph every Faerie Fire is a guaranteed proc,
  // so Faerie Fire procs are part of how you play and must not lower the expected Shreds.
  const ffTimes = ev.filter((e) => mine(e) && e.type === 'SPELL_CAST_SUCCESS' && e.t >= P0 && e.t <= P1 && skillOf(e) === 'ff').map((e) => e.t);
  let randomProcs = 0;
  for (const e of ev) {
    if (e.t < P0) continue;
    if (e.t > P1) break;
    if (e.dst === guid && e.spellId === CC_AURA && (e.type === 'SPELL_AURA_APPLIED' || e.type === 'SPELL_AURA_REFRESH')
      && !ffTimes.some((t) => Math.abs(t - e.t) < 0.15)) randomProcs++;
  }
  const yourRandom = (randomProcs / hitTime) * 60;
  const simRandom = Math.max(0, b.cc.procs - b.cpm.ff);
  const ccUsed = Object.values(b.cc.use).reduce((s, v) => s + (v ?? 0), 0);
  const shredShare = ccUsed ? (b.cc.use.shred ?? 0) / ccUsed : 1;
  const ccAdjust = (yourRandom - simRandom) * shredShare;
  const simCpm: Partial<Record<Skill, number>> = { ...b.cpm, shred: Math.max(0, b.cpm.shred + ccAdjust) };

  const P = DIRECT.reduce((s, k) => s + ((simCpm[k] ?? 0) / 60) * (avg[k] ?? 0), 0)
    + b.up.rip * ripPerSec5 + b.up.rake * rakePerSec
    + b.up.roar * whiteUpPerSec + (1 - b.up.roar) * whiteDownPerSec
    + otherPerSec;
  const achievableDmg = P * T.attackable;

  // ---- where the difference went (damage → DPS over the whole fight)
  const rows: LossRow[] = [];
  const toDps = (dmg: number) => dmg / fullDur;
  // Every Faerie Fire is a free Shred: the part of the missing Shreds explained by missing Faerie Fires
  // gets its own row, so the cause is visible.
  const yourFF = ((castsBy.ff ?? 0) / hitTime) * 60;
  const ffShort = Math.max(0, b.cpm.ff - yourFF) * shredShare;
  const shredShort = Math.max(0, (simCpm.shred ?? 0) - ((castsBy.shred ?? 0) / hitTime) * 60);
  const ffPart = Math.min(ffShort, shredShort);
  if (b.cpm.ff > 0) {
    rows.push({
      key: 'ff', label: 'Faerie Fire uses (free Shreds)', kind: 'ability', dps: toDps((ffPart / 60) * hitTime * (avg.shred ?? 0)),
      detail: `${yourFF.toFixed(1)}/min vs sim ${b.cpm.ff.toFixed(1)}/min · each one is a guaranteed Clearcasting, i.e. a free Shred`,
    });
  }
  for (const k of DIRECT) {
    const you = ((castsBy[k] ?? 0) / hitTime) * 60;
    const sim = simCpm[k] ?? 0;
    const lost = ((sim - you - (k === 'shred' ? ffPart : 0)) / 60) * hitTime * (avg[k] ?? 0);
    if (Math.abs(toDps(lost)) < 1 && !castsBy[k]) continue;
    rows.push({
      key: k, label: k === 'shred' ? 'Shred uses (other)' : `${LABEL[k]} uses`, kind: 'ability', dps: toDps(lost),
      detail: `${you.toFixed(1)}/min vs sim ${sim.toFixed(1)}/min${k === 'mangle' && sim < 0.2 ? ' (this sim assumes a bear keeps Mangle up)' : ''}${k === 'shred' && Math.abs(ccAdjust) > 0.1 ? ` (sim adjusted ${ccAdjust > 0 ? '+' : ''}${ccAdjust.toFixed(1)} for your luck with auto-attack Clearcasting procs)` : ''}${k === 'shred' && ffPart > 0.05 ? `; ${ffPart.toFixed(1)}/min of the gap is the Faerie Fire row` : ''} · ${Math.round(avg[k] ?? 0).toLocaleString('en-US')} per use${estimated.includes(k) ? ' (estimated)' : ''}`,
    });
  }
  const upRow = (key: 'rip' | 'rake', perSec: number) => {
    const you = a.uptime[key];
    rows.push({
      key: `${key}Up`, label: `${LABEL[key]} uptime`, kind: 'uptime',
      dps: toDps((b.up[key] - you) * hitTime * perSec),
      detail: `${Math.round(you * 100)}% vs sim ${Math.round(b.up[key] * 100)}% · ${Math.round(perSec).toLocaleString('en-US')} damage per second of ${LABEL[key]}`,
    });
  };
  upRow('rip', ripPerSec5);
  rows.push({
    key: 'ripCp', label: 'Rip below 5 combo points', kind: 'finisher', dps: toDps(ripTicks5 - ripTicks),
    detail: `${ripCasts.filter((r) => r.cp > 0 && r.cp < MAX_CP).length} of ${ripCasts.length} Rips below 5 points`,
  });
  const bites = combo.finishers.filter((f) => f.skill === 'bite' && !f.missed);
  rows.push({
    key: 'biteCp', label: 'Ferocious Bite below 5 combo points', kind: 'finisher', dps: toDps(bite5 - biteRaw),
    detail: `${bites.filter((f) => f.cp > 0 && f.cp < MAX_CP).length} of ${bites.length} Bites below 5 points`,
  });
  upRow('rake', rakePerSec);
  const yourSr = srUpHit / hitTime;
  rows.push({
    key: 'roarUp', label: 'Savage Roar uptime', kind: 'uptime',
    dps: toDps((b.up.roar - yourSr) * hitTime * (whiteUpPerSec - whiteDownPerSec)),
    detail: `${Math.round(yourSr * 100)}% while hitting vs sim ${Math.round(b.up.roar * 100)}% · auto-attacks ${Math.round(whiteUpPerSec)}/s with it, ${Math.round(whiteDownPerSec)}/s without`,
  });
  rows.push({
    key: 'downtime', label: 'Not hitting the boss', kind: 'downtime', dps: toDps(P * T.personalDowntime),
    detail: `${T.personalDowntime.toFixed(0)} s when the boss could be hit${others ? ' and other cats were hitting' : ''} but you weren't`,
  });
  if (T.afterDeath > 0.5) {
    rows.push({ key: 'death', label: 'Dead', kind: 'death', dps: toDps(P * T.afterDeath), detail: `${T.afterDeath.toFixed(0)} s of the fight after you died` });
  }
  const explained = rows.reduce((s, r) => s + r.dps, 0);
  const residual = toDps(achievableDmg - actualDmg) - explained;
  rows.push({
    key: 'model', label: 'Other / model difference', kind: 'model', dps: residual,
    detail: 'damage on other targets, Bite energy, procs and rounding the model does not attribute',
  });

  return {
    actualDps: toDps(actualDmg),
    achievableDps: toDps(achievableDmg),
    accuracy: actualDmg / Math.max(1, achievableDmg),
    potentialWhileHitting: P,
    rows,
    times: T,
    baseline: { avg, ripPerSec5, rakePerSec, whiteUp: whiteUpPerSec, whiteDown: whiteDownPerSec, otherPerSec, estimated },
    combo,
    ccAdjust,
    profile,
  };
}
