// Raid boss encounters, matched by creature name (English client).
// `units`: bosses whose death ends the encounter (all must die for a kill).
// `adds`: creatures that belong to the encounter before the boss is attackable (they start the pull).

export interface EncounterDef { raid: string; wing: string; name: string; units: string[]; adds?: string[] }

export const ENCOUNTERS: EncounterDef[] = [
  // Naxxramas
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: "Anub'Rekhan", units: ["Anub'Rekhan"] },
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: 'Grand Widow Faerlina', units: ['Grand Widow Faerlina'] },
  { raid: 'Naxxramas', wing: 'Arachnid Quarter', name: 'Maexxna', units: ['Maexxna'] },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Patchwerk', units: ['Patchwerk'] },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Grobbulus', units: ['Grobbulus'] },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Gluth', units: ['Gluth'] },
  { raid: 'Naxxramas', wing: 'Construct Quarter', name: 'Thaddius', units: ['Thaddius'], adds: ['Stalagg', 'Feugen'] },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Noth the Plaguebringer', units: ['Noth the Plaguebringer'] },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Heigan the Unclean', units: ['Heigan the Unclean'] },
  { raid: 'Naxxramas', wing: 'Plague Quarter', name: 'Loatheb', units: ['Loatheb'] },
  { raid: 'Naxxramas', wing: 'Military Quarter', name: 'Instructor Razuvious', units: ['Instructor Razuvious'] },
  {
    raid: 'Naxxramas', wing: 'Military Quarter', name: 'Gothik the Harvester', units: ['Gothik the Harvester'],
    adds: ['Unrelenting Trainee', 'Unrelenting Death Knight', 'Unrelenting Rider', 'Spectral Trainee', 'Spectral Death Knight', 'Spectral Rider', 'Spectral Horse'],
  },
  { raid: 'Naxxramas', wing: 'Military Quarter', name: 'The Four Horsemen', units: ['Lady Blaumeux', "Thane Korth'azz", 'Baron Rivendare', 'Sir Zeliek'] },
  { raid: 'Naxxramas', wing: 'Frostwyrm Lair', name: 'Sapphiron', units: ['Sapphiron'] },
  {
    raid: 'Naxxramas', wing: 'Frostwyrm Lair', name: "Kel'Thuzad", units: ["Kel'Thuzad"],
    adds: ['Soldier of the Frozen Wastes', 'Unstoppable Abomination', 'Soul Weaver', 'Guardian of Icecrown', 'Phylactery'],
  },
  // The Obsidian Sanctum, The Eye of Eternity, Vault of Archavon
  { raid: 'The Obsidian Sanctum', wing: 'Chamber', name: 'Sartharion', units: ['Sartharion'] },
  { raid: 'The Eye of Eternity', wing: 'Platform', name: 'Malygos', units: ['Malygos'], adds: ['Power Spark', 'Nexus Lord', 'Scion of Eternity'] },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Archavon the Stone Watcher', units: ['Archavon the Stone Watcher'] },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Emalon the Storm Watcher', units: ['Emalon the Storm Watcher'], adds: ['Tempest Minion'] },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Koralon the Flame Watcher', units: ['Koralon the Flame Watcher'] },
  { raid: 'Vault of Archavon', wing: 'Vault', name: 'Toravon the Ice Watcher', units: ['Toravon the Ice Watcher'] },
];

export const WINGS = [...new Set(ENCOUNTERS.map((e) => `${e.raid} · ${e.wing}`))];

const byName = new Map<string, EncounterDef>();
for (const e of ENCOUNTERS) for (const n of [...e.units, ...(e.adds ?? [])]) byName.set(n, e);

export const encounterOf = (creatureName: string): EncounterDef | undefined => byName.get(creatureName);
