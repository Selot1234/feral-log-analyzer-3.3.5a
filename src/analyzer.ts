// Feral (cat) druid combat log analyzer for the WotLK 3.3.5a combat log format.
// Pure functions, no DOM: used by the UI and by the tests.

import { ENCOUNTERS, encounterOf, REPAIR_WINDOW, type EncounterDef } from './encounters';

export type Skill = 'shred' | 'mangle' | 'rake' | 'rip' | 'bite' | 'roar' | 'ff' | 'tf' | 'berserk';
export type Interval = [number, number];

export interface LogEvent {
  t: number; // seconds since midnight of the first day in the log (+86400 per day rollover)
  clock: string;
  type: string;
  src: string;
  srcName: string;
  srcFlags: number;
  dst: string;
  dstName: string;
  dstFlags: number;
  spellId?: number;
  spellName?: string;
  args: string[]; // fields after the prefix (after school for SPELL_*)
}

export interface Cat { guid: string; name: string; n: number; mine: boolean }

export interface Fight {
  kind: 'boss' | 'trash';
  start: number;
  end: number;
  duration: number;
  /** main target (the boss, or what you hit hardest on trash) */
  target: string | null;
  targetName: string;
  /** window in which the target could be hit: debuff uptimes are measured over it */
  targetStart: number;
  targetEnd: number;
  /** target died (trash) / all bosses died (boss) */
  died: boolean;
  encounter?: string;
  raid?: string;
  wing?: string;
  pull?: number;
  /** time the analysed player died, if they did */
  playerDied?: number;
}

/**
 * Light record used to find boss pulls: damage to encounter creatures and deaths, plus two kinds of
 * defeat for bosses that don't die: DEFEATED (the creature turned from hostile to friendly) and
 * REPAIR (Mimiron's parts starting Self Repair). For those two, `dst` is the creature itself.
 */
export interface LeanEvent { t: number; type: string; dst: string; dstName: string }

/** Damage to an encounter creature (as opposed to a death or defeat marker). */
export const isLeanHit = (e: LeanEvent) => isDamage(e.type);

export interface EncounterPull {
  def: EncounterDef;
  pull: number;
  start: number;
  end: number;
  kill: boolean;
  deaths: Map<string, number>; // creature name -> death (or defeat) time
  firstHit: Map<string, { guid: string; t: number }>; // creature name -> first damage taken
}

export interface Cast {
  t: number;
  skill: Skill | null;
  id?: number;
  name?: string;
  cc?: boolean;
  energyBefore?: number;
  cost?: number;
  /** Rip/Rake only: seconds of the previous bleed that were still left when this cast overwrote it. */
  clipped?: number;
}

export interface Clip { t: number; remaining: number }

/** A Clearcasting proc that replaced one still unused. `gap` = seconds since the previous proc (null if it predates the fight). */
export interface CcOverwrite { t: number; gap: number | null; byFF: boolean; avoidable: boolean; reason: string }

export interface Drop { from: number; len: number; tail?: boolean }

export interface Costs { shred: number; mangle: number; rake: number; rip: number; bite: number; roar: number; ff: number }

export interface Config { costs: Costs; regen: number; maxEnergy: number; gcd: number }

export interface Baseline {
  dps: number;
  dur: number;
  cpm: Record<Skill, number>;
  up: { roar: number; rip: number; rake: number; mangle: number };
  cc: { procs: number; overwrite: number; expired: number; use: Partial<Record<Skill, number>> };
  waste: number;
  gain: number;
  clip?: { rip: number; ripTime: number; rake: number; rakeTime: number };
  /** sim damage: per cast (Rake/Rip incl. ticks), bleed damage per second of uptime, melee per second */
  dmg?: { shred: number; mangle: number; bite: number; rake: number; rip: number; ripPerSec: number; rakePerSec: number; meleePerSec: number };
}
export type Baselines = Record<string, Baseline>;
export type SimMode = 'solo' | 'raid';
export type GearPhase = 'p1' | 'p2' | 'p3' | 'p4';
export const GEAR_PHASES: GearPhase[] = ['p1', 'p2', 'p3', 'p4'];

export interface Finding { sev: 1 | 2; text: string }

export const RANKS: Record<Skill, number[]> = {
  shred: [5221, 6800, 8992, 9829, 9830, 27001, 27002, 48571, 48572],
  mangle: [33876, 33982, 33983, 48565, 48566],
  rake: [1822, 1823, 1824, 9904, 27003, 48573, 48574],
  rip: [1079, 9492, 9493, 9752, 9894, 9896, 27008, 49799, 49800],
  bite: [22568, 22827, 22828, 22829, 31018, 24248, 48576, 48577],
  roar: [52610],
  ff: [16857, 17390, 17391, 17392, 27011, 48475],
  tf: [5217, 6793, 9845, 9846, 50212, 50213],
  berserk: [50334],
};
const LOG_NAMES: Record<Skill, string> = {
  shred: 'Shred', mangle: 'Mangle (Cat)', rake: 'Rake', rip: 'Rip', bite: 'Ferocious Bite',
  roar: 'Savage Roar', ff: 'Faerie Fire (Feral)', tf: "Tiger's Fury", berserk: 'Berserk',
};
export const LABEL: Record<Skill, string> = {
  shred: 'Shred', mangle: 'Mangle', rake: 'Rake', rip: 'Rip', bite: 'Ferocious Bite',
  roar: 'Savage Roar', ff: 'Faerie Fire (Feral)', tf: "Tiger's Fury", berserk: 'Berserk',
};
export const GCD_SKILLS: Skill[] = ['shred', 'mangle', 'rake', 'rip', 'bite', 'roar', 'ff'];
const CC_ELIGIBLE = new Set<Skill>(['shred', 'mangle', 'rake', 'rip', 'bite']);
const REFUND_ON_MISS: Partial<Record<Skill, number>> = { shred: 0.8, mangle: 0.8, bite: 0.8 };
const FINISHERS = new Set<Skill>(['rip', 'bite', 'roar']);

const ID2SKILL = new Map<number, Skill>();
for (const k of Object.keys(RANKS) as Skill[]) for (const id of RANKS[k]) ID2SKILL.set(id, k);
// Berserk (50334) is matched by ID only: the Berserking weapon enchant (59620) uses the same name.
const NAME2SKILL = new Map<string, Skill>();
for (const k of Object.keys(LOG_NAMES) as Skill[]) if (k !== 'berserk') NAME2SKILL.set(LOG_NAMES[k], k);

const AURA_CC = 16870;
const AURA_ROAR = 52610;
const AURA_BERSERK = 50334;
const ENCHANT_BERSERKING = 59620;

export interface HasteDef { name: string; kind: 'potion' | 'cd' | 'lust' }
export const HASTE: Record<number, HasteDef> = {
  53908: { name: 'Potion of Speed', kind: 'potion' },
  53909: { name: 'Potion of Wild Magic', kind: 'potion' },
  28494: { name: 'Insane Strength Potion', kind: 'potion' },
  28507: { name: 'Haste Potion', kind: 'potion' },
  54758: { name: 'Hyperspeed Acceleration', kind: 'cd' },
  26297: { name: 'Berserking (racial)', kind: 'cd' },
  20572: { name: 'Blood Fury (racial)', kind: 'cd' },
  33697: { name: 'Blood Fury (racial)', kind: 'cd' },
  2825: { name: 'Bloodlust', kind: 'lust' },
  32182: { name: 'Heroism', kind: 'lust' },
  50334: { name: 'Berserk', kind: 'cd' },
};

export const DEFAULT_COSTS: Costs = { shred: 42, mangle: 40, rake: 35, rip: 30, bite: 35, roar: 25, ff: 0 };
export const DEFAULT_CONFIG: Config = { costs: DEFAULT_COSTS, regen: 10, maxEnergy: 100, gcd: 1.0 };

// ---------------------------------------------------------------- parsing

export function splitCsv(s: string): string[] {
  const out: string[] = [];
  let cur = '';
  let quoted = false;
  for (const c of s) {
    if (quoted) {
      if (c === '"') quoted = false; else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { out.push(cur); cur = ''; }
    else cur += c;
  }
  out.push(cur);
  return out;
}

const LINE_RE = /^(\d+)\/(\d+) (\d+):(\d+):(\d+)\.(\d+)\s+(.*)$/;
const MONTH_START = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

/**
 * Parses log lines. The log has no year, so time is "seconds since Jan 1" (day of year × 86400 + clock);
 * a jump back in day of year (December → January) adds a year.
 */
export class LineParser {
  private yearOffset = 0;
  private lastDay = -1;

  parse(line: string): LogEvent | null {
    // Windows logs end lines with \r\n; '.' in the regex doesn't match \r
    const m = LINE_RE.exec(line.endsWith('\r') ? line.slice(0, -1) : line);
    if (!m) return null;
    let day = MONTH_START[(+m[1] - 1) % 12] + +m[2] - 1;
    if (this.lastDay - day > 300) this.yearOffset += 365;
    this.lastDay = day;
    day += this.yearOffset;
    const f = splitCsv(m[7]);
    const isSpell = f[0].startsWith('SPELL') || f[0].startsWith('RANGE') || f[0] === 'DAMAGE_SHIELD';
    return {
      t: day * 86400 + +m[3] * 3600 + +m[4] * 60 + +m[5] + +m[6] / 1000,
      clock: `${m[3]}:${m[4]}:${m[5]}`,
      type: f[0],
      src: f[1], srcName: f[2], srcFlags: parseInt(f[3], 16) || 0,
      dst: f[4], dstName: f[5], dstFlags: parseInt(f[6], 16) || 0,
      spellId: isSpell ? +f[7] : undefined,
      spellName: isSpell ? f[8] : undefined,
      args: isSpell ? f.slice(10) : f.slice(7),
    };
  }
}

/** Parses a whole (small) log in memory. Large logs should go through LogLoader. */
export function parseLog(text: string): LogEvent[] {
  const p = new LineParser();
  const ev: LogEvent[] = [];
  for (const line of text.split(/\r?\n/)) {
    const e = p.parse(line);
    if (e) ev.push(e);
  }
  return ev;
}

export function skillOf(e: Pick<LogEvent, 'spellId' | 'spellName'>): Skill | null {
  if (e.spellId === ENCHANT_BERSERKING) return null;
  return (e.spellId !== undefined && ID2SKILL.get(e.spellId)) || (e.spellName !== undefined && NAME2SKILL.get(e.spellName)) || null;
}

const FLAG_PLAYER = 0x400;
const FLAG_MINE = 0x1;
const FLAG_FRIENDLY = 0x10;
const FLAG_HOSTILE = 0x40;
const isDamage = (t: string) => t === 'SWING_DAMAGE' || t === 'SPELL_DAMAGE' || t === 'SPELL_PERIODIC_DAMAGE' || t === 'RANGE_DAMAGE';
const dmgAmount = (e: LogEvent) => +e.args[0] || 0;

const CAT_MARKERS = [',"Shred",', ',"Rake",', ',"Rip",', ',"Savage Roar",'];
const CREATURE_RE = new RegExp(`"(${ENCOUNTERS.flatMap((e) => [...e.units, ...(e.adds ?? [])]).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})"`);
const SHARED_DEBUFF_RE = /SPELL_AURA_(APPLIED|REFRESH|REMOVED),.*"(Mangle \((Cat|Bear)\)|Trauma|Faerie Fire( \(Feral\))?)"/;

/**
 * Two-pass loader for logs of any size (a raid night is ~250 MB / 1.7 M lines).
 * Pass 1 finds the cats and the boss pulls; pass 2 keeps only events that touch a cat, deaths,
 * and shared debuffs (Mangle/Trauma/Faerie Fire) that other players put on targets.
 */
export class LogLoader {
  readonly catMap = new Map<string, Cat>();
  readonly lean: LeanEvent[] = [];
  readonly events: LogEvent[] = [];
  private p1 = new LineParser();
  private p2 = new LineParser();
  private catGuids: string[] = [];
  /** creatures of 'friendly'-defeat encounters seen hostile and not yet defeated */
  private hostile = new Set<string>();

  pass1(line: string): void {
    const cast = line.includes('SPELL_CAST_SUCCESS') && CAT_MARKERS.some((m) => line.includes(m));
    const died = line.includes('UNIT_DIED');
    const boss = CREATURE_RE.test(line);
    if (!cast && !died && !boss) return;
    const e = this.p1.parse(line);
    if (!e) return;
    if (cast && e.type === 'SPELL_CAST_SUCCESS' && e.srcFlags & FLAG_PLAYER) {
      const sk = skillOf(e);
      if (sk === 'shred' || sk === 'rake' || sk === 'rip' || sk === 'roar') {
        const c = this.catMap.get(e.src) ?? { guid: e.src, name: e.srcName, n: 0, mine: (e.srcFlags & FLAG_MINE) === FLAG_MINE };
        c.n++;
        this.catMap.set(e.src, c);
      }
    }
    if (e.type === 'UNIT_DIED' || (isDamage(e.type) && encounterOf(e.dstName))) {
      this.lean.push({ t: e.t, type: e.type, dst: e.dst, dstName: e.dstName });
    }
    if (boss) this.defeats(e);
  }

  /** Defeats of bosses that don't die: see `defeat` in encounters.ts. */
  private defeats(e: LogEvent): void {
    for (const [guid, name, flags] of [[e.src, e.srcName, e.srcFlags], [e.dst, e.dstName, e.dstFlags]] as const) {
      const def = encounterOf(name);
      if (def?.defeat !== 'friendly' || !def.units.includes(name)) continue;
      if (flags & FLAG_HOSTILE) this.hostile.add(guid);
      else if (flags & FLAG_FRIENDLY && this.hostile.delete(guid)) this.lean.push({ t: e.t, type: 'DEFEATED', dst: guid, dstName: name });
    }
    if (e.type === 'SPELL_CAST_START' && e.spellName === 'Self Repair' && encounterOf(e.srcName)?.defeat === 'repair') {
      this.lean.push({ t: e.t, type: 'REPAIR', dst: e.src, dstName: e.srcName });
    }
  }

  endPass1(): void {
    this.catGuids = [...this.catMap.keys()];
  }

  pass2(line: string): void {
    if (!this.catGuids.some((g) => line.includes(g)) && !line.includes('UNIT_DIED') && !SHARED_DEBUFF_RE.test(line)) return;
    const e = this.p2.parse(line);
    if (e) this.events.push(e);
  }

  get cats(): Cat[] {
    return [...this.catMap.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || b.n - a.n);
  }

  /** Convenience for small logs already in memory. */
  static fromText(text: string): LogLoader {
    const l = new LogLoader();
    const lines = text.split(/\r?\n/);
    for (const line of lines) l.pass1(line);
    l.endPass1();
    for (const line of lines) l.pass2(line);
    return l;
  }
}

/** Kept for in-memory event lists (tests, small logs). */
export function findCats(ev: LogEvent[]): Cat[] {
  const cnt = new Map<string, Cat>();
  for (const e of ev) {
    if (e.type !== 'SPELL_CAST_SUCCESS' || !(e.srcFlags & FLAG_PLAYER)) continue;
    const sk = skillOf(e);
    if (sk !== 'shred' && sk !== 'rake' && sk !== 'rip' && sk !== 'roar') continue;
    const c = cnt.get(e.src) ?? { guid: e.src, name: e.srcName, n: 0, mine: (e.srcFlags & FLAG_MINE) === FLAG_MINE };
    c.n++;
    cnt.set(e.src, c);
  }
  return [...cnt.values()].sort((a, b) => Number(b.mine) - Number(a.mine) || b.n - a.n);
}

// ---------------------------------------------------------------- boss pulls

const PULL_GAP = 30; // seconds without damage to encounter creatures that separates two pulls

/** When each unit was defeated within [from, to], by the encounter's defeat mode. */
function defeatTimes(def: EncounterDef, lean: LeanEvent[], from: number, to: number): Map<string, number> {
  const mode = def.defeat ?? 'death';
  const type = mode === 'death' ? 'UNIT_DIED' : mode === 'friendly' ? 'DEFEATED' : 'REPAIR';
  const evs = lean.filter((e) => e.type === type && def.units.includes(e.dstName) && e.t >= from && e.t <= to);
  const out = new Map<string, number>();
  if (mode !== 'repair') {
    for (const e of evs) out.set(e.dstName, e.t);
    return out;
  }
  // Mimiron: the first moment every part is in Self Repair at once
  const last = new Map<string, number>();
  for (const e of evs) {
    last.set(e.dstName, e.t);
    if (def.units.every((u) => last.has(u) && e.t - last.get(u)! <= REPAIR_WINDOW)) return new Map(last);
  }
  return out;
}

export function findEncounters(lean: LeanEvent[]): EncounterPull[] {
  const out: EncounterPull[] = [];
  for (const def of ENCOUNTERS) {
    const names = new Set([...def.units, ...(def.adds ?? [])]);
    const hits = lean.filter((e) => isLeanHit(e) && names.has(e.dstName));
    if (!hits.length) continue;
    const gap = def.gap ?? PULL_GAP;
    const groups: LeanEvent[][] = [];
    for (const h of hits) {
      const g = groups[groups.length - 1];
      if (g && h.t - g[g.length - 1].t <= gap) g.push(h); else groups.push([h]);
    }
    let pull = 0;
    groups.forEach((g) => {
      const start = g[0].t;
      const lastHit = g[g.length - 1].t;
      const deaths = defeatTimes(def, lean, start, lastHit + 10);
      const firstHit = new Map<string, { guid: string; t: number }>();
      for (const h of g) if (!firstHit.has(h.dstName)) firstHit.set(h.dstName, { guid: h.dst, t: h.t });
      const kill = def.units.every((u) => deaths.has(u));
      const end = kill ? Math.max(...deaths.values()) : lastHit;
      if (end - start >= 10) out.push({ def, pull: ++pull, start, end, kill, deaths, firstHit });
    });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** Boss pulls the player took part in, plus trash fights outside them. */
export function fightsFor(ev: LogEvent[], lean: LeanEvent[], guid: string): Fight[] {
  const pulls = findEncounters(lean);
  const mine = ev.filter((e) => e.src === guid);
  const fights: Fight[] = [];
  for (const p of pulls) {
    const inside = mine.filter((e) => e.t >= p.start && e.t <= p.end);
    if (!inside.some((e) => e.type === 'SPELL_CAST_SUCCESS' || isDamage(e.type))) continue;
    // main target: the boss unit you damaged most (by GUID: Mimiron has two units named "Leviathan Mk II")
    // If no boss unit was hit (a wipe before the boss is attackable, e.g. Yogg-Saron phase 1), the add hit most.
    const topHit = (names: string[]) => {
      const dmg = new Map<string, { name: string; dmg: number }>();
      for (const e of inside) {
        if (!isDamage(e.type) || !names.includes(e.dstName)) continue;
        const d = dmg.get(e.dst) ?? { name: e.dstName, dmg: 0 };
        d.dmg += dmgAmount(e);
        dmg.set(e.dst, d);
      }
      return [...dmg.entries()].sort((a, b) => b[1].dmg - a[1].dmg)[0];
    };
    const top = topHit(p.def.units) ?? topHit(p.def.adds ?? []);
    const name = top?.[1].name ?? p.def.units.find((u) => p.firstHit.has(u)) ?? p.def.units[0];
    const hit = p.firstHit.get(name);
    const target = top?.[0] ?? hit?.guid ?? null;
    const died = ev.find((e) => e.type === 'UNIT_DIED' && e.dst === guid && e.t >= p.start && e.t <= p.end);
    fights.push({
      kind: 'boss', start: p.start, end: p.end, duration: p.end - p.start,
      target, targetName: name,
      targetStart: Math.max(p.start, hit?.t ?? p.start), targetEnd: p.deaths.get(name) ?? p.end,
      died: p.kill, encounter: p.def.name, raid: p.def.raid, wing: p.def.wing, pull: p.pull,
      playerDied: died?.t,
    });
  }
  const inPull = (t: number) => pulls.some((p) => t >= p.start - 5 && t <= p.end + 5);
  for (const f of trashFights(ev, guid)) if (!inPull(f.start) && !inPull(f.end)) fights.push(f);
  return fights.sort((a, b) => a.start - b.start);
}

/** Splits non-boss activity into fights: player activity separated by more than `gap` seconds. */
export function trashFights(ev: LogEvent[], guid: string, gap = 15): Fight[] {
  const spans: { start: number; last: number }[] = [];
  for (const e of ev) {
    if (e.src !== guid) continue;
    const active = (isDamage(e.type) && e.type !== 'SPELL_PERIODIC_DAMAGE') || e.type === 'SPELL_CAST_SUCCESS' || e.type === 'SWING_MISSED';
    if (!active) continue;
    const cur = spans[spans.length - 1];
    if (!cur || e.t - cur.last > gap) spans.push({ start: e.t, last: e.t }); else cur.last = e.t;
  }
  const fights: Fight[] = [];
  for (const s of spans) {
    let end = s.last + 1.0;
    const dmgBy = new Map<string, { name: string; dmg: number; first: number }>();
    for (const e of ev) {
      if (e.t < s.start) continue;
      if (e.t > end) break;
      if (e.src === guid && isDamage(e.type)) {
        const d = dmgBy.get(e.dst) ?? { name: e.dstName, dmg: 0, first: e.t };
        d.dmg += dmgAmount(e);
        dmgBy.set(e.dst, d);
      }
    }
    const top = [...dmgBy.entries()].sort((a, b) => b[1].dmg - a[1].dmg)[0];
    let died = false;
    const target = top ? top[0] : null;
    for (const e of ev) {
      if (e.t < s.start) continue;
      if (e.t > end + 1) break;
      if (e.type === 'UNIT_DIED' && e.dst === target) { end = e.t; died = true; break; }
    }
    if (end - s.start < 10 || !top) continue;
    fights.push({
      kind: 'trash', start: s.start, end, duration: end - s.start, target, targetName: top ? top[1].name : '?',
      targetStart: top ? Math.max(s.start, top[1].first) : s.start, targetEnd: end, died,
    });
  }
  return fights;
}

/** The same fight in another player's fight list: same boss pull, or the trash fight overlapping it most. */
export function matchFight(prev: Fight, list: Fight[]): number {
  if (prev.kind === 'boss') return list.findIndex((f) => f.kind === 'boss' && f.encounter === prev.encounter && f.pull === prev.pull);
  let best = -1;
  let bestOverlap = 0;
  list.forEach((f, i) => {
    const o = Math.min(f.end, prev.end) - Math.max(f.start, prev.start);
    if (f.kind === 'trash' && o > bestOverlap) { bestOverlap = o; best = i; }
  });
  return best;
}

/** Kept for callers that only need the simple segmentation. */
export const findFights = (ev: LogEvent[], guid: string, gap = 15) => trashFights(ev, guid, gap);

// ---------------------------------------------------------------- intervals

const AURA_RE = /^SPELL_AURA_(APPLIED|REFRESH|REMOVED)$/;

/** Up-time intervals of an aura, clipped to [start, end]. An aura first seen as REFRESH/REMOVED is assumed up from the start. */
export function auraIntervals(ev: LogEvent[], start: number, end: number, match: (e: LogEvent) => boolean): Interval[] {
  const ivs: Interval[] = [];
  let open: number | null = null;
  let seen = false;
  for (const e of ev) {
    if (e.t > end) break;
    if (!AURA_RE.test(e.type) || !match(e)) continue;
    const removed = e.type === 'SPELL_AURA_REMOVED';
    if (!seen) {
      seen = true;
      if (removed || e.type === 'SPELL_AURA_REFRESH') open = Math.min(e.t, start);
    }
    if (removed) {
      if (open !== null) { ivs.push([open, e.t]); open = null; }
    } else if (open === null) open = e.t;
  }
  if (open !== null) ivs.push([open, end]);
  return ivs
    .map(([a, b]): Interval => [Math.max(a, start), Math.min(b, end)])
    .filter(([a, b]) => b > a);
}
export const ivTotal = (ivs: Interval[]) => ivs.reduce((s, [a, b]) => s + b - a, 0);
export const activeAt = (ivs: Interval[], t: number) => ivs.some(([a, b]) => t >= a - 1e-6 && t < b);
export const overlap = (ivs: Interval[], a: number, b: number) =>
  ivs.reduce((s, [x, y]) => s + Math.max(0, Math.min(b, y) - Math.max(a, x)), 0);

function drops(ivs: Interval[], end: number): Drop[] {
  const out: Drop[] = [];
  for (let i = 1; i < ivs.length; i++) {
    const g = ivs[i][0] - ivs[i - 1][1];
    if (g > 0.3) out.push({ from: ivs[i - 1][1], len: g });
  }
  const last = ivs[ivs.length - 1];
  if (last && end - last[1] > 2) out.push({ from: last[1], len: end - last[1], tail: true });
  return out;
}

// ---------------------------------------------------------------- clipping

const BLEED_FALLBACK: Partial<Record<Skill, number>> = { rake: 9, rip: 16 };
const CLIP_MIN = 1.0; // seconds of bleed left that count as a real clip
const REACTION = 0.3; // seconds a player needs to react to a proc or a free GCD

/**
 * Finds Rip/Rake casts that overwrote a bleed still ticking on the target. In 3.3.5a a refresh
 * restarts the duration, so the remaining time is lost. Rip extensions from Glyph of Shred
 * (a Rip REFRESH with no Rip cast) add 2 s each, up to 3 times.
 */
export function bleedClips(ev: LogEvent[], casts: Cast[], skill: 'rip' | 'rake', guid: string, target: string | null, start: number, end: number) {
  const evs = ev.filter((e) => e.t >= start - 30 && e.t <= end && e.src === guid && e.dst === target && AURA_RE.test(e.type) && skillOf(e) === skill);
  const castTimes = casts.filter((c) => c.skill === skill);
  const extendable = skill === 'rip';
  const castAt = (t: number) => castTimes.find((c) => t - c.t >= -0.05 && t - c.t < 0.4);

  // pass 1: base duration from applications that ran out naturally
  const samples: number[] = [];
  let applyT: number | null = null;
  let ext = 0;
  for (const e of evs) {
    if (e.type === 'SPELL_AURA_REMOVED') {
      if (applyT !== null) samples.push(e.t - applyT - 2 * ext);
      applyT = null;
    } else if (castAt(e.t)) { applyT = e.t; ext = 0; } else if (extendable) ext = Math.min(3, ext + 1);
  }
  samples.sort((a, b) => a - b);
  const median = samples.length ? samples[Math.floor(samples.length / 2)] : undefined;
  const base = median !== undefined && median > 3 ? median : BLEED_FALLBACK[skill]!;

  // pass 2: casts that landed on an active bleed
  const clips: Clip[] = [];
  applyT = null;
  ext = 0;
  let active = false;
  for (const e of evs) {
    if (e.type === 'SPELL_AURA_REMOVED') { active = false; applyT = null; continue; }
    const c = castAt(e.t);
    if (!c) { if (extendable) ext = Math.min(3, ext + 1); active = true; continue; }
    if ((active || e.type === 'SPELL_AURA_REFRESH') && applyT !== null && c.t >= start) {
      const remaining = Math.max(0, Math.min(base + 6, applyT + base + 2 * ext - c.t));
      c.clipped = remaining;
      if (remaining >= CLIP_MIN) clips.push({ t: c.t, remaining });
    }
    applyT = e.t;
    ext = 0;
    active = true;
  }
  return { base, clips, lost: clips.reduce((s, c) => s + c.remaining, 0) };
}

// ---------------------------------------------------------------- analysis

export type Analysis = ReturnType<typeof analyze>;

export function analyze(ev: LogEvent[], guid: string, fight: Fight, cfgIn: Partial<Config> = {}) {
  const cfg: Config = { ...DEFAULT_CONFIG, ...cfgIn };
  // On a boss pull the player's window starts at their first action (not the tank's pull) and
  // ends when they die; DPS still uses the whole encounter.
  const firstAct = fight.kind === 'boss'
    ? ev.find((e) => e.src === guid && e.t >= fight.start && e.t <= fight.end && (e.type === 'SPELL_CAST_SUCCESS' || e.type.startsWith('SWING')))?.t
    : undefined;
  const S = Math.max(fight.start, (firstAct ?? fight.start) - 0.5);
  const E = Math.min(fight.end, fight.playerDied ?? Infinity);
  const dur = E - S;
  const fullDur = fight.end - fight.start;
  // the target can only carry debuffs while it's attackable
  const tS = Math.max(S, fight.targetStart);
  const tE = Math.max(tS + 1, Math.min(E, fight.targetEnd));
  const tgt = fight.target;
  const mine = (e: LogEvent) => e.src === guid;
  const inFight = ev.filter((e) => e.t >= S - 0.001 && e.t <= E);
  const inEncounter = ev.filter((e) => e.t >= fight.start - 0.001 && e.t <= E);

  // damage
  let dmg = 0;
  for (const e of inEncounter) if (mine(e) && isDamage(e.type)) dmg += dmgAmount(e);

  // casts
  const casts: Cast[] = inFight
    .filter((e) => mine(e) && e.type === 'SPELL_CAST_SUCCESS')
    .map((e) => ({ t: e.t, skill: skillOf(e), id: e.spellId, name: e.spellName }));
  const count: Partial<Record<Skill, number>> = {};
  for (const c of casts) if (c.skill) count[c.skill] = (count[c.skill] ?? 0) + 1;
  const cpm = Object.fromEntries((Object.keys(LABEL) as Skill[]).map((k) => [k, ((count[k] ?? 0) / dur) * 60])) as Record<Skill, number>;

  // auras
  const iv = (match: (e: LogEvent) => boolean) => auraIntervals(ev, S, E, match);
  const onMe = (id: number) => (e: LogEvent) => e.dst === guid && e.spellId === id;
  const ccIv = iv(onMe(AURA_CC));
  const berserkIv = iv(onMe(AURA_BERSERK));
  const roarIv = iv((e) => e.dst === guid && (e.spellId === AURA_ROAR || e.spellName === 'Savage Roar'));
  const tfIv = iv((e) => e.dst === guid && RANKS.tf.includes(e.spellId ?? -1));
  const tiv = (match: (e: LogEvent) => boolean) => auraIntervals(ev, tS, tE, match);
  const myDebuff = (sk: Skill) => (e: LogEvent) => e.dst === tgt && mine(e) && skillOf(e) === sk;
  const ripIv = tiv(myDebuff('rip'));
  const rakeIv = tiv(myDebuff('rake'));
  const mangleIv = tiv((e) => e.dst === tgt && (/^Mangle/.test(e.spellName ?? '') || e.spellName === 'Trauma'));
  const ffIv = tiv((e) => e.dst === tgt && /^Faerie Fire/.test(e.spellName ?? ''));

  const clips = {
    rip: bleedClips(ev, casts, 'rip', guid, tgt, tS, tE),
    rake: bleedClips(ev, casts, 'rake', guid, tgt, tS, tE),
  };

  // Time you were actually hitting the main target (direct hits joined across gaps under 5 s).
  // Bleed uptime is measured over it, so swapping to adds (Gothik, Four Horsemen, Sartharion drakes) isn't counted against you.
  const onTarget: Interval[] = [];
  for (const e of inFight) {
    if (!mine(e) || e.dst !== tgt || e.t < tS || e.t > tE) continue;
    if (!(e.type === 'SWING_DAMAGE' || e.type === 'SWING_MISSED' || e.type === 'SPELL_DAMAGE' || e.type === 'SPELL_MISSED')) continue;
    const last = onTarget[onTarget.length - 1];
    if (last && e.t - last[1] < 5) last[1] = Math.min(tE, e.t + 2); else onTarget.push([e.t, Math.min(tE, e.t + 2)]);
  }
  const onTargetTime = Math.max(1, ivTotal(onTarget));
  const upOn = (ivs: Interval[]) => onTarget.reduce((s, [a, b]) => s + overlap(ivs, a, b), 0) / onTargetTime;
  const uptime = {
    roar: ivTotal(roarIv) / dur, rip: upOn(ripIv), rake: upOn(rakeIv), mangle: upOn(mangleIv), ff: upOn(ffIv),
  };
  const dropList = { roar: drops(roarIv, E), rip: drops(ripIv, tE), rake: drops(rakeIv, tE) };

  // Clearcasting: who consumed each proc, and which procs were overwritten by a new one.
  // An overwrite is avoidable when there was a free GCD (> REACTION after it opened) between the old
  // proc and the new one, or when you pressed something that doesn't consume Clearcasting
  // (Faerie Fire, Savage Roar) instead of spending it.
  type CcEvent = { t: number; kind: 'use' | 'overwrite' | 'overwriteFF' | 'expired'; skill?: Skill };
  const cc = {
    procs: 0, overwrite: 0, overwriteByFF: 0, overwriteAvoidable: 0, expired: 0,
    use: {} as Partial<Record<Skill, number>>, events: [] as CcEvent[], overwrites: [] as CcOverwrite[], used: 0, perMin: 0,
  };
  const gcdTimes = casts.filter((c) => c.skill && GCD_SKILLS.includes(c.skill));
  let lastProc: number | null = null;
  for (const e of inFight) {
    if (e.dst !== guid || e.spellId !== AURA_CC) continue;
    if (e.type === 'SPELL_AURA_APPLIED') { cc.procs++; lastProc = e.t; }
    else if (e.type === 'SPELL_AURA_REFRESH') {
      cc.procs++;
      cc.overwrite++;
      const byFF = casts.some((c) => c.skill === 'ff' && Math.abs(c.t - e.t) < 0.15);
      if (byFF) cc.overwriteByFF++;
      cc.events.push({ t: e.t, kind: byFF ? 'overwriteFF' : 'overwrite' });
      const ow: CcOverwrite = { t: e.t, gap: null, byFF, avoidable: byFF, reason: byFF ? 'Faerie Fire pressed with Clearcasting up' : 'unknown' };
      if (lastProc !== null) {
        const p = lastProc;
        ow.gap = e.t - p;
        const before = gcdTimes.filter((c) => c.t <= p + 0.05).pop();
        const gcdFree = Math.max(p, before ? before.t + cfg.gcd : p);
        const pressedOther = gcdTimes.filter((c) => c.t > p + 0.05 && c.t < e.t - 0.15);
        if (!byFF) {
          if (pressedOther.length) {
            ow.avoidable = true;
            ow.reason = `${pressedOther.map((c) => LABEL[c.skill as Skill]).join(', ')} pressed instead of spending it`;
          } else if (e.t - gcdFree > REACTION) {
            ow.avoidable = true;
            ow.reason = `GCD was free for ${(e.t - gcdFree).toFixed(1)} s`;
          } else {
            ow.reason = gcdFree >= e.t ? 'new proc came while the GCD was still locked' : `only ${(e.t - gcdFree).toFixed(1)} s of free GCD, too short to react`;
          }
        }
      }
      if (ow.avoidable) cc.overwriteAvoidable++;
      cc.overwrites.push(ow);
      lastProc = e.t;
    } else if (e.type === 'SPELL_AURA_REMOVED') {
      lastProc = null;
      const c = casts.find((c) => Math.abs(c.t - e.t) < 0.15 && c.skill && CC_ELIGIBLE.has(c.skill));
      if (c && c.skill) {
        cc.use[c.skill] = (cc.use[c.skill] ?? 0) + 1;
        c.cc = true;
        cc.events.push({ t: e.t, kind: 'use', skill: c.skill });
      } else {
        cc.expired++;
        cc.events.push({ t: e.t, kind: 'expired' });
      }
    }
  }
  cc.used = Object.values(cc.use).reduce((a, b) => a + (b ?? 0), 0);
  cc.perMin = (cc.procs / dur) * 60;

  // ---- energy model (energy is not in the 3.3.5a log, so it is reconstructed)
  type EnergyEvent =
    | { t: number; kind: 'cast'; c: Cast }
    | { t: number; kind: 'gain'; amount: number; name: string; wasted?: number }
    | { t: number; kind: 'refund'; skill: Skill }
    | { t: number; kind: 'fail'; skill: Skill | null };
  const energyEvents: EnergyEvent[] = [];
  for (const c of casts) if (c.skill && c.skill in cfg.costs) energyEvents.push({ t: c.t, kind: 'cast', c });
  for (const e of inFight) {
    if (!mine(e)) continue;
    if (e.type === 'SPELL_ENERGIZE' && e.dst === guid && +e.args[1] === 3) energyEvents.push({ t: e.t, kind: 'gain', amount: +e.args[0], name: e.spellName ?? '' });
    if (e.type === 'SPELL_MISSED' && e.dst === tgt) {
      const sk = skillOf(e);
      if (sk && REFUND_ON_MISS[sk] && ['MISS', 'DODGE', 'PARRY'].includes(e.args[0])) energyEvents.push({ t: e.t + 1e-4, kind: 'refund', skill: sk });
    }
    if (e.type === 'SPELL_CAST_FAILED' && /Not enough energy/i.test(e.args[0] ?? '')) energyEvents.push({ t: e.t, kind: 'fail', skill: skillOf(e) });
  }
  energyEvents.sort((a, b) => a.t - b.t);
  const costKey = (s: Skill) => s as keyof Costs;

  const simulate = (E0: number) => {
    let en = E0, t = S, waste = 0, neg = 0, failBad = 0, failN = 0, capTime = 0, area = 0;
    const trace: [number, number][] = [[0, en]];
    const lastCost: Partial<Record<Skill, number>> = {};
    const advance = (to: number) => {
      const dt = to - t;
      if (dt <= 0) return;
      const gain = dt * cfg.regen;
      const toCap = Math.max(0, cfg.maxEnergy - en);
      if (gain > toCap) {
        const tc = toCap / cfg.regen;
        area += ((en + cfg.maxEnergy) / 2) * tc + cfg.maxEnergy * (dt - tc);
        capTime += dt - tc;
        waste += gain - toCap;
        en = cfg.maxEnergy;
        trace.push([t + tc - S, en]);
      } else {
        area += (en + gain / 2) * dt;
        en += gain;
      }
      t = to;
      trace.push([t - S, en]);
    };
    for (const x of energyEvents) {
      advance(x.t);
      if (x.kind === 'cast') {
        const c = x.c;
        const sk = c.skill as Skill;
        let cost = cfg.costs[costKey(sk)] ?? 0;
        if (c.cc && CC_ELIGIBLE.has(sk)) cost = 0;
        if (activeAt(berserkIv, c.t)) cost *= 0.5;
        c.energyBefore = en;
        if (en + 0.5 < cost) neg++;
        en -= cost;
        if (sk === 'bite') { const extra = Math.max(0, Math.min(30, en)); en -= extra; cost += extra; }
        lastCost[sk] = cost;
        c.cost = cost;
        if (en < 0) en = 0;
      } else if (x.kind === 'gain') {
        const room = cfg.maxEnergy - en;
        if (x.amount > room) { waste += x.amount - room; x.wasted = x.amount - room; en = cfg.maxEnergy; } else en += x.amount;
      } else if (x.kind === 'refund') {
        en = Math.min(cfg.maxEnergy, en + (lastCost[x.skill] ?? cfg.costs[costKey(x.skill)]) * (REFUND_ON_MISS[x.skill] ?? 0));
      } else {
        failN++;
        const need = x.skill ? (cfg.costs[costKey(x.skill)] ?? 0) * (activeAt(berserkIv, x.t) ? 0.5 : 1) : 0;
        if (x.skill && en >= need + 3) failBad++;
      }
      trace.push([t - S, en]);
    }
    advance(E);
    return { E0, waste, neg, failBad, failN, capTime, avgEnergy: area / dur, trace };
  };
  // Starting energy is unknown: pick the value most consistent with the log.
  let bestE0 = 100, bestScore = Infinity;
  for (let E0 = 100; E0 >= 0; E0 -= 10) {
    const r = simulate(E0);
    const score = r.neg * 3 + r.failBad;
    if (score < bestScore) { bestScore = score; bestE0 = E0; }
  }
  const energy = simulate(bestE0);
  const tfWasted = energyEvents.reduce((s, x) => s + (x.kind === 'gain' && /King of the Jungle/.test(x.name) ? x.wasted ?? 0 : 0), 0);

  // ---- GCD usage & reaction delays
  // delay = press time − earliest moment the ability was possible (GCD free, energy, own CD, Rake expired).
  // Finishers are skipped: combo points are not in the log.
  const gcdCasts = casts.filter((c) => c.skill && GCD_SKILLS.includes(c.skill));
  let idle = 0, idleBig = 0, idleBerserk = 0;
  const idleList: { t: number; delay: number; skill: Skill }[] = [];
  let lastFF = -1e9;
  gcdCasts.forEach((c, i) => {
    const sk = c.skill as Skill;
    const prevFF = lastFF;
    if (sk === 'ff') lastFF = c.t;
    if (i === 0 || FINISHERS.has(sk)) return;
    const need = c.cost ?? cfg.costs[costKey(sk)] ?? 0;
    const surplus = Math.max(0, (c.energyBefore ?? 100) - need);
    let readyAt = Math.max(gcdCasts[i - 1].t + cfg.gcd, c.t - surplus / cfg.regen);
    if (sk === 'ff') readyAt = Math.max(readyAt, prevFF + 6);
    if (sk === 'rake') for (const [, b] of rakeIv) if (b <= c.t + 0.2 && b > c.t - 15) readyAt = Math.max(readyAt, Math.min(b, c.t));
    const delay = Math.max(0, c.t - readyAt);
    idle += delay;
    if (delay > 0.5) { idleBig += delay; idleList.push({ t: c.t, delay, skill: sk }); }
    // Delays only cost DPS when the GCD, not energy, is the limit: inside Berserk (half-cost abilities).
    // Outside it, energy that isn't spent now is spent later unless it caps (counted in energy waste).
    if (delay > 0) idleBerserk += overlap(berserkIv, c.t - delay, c.t);
  });

  // ---- cooldowns
  const cdEff = (skill: Skill, cd: number) => {
    const ts = casts.filter((c) => c.skill === skill).map((c) => c.t);
    let late = 0;
    for (let i = 1; i < ts.length; i++) late += Math.max(0, ts[i] - ts[i - 1] - cd);
    return { n: ts.length, possible: Math.floor(dur / cd) + 1, avgLate: ts.length > 1 ? late / (ts.length - 1) : 0 };
  };
  const cds = { ff: cdEff('ff', 6), tf: { ...cdEff('tf', 30), energyWasted: tfWasted }, berserk: cdEff('berserk', 180) };

  // ---- haste cooldown alignment
  const hasteIv = new Map<number, Interval[]>();
  for (const id of Object.keys(HASTE).map(Number)) {
    const ivs = auraIntervals(ev, S - 30, E, onMe(id));
    if (ivs.length) hasteIv.set(id, ivs);
  }
  const potions: { id: number; name: string; t: number; len: number; prepot: boolean; overlaps: Record<string, number>; near: Record<string, number> }[] = [];
  const cdUses: { id: number; name: string; t: number; len: number }[] = [];
  for (const [id, ivs] of hasteIv) {
    const def = HASTE[id];
    for (const [a, b] of ivs) {
      if (def.kind !== 'potion') { cdUses.push({ id, name: def.name, t: a, len: b - a }); continue; }
      const overlaps: Record<string, number> = {};
      const near: Record<string, number> = {};
      for (const [j, other] of hasteIv) {
        if (j === id) continue;
        const o = overlap(other, a, b);
        if (o > 0.5) { overlaps[HASTE[j].name] = o; continue; }
        // negative = ended before the potion, positive = started after it
        for (const [x, y] of other) {
          if (y <= a && a - y < 15) near[HASTE[j].name] = -(a - y);
          else if (x >= b && x - b < 15) near[HASTE[j].name] = x - b;
        }
      }
      potions.push({ id, name: def.name, t: a, len: b - a, prepot: a < S + 1, overlaps, near });
    }
  }
  cdUses.sort((a, b) => a.t - b.t);

  return {
    fight: {
      start: S, end: E, duration: dur, fullDuration: fullDur, pullStart: fight.start, onTargetTime, target: fight.targetName, died: fight.died,
      kind: fight.kind, encounter: fight.encounter, pull: fight.pull, playerDied: fight.playerDied, targetStart: tS, targetEnd: tE,
    },
    dmg, dps: dmg / fullDur, count, cpm, casts,
    gcd: { n: gcdCasts.length, perMin: (gcdCasts.length / dur) * 60, util: (gcdCasts.length * cfg.gcd) / dur, idle, idleBig, idleBerserk, idleList },
    uptime, drops: dropList, clips,
    intervals: { roar: roarIv, rip: ripIv, rake: rakeIv, mangle: mangleIv, cc: ccIv, berserk: berserkIv, tf: tfIv, haste: [...hasteIv.values()].flat() },
    cc, energy, cds, potions, cdUses,
  };
}

// ---------------------------------------------------------------- sim comparison

/** Linear blend of two baselines (numbers are blended recursively; everything else comes from `a`). */
function lerpObj<T>(a: T, b: T, w: number): T {
  if (typeof a === 'number' && typeof b === 'number') return (a + (b - a) * w) as T;
  if (a && b && typeof a === 'object') {
    const out: Record<string, unknown> = {};
    const ra = a as Record<string, unknown>;
    const rb = b as Record<string, unknown>;
    for (const k of new Set([...Object.keys(ra), ...Object.keys(rb)])) {
      out[k] = k in ra && k in rb ? lerpObj(ra[k], rb[k], w) : (ra[k] ?? (typeof rb[k] === 'number' ? (rb[k] as number) * w : rb[k]));
    }
    return out as T;
  }
  return a;
}

/** Sim baseline for a fight length, interpolated between the simulated durations around it. */
export function pickBaseline(b: Baselines, mode: SimMode, phase: GearPhase, dur: number): Baseline {
  const prefix = `${mode}_${phase}_`;
  const durs = Object.keys(b).filter((k) => k.startsWith(prefix)).map((k) => +k.slice(prefix.length)).sort((x, y) => x - y);
  if (!durs.length) throw new Error(`no sim baseline for ${mode} ${phase}`);
  if (dur <= durs[0]) return b[prefix + durs[0]];
  if (dur >= durs[durs.length - 1]) return b[prefix + durs[durs.length - 1]];
  const hi = durs.findIndex((d) => d >= dur);
  const d0 = durs[hi - 1], d1 = durs[hi];
  const blended = lerpObj(b[prefix + d0], b[prefix + d1], (dur - d0) / (d1 - d0));
  return { ...blended, dur: Math.round(dur) };
}

export const simGcdPerMin = (b: Baseline) => GCD_SKILLS.reduce((s, k) => s + b.cpm[k], 0);

export function fmtT(s: number): string {
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${m}:${r < 10 ? '0' : ''}${r.toFixed(1)}`;
}

const pct = (x: number) => `${Math.round(x * 100)}%`;
const real = (ds: Drop[]) => ds.filter((d) => !d.tail);

/** Plain-language list of what to fix, most important first. */
export function findings(a: Analysis, b: Baseline | undefined): Finding[] {
  const out: Finding[] = [];
  if (b) {
    for (const k of ['roar', 'rip', 'rake'] as const) {
      const diff = a.uptime[k] - b.up[k];
      if (diff >= -0.05) continue;
      const d = real(a.drops[k]);
      const avg = d.reduce((s, x) => s + x.len, 0) / Math.max(1, d.length);
      out.push({ sev: diff < -0.12 ? 2 : 1, text: `${LABEL[k]} uptime ${pct(a.uptime[k])} (sim ${pct(b.up[k])}).` + (d.length ? ` It dropped ${d.length}×, ${avg.toFixed(1)} s on average.` : '') });
    }
    for (const k of ['rip', 'rake'] as const) {
      const c = a.clips[k];
      if (!c.clips.length) continue;
      const simPerMin = b.clip?.[k] ?? 0;
      const perMin = (c.clips.length / a.fight.duration) * 60;
      out.push({
        sev: perMin - simPerMin > 0.5 || c.lost > 15 ? 2 : 1,
        text: `${LABEL[k]} re-applied ${c.clips.length}× while still on the target, throwing away ${c.lost.toFixed(1)} s of bleed (${c.clips.map((x) => `${fmtT(x.t - a.fight.start)}: ${x.remaining.toFixed(1)} s left`).join(', ')}). ` + (simPerMin ? `The sim clips ${simPerMin.toFixed(1)}/min.` : `The sim never clips ${LABEL[k]}.`),
      });
    }
    const shred = a.cpm.shred - b.cpm.shred;
    if (shred < -2) out.push({ sev: shred < -4 ? 2 : 1, text: `Shred ${a.cpm.shred.toFixed(1)}/min vs sim ${b.cpm.shred.toFixed(1)}/min (${shred.toFixed(1)}).` });
    const ff = a.cpm.ff - b.cpm.ff;
    if (ff < -1) out.push({ sev: ff < -2 ? 2 : 1, text: `Faerie Fire ${a.cpm.ff.toFixed(1)}/min vs sim ${b.cpm.ff.toFixed(1)}/min. With the glyph every FF is a free Shred; average delay after it came off cooldown: ${a.cds.ff.avgLate.toFixed(1)} s.` });
    const w = (a.energy.waste / a.fight.duration) * 60;
    if (w > b.waste + 10) out.push({ sev: w > b.waste + 30 ? 2 : 1, text: `Energy over cap: ${w.toFixed(0)}/min vs sim ${b.waste.toFixed(0)}/min.` });
  }
  const avoid = a.cc.overwrites.filter((o) => o.avoidable);
  if (avoid.length) out.push({ sev: 2, text: `${avoid.length} Clearcasting proc${avoid.length > 1 ? 's' : ''} lost to a new proc when you could have spent ${avoid.length > 1 ? 'them' : 'it'}: ${avoid.map((o) => `${fmtT(o.t - a.fight.start)} (${o.reason})`).join('; ')}.` });
  const other = Object.entries(a.cc.use).filter(([k]) => k !== 'shred') as [Skill, number][];
  if (other.length) out.push({ sev: 1, text: `Clearcasting spent on ${other.map(([k, v]) => `${LABEL[k]} ×${v}`).join(', ')}; Shred is the best use.` });
  if (a.cc.expired > 0) out.push({ sev: 2, text: `Clearcasting expired unused ${a.cc.expired}×.` });
  if (a.gcd.idleBerserk > 1) out.push({ sev: a.gcd.idleBerserk > 3 ? 2 : 1, text: `Idle GCD time during Berserk: ${a.gcd.idleBerserk.toFixed(1)} s. Abilities cost half then, so the GCD is the limit and each idle second is roughly one lost ability.` });
  if (a.cds.tf.energyWasted > 10) out.push({ sev: 1, text: `Tiger's Fury: ${Math.round(a.cds.tf.energyWasted)} energy from King of the Jungle went over cap (TF pressed at high energy).` });
  for (const p of a.potions) {
    if (p.prepot) continue;
    const ov = Object.keys(p.overlaps);
    const near = Object.entries(p.near);
    const at = fmtT(p.t - a.fight.start);
    if (near.length) {
      out.push({ sev: 1, text: `${p.name} at ${at} just missed ${near.map(([k, v]) => `${k} (${v < 0 ? `ended ${(-v).toFixed(1)} s before` : `started ${v.toFixed(1)} s after`})`).join(', ')}.` + (ov.length ? ` It overlapped ${ov.join(', ')}.` : '') });
    } else if (!ov.length) {
      out.push({ sev: 1, text: `${p.name} at ${at} did not overlap any other haste effect (Hyperspeed, racial, Bloodlust, Berserk).` });
    }
  }
  return out.sort((x, y) => y.sev - x.sev);
}
