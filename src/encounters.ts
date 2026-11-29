// Raid boss encounters, matched by creature name (English client).
// `units`: bosses whose death ends the encounter (all must die for a kill).
// `adds`: creatures that belong to the encounter before the boss is attackable (they start the pull).

/** stand: tank-and-spank, the most reliable accuracy; movement: forced breaks or phases; adds: split damage */
export type FightProfile = 'stand' | 'movement' | 'adds';

export interface EncounterDef { raid: string; wing: string; name: string; units: string[]; adds?: string[]; profile: FightProfile }

export const ENCOUNTERS: EncounterDef[] = [
  // Naxxramas
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: "Anub'Rekhan", units: ["Anub'Rekhan"], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: 'Grand Widow Faerlina', units: ['Grand Widow Faerlina'], profile: 'stand' },
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: 'Maexxna', units: ['Maexxna'], profile: 'stand' },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Patchwerk', units: ['Patchwerk'], profile: 'stand' },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Grobbulus', units: ['Grobbulus'], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Gluth', units: ['Gluth'], profile: 'stand' },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Thaddius', units: ['Thaddius'], adds: ['Stalagg', 'Feugen'], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Noth the Plaguebringer', units: ['Noth the Plaguebringer'], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Heigan the Unclean', units: ['Heigan the Unclean'], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Loatheb', units: ['Loatheb'], profile: 'stand' },
  { raid: 'Naxxramas', wing: 'Military Quarter', name: 'Instructor Razuvious', units: ['Instructor Razuvious'], profile: 'stand' },
  {
    raid: 'Naxxramas', wing: 'Military Quarter', name: 'Gothik the Harvester', units: ['Gothik the Harvester'],
    adds: ['Unrelenting Trainee', 'Unrelenting Death Knight', 'Unrelenting Rider', 'Spectral Trainee', 'Spectral Death Knight', 'Spectral Rider', 'Spectral Horse'],
    profile: 'adds',
  },
  { raid: 'Naxxramas', wing: 'Military Quarter', name: 'The Four Horsemen', units: ['Lady Blaumeux', "Thane Korth'azz", 'Baron Rivendare', 'Sir Zeliek'], profile: 'movement' },
  { raid: 'Naxxramas', wing: 'Frostwyrm Lair', name: 'Sapphiron', units: ['Sapphiron'], profile: 'movement' },
  {
    raid: 'Naxxramas', wing: 'Frostwyrm Lair', name: "Kel'Thuzad", units: ["Kel'Thuzad"],
    adds: ['Soldier of the Frozen Wastes', 'Unstoppable Abomination', 'Soul Weaver', 'Guardian of Icecrown', 'Phylactery'],
    profile: 'movement',
  },
  // The Obsidian Sanctum, The Eye of Eternity, Vault of Archavon
  { raid: 'The Obsidian Sanctum', wing: 'Chamber', name: 'Sartharion', units: ['Sartharion'], profile: 'adds' },
  { raid: 'The Eye of Eternity', wing: 'Platform', name: 'Malygos', units: ['Malygos'], adds: ['Power Spark', 'Nexus Lord', 'Scion of Eternity'], profile: 'movement' },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Archavon the Stone Watcher', units: ['Archavon the Stone Watcher'], profile: 'stand' },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Emalon the Storm Watcher', units: ['Emalon the Storm Watcher'], adds: ['Tempest Minion'], profile: 'adds' },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Koralon the Flame Watcher', units: ['Koralon the Flame Watcher'], profile: 'stand' },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Toravon the Ice Watcher', units: ['Toravon the Ice Watcher'], profile: 'stand' },
];

export const WINGS = [...new Set(ENCOUNTERS.map((e) => `${e.raid} · ${e.wing}`))];

const byName = new Map<string, EncounterDef>();
for (const e of ENCOUNTERS) for (const n of [...e.units, ...(e.adds ?? [])]) byName.set(n, e);

export const encounterOf = (creatureName: string): EncounterDef | undefined => byName.get(creatureName);
