// Combo point reconstruction. The 3.3.5a combat log has no combo point events, but they follow
// from the hits: Shred, Mangle (Cat) and Rake give 1 point on a hit and 2 on a critical hit
// (Primal Fury 2/2); Rip, Ferocious Bite and Savage Roar spend all points; points live on one
// target and are lost when a generator hits a different one; a finisher that misses keeps them.

import type { LogEvent, Skill } from './analyzer';

export const MAX_CP = 5;
const GENERATORS = new Set<Skill>(['shred', 'mangle', 'rake']);
const FINISHERS = new Set<Skill>(['rip', 'bite', 'roar']);

export interface FinisherUse {
  t: number;
  skill: Skill;
  /** combo points spent (as reconstructed) */
  cp: number;
  target: string;
  /** true when the finisher missed/was dodged and kept its points */
  missed?: boolean;
}

export interface ComboResult {
  finishers: FinisherUse[];
  /** points generated beyond 5 (e.g. a crit at 4 or any hit at 5) */
  wasted: number;
  generated: number;
  /** "That ability requires combo points" failures, and how many happened when we thought there were points */
  failN: number;
  failBad: number;
  /** finishers that succeeded although the model had 0 points (points carried in from before the window) */
  unknown: number;
  /** [time, points] after every change, for the timeline */
  trace: [number, number][];
}

type SkillOf = (e: LogEvent) => Skill | null;

export function comboPoints(ev: LogEvent[], guid: string, start: number, end: number, skillOf: SkillOf): ComboResult {
  let cp = 0;
  let cpTarget = '';
  const res: ComboResult = { finishers: [], wasted: 0, generated: 0, failN: 0, failBad: 0, unknown: 0, trace: [[start, 0]] };
  let lastFinisher: FinisherUse | null = null;
  let spentOnLast = 0;
  const set = (t: number, v: number) => { if (v !== cp) { cp = v; res.trace.push([t, cp]); } };

  for (const e of ev) {
    if (e.t < start) continue;
    if (e.t > end) break;
    if (e.src !== guid) continue;
    const sk = skillOf(e);
    if (!sk) continue;

    if (e.type === 'SPELL_DAMAGE' && GENERATORS.has(sk)) {
      if (e.dst !== cpTarget) { set(e.t, 0); cpTarget = e.dst; }
      const gain = e.args[6] === '1' ? 2 : 1; // critical flag
      res.generated += gain;
      res.wasted += Math.max(0, cp + gain - MAX_CP);
      set(e.t, Math.min(MAX_CP, cp + gain));
    } else if (e.type === 'SPELL_CAST_SUCCESS' && FINISHERS.has(sk)) {
      const target = sk === 'roar' ? cpTarget : e.dst;
      const points = sk === 'roar' || target === cpTarget ? cp : 0;
      if (points === 0) res.unknown++;
      lastFinisher = { t: e.t, skill: sk, cp: points, target };
      spentOnLast = points;
      res.finishers.push(lastFinisher);
      set(e.t, 0);
    } else if (e.type === 'SPELL_MISSED' && FINISHERS.has(sk) && lastFinisher && e.t - lastFinisher.t < 0.2) {
      // a finisher that misses doesn't consume its points
      lastFinisher.missed = true;
      set(e.t, spentOnLast);
    } else if (e.type === 'SPELL_CAST_FAILED' && FINISHERS.has(sk) && /requires combo points/i.test(e.args[0] ?? '')) {
      res.failN++;
      if (cp > 0) res.failBad++;
    }
  }
  return res;
}
