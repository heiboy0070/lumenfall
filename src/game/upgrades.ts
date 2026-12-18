import {
  PLAYER_BASE,
  type IconName,
  type PlayerStats,
  type Rarity,
} from './config';
import { shuffle, type Rng } from './rng';

export interface UpgradeDef {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  maxStacks: number;
  icon: IconName;
  modify(stats: PlayerStats): void;
}

export interface RelicDef {
  id: string;
  name: string;
  description: string;
  rarity: Rarity;
  icon: IconName;
  modify(stats: PlayerStats): void;
}

export type UpgradeCounts = Record<string, number>;
export type RelicCounts = Record<string, number>;

export const UPGRADE_DEFS: UpgradeDef[] = [
  {
    id: 'overload',
    name: '过载弹药',
    description: '每发子弹伤害 +18%。',
    rarity: 'common',
    maxStacks: 5,
    icon: 'burst',
    modify: (stats) => {
      stats.damage *= 1.18;
    },
  },
  {
    id: 'capacitor',
    name: '超频电容',
    description: '武器射速 +14%。',
    rarity: 'common',
    maxStacks: 5,
    icon: 'bolt',
    modify: (stats) => {
      stats.fireRate *= 1.14;
    },
  },
  {
    id: 'frame',
    name: '轻量框架',
    description: '移动速度 +10%。',
    rarity: 'common',
    maxStacks: 4,
    icon: 'boot',
    modify: (stats) => {
      stats.moveSpeed *= 1.1;
    },
  },
  {
    id: 'armor',
    name: '复合装甲',
    description: '最大生命 +25，并立即恢复等量生命。',
    rarity: 'common',
    maxStacks: 5,
    icon: 'shield',
    modify: (stats) => {
      stats.maxHp += 25;
    },
  },
  {
    id: 'crit',
    name: '爆裂元件',
    description: '暴击率 +10%。',
    rarity: 'rare',
    maxStacks: 4,
    icon: 'crit',
    modify: (stats) => {
      stats.critChance += 0.1;
    },
  },
  {
    id: 'split',
    name: '分裂枪管',
    description: '多发射 1 枚弹丸；每枚子弹伤害 -18%。',
    rarity: 'rare',
    maxStacks: 2,
    icon: 'split',
    modify: (stats) => {
      stats.projectiles += 1;
      stats.projectileDamageMult *= 0.82;
    },
  },
  {
    id: 'pierce',
    name: '穿透弹芯',
    description: '子弹可额外穿透 1 个目标。',
    rarity: 'rare',
    maxStacks: 3,
    icon: 'pierce',
    modify: (stats) => {
      stats.pierce += 1;
    },
  },
  {
    id: 'gravity',
    name: '引力线圈',
    description: '拾取范围 +40%，经验获取 +15%。',
    rarity: 'common',
    maxStacks: 3,
    icon: 'magnet',
    modify: (stats) => {
      stats.pickupRadius *= 1.4;
      stats.xpMult += 0.15;
    },
  },
  {
    id: 'phase',
    name: '相位发生器',
    description: '冲刺冷却 -20%，脉冲伤害 +15%。',
    rarity: 'rare',
    maxStacks: 3,
    icon: 'phase',
    modify: (stats) => {
      stats.dashCooldown *= 0.8;
      stats.pulseDamage *= 1.15;
    },
  },
  {
    id: 'spore',
    name: '新生孢子',
    description: '每次击杀恢复 2 点生命。',
    rarity: 'rare',
    maxStacks: 3,
    icon: 'spore',
    modify: (stats) => {
      stats.lifesteal += 2;
    },
  },
  {
    id: 'pulse',
    name: '震爆核心',
    description: '脉冲冷却 -20%，脉冲范围 +1 米。',
    rarity: 'rare',
    maxStacks: 3,
    icon: 'pulse',
    modify: (stats) => {
      stats.pulseCooldown *= 0.8;
      stats.pulseRadius += 1;
    },
  },
  {
    id: 'hunter',
    name: '猎杀协议',
    description: '对精英与守门者伤害 +20%。',
    rarity: 'epic',
    maxStacks: 3,
    icon: 'hunter',
    modify: (stats) => {
      stats.bossDamageMult += 0.2;
    },
  },
];

export const RELIC_DEFS: RelicDef[] = [
  {
    id: 'ember',
    name: '余烬核心',
    description: '伤害 +18%。',
    rarity: 'rare',
    icon: 'flame',
    modify: (stats) => {
      stats.damage *= 1.18;
    },
  },
  {
    id: 'coil',
    name: '超频线圈',
    description: '武器射速 +12%。',
    rarity: 'rare',
    icon: 'coil',
    modify: (stats) => {
      stats.fireRate *= 1.12;
    },
  },
  {
    id: 'boots',
    name: '相位靴',
    description: '移动速度 +8%，冲刺冷却 -10%。',
    rarity: 'rare',
    icon: 'boot',
    modify: (stats) => {
      stats.moveSpeed *= 1.08;
      stats.dashCooldown *= 0.9;
    },
  },
  {
    id: 'aegis',
    name: '棱镜甲',
    description: '最大生命 +20。',
    rarity: 'rare',
    icon: 'aegis',
    modify: (stats) => {
      stats.maxHp += 20;
    },
  },
  {
    id: 'lens',
    name: '引力透镜',
    description: '拾取范围 +30%，经验获取 +10%。',
    rarity: 'rare',
    icon: 'lens',
    modify: (stats) => {
      stats.pickupRadius *= 1.3;
      stats.xpMult += 0.1;
    },
  },
  {
    id: 'critprism',
    name: '暴击棱镜',
    description: '暴击率 +7%，暴击伤害 +25%。',
    rarity: 'epic',
    icon: 'prism',
    modify: (stats) => {
      stats.critChance += 0.07;
      stats.critMult += 0.25;
    },
  },
];

export const UPGRADE_BY_ID: Record<string, UpgradeDef> = Object.fromEntries(
  UPGRADE_DEFS.map((def) => [def.id, def]),
);

export const RELIC_BY_ID: Record<string, RelicDef> = Object.fromEntries(
  RELIC_DEFS.map((def) => [def.id, def]),
);

export function computeStats(
  upgrades: UpgradeCounts,
  relics: RelicCounts,
  base: PlayerStats = PLAYER_BASE,
): PlayerStats {
  const stats: PlayerStats = { ...base };
  for (const def of UPGRADE_DEFS) {
    const stacks = upgrades[def.id] ?? 0;
    for (let i = 0; i < stacks; i++) def.modify(stats);
  }
  for (const def of RELIC_DEFS) {
    const stacks = relics[def.id] ?? 0;
    for (let i = 0; i < stacks; i++) def.modify(stats);
  }
  stats.damage = Math.max(1, stats.damage);
  stats.fireRate = Math.max(0.5, stats.fireRate);
  stats.moveSpeed = Math.max(2, stats.moveSpeed);
  stats.maxHp = Math.max(20, Math.round(stats.maxHp));
  stats.critChance = Math.min(1, Math.max(0, stats.critChance));
  stats.critMult = Math.max(1, stats.critMult);
  stats.projectiles = Math.max(1, Math.round(stats.projectiles));
  stats.projectileDamageMult = Math.max(0.1, stats.projectileDamageMult);
  stats.pierce = Math.max(0, Math.round(stats.pierce));
  stats.pickupRadius = Math.max(2, stats.pickupRadius);
  stats.xpMult = Math.max(0.1, stats.xpMult);
  stats.dashCooldown = Math.max(0.4, stats.dashCooldown);
  stats.pulseCooldown = Math.max(1, stats.pulseCooldown);
  stats.pulseDamage = Math.max(1, stats.pulseDamage);
  stats.pulseRadius = Math.max(2, stats.pulseRadius);
  stats.lifesteal = Math.max(0, stats.lifesteal);
  stats.bossDamageMult = Math.max(1, stats.bossDamageMult);
  return stats;
}

export function rollUpgradeChoices(
  rng: Rng,
  counts: UpgradeCounts,
  amount = 3,
): UpgradeDef[] {
  const available = UPGRADE_DEFS.filter((def) => (counts[def.id] ?? 0) < def.maxStacks);
  return shuffle(rng, available).slice(0, amount);
}

export function xpForLevel(level: number): number {
  return 18 + Math.max(0, level - 1) * 14;
}

export function threatLevel(runTimeSeconds: number, zone: number): number {
  return 1 + Math.floor(Math.max(0, runTimeSeconds) / 60) + Math.max(0, zone - 1) * 2;
}

export function difficultyScalers(runTimeSeconds: number, zone: number): {
  hpMult: number;
  damageMult: number;
  spawnRateMult: number;
  speedMult: number;
} {
  const minutes = Math.max(0, runTimeSeconds) / 60;
  const zoneOffset = Math.max(0, zone - 1);
  return {
    hpMult: 1 + minutes * 0.16 + zoneOffset * 0.38,
    damageMult: 1 + minutes * 0.08 + zoneOffset * 0.22,
    spawnRateMult: 1 + minutes * 0.07 + zoneOffset * 0.18,
    speedMult: 1 + zoneOffset * 0.06 + Math.min(0.25, minutes * 0.006),
  };
}

export function enemyDamageWithCrit(
  baseDamage: number,
  critChance: number,
  critMult: number,
  roll: number,
): { damage: number; crit: boolean } {
  const crit = roll < critChance;
  return { damage: baseDamage * (crit ? critMult : 1), crit };
}
