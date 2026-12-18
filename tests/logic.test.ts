import { describe, expect, it } from 'vitest';
import {
  BOSS_DEF,
  ENEMY_DEFS,
  PLAYER_BASE,
  ZONES,
  getZone,
  zoneSeed,
} from '../src/game/config';
import {
  RELIC_DEFS,
  RELIC_BY_ID,
  UPGRADE_DEFS,
  UPGRADE_BY_ID,
  computeStats,
  difficultyScalers,
  enemyDamageWithCrit,
  rollUpgradeChoices,
  threatLevel,
  xpForLevel,
} from '../src/game/upgrades';
import { clamp, formatTime, mulberry32, pickOne, shuffle } from '../src/game/rng';

describe('基础配置与随机工具', () => {
  it('区域数据完整且循环可用', () => {
    expect(ZONES.map((zone) => zone.index)).toEqual([1, 2, 3]);
    expect(getZone(4).id).toBe(ZONES[0]?.id);
    expect(getZone(1).enemyWeights.crawler).toBeGreaterThan(0);
    expect(ENEMY_DEFS.crawler.hp).toBeGreaterThan(0);
    expect(BOSS_DEF.hp).toBeGreaterThan(ENEMY_DEFS.crawler.hp);
  });

  it('相同种子产生相同序列，不同种子产生不同序列', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const first = [a(), a(), a()];
    expect(first).toEqual([b(), b(), b()]);
    expect(first[0]).not.toBe(c());
  });

  it('随机辅助函数可用于洗牌和取值', () => {
    const rng = mulberry32(7);
    const shuffled = shuffle(rng, [1, 2, 3, 4, 5]);
    expect([...shuffled].sort()).toEqual([1, 2, 3, 4, 5]);
    expect([1, 2, 3]).toContain(pickOne(rng, [1, 2, 3]));
  });

  it('clamp 与 formatTime', () => {
    expect(clamp(9, 0, 5)).toBe(5);
    expect(clamp(-1, 0, 5)).toBe(0);
    expect(formatTime(0)).toBe('00:00');
    expect(formatTime(65.9)).toBe('01:05');
    expect(formatTime(3599)).toBe('59:59');
  });

  it('区域种子是确定性的', () => {
    expect(zoneSeed(1, 20261218)).toBe(zoneSeed(1, 20261218));
    expect(zoneSeed(1, 20261218)).not.toBe(zoneSeed(2, 20261218));
  });
});

describe('玩家成长计算', () => {
  it('空白升级记录等于基础属性', () => {
    const stats = computeStats({}, {});
    expect(stats).toMatchObject(PLAYER_BASE);
    expect(stats.damage).toBe(14);
    expect(stats.maxHp).toBe(120);
    expect(stats.projectiles).toBe(1);
  });

  it('强化叠加不会篡改基础配置', () => {
    const before = { ...PLAYER_BASE };
    const stats = computeStats({ overload: 5, armor: 2, split: 2, crit: 4, phase: 3, gravity: 3 }, {
      aegis: 1,
      lens: 2,
      critprism: 2,
    });
    expect(PLAYER_BASE).toEqual(before);
    expect(stats.damage).toBeGreaterThan(PLAYER_BASE.damage);
    expect(stats.maxHp).toBe(120 + 50 + 20);
    expect(stats.projectiles).toBe(3);
    expect(stats.projectileDamageMult).toBeCloseTo(0.82 ** 2, 6);
    expect(stats.critChance).toBeCloseTo(0.06 + 0.4 + 0.14, 6);
    expect(stats.critMult).toBeCloseTo(1.8 + 0.5, 6);
    expect(stats.dashCooldown).toBeCloseTo(2.2 * 0.8 ** 3, 6);
    expect(stats.pulseDamage).toBeCloseTo(45 * 1.15 ** 3, 6);
    expect(stats.pickupRadius).toBeCloseTo(6 * 1.4 ** 3 * 1.3 ** 2, 6);
    expect(stats.xpMult).toBeCloseTo(1 + 0.45 + 0.2, 6);
  });

  it('暴击率上限为 1，关键属性保持正值', () => {
    const stats = computeStats({ crit: 20 }, { critprism: 20 });
    expect(stats.critChance).toBe(1);
    expect(stats.damage).toBeGreaterThan(0);
    expect(stats.fireRate).toBeGreaterThanOrEqual(0.5);
    expect(stats.dashCooldown).toBeGreaterThanOrEqual(0.4);
    expect(stats.pulseCooldown).toBeGreaterThanOrEqual(1);
  });

  it('升级与遗物定义 id 唯一且都有关联索引', () => {
    const upgradeIds = UPGRADE_DEFS.map((def) => def.id);
    const relicIds = RELIC_DEFS.map((def) => def.id);
    expect(new Set(upgradeIds).size).toBe(upgradeIds.length);
    expect(new Set(relicIds).size).toBe(relicIds.length);
    expect(Object.keys(UPGRADE_BY_ID).sort()).toEqual([...upgradeIds].sort());
    expect(Object.keys(RELIC_BY_ID).sort()).toEqual([...relicIds].sort());
    expect(UPGRADE_DEFS.every((def) => def.maxStacks > 0)).toBe(true);
  });

  it('升级选择不重复、不超出叠层上限', () => {
    const rng = mulberry32(1234);
    const counts: Record<string, number> = {};
    for (const def of UPGRADE_DEFS) counts[def.id] = def.maxStacks;
    counts.overload = 0;
    counts.capacitor = 0;
    const choices = rollUpgradeChoices(rng, counts, 3);
    expect(choices).toHaveLength(2);
    expect(new Set(choices.map((choice) => choice.id)).size).toBe(2);
    expect(choices.map((choice) => choice.id).sort()).toEqual(['capacitor', 'overload']);
  });

  it('升级选择在可选项充足时返回三个不同项', () => {
    const choices = rollUpgradeChoices(mulberry32(99), {}, 3);
    expect(choices).toHaveLength(3);
    expect(new Set(choices.map((choice) => choice.id)).size).toBe(3);
  });
});

describe('经验与难度曲线', () => {
  it('经验阈值逐级上升', () => {
    expect(xpForLevel(1)).toBe(18);
    expect(xpForLevel(2)).toBe(32);
    expect(xpForLevel(10)).toBe(144);
    expect(xpForLevel(11)).toBeGreaterThan(xpForLevel(10));
  });

  it('威胁等级同时受时间与区域影响', () => {
    expect(threatLevel(0, 1)).toBe(1);
    expect(threatLevel(65, 1)).toBe(2);
    expect(threatLevel(0, 2)).toBe(3);
    expect(threatLevel(65, 2)).toBe(4);
    expect(threatLevel(0, 3)).toBe(5);
  });

  it('难度缩放按时间与区域增长', () => {
    expect(difficultyScalers(0, 1)).toEqual({
      hpMult: 1,
      damageMult: 1,
      spawnRateMult: 1,
      speedMult: 1,
    });
    const later = difficultyScalers(120, 2);
    expect(later.hpMult).toBeCloseTo(1.7, 6);
    expect(later.damageMult).toBeCloseTo(1.38, 6);
    expect(later.spawnRateMult).toBeCloseTo(1.32, 6);
    expect(later.speedMult).toBeCloseTo(1.072, 6);
    const laterStill = difficultyScalers(240, 3);
    expect(laterStill.hpMult).toBeGreaterThan(later.hpMult);
    expect(laterStill.damageMult).toBeGreaterThan(later.damageMult);
  });

  it('暴击骰子由阈值决定', () => {
    expect(enemyDamageWithCrit(100, 0.25, 2, 0.1)).toEqual({ damage: 200, crit: true });
    expect(enemyDamageWithCrit(100, 0.25, 2, 0.25)).toEqual({ damage: 100, crit: false });
    expect(enemyDamageWithCrit(100, 0.25, 2, 0.9)).toEqual({ damage: 100, crit: false });
  });
});
