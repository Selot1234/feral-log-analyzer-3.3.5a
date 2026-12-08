// Raid boss encounters, matched by creature name (English client).
// `units`: bosses whose death ends the encounter (all must die for a kill).
// `adds`: creatures that belong to the encounter before the boss is attackable (they start the pull).
// `defeat`: how a kill shows in the log.
//   'death'    (default) every unit gets UNIT_DIED
//   'friendly' the boss stops being hostile instead of dying (Hodir, Thorim, Freya, Algalon): its
//              unit flags turn from hostile to friendly at the moment it's defeated
//   'repair'   Mimiron: no part dies in phase 4; it's a kill when all `units` are down at the same
//              time, i.e. each starts "Self Repair" within REPAIR_WINDOW seconds of the others
// `gap`: seconds without damage to the encounter that end a pull (default 30). Longer for bosses
//        with long phase transitions (Mimiron).

/** stand: tank-and-spank, the most reliable accuracy; movement: forced breaks or phases; adds: split damage */
export type FightProfile = 'stand' | 'movement' | 'adds';

export type DefeatMode = 'death' | 'friendly' | 'repair';

export interface EncounterDef {
  raid: string; wing: string; name: string; units: string[]; adds?: string[]; profile: FightProfile;
  defeat?: DefeatMode; gap?: number;
}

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
  // Ulduar
  {
    raid: 'Ulduar', wing: 'The Siege of Ulduar', name: 'Flame Leviathan', units: ['Flame Leviathan'],
    adds: ['Leviathan Defense Turret'], profile: 'movement',
  },
  {
    raid: 'Ulduar', wing: 'The Siege of Ulduar', name: 'Razorscale', units: ['Razorscale'],
    adds: ['Dark Rune Guardian', 'Dark Rune Sentinel', 'Dark Rune Watcher'], profile: 'movement',
  },
  { raid: 'Ulduar', wing: 'The Siege of Ulduar', name: 'Ignis the Furnace Master', units: ['Ignis the Furnace Master'], adds: ['Iron Construct'], profile: 'stand' },
  {
    raid: 'Ulduar', wing: 'The Siege of Ulduar', name: 'XT-002 Deconstructor', units: ['XT-002 Deconstructor'],
    adds: ['Heart of the Deconstructor', 'XS-013 Scrapbot', 'XM-024 Pummeller', 'XE-321 Boombot'], profile: 'movement',
  },
  {
    raid: 'Ulduar', wing: 'The Antechamber of Ulduar', name: 'Assembly of Iron',
    units: ['Steelbreaker', 'Runemaster Molgeim', 'Stormcaller Brundir'], profile: 'adds',
  },
  { raid: 'Ulduar', wing: 'The Antechamber of Ulduar', name: 'Kologarn', units: ['Kologarn'], adds: ['Left Arm', 'Right Arm', 'Rubble'], profile: 'stand' },
  { raid: 'Ulduar', wing: 'The Antechamber of Ulduar', name: 'Auriaya', units: ['Auriaya'], adds: ['Sanctum Sentry', 'Feral Defender'], profile: 'adds' },
  {
    raid: 'Ulduar', wing: 'The Antechamber of Ulduar', name: 'Algalon the Observer', units: ['Algalon the Observer'],
    adds: ['Collapsing Star', 'Living Constellation'], profile: 'movement', defeat: 'friendly',
  },
  { raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Hodir', units: ['Hodir'], profile: 'movement', defeat: 'friendly' },
  {
    // arena and gauntlet adds only: the pre-event (Jormungar Behemoth, Captured Mercenary …, Dark Rune
    // Acolyte) is often fought long before Thorim is engaged and would show up as a separate pull
    raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Thorim', units: ['Thorim'],
    adds: [
      'Dark Rune Champion', 'Dark Rune Commoner', 'Dark Rune Evoker', 'Dark Rune Warbringer',
      'Iron Ring Guard', 'Iron Honor Guard', 'Runic Colossus', 'Ancient Rune Giant',
    ],
    profile: 'adds', defeat: 'friendly',
  },
  {
    raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Freya', units: ['Freya'],
    adds: [
      'Detonating Lasher', 'Ancient Conservator', 'Ancient Water Spirit', 'Storm Lasher', 'Snaplasher',
      "Eonar's Gift", 'Strengthened Iron Roots', 'Iron Roots',
    ],
    profile: 'adds', defeat: 'friendly',
  },
  { raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Elder Brightleaf', units: ['Elder Brightleaf'], profile: 'stand' },
  { raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Elder Ironbranch', units: ['Elder Ironbranch'], profile: 'stand' },
  { raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Elder Stonebark', units: ['Elder Stonebark'], profile: 'stand' },
  {
    raid: 'Ulduar', wing: 'The Keepers of Ulduar', name: 'Mimiron', units: ['Leviathan Mk II', 'VX-001', 'Aerial Command Unit'],
    adds: ['Assault Bot', 'Junk Bot', 'Bomb Bot', 'Emergency Fire Bot'], profile: 'movement', defeat: 'repair', gap: 60,
  },
  { raid: 'Ulduar', wing: 'The Descent into Madness', name: 'General Vezax', units: ['General Vezax'], adds: ['Saronite Animus'], profile: 'stand' },
  {
    raid: 'Ulduar', wing: 'The Descent into Madness', name: 'Yogg-Saron', units: ['Yogg-Saron'],
    adds: [
      'Guardian of Yogg-Saron', 'Crusher Tentacle', 'Corruptor Tentacle', 'Constrictor Tentacle',
      'Brain of Yogg-Saron', 'Influence Tentacle', 'Laughing Skull', 'Immortal Guardian',
    ],
    profile: 'adds',
  },
];

export const WINGS = [...new Set(ENCOUNTERS.map((e) => `${e.raid} · ${e.wing}`))];

const byName = new Map<string, EncounterDef>();
for (const e of ENCOUNTERS) for (const n of [...e.units, ...(e.adds ?? [])]) byName.set(n, e);

export const encounterOf = (creatureName: string): EncounterDef | undefined => byName.get(creatureName);

/** Mimiron: all parts must start Self Repair within this many seconds of each other (the repair takes 15 s). */
export const REPAIR_WINDOW = 15;
