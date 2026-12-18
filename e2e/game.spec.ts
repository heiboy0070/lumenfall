import { expect, test, type Page } from '@playwright/test';

type Snap = Record<string, any>;

async function snap(page: Page): Promise<Snap> {
  return page.evaluate(() => (window as any).__LUMENFALL__.snapshot());
}

async function debug(page: Page, method: string, ...args: unknown[]): Promise<void> {
  await page.evaluate(
    ({ methodName, methodArgs }) => (window as any).__LUMENFALL__.debug[methodName](...methodArgs),
    { methodName: method, methodArgs: args },
  );
}

function collectErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

test.describe('LUMENFALL 核心闭环', () => {
  test('标题到星门的完整流程：移动、技能、射击、升级、宝箱、暂停、重开', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);

    await page.goto('/');
    await expect(page.locator('#title-screen')).toBeVisible();
    await expect(page.locator('#loading')).toHaveClass(/is-done/);
    await expect(page.locator('#best-record')).toHaveText('尚无记录');
    await expect(page.locator('#start-button')).toBeVisible();

    await page.click('#start-button');
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    await expect(page.locator('#title-screen')).toBeHidden();
    await expect(page.locator('#hud')).toBeVisible();
    await expect.poll(async () => (await snap(page)).enemies).toBeGreaterThan(0);

    const beforeMove = (await snap(page)).player as { x: number; z: number };
    await page.keyboard.down('KeyW');
    await page.waitForTimeout(650);
    await page.keyboard.up('KeyW');
    await expect
      .poll(async () => {
        const player = (await snap(page)).player as { x: number; z: number };
        return Math.hypot(player.x - beforeMove.x, player.z - beforeMove.z);
      })
      .toBeGreaterThan(0.2);

    await page.keyboard.press('Space');
    await expect.poll(async () => (await snap(page)).dashCooldown).toBeGreaterThan(0.5);
    await page.keyboard.press('KeyE');
    await expect.poll(async () => (await snap(page)).pulseCooldown).toBeGreaterThan(0.5);

    const yawBefore = (await snap(page)).camera.yaw as number;
    await page.mouse.move(720, 500);
    await page.mouse.down({ button: 'right' });
    await page.mouse.move(900, 500, { steps: 10 });
    await page.mouse.up({ button: 'right' });
    await expect.poll(async () => (await snap(page)).camera.yaw).not.toBe(yawBefore);

    await debug(page, 'setHp', 120);
    await debug(page, 'setInvulnerable', 40);
    await debug(page, 'clearEnemies');
    await debug(page, 'teleportPlayer', 0, 0);
    await debug(page, 'spawnEnemy', 'crawler', 0, -12, false);
    await debug(page, 'aimAtNearest');
    const killsBeforeShot = (await snap(page)).kills as number;
    await page.mouse.move(720, 450);
    await page.mouse.down();
    for (let index = 0; index < 7; index++) {
      await debug(page, 'aimAtNearest');
      await page.waitForTimeout(110);
    }
    await page.mouse.up();
    await expect.poll(async () => (await snap(page)).kills, { timeout: 12_000 }).toBeGreaterThan(killsBeforeShot);

    const beforeLevel = await snap(page);
    await debug(page, 'grantXp', Math.max(1, (beforeLevel.xpToNext as number) - (beforeLevel.xp as number)));
    await expect.poll(async () => (await snap(page)).state).toBe('levelup');
    await expect(page.locator('#levelup-screen')).toBeVisible();
    const cards = page.locator('.upgrade-card');
    await expect(cards).toHaveCount(3);
    const firstCard = cards.first();
    const firstUpgradeId = (await firstCard.getAttribute('data-upgrade-id')) as string;
    const upgradesBefore = ((await snap(page)).upgrades ?? {}) as Record<string, number>;
    await firstCard.click();
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    const upgradesAfter = ((await snap(page)).upgrades ?? {}) as Record<string, number>;
    expect(upgradesAfter[firstUpgradeId]).toBe((upgradesBefore[firstUpgradeId] ?? 0) + 1);

    const chest = ((await snap(page)).chests as Array<{ x: number; z: number; opened: boolean }>).find(
      (item) => !item.opened,
    );
    expect(chest).toBeTruthy();
    await debug(page, 'teleportPlayer', chest!.x, chest!.z);
    await expect(page.locator('#interact-text')).toHaveText('打开补给箱');
    await page.keyboard.press('KeyF');
    await expect
      .poll(async () => ((await snap(page)).chests as Array<{ opened: boolean }>).filter((item) => item.opened).length)
      .toBeGreaterThan(0);
    await expect.poll(async () => Object.values((await snap(page)).relics ?? {}).length, { timeout: 12_000 }).toBeGreaterThan(0);

    const teleporter = (await snap(page)).teleporter as { x: number; z: number };
    await debug(page, 'teleportPlayer', teleporter.x, teleporter.z);
    await expect(page.locator('#interact-text')).toHaveText('启动星门');
    await page.keyboard.press('KeyF');
    await expect.poll(async () => (await snap(page)).portalActive).toBe(true);
    await expect
      .poll(async () => {
        const snapshot = await snap(page);
        return snapshot.boss?.alive === true;
      }, { timeout: 25_000 })
      .toBe(true);
    await expect(page.locator('#boss-bar')).toBeVisible();
    await debug(page, 'killBoss');
    await debug(page, 'finishCharge');
    await expect.poll(async () => (await snap(page)).teleporter?.state).toBe('ready');
    await page.keyboard.press('KeyF');
    await expect.poll(async () => (await snap(page)).zone, { timeout: 12_000 }).toBe(2);
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    await expect.poll(async () => (await snap(page)).transitioning).toBe(false);

    await page.keyboard.press('KeyP');
    await expect.poll(async () => (await snap(page)).state).toBe('paused');
    await expect(page.locator('#pause-screen')).toBeVisible();
    await page.click('#resume-button');
    await expect.poll(async () => (await snap(page)).state).toBe('playing');

    await debug(page, 'killPlayer');
    await expect.poll(async () => (await snap(page)).state).toBe('gameover');
    await expect(page.locator('#gameover-screen')).toBeVisible();
    await page.click('#gameover-restart-button');
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    const restarted = await snap(page);
    expect(restarted.zone).toBe(1);
    expect(restarted.hp).toBe(restarted.maxHp);
    expect(restarted.kills).toBe(0);

    expect(errors).toEqual([]);
  });

  test('三区胜利、无尽深入与最佳记录持久化', async ({ page }) => {
    test.setTimeout(180_000);
    const errors = collectErrors(page);

    await page.goto('/');
    await expect(page.locator('#title-screen')).toBeVisible();
    await debug(page, 'start', 20261218);
    await expect.poll(async () => (await snap(page)).state).toBe('playing');
    await debug(page, 'enterZone', 3);
    await expect.poll(async () => (await snap(page)).zone).toBe(3);
    const zone = await snap(page);
    const teleporter = zone.teleporter as { x: number; z: number };
    await debug(page, 'setHp', 120);
    await debug(page, 'setInvulnerable', 60);
    await debug(page, 'teleportPlayer', teleporter.x, teleporter.z);
    await page.keyboard.press('KeyF');
    await expect.poll(async () => (await snap(page)).portalActive).toBe(true);
    await expect
      .poll(async () => {
        const snapshot = await snap(page);
        return snapshot.boss?.alive === true;
      }, { timeout: 25_000 })
      .toBe(true);
    await debug(page, 'killBoss');
    await debug(page, 'finishCharge');
    await expect.poll(async () => (await snap(page)).teleporter?.state).toBe('ready');
    await page.keyboard.press('KeyF');
    await expect.poll(async () => (await snap(page)).state).toBe('victory');
    await expect(page.locator('#victory-screen')).toBeVisible();
    await expect(page.locator('#victory-level')).toHaveText('1');
    await page.click('#victory-continue-button');
    await expect.poll(async () => (await snap(page)).zone).toBe(4);
    await expect.poll(async () => (await snap(page)).endless).toBe(true);
    await expect.poll(async () => (await snap(page)).state).toBe('playing');

    await page.reload();
    await expect(page.locator('#title-screen')).toBeVisible();
    await expect(page.locator('#best-record')).toContainText('通关 03 区');

    expect(errors).toEqual([]);
  });
});
