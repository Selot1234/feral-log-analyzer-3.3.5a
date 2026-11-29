import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyze, fightsFor, findEncounters, LogLoader, matchFight } from '../src/analyzer';

const text = readFileSync(new URL('../public/sample-t7-raid.txt', import.meta.url), 'utf8');
const loader = LogLoader.fromText(text);
const diand = loader.cats.find((c) => c.name === 'Diandclaw')!;
const fights = fightsFor(loader.events, loader.lean, diand.guid);

describe('T7 raid sample (Naxxramas, Obsidian Sanctum, Eye of Eternity)', () => {
  it('finds all three cats, the log owner first', () => {
    expect(loader.cats.map((c) => c.name).sort()).toEqual(['Catever', 'Diandclaw', 'Vigdis']);
    expect(loader.cats[0]).toMatchObject({ name: 'Diandclaw', mine: true });
  });

  it('finds every boss pull, with multi-phase bosses as one pull', () => {
    const pulls = findEncounters(loader.lean).map((p) => `${p.def.name}#${p.pull}:${p.kill ? 'kill' : 'wipe'}`);
    expect(pulls).toEqual([
      "Anub'Rekhan#1:kill", 'Grand Widow Faerlina#1:kill', 'Maexxna#1:kill',
      'Instructor Razuvious#1:kill', 'Gothik the Harvester#1:kill', 'The Four Horsemen#1:kill',
      'Noth the Plaguebringer#1:kill', 'Heigan the Unclean#1:kill', 'Loatheb#1:kill',
      'Patchwerk#1:kill', 'Grobbulus#1:kill', 'Gluth#1:kill', 'Thaddius#1:kill',
      'Sapphiron#1:kill', "Kel'Thuzad#1:kill", 'Sartharion#1:kill', 'Malygos#1:kill',
    ]);
  });

  it('labels boss fights with raid and wing', () => {
    const boss = fights.filter((f) => f.kind === 'boss');
    expect(boss).toHaveLength(17);
    expect(boss[0]).toMatchObject({ encounter: "Anub'Rekhan", raid: 'Naxxramas', wing: 'Arachnid Quarter', died: true });
  });

  it('measures Gothik bleeds only over the time spent hitting Gothik, not his adds', () => {
    const g = fights.find((f) => f.encounter === 'Gothik the Harvester')!;
    const a = analyze(loader.events, diand.guid, g);
    expect(g.duration).toBeGreaterThan(200);
    expect(a.fight.onTargetTime).toBeLessThan(60);
  });

  it('uses the horseman the cat hit most as main target', () => {
    const h = fights.find((f) => f.encounter === 'The Four Horsemen')!;
    expect(['Lady Blaumeux', "Thane Korth'azz", 'Baron Rivendare', 'Sir Zeliek']).toContain(h.targetName);
  });

  it('parses Windows line endings', () => {
    const crlf = LogLoader.fromText(text.split('\n').slice(0, 20000).join('\r\n'));
    expect(crlf.cats.length).toBeGreaterThan(0);
  });

  it('analyzes a boss kill', () => {
    const f = fights.find((x) => x.encounter === 'Sapphiron')!;
    const a = analyze(loader.events, diand.guid, f);
    expect(a.dps).toBeGreaterThan(3000);
    expect(a.uptime.roar).toBeGreaterThan(0.8);
    expect(a.energy.failBad).toBe(0);
  });

  it('keeps the same boss when switching player', () => {
    const thaddius = fights.find((f) => f.encounter === 'Thaddius')!;
    for (const c of loader.cats) {
      const list = fightsFor(loader.events, loader.lean, c.guid);
      expect(list[matchFight(thaddius, list)].encounter).toBe('Thaddius');
    }
  });
});
