import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import baseline from '../src/baseline.json';
import { analyze, fightsFor, LogLoader, pickBaseline, skillOf, type Baselines } from '../src/analyzer';
import { comboPoints } from '../src/combo';
import { potential } from '../src/potential';

const B = baseline as unknown as Baselines;
const raid = LogLoader.fromText(readFileSync(new URL('../public/sample-t7-raid.txt', import.meta.url), 'utf8'));
const dummy = LogLoader.fromText(readFileSync(new URL('../public/sample-log.txt', import.meta.url), 'utf8'));

describe('sim baseline', () => {
  it('the potential formula reproduces sim DPS from sim numbers (model is complete)', () => {
    for (const [k, v] of Object.entries(B)) {
      const d = v.dmg!;
      const P = (v.cpm.shred * d.shred + v.cpm.mangle * d.mangle + v.cpm.bite * d.bite) / 60
        + v.up.rake * d.rakePerSec + v.up.rip * d.ripPerSec + d.meleePerSec;
      expect(Math.abs(P / v.dps - 1), k).toBeLessThan(0.005);
    }
  });
  it('interpolates between simulated fight lengths', () => {
    const a = pickBaseline(B, 'raid', 'p2', 135), lo = B.raid_p2_120, hi = B.raid_p2_150;
    expect(a.cpm.shred).toBeCloseTo((lo.cpm.shred + hi.cpm.shred) / 2, 5);
  });
});

describe('combo points', () => {
  it('agree with the "requires combo points" failures in the raid log', () => {
    let n = 0, bad = 0;
    for (const c of raid.cats) for (const f of fightsFor(raid.events, raid.lean, c.guid)) {
      const r = comboPoints(raid.events, c.guid, f.start - 1, f.end, skillOf);
      n += r.failN; bad += r.failBad;
    }
    expect(n).toBeGreaterThan(500);
    expect(bad / n).toBeLessThan(0.02);
  });
  it('dummy: every Rip at 5 points', () => {
    const c = dummy.cats[0], f = fightsFor(dummy.events, dummy.lean, c.guid)[0];
    const r = comboPoints(dummy.events, c.guid, f.start - 1, f.end, skillOf);
    expect(r.finishers.filter((x) => x.skill === 'rip').every((x) => x.cp === 5)).toBe(true);
    expect(r.failBad).toBe(0);
  });
});

describe('potential', () => {
  const pot = (L: LogLoader, name: string, enc: string | null, mode: 'solo' | 'raid', phase: 'p1' | 'p2') => {
    const c = L.cats.find((x) => x.name === name)!;
    const fs = fightsFor(L.events, L.lean, c.guid);
    const f = enc ? fs.find((x) => x.encounter === enc)! : fs[0];
    const others = L.cats.filter((x) => x !== c).map((x) => x.guid);
    return potential(L.events, L.lean, c.guid, others, f, analyze(L.events, c.guid, f), pickBaseline(B, mode, phase, f.duration))!;
  };
  it('dummy: almost everything is explained by named causes', () => {
    const p = pot(dummy, 'Diandclaw', null, 'solo', 'p1');
    expect(p.accuracy).toBeGreaterThan(0.9);
    expect(p.accuracy).toBeLessThan(1.02);
    expect(Math.abs(p.rows.find((r) => r.key === 'model')!.dps)).toBeLessThan(20);
    expect(p.times.personalDowntime).toBe(0);
  });
  it('Patchwerk: three cats, losses add up, the cat with fewest Shreds loses most on Shred', () => {
    const ps = ['Diandclaw', 'Vigdis', 'Catever'].map((n) => pot(raid, n, 'Patchwerk', 'raid', 'p2'));
    for (const p of ps) {
      expect(p.profile).toBe('stand');
      expect(Math.abs(p.rows.find((r) => r.key === 'model')!.dps)).toBeLessThan(30);
      const sum = p.rows.reduce((s, r) => s + r.dps, 0);
      expect(p.achievableDps - sum).toBeCloseTo(p.actualDps, 3);
    }
    const shredLoss = ps.map((p) => p.rows.find((r) => r.key === 'shred')!.dps + p.rows.find((r) => r.key === 'ff')!.dps);
    expect(Math.max(...shredLoss)).toBe(shredLoss[2]);
  });
  it('missing Faerie Fires are not excused as Clearcasting bad luck', () => {
    // Vigdis cast 6.9 FF/min vs the sim's ~8.9: those free Shreds must show up as a loss, so nobody tops 100%
    const ps = ['Diandclaw', 'Vigdis', 'Catever'].map((n) => pot(raid, n, 'Patchwerk', 'raid', 'p2'));
    for (const p of ps) expect(p.accuracy).toBeLessThan(1);
    const vig = ps[1];
    expect(vig.rows.find((r) => r.key === 'ff')!.dps).toBeGreaterThan(150);
    expect(vig.ccAdjust).toBeGreaterThan(0); // fewer FF procs no longer lowers the expected Shreds
  });
  it('a death shows up as its own loss', () => {
    const p = pot(raid, 'Diandclaw', "Anub'Rekhan", 'raid', 'p2');
    expect(p.rows.some((r) => r.key === 'death' && r.dps > 0)).toBe(true);
  });
});
