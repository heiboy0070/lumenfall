export type EnemyKind = 'crawler' | 'spitter' | 'wisp';

export type Rarity = 'common' | 'rare' | 'epic' | 'legendary';

export type IconName =
  | 'burst'
  | 'bolt'
  | 'boot'
  | 'shield'
  | 'crit'
  | 'split'
  | 'pierce'
  | 'magnet'
  | 'phase'
  | 'spore'
  | 'pulse'
  | 'hunter'
  | 'flame'
  | 'coil'
  | 'aegis'
  | 'lens'
  | 'prism';

export interface PlayerStats {
  damage: number;
  fireRate: number;
  moveSpeed: number;
  maxHp: number;
  critChance: number;
  critMult: number;
  projectiles: number;
  projectileDamageMult: number;
  pierce: number;
  pickupRadius: number;
  xpMult: number;
  dashCooldown: number;
  pulseCooldown: number;
  pulseDamage: number;
  pulseRadius: number;
  lifesteal: number;
  bossDamageMult: number;
}

export interface EnemyDef {
  kind: EnemyKind;
  name: string;
  hp: number;
  damage: number;
  speed: number;
  radius: number;
  xp: number;
  scale: number;
  hover: boolean;
  description: string;
}

export interface TerrainProfile {
  a1: number;
  f1: number;
  f2: number;
  a2: number;
  f3: number;
  a3: number;
  f4: number;
}

export interface ZoneDef {
  id: string;
  index: number;
  name: string;
  english: string;
  tagline: string;
  seedOffset: number;
  terrain: TerrainProfile;
  enemyWeights: Record<EnemyKind, number>;
  bossName: string;
  bossTitle: string;
  fogDensity: number;
  colors: {
    terrainLow: number;
    terrainMid: number;
    terrainHigh: number;
    fog: number;
    skyTop: number;
    skyHorizon: number;
    skyBottom: number;
    sun: number;
    planet: number;
    ring: number;
    hemiSky: number;
    hemiGround: number;
    accent: number;
    leaf: number;
    leafAlt: number;
    trunk: number;
    rock: number;
    crystal: number;
    crystalEmissive: number;
    monolith: number;
    monolithGlow: number;
    particles: number;
    enemyBody: number;
    enemyAccent: number;
    enemyEye: number;
    bossBody: number;
    bossAccent: number;
    bossCore: number;
  };
}

export const WORLD_CONFIG = {
  size: 140,
  playRadius: 58,
  segments: 72,
  titleSeed: 7351,
  spawnMin: 22,
  spawnMax: 36,
} as const;

export const GAME_CONFIG = {
  totalZones: 3,
  portalChargeSeconds: 30,
  bossSpawnDelay: 4,
  maxEnemies: 58,
  initialEnemies: 5,
  chestsPerZone: 3,
  levelUpHealPct: 0.1,
  zoneHealPct: 0.18,
  dashInvulnerability: 0.26,
  dashDuration: 0.18,
  dashSpeed: 24,
  playerRadius: 0.56,
  playerHitInvulnerability: 0.38,
  initialRunSeed: 20261218,
  baseSpawnInterval: 1.7,
} as const;

export const PLAYER_BASE: PlayerStats = {
  damage: 14,
  fireRate: 5.5,
  moveSpeed: 8,
  maxHp: 120,
  critChance: 0.06,
  critMult: 1.8,
  projectiles: 1,
  projectileDamageMult: 1,
  pierce: 0,
  pickupRadius: 6,
  xpMult: 1,
  dashCooldown: 2.2,
  pulseCooldown: 9,
  pulseDamage: 45,
  pulseRadius: 6,
  lifesteal: 0,
  bossDamageMult: 1,
};

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  crawler: {
    kind: 'crawler',
    name: '裂壳爬虫',
    hp: 34,
    damage: 8,
    speed: 4.7,
    radius: 0.68,
    xp: 3,
    scale: 1,
    hover: false,
    description: '贴近即咬的低阶掠食者。',
  },
  spitter: {
    kind: 'spitter',
    name: '晶刺喷射者',
    hp: 46,
    damage: 10,
    speed: 2.8,
    radius: 0.82,
    xp: 4,
    scale: 1.05,
    hover: false,
    description: '保持距离，发射高能晶刺。',
  },
  wisp: {
    kind: 'wisp',
    name: '浮游灯灵',
    hp: 28,
    damage: 8,
    speed: 3.6,
    radius: 0.55,
    xp: 4,
    scale: 0.95,
    hover: true,
    description: '漂浮在战场上的不稳定能量体。',
  },
};

export const BOSS_DEF = {
  name: '区域守门者',
  hp: 950,
  damage: 22,
  speed: 2.15,
  radius: 2.7,
  xp: 80,
  scale: 1,
  eliteHpMult: 2.4,
  eliteDamageMult: 1.3,
  eliteScale: 1.32,
  eliteXpMult: 4,
} as const;

export const ZONES: ZoneDef[] = [
  {
    id: 'lumen-coast',
    index: 1,
    name: '青荧海岸',
    english: 'LUMEN COAST',
    tagline: '恒星的余晖落在潮间带，发光的菌林在风里低语。',
    seedOffset: 11,
    terrain: { a1: 1.9, f1: 0.05, f2: 0.06, a2: 0.95, f3: 0.032, a3: 0.45, f4: 0.08 },
    enemyWeights: { crawler: 0.62, spitter: 0.38, wisp: 0 },
    bossName: '潮汐守卫',
    bossTitle: 'TIDAL WARDEN',
    fogDensity: 0.0085,
    colors: {
      terrainLow: 0x0b2b29,
      terrainMid: 0x16483c,
      terrainHigh: 0x2b6a52,
      fog: 0x112c2d,
      skyTop: 0x040b17,
      skyHorizon: 0x1a5560,
      skyBottom: 0x05070f,
      sun: 0xffab63,
      planet: 0x7798c7,
      ring: 0xd7b78f,
      hemiSky: 0x7ce6df,
      hemiGround: 0x10231f,
      accent: 0x62f7e5,
      leaf: 0x2b8172,
      leafAlt: 0x43a58e,
      trunk: 0x2c2230,
      rock: 0x182a31,
      crystal: 0x8affea,
      crystalEmissive: 0x2bc3b6,
      monolith: 0x0d1a22,
      monolithGlow: 0xffb45e,
      particles: 0x9ffff1,
      enemyBody: 0xb54d42,
      enemyAccent: 0xffb062,
      enemyEye: 0xfff0c2,
      bossBody: 0x2d3d46,
      bossAccent: 0xffa85c,
      bossCore: 0xffe6a8,
    },
  },
  {
    id: 'violet-waste',
    index: 2,
    name: '紫晶荒原',
    english: 'VIOLET WASTE',
    tagline: '碎裂的晶脉刺破地表，没有温度的光沿着裂缝流动。',
    seedOffset: 47,
    terrain: { a1: 2.4, f1: 0.042, f2: 0.05, a2: 1.2, f3: 0.03, a3: 0.7, f4: 0.07 },
    enemyWeights: { crawler: 0.43, spitter: 0.28, wisp: 0.29 },
    bossName: '晶骸监守',
    bossTitle: 'CRYSTAL CUSTODIAN',
    fogDensity: 0.0095,
    colors: {
      terrainLow: 0x180e28,
      terrainMid: 0x2c1a43,
      terrainHigh: 0x4a2d68,
      fog: 0x1b1228,
      skyTop: 0x070416,
      skyHorizon: 0x4b2f76,
      skyBottom: 0x07050f,
      sun: 0xd8bcff,
      planet: 0x8f6ac0,
      ring: 0xe9cfff,
      hemiSky: 0xa185ff,
      hemiGround: 0x160e24,
      accent: 0xc29bff,
      leaf: 0x5a3a8d,
      leafAlt: 0x7b57b8,
      trunk: 0x24182f,
      rock: 0x2b1f38,
      crystal: 0xe7ceff,
      crystalEmissive: 0x8f5cff,
      monolith: 0x120c1d,
      monolithGlow: 0x6ef5e8,
      particles: 0xe3d0ff,
      enemyBody: 0x873b75,
      enemyAccent: 0xff7ad6,
      enemyEye: 0xffe3ff,
      bossBody: 0x3b254f,
      bossAccent: 0xc58cff,
      bossCore: 0xff9fe5,
    },
  },
  {
    id: 'storm-core',
    index: 3,
    name: '风暴核心',
    english: 'STORM CORE',
    tagline: '雷暴在断裂的地壳上盘旋，熔火从世界的伤口里渗出。',
    seedOffset: 83,
    terrain: { a1: 3.0, f1: 0.048, f2: 0.055, a2: 1.4, f3: 0.034, a3: 0.85, f4: 0.075 },
    enemyWeights: { crawler: 0.35, spitter: 0.28, wisp: 0.37 },
    bossName: '风暴铸主',
    bossTitle: 'STORM FORGEMASTER',
    fogDensity: 0.0105,
    colors: {
      terrainLow: 0x14151b,
      terrainMid: 0x292423,
      terrainHigh: 0x4b2f26,
      fog: 0x1d1515,
      skyTop: 0x08070c,
      skyHorizon: 0x6f2d1f,
      skyBottom: 0x090607,
      sun: 0xff6d3d,
      planet: 0x9a4b31,
      ring: 0xffb070,
      hemiSky: 0xff9e6d,
      hemiGround: 0x1a1110,
      accent: 0xff9c5c,
      leaf: 0x5b3024,
      leafAlt: 0x7a3d2a,
      trunk: 0x1f1616,
      rock: 0x222026,
      crystal: 0xffa26a,
      crystalEmissive: 0xff5a1f,
      monolith: 0x100f13,
      monolithGlow: 0x62f7e5,
      particles: 0xffc28f,
      enemyBody: 0x47383a,
      enemyAccent: 0xff7a2f,
      enemyEye: 0xffd6a8,
      bossBody: 0x2b2729,
      bossAccent: 0xff8c3a,
      bossCore: 0xffe0a8,
    },
  },
];

export function getZone(zone: number): ZoneDef {
  const index = ((zone - 1) % ZONES.length + ZONES.length) % ZONES.length;
  return ZONES[index] as ZoneDef;
}

export function zoneSeed(zone: number, runSeed: number): number {
  return (runSeed + zone * 1009 + getZone(zone).seedOffset * 31) >>> 0;
}
