import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { analyze, fightsFor, findEncounters, LogLoader } from '../src/analyzer';

// Ulduar raid night (7 Dec), trimmed to the lines the analyzer reads; damage to bosses from
// other players thinned to one line per creature per second.
const text = gunzipSync(readFileSync(new URL('./fixtures/ulduar-sample.txt.gz', import.meta.url))).toString('utf8');
const loader = LogLoader.fromText(text);
const diand = loader.cats.find((c) => c.name === 'Diandclaw')!;
const fights = fightsFor(loader.events, loader.lean, diand.guid);
const boss = (name: string, pull = 1) => fights.find((f) => f.encounter === name && f.pull === pull)!;

describe('Ulduar sample', () => {
  it('finds every boss pull, kills and wipes', () => {
    const pulls = findEncounters(loader.lean).map((p) => `${p.def.name}#${p.pull}:${p.kill ? 'kill' : 'wipe'}`);
    expect(pulls).toEqual([
      'Razorscale#1:kill', 'Ignis the Furnace Master#1:kill', 'XT-002 Deconstructor#1:kill', 'Assembly of Iron#1:kill',
      'Algalon the Observer#1:kill', 'Kologarn#1:kill', 'Auriaya#1:kill',
      'Hodir#1:kill', 'Thorim#1:kill', 'Freya#1:kill', 'Mimiron#1:kill',
      'General Vezax#1:wipe', 'General Vezax#2:wipe', 'General Vezax#3:kill',
      'Yogg-Saron#1:wipe', 'Yogg-Saron#2:kill',
    ]);
  });

  it('labels Ulduar fights with their wing', () => {
    expect(boss('Razorscale')).toMatchObject({ raid: 'Ulduar', wing: 'The Siege of Ulduar' });
    expect(boss('Kologarn')).toMatchObject({ raid: 'Ulduar', wing: 'The Antechamber of Ulduar' });
    expect(boss('Hodir')).toMatchObject({ raid: 'Ulduar', wing: 'The Keepers of Ulduar' });
    expect(boss('Yogg-Saron', 2)).toMatchObject({ raid: 'Ulduar', wing: 'The Descent into Madness' });
  });

  it('ends bosses that turn friendly instead of dying at the moment they are defeated', () => {
    const marks = loader.lean.filter((e) => e.type === 'DEFEATED').map((e) => e.dstName);
    expect(marks).toEqual(['Algalon the Observer', 'Hodir', 'Thorim', 'Freya']);
    for (const name of ['Algalon the Observer', 'Hodir', 'Thorim', 'Freya']) {
      const f = boss(name);
      expect(f.died).toBe(true);
      expect(f.targetEnd).toBe(f.end);
    }
    expect(boss('Hodir').duration).toBeGreaterThan(100);
    expect(boss('Hodir').duration).toBeLessThan(110);
  });

  it('counts Mimiron as one pull across the phase transitions, killed when all parts self-repair', () => {
    const m = boss('Mimiron');
    expect(m.died).toBe(true);
    expect(m.duration).toBeGreaterThan(380);
    expect(fights.filter((f) => f.encounter === 'Mimiron')).toHaveLength(1);
    // the main body, not the turret that shares its name
    expect(loader.events.some((e) => e.dst === m.target && e.dstName === 'Leviathan Mk II' && e.dstFlags & 0x40)).toBe(true);
  });

  it('keeps the Thorim pre-event out of the Thorim pull', () => {
    const t = boss('Thorim');
    expect(fights.filter((f) => f.encounter === 'Thorim')).toHaveLength(1);
    expect(t.duration).toBeLessThan(300);
  });

  it('uses the add hit most as target on a wipe before the boss is up', () => {
    expect(boss('Yogg-Saron', 1).targetName).not.toBe('Yogg-Saron');
    expect(boss('Yogg-Saron', 2).targetName).toBe('Yogg-Saron');
  });

  it('records the player dying on a wipe', () => {
    expect(boss('General Vezax', 1).playerDied).toBeDefined();
    expect(boss('General Vezax', 3).playerDied).toBeUndefined();
  });

  it('analyzes an Ulduar kill', () => {
    const a = analyze(loader.events, diand.guid, boss('Hodir'));
    expect(a.dps).toBeGreaterThan(8000);
    expect(a.energy.failBad).toBe(0);
  });
});

describe('defeat without death', () => {
  const line = (t: string, rest: string) => `12/7 20:01:${t}  ${rest}`;
  const hit = (t: string, flags = '0x10a48') => line(t, `SWING_DAMAGE,0x0000000000000001,"A",0x514,0xF13000804D000001,"Hodir",${flags},1000,0,1,0,0,0,nil,nil,nil`);
  const mimi = (t: string, name: string, guid: string) => `12/7 20:40:${t}  SPELL_CAST_START,${guid},"${name}",0x10a48,0x0000000000000000,nil,0x80000000,64383,"Self Repair",0x1`;
  const mhit = (t: string, name: string, guid: string) => `12/7 20:40:${t}  SWING_DAMAGE,0x0000000000000001,"A",0x514,${guid},"${name}",0x10a48,1000,0,1,0,0,0,nil,nil,nil`;

  it('needs the boss to have been hostile before it turns friendly', () => {
    const neutralThenFriendly = [hit('00.000', '0xa28'), hit('15.000', '0xa28'), line('16.000', 'SPELL_AURA_APPLIED,0xF13000804D000001,"Hodir",0xa18,0xF13000804D000001,"Hodir",0xa18,1,"X",0x1,BUFF')];
    expect(findEncounters(LogLoader.fromText(neutralThenFriendly.join('\n')).lean)[0].kill).toBe(false);
    const hostileThenFriendly = [hit('00.000'), hit('15.000'), line('16.000', 'SPELL_AURA_APPLIED,0xF13000804D000001,"Hodir",0x10a18,0xF13000804D000001,"Hodir",0x10a18,1,"X",0x1,BUFF')];
    const p = findEncounters(LogLoader.fromText(hostileThenFriendly.join('\n')).lean)[0];
    expect(p.kill).toBe(true);
    expect(p.end - p.start).toBeCloseTo(16, 3);
  });

  it('does not count one Mimiron part repairing on its own as a kill', () => {
    const parts: [string, string][] = [['Leviathan Mk II', '0xF150008298000001'], ['VX-001', '0xF150008373000002'], ['Aerial Command Unit', '0xF150008386000003']];
    const fight = parts.flatMap(([n, g]) => ['00', '20', '40', '58'].map((t) => mhit(`${t}.000`, n, g)));
    const lonely = [...fight, mimi('21.000', ...parts[0]), mimi('40.000', ...parts[1]), mimi('59.000', ...parts[2])];
    expect(findEncounters(LogLoader.fromText(lonely.sort().join('\n')).lean)[0].kill).toBe(false);
    const together = [...fight, mimi('21.000', ...parts[0]), mimi('24.000', ...parts[1]), mimi('27.000', ...parts[2])];
    expect(findEncounters(LogLoader.fromText(together.sort().join('\n')).lean)[0].kill).toBe(true);
  });
});
