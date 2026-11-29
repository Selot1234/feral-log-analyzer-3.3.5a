import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import baseline from '../src/baseline.json';
import {
  analyze, findCats, findFights, findings, parseLog, pickBaseline, skillOf, splitCsv, type Baselines,
} from '../src/analyzer';

const log = readFileSync(new URL('../public/sample-log.txt', import.meta.url), 'utf8');
const events = parseLog(log);
const [cat] = findCats(events);
const [fight] = findFights(events, cat.guid);
const a = analyze(events, cat.guid, fight);

describe('parsing', () => {
  it('splits quoted CSV fields with commas', () => {
    expect(splitCsv('A,"b, c",0x1')).toEqual(['A', 'b, c', '0x1']);
  });
  it('reads every line of the sample log', () => {
    expect(events.length).toBe(1244);
  });
  it('does not mistake the Berserking enchant for druid Berserk', () => {
    expect(skillOf({ spellId: 59620, spellName: 'Berserk' })).toBeNull();
    expect(skillOf({ spellId: 50334, spellName: 'Berserk' })).toBe('berserk');
  });
});

describe('sample fight', () => {
  it('finds the player and one fight on the dummy', () => {
    expect(cat.name).toBe('Diandclaw');
    expect(fight.targetName).toBe('Heroic Training Dummy');
    expect(fight.duration).toBeCloseTo(199.4, 1);
  });
  it('counts casts', () => {
    expect(a.count.shred).toBe(73);
    expect(a.count.ff).toBe(29);
    expect(a.count.tf).toBe(6);
    expect(a.gcd.n).toBe(146);
  });
  it('tracks Clearcasting use', () => {
    expect(a.cc.procs).toBe(48);
    expect(a.cc.use).toEqual({ shred: 45, rip: 2 });
    expect(a.cc.expired).toBe(0);
  });
  it('judges the one overwritten Clearcasting as unavoidable (GCD from Faerie Fire still locked)', () => {
    expect(a.cc.overwrites).toHaveLength(1);
    const [o] = a.cc.overwrites;
    expect(o.gap).toBeCloseTo(0.76, 2);
    expect(o.byFF).toBe(false);
    expect(o.avoidable).toBe(false);
  });
  it('counts idle GCD time inside Berserk only', () => {
    expect(a.gcd.idleBig).toBeCloseTo(10.1, 1);
    expect(a.gcd.idleBerserk).toBeGreaterThan(1);
    expect(a.gcd.idleBerserk).toBeLessThan(3.5);
  });
  it('computes uptimes', () => {
    expect(a.uptime.roar).toBeCloseTo(0.977, 2);
    expect(a.uptime.rip).toBeCloseTo(0.829, 2);
    expect(a.uptime.rake).toBeCloseTo(0.739, 2);
  });
  it('detects the one Rake that was re-applied while still ticking', () => {
    expect(a.clips.rake.base).toBeCloseTo(9, 0);
    expect(a.clips.rake.clips).toHaveLength(1);
    expect(a.clips.rake.clips[0].remaining).toBeGreaterThan(3);
    expect(a.clips.rake.clips[0].remaining).toBeLessThan(4.5);
    expect(a.clips.rip.clips).toHaveLength(0);
  });
  it('energy model agrees with every "Not enough energy" message', () => {
    expect(a.energy.failN).toBe(4);
    expect(a.energy.failBad).toBe(0);
    expect(a.energy.neg).toBe(0);
  });
  it('flags the Potion of Speed that just missed Berserk and Hyperspeed', () => {
    const [p] = a.potions;
    expect(p.name).toBe('Potion of Speed');
    expect(Object.keys(p.overlaps)).toEqual(['Berserking (racial)']);
    expect(Object.keys(p.near).sort()).toEqual(['Berserk', 'Hyperspeed Acceleration']);
  });
  it('produces findings against the sim baseline', () => {
    const b = pickBaseline(baseline as unknown as Baselines, 'solo', 'p1', a.fight.duration);
    const fx = findings(a, b);
    expect(fx.some((f) => f.text.startsWith('Clearcasting spent on Rip ×2'))).toBe(true);
    expect(fx.some((f) => f.text.startsWith('Idle GCD time during Berserk'))).toBe(true);
    expect(fx.some((f) => f.text.startsWith('Idle time:'))).toBe(false);
    expect(fx.some((f) => f.text.startsWith('Rake re-applied 1×'))).toBe(true);
  });
});
