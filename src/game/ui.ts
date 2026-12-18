import {
  RELIC_DEFS,
  type RelicCounts,
  type UpgradeCounts,
  type UpgradeDef,
} from './upgrades';
import { WORLD_CONFIG } from './config';
import { formatTime } from './rng';
import { iconSvg, rarityColor, rarityLabel } from './icons';

export interface UIHandlers {
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onRestart: () => void;
  onContinue: () => void;
  onMute: () => void;
  onChooseUpgrade: (id: string) => void;
}

export interface BossHudData {
  name: string;
  title: string;
  hp: number;
  maxHp: number;
}

export interface HudData {
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpToNext: number;
  zoneNumber: number;
  zoneName: string;
  objective: string;
  time: number;
  threat: number;
  kills: number;
  pulseCooldown: number;
  pulseCooldownMax: number;
  dashCooldown: number;
  dashCooldownMax: number;
  relics: RelicCounts;
  boss: BossHudData | null;
}

export interface MinimapEnemy {
  x: number;
  z: number;
  elite: boolean;
  boss: boolean;
}

export interface MinimapChest {
  x: number;
  z: number;
  opened: boolean;
}

export interface MinimapData {
  playerX: number;
  playerZ: number;
  yaw: number;
  enemies: MinimapEnemy[];
  chests: MinimapChest[];
  teleporterX: number;
  teleporterZ: number;
  teleporterState: 'idle' | 'active' | 'ready';
}

const SPEAKER_ON =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7 7 0 0 1 0 11"/></svg>';
const SPEAKER_OFF =
  '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9H4Z"/><path d="m16 9 5 6M21 9l-5 6"/></svg>';

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`缺少 UI 元素 #${id}`);
  return element as T;
}

/** 管理 HUD、菜单、卡片、小地图与全部 DOM 文案。 */
export class UI {
  private readonly app = byId<HTMLDivElement>('app');
  private readonly titleScreen = byId<HTMLElement>('title-screen');
  private readonly levelupScreen = byId<HTMLElement>('levelup-screen');
  private readonly pauseScreen = byId<HTMLElement>('pause-screen');
  private readonly victoryScreen = byId<HTMLElement>('victory-screen');
  private readonly gameoverScreen = byId<HTMLElement>('gameover-screen');
  private readonly hud = byId<HTMLElement>('hud');
  private readonly loading = byId<HTMLElement>('loading');

  private readonly levelBadge = byId<HTMLElement>('level-badge');
  private readonly hpFill = byId<HTMLElement>('hp-fill');
  private readonly hpText = byId<HTMLElement>('hp-text');
  private readonly xpFill = byId<HTMLElement>('xp-fill');
  private readonly xpText = byId<HTMLElement>('xp-text');
  private readonly zoneKicker = byId<HTMLElement>('zone-kicker');
  private readonly zoneName = byId<HTMLElement>('zone-name');
  private readonly objectiveText = byId<HTMLElement>('objective-text');
  private readonly timer = byId<HTMLElement>('timer');
  private readonly threatText = byId<HTMLElement>('threat-text');
  private readonly killText = byId<HTMLElement>('kill-text');
  private readonly pulseFill = byId<HTMLElement>('pulse-fill');
  private readonly dashFill = byId<HTMLElement>('dash-fill');
  private readonly abilityPulse = byId<HTMLElement>('ability-pulse');
  private readonly abilityDash = byId<HTMLElement>('ability-dash');
  private readonly relicCount = byId<HTMLElement>('relic-count');
  private readonly relicStrip = byId<HTMLElement>('relic-strip');
  private readonly bossBar = byId<HTMLElement>('boss-bar');
  private readonly bossName = byId<HTMLElement>('boss-name');
  private readonly bossTitle = byId<HTMLElement>('boss-title');
  private readonly bossHpText = byId<HTMLElement>('boss-hp-text');
  private readonly bossFill = byId<HTMLElement>('boss-fill');
  private readonly interactPrompt = byId<HTMLElement>('interact-prompt');
  private readonly interactText = byId<HTMLElement>('interact-text');
  private readonly crosshair = byId<HTMLElement>('crosshair');
  private readonly damageFlash = byId<HTMLElement>('damage-flash');
  private readonly minimap = byId<HTMLCanvasElement>('minimap');
  private readonly minimapContext: CanvasRenderingContext2D | null;
  private readonly zoneIntro = byId<HTMLElement>('zone-intro');
  private readonly zoneIntroKicker = byId<HTMLElement>('zone-intro-kicker');
  private readonly zoneIntroName = byId<HTMLElement>('zone-intro-name');
  private readonly zoneIntroTagline = byId<HTMLElement>('zone-intro-tagline');
  private readonly toastContainer = byId<HTMLElement>('toast-container');
  private readonly fadeLayer = byId<HTMLElement>('fade-layer');
  private readonly bestRecord = byId<HTMLElement>('best-record');
  private readonly upgradeCards = byId<HTMLElement>('upgrade-cards');
  private readonly levelupLevel = byId<HTMLElement>('levelup-level');
  private readonly startButton = byId<HTMLButtonElement>('start-button');
  private readonly pauseButton = byId<HTMLButtonElement>('pause-button');
  private readonly resumeButton = byId<HTMLButtonElement>('resume-button');
  private readonly pauseRestartButton = byId<HTMLButtonElement>('pause-restart-button');
  private readonly victoryContinueButton = byId<HTMLButtonElement>('victory-continue-button');
  private readonly victoryRestartButton = byId<HTMLButtonElement>('victory-restart-button');
  private readonly gameoverRestartButton = byId<HTMLButtonElement>('gameover-restart-button');
  private readonly muteButton = byId<HTMLButtonElement>('mute-button');
  private readonly titleMuteButton = byId<HTMLButtonElement>('title-mute-button');
  private readonly pulseIcon = byId<HTMLElement>('pulse-icon');
  private readonly dashIcon = byId<HTMLElement>('dash-icon');

  private handlers: Partial<UIHandlers> = {};
  private zoneIntroTimer: number | null = null;
  private hitMarkerTimer: number | null = null;
  private damageFlashTimer: number | null = null;
  private readonly cache = new Map<string, string>();
  private relicKey = '';
  private muted = false;

  constructor() {
    this.minimapContext = this.minimap.getContext('2d');
    this.pulseIcon.innerHTML = iconSvg('pulse');
    this.dashIcon.innerHTML = iconSvg('phase');
    this.relicStrip.innerHTML = '<span class="relic-empty">尚未发现遗物</span>';
    this.setMuted(false);

    this.startButton.addEventListener('click', () => this.handlers.onStart?.());
    this.pauseButton.addEventListener('click', () => this.handlers.onPause?.());
    this.resumeButton.addEventListener('click', () => this.handlers.onResume?.());
    this.pauseRestartButton.addEventListener('click', () => this.handlers.onRestart?.());
    this.victoryContinueButton.addEventListener('click', () => this.handlers.onContinue?.());
    this.victoryRestartButton.addEventListener('click', () => this.handlers.onRestart?.());
    this.gameoverRestartButton.addEventListener('click', () => this.handlers.onRestart?.());
    this.muteButton.addEventListener('click', () => this.handlers.onMute?.());
    this.titleMuteButton.addEventListener('click', () => this.handlers.onMute?.());
    this.upgradeCards.addEventListener('click', (event) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLButtonElement>('.upgrade-card');
      if (!target) return;
      const id = target.dataset.upgradeId;
      if (id) this.handlers.onChooseUpgrade?.(id);
    });
  }

  setHandlers(handlers: Partial<UIHandlers>): void {
    this.handlers = handlers;
  }

  hideLoading(): void {
    this.loading.classList.add('is-done');
  }

  showTitle(bestText: string): void {
    this.titleScreen.classList.remove('is-hidden');
    this.hud.classList.add('is-hidden');
    this.levelupScreen.classList.add('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.victoryScreen.classList.add('is-hidden');
    this.gameoverScreen.classList.add('is-hidden');
    this.bestRecord.textContent = bestText;
    this.app.dataset.screen = 'title';
  }

  showGame(): void {
    this.titleScreen.classList.add('is-hidden');
    this.levelupScreen.classList.add('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.victoryScreen.classList.add('is-hidden');
    this.gameoverScreen.classList.add('is-hidden');
    this.hud.classList.remove('is-hidden');
    this.app.dataset.screen = 'playing';
  }

  showLevelUp(choices: UpgradeDef[], level: number, counts: UpgradeCounts): void {
    this.levelupLevel.textContent = String(level).padStart(2, '0');
    this.upgradeCards.innerHTML = choices
      .map((choice, index) => {
        const stacks = counts[choice.id] ?? 0;
        const color = rarityColor(choice.rarity);
        const stackText =
          stacks > 0
            ? `已叠加 ${stacks} / ${choice.maxStacks}`
            : `可叠加 ${choice.maxStacks} 次`;
        return `
          <button class="upgrade-card" type="button" data-upgrade-id="${choice.id}" style="--rarity: ${color}; animation-delay: ${index * 55}ms" aria-label="选择强化：${choice.name}">
            <span class="card-index">模块 0${index + 1}</span>
            <span class="card-key">${index + 1}</span>
            <span class="upgrade-icon">${iconSvg(choice.icon)}</span>
            <h3>${choice.name}</h3>
            <p>${choice.description}</p>
            <span class="card-footer"><span class="rarity">${rarityLabel(choice.rarity)}</span><span class="stack">${stackText}</span></span>
          </button>
        `;
      })
      .join('');
    this.levelupScreen.classList.remove('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'levelup';
    const firstCard = this.upgradeCards.querySelector<HTMLButtonElement>('.upgrade-card');
    firstCard?.focus({ preventScroll: true });
  }

  hideLevelUp(): void {
    this.levelupScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'playing';
  }

  showPause(): void {
    this.pauseScreen.classList.remove('is-hidden');
    this.levelupScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'paused';
  }

  hidePause(): void {
    this.pauseScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'playing';
  }

  showVictory(data: { time: number; kills: number; level: number; relics: number }): void {
    byId<HTMLElement>('victory-time').textContent = formatTime(data.time);
    byId<HTMLElement>('victory-kills').textContent = String(data.kills);
    byId<HTMLElement>('victory-level').textContent = String(data.level);
    byId<HTMLElement>('victory-relics').textContent = String(data.relics);
    this.victoryScreen.classList.remove('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.levelupScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'victory';
  }

  showGameOver(data: { zone: number; time: number; kills: number; level: number }): void {
    byId<HTMLElement>('gameover-zone').textContent = String(data.zone).padStart(2, '0');
    byId<HTMLElement>('gameover-time').textContent = formatTime(data.time);
    byId<HTMLElement>('gameover-kills').textContent = String(data.kills);
    byId<HTMLElement>('gameover-level').textContent = String(data.level);
    this.gameoverScreen.classList.remove('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.levelupScreen.classList.add('is-hidden');
    this.app.dataset.screen = 'gameover';
  }

  hideMenus(): void {
    this.levelupScreen.classList.add('is-hidden');
    this.pauseScreen.classList.add('is-hidden');
    this.victoryScreen.classList.add('is-hidden');
    this.gameoverScreen.classList.add('is-hidden');
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const icon = muted ? SPEAKER_OFF : SPEAKER_ON;
    this.muteButton.innerHTML = icon;
    this.titleMuteButton.innerHTML = icon;
    this.muteButton.classList.toggle('is-muted', muted);
    this.titleMuteButton.classList.toggle('is-muted', muted);
    this.muteButton.setAttribute('aria-label', muted ? '取消静音' : '静音');
    this.titleMuteButton.setAttribute('aria-label', muted ? '取消静音' : '静音');
  }

  get isMuted(): boolean {
    return this.muted;
  }

  setInteractPrompt(text: string | null): void {
    if (text) {
      if (this.interactText.textContent !== text) this.interactText.textContent = text;
      this.interactPrompt.classList.remove('is-hidden');
    } else {
      this.interactPrompt.classList.add('is-hidden');
    }
  }

  flashDamage(): void {
    this.damageFlash.classList.remove('is-hit');
    // 强制重启动画。
    void this.damageFlash.offsetWidth;
    this.damageFlash.classList.add('is-hit');
    if (this.damageFlashTimer !== null) window.clearTimeout(this.damageFlashTimer);
    this.damageFlashTimer = window.setTimeout(() => {
      this.damageFlash.classList.remove('is-hit');
      this.damageFlashTimer = null;
    }, 130);
  }

  pulseHitMarker(): void {
    this.crosshair.classList.remove('is-hit');
    // 触发重排以重新播放命中反馈。
    void this.crosshair.offsetWidth;
    this.crosshair.classList.add('is-hit');
    if (this.hitMarkerTimer !== null) window.clearTimeout(this.hitMarkerTimer);
    this.hitMarkerTimer = window.setTimeout(() => {
      this.crosshair.classList.remove('is-hit');
      this.hitMarkerTimer = null;
    }, 140);
  }

  flashZone(zoneNumber: number, zoneName: string, tagline: string): void {
    this.zoneIntroKicker.textContent = `SECTOR ${String(zoneNumber).padStart(2, '0')}`;
    this.zoneIntroName.textContent = zoneName;
    this.zoneIntroTagline.textContent = tagline;
    this.zoneIntro.classList.add('is-visible');
    if (this.zoneIntroTimer !== null) window.clearTimeout(this.zoneIntroTimer);
    this.zoneIntroTimer = window.setTimeout(() => {
      this.zoneIntro.classList.remove('is-visible');
      this.zoneIntroTimer = null;
    }, 2600);
  }

  toast(text: string, iconName?: Parameters<typeof iconSvg>[0]): void {
    const toast = document.createElement('div');
    toast.className = 'toast';
    toast.innerHTML = `${iconName ? iconSvg(iconName) : ''}<span>${text}</span>`;
    this.toastContainer.appendChild(toast);
    while (this.toastContainer.children.length > 4) {
      this.toastContainer.firstElementChild?.remove();
    }
    window.setTimeout(() => {
      toast.classList.add('is-leaving');
      window.setTimeout(() => toast.remove(), 260);
    }, 2400);
  }

  fade(on: boolean): void {
    this.fadeLayer.classList.toggle('is-visible', on);
  }

  updateHud(data: HudData): void {
    const hpRatio = data.maxHp > 0 ? Math.max(0, Math.min(1, data.hp / data.maxHp)) : 0;
    const xpRatio = data.xpToNext > 0 ? Math.max(0, Math.min(1, data.xp / data.xpToNext)) : 0;
    this.setText('hp-text', this.hpText, `${Math.ceil(data.hp)} / ${Math.ceil(data.maxHp)}`);
    this.setBar('hp-fill', this.hpFill, hpRatio);
    this.setText('level-badge', this.levelBadge, String(data.level).padStart(2, '0'));
    this.setText('xp-text', this.xpText, `${Math.floor(data.xp)} / ${Math.ceil(data.xpToNext)}`);
    this.setBar('xp-fill', this.xpFill, xpRatio);
    this.setText('zone-kicker', this.zoneKicker, `SECTOR ${String(data.zoneNumber).padStart(2, '0')}`);
    this.setText('zone-name', this.zoneName, data.zoneName);
    this.setText('objective-text', this.objectiveText, data.objective);
    this.setText('timer', this.timer, formatTime(data.time));
    this.setText('threat-text', this.threatText, `T${data.threat}`);
    this.setText('kill-text', this.killText, String(data.kills));

    const pulseReady = Math.max(0, Math.min(1, 1 - data.pulseCooldown / Math.max(0.001, data.pulseCooldownMax)));
    const dashReady = Math.max(0, Math.min(1, 1 - data.dashCooldown / Math.max(0.001, data.dashCooldownMax)));
    this.setBar('pulse-fill', this.pulseFill, pulseReady);
    this.setBar('dash-fill', this.dashFill, dashReady);
    this.abilityPulse.classList.toggle('is-ready', data.pulseCooldown <= 0.05);
    this.abilityDash.classList.toggle('is-ready', data.dashCooldown <= 0.05);

    this.updateRelics(data.relics);

    if (data.boss) {
      this.bossBar.classList.remove('is-hidden');
      this.setText('boss-name', this.bossName, data.boss.name);
      this.setText('boss-title', this.bossTitle, data.boss.title);
      this.setText('boss-hp-text', this.bossHpText, `${Math.ceil(data.boss.hp)} / ${Math.ceil(data.boss.maxHp)}`);
      this.setBar('boss-fill', this.bossFill, data.boss.maxHp > 0 ? data.boss.hp / data.boss.maxHp : 0);
    } else {
      this.bossBar.classList.add('is-hidden');
    }
  }

  drawMinimap(data: MinimapData): void {
    const context = this.minimapContext;
    if (!context) return;
    const size = 160;
    const center = size / 2;
    const mapRadius = 69;
    const scale = mapRadius / WORLD_CONFIG.playRadius;
    context.setTransform(2, 0, 0, 2, 0, 0);
    context.clearRect(0, 0, size, size);
    context.save();
    context.beginPath();
    context.arc(center, center, mapRadius + 4, 0, Math.PI * 2);
    context.clip();

    const background = context.createRadialGradient(center, center, 10, center, center, mapRadius + 4);
    background.addColorStop(0, 'rgba(18, 47, 54, 0.9)');
    background.addColorStop(1, 'rgba(4, 11, 20, 0.94)');
    context.fillStyle = background;
    context.fillRect(0, 0, size, size);

    context.strokeStyle = 'rgba(98, 247, 229, 0.12)';
    context.lineWidth = 0.7;
    for (const radius of [20, 40, 60]) {
      context.beginPath();
      context.arc(center, center, radius, 0, Math.PI * 2);
      context.stroke();
    }
    context.beginPath();
    context.moveTo(center, 4);
    context.lineTo(center, size - 4);
    context.moveTo(4, center);
    context.lineTo(size - 4, center);
    context.stroke();

    const mapX = (x: number): number => center + x * scale;
    const mapY = (z: number): number => center + z * scale;

    const teleporterColor =
      data.teleporterState === 'ready'
        ? '#8ef7a4'
        : data.teleporterState === 'active'
          ? '#ffb45e'
          : '#62f7e5';
    const tx = mapX(data.teleporterX);
    const ty = mapY(data.teleporterZ);
    context.save();
    context.translate(tx, ty);
    context.rotate(Math.PI / 4);
    context.strokeStyle = teleporterColor;
    context.lineWidth = 1.6;
    context.strokeRect(-4.5, -4.5, 9, 9);
    context.restore();

    for (const chest of data.chests) {
      context.fillStyle = chest.opened ? 'rgba(255, 180, 94, 0.25)' : '#ffb45e';
      context.fillRect(mapX(chest.x) - 2.5, mapY(chest.z) - 2.5, 5, 5);
    }

    for (const enemy of data.enemies) {
      const x = mapX(enemy.x);
      const y = mapY(enemy.z);
      if (enemy.boss) {
        context.fillStyle = '#ff7a2f';
        context.beginPath();
        context.arc(x, y, 4.2, 0, Math.PI * 2);
        context.fill();
      } else {
        context.fillStyle = enemy.elite ? '#ffd27a' : 'rgba(255, 93, 108, 0.88)';
        context.beginPath();
        context.arc(x, y, enemy.elite ? 2.7 : 1.8, 0, Math.PI * 2);
        context.fill();
      }
    }

    const px = mapX(data.playerX);
    const py = mapY(data.playerZ);
    const forwardX = -Math.sin(data.yaw);
    const forwardZ = -Math.cos(data.yaw);
    const rightX = -forwardZ;
    const rightZ = forwardX;
    context.fillStyle = '#f4f7fb';
    context.beginPath();
    context.moveTo(px + forwardX * 2 + rightX * 3, py + forwardZ * 2 + rightZ * 3);
    context.lineTo(px + forwardX * 9, py + forwardZ * 9);
    context.lineTo(px + forwardX * 2 - rightX * 3, py + forwardZ * 2 - rightZ * 3);
    context.closePath();
    context.fill();
    context.strokeStyle = 'rgba(98, 247, 229, 0.9)';
    context.lineWidth = 0.8;
    context.stroke();
    context.restore();
  }

  private updateRelics(relics: RelicCounts): void {
    const entries = RELIC_DEFS.filter((def) => (relics[def.id] ?? 0) > 0);
    const key = entries.map((def) => `${def.id}:${relics[def.id]}`).join('|');
    const total = entries.reduce((sum, def) => sum + (relics[def.id] ?? 0), 0);
    this.setText('relic-count', this.relicCount, String(total));
    if (key === this.relicKey) return;
    this.relicKey = key;
    if (entries.length === 0) {
      this.relicStrip.innerHTML = '<span class="relic-empty">尚未发现遗物</span>';
      return;
    }
    this.relicStrip.innerHTML = entries
      .map((def) => {
        const count = relics[def.id] ?? 0;
        const tooltip = `${def.name} ×${count} — ${def.description}`;
        const color = rarityColor(def.rarity);
        return `<span class="relic-chip" style="color: ${color}; border-color: ${color}44; background: ${color}11" title="${tooltip}">${iconSvg(def.icon)}<b>${count}</b></span>`;
      })
      .join('');
  }

  private setText(key: string, element: HTMLElement, value: string): void {
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    element.textContent = value;
  }

  private setBar(key: string, element: HTMLElement, ratio: number): void {
    const value = Math.max(0, Math.min(1, ratio)).toFixed(3);
    if (this.cache.get(key) === value) return;
    this.cache.set(key, value);
    element.style.transform = `scaleX(${value})`;
  }
}
