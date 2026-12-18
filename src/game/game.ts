import * as THREE from 'three';
import {
  GAME_CONFIG,
  PLAYER_BASE,
  WORLD_CONFIG,
  getZone,
  zoneSeed,
  type EnemyKind,
  type ZoneDef,
} from './config';
import {
  computeStats,
  difficultyScalers,
  rollUpgradeChoices,
  threatLevel,
  xpForLevel,
  RELIC_DEFS,
  UPGRADE_BY_ID,
  type RelicCounts,
  type UpgradeCounts,
  type UpgradeDef,
} from './upgrades';
import { clamp, formatTime, mulberry32, randRange, type Rng } from './rng';
import { World } from './world';
import { Teleporter } from './teleporter';
import { Player } from './player';
import {
  EnemyManager,
  type Enemy,
  type EnemyUpdateContext,
} from './enemies';
import { ProjectileManager, type ProjectileContext } from './projectiles';
import { PickupManager } from './pickups';
import { Effects } from './effects';
import { Input } from './input';
import { AudioEngine } from './audio';
import { UI } from './ui';

export type GameState = 'title' | 'playing' | 'levelup' | 'paused' | 'victory' | 'gameover';

interface BestRecord {
  zone: number;
  kills: number;
  time: number;
  level: number;
  cleared: boolean;
}

const BEST_KEY = 'lumenfall.best.v2';

function isBetterRecord(candidate: BestRecord, current: BestRecord | null): boolean {
  if (!current) return true;
  if (candidate.cleared !== current.cleared) return candidate.cleared;
  if (candidate.cleared) {
    if (candidate.time !== current.time) return candidate.time < current.time;
    if (candidate.kills !== current.kills) return candidate.kills > current.kills;
    return candidate.zone > current.zone;
  }
  if (candidate.zone !== current.zone) return candidate.zone > current.zone;
  if (candidate.kills !== current.kills) return candidate.kills > current.kills;
  return candidate.time < current.time;
}

/** LUMENFALL 主循环、状态机、战斗、成长、星门与区域流程。 */
export class Game {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly world: World;
  private readonly player: Player;
  private readonly enemies: EnemyManager;
  private readonly projectiles: ProjectileManager;
  private readonly effects: Effects;
  private readonly input: Input;
  private readonly audio = new AudioEngine();
  private readonly ui: UI;
  private pickups: PickupManager | null = null;
  private teleporter: Teleporter | null = null;

  private state: GameState = 'title';
  private zone = 1;
  private runSeed: number = GAME_CONFIG.initialRunSeed;
  private rng: Rng = mulberry32(GAME_CONFIG.initialRunSeed);
  private runTime = 0;
  private kills = 0;
  private level = 1;
  private xp = 0;
  private pendingLevelUps = 0;
  private upgradeCounts: UpgradeCounts = {};
  private relicCounts: RelicCounts = {};
  private endless = false;
  private currentChoices: UpgradeDef[] = [];

  private cameraYaw = 0;
  private cameraPitch = 0.06;
  private cameraShake = 0;
  private elapsed = 0;
  private lastTimestamp = 0;
  private started = false;

  private spawnTimer = 0;
  private portalActive = false;
  private portalCharge = 0;
  private bossSpawnTimer = 0;
  private bossSpawned = false;
  private bossDefeated = false;

  private transitioning = false;
  private transitionPhase: 'out' | 'in' | 'none' = 'none';
  private transitionTimer = 0;
  private pendingZone = 2;

  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly cameraTarget = new THREE.Vector3();
  private readonly cameraLook = new THREE.Vector3();
  private readonly cameraDesired = new THREE.Vector3();
  private readonly aimDir = new THREE.Vector3();
  private readonly aimRight = new THREE.Vector3();
  private readonly aimPoint = new THREE.Vector3();
  private readonly muzzlePos = new THREE.Vector3();
  private readonly shotDir = new THREE.Vector3();
  private readonly tempPos = new THREE.Vector3();
  private readonly tempCenter = new THREE.Vector3();

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: false,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.16;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    this.camera = new THREE.PerspectiveCamera(62, 1, 0.1, 520);
    this.camera.position.set(0, 7, 24);

    this.world = new World(this.scene);
    this.player = new Player(this.scene);
    this.enemies = new EnemyManager(this.scene, getZone(1));
    this.projectiles = new ProjectileManager(this.scene);
    const damageLayer = document.getElementById('damage-layer');
    if (!damageLayer) throw new Error('缺少 #damage-layer');
    this.effects = new Effects(this.scene, damageLayer);
    this.input = new Input(canvas);
    this.ui = new UI();
    this.ui.setMuted(this.audio.isMuted);

    this.ui.setHandlers({
      onStart: () => this.startRun(),
      onPause: () => this.pause(),
      onResume: () => this.resume(),
      onRestart: () => this.startRun(),
      onContinue: () => this.continueEndless(),
      onMute: () => this.toggleMute(),
      onChooseUpgrade: (id) => this.chooseUpgrade(id),
    });

    this.input.onPointerLockChange = (locked) => {
      if (!locked && this.state === 'playing') this.pause();
    };
    canvas.addEventListener('click', () => {
      if (this.state === 'playing') this.input.requestPointerLock();
    });
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'playing') this.pause();
    });
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.loadTitleScene();
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.lastTimestamp = performance.now();
    this.render();
    this.ui.hideLoading();
    requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number): void => {
    const dt =
      this.lastTimestamp === 0
        ? 0.016
        : Math.min(0.05, Math.max(0.0001, (now - this.lastTimestamp) / 1000));
    this.lastTimestamp = now;
    this.update(dt);
    this.render();
    requestAnimationFrame(this.frame);
  };

  private update(dt: number): void {
    this.elapsed += dt;
    this.world.update(dt, this.elapsed);
    this.handleGlobalKeys();
    const look = this.input.consumeLook();
    try {
      if (this.state === 'title') {
        this.updateTitleCamera();
        return;
      }

      if (this.state === 'playing') {
        if (!this.transitioning) {
          this.cameraYaw -= look.x * 0.0022;
          this.cameraPitch = clamp(this.cameraPitch - look.y * 0.0022, -0.38, 0.55);
        }
        if (this.transitioning) {
          this.updateTransition(dt);
          this.updateCamera(dt);
        } else {
          this.updatePlay(dt);
        }
        return;
      }

      if (this.state === 'levelup') {
        this.handleLevelUpKeys();
        if (this.state === 'levelup') this.refreshUi();
        else this.updateCamera(dt);
        return;
      }

      if (this.state === 'paused') {
        if (this.input.wasPressed('Escape', 'KeyP')) this.resume();
        this.updateCamera(dt);
        return;
      }

      this.updateCamera(dt);
    } finally {
      this.input.endFrame();
    }
  }

  private updatePlay(dt: number): void {
    if (this.input.wasPressed('Escape', 'KeyP')) {
      this.pause();
      return;
    }

    this.runTime += dt;
    const movement = this.player.updateMovement(dt, this.input, this.world, this.cameraYaw);
    if (movement.dashStarted) {
      this.audio.play('dash');
      this.player.getCenterPosition(this.tempCenter);
      this.effects.spawnBurst(this.tempCenter, this.world.getZone().colors.accent, 12, {
        speed: 5.5,
        size: 0.14,
        life: 0.38,
        gravity: -2,
        upward: -0.2,
      });
      this.cameraShake = Math.min(1, this.cameraShake + 0.16);
    }

    this.updateCamera(dt);
    this.handleShooting();
    this.handlePulse();
    this.handleInteraction();

    if (this.state !== 'playing' || this.transitioning) {
      this.refreshUi();
      return;
    }

    this.updatePortal(dt);
    this.updateSpawning(dt);
    this.enemies.update(dt, this.getEnemyContext());
    this.projectiles.update(dt, this.getProjectileContext());
    this.pickups?.update(
      dt,
      this.elapsed,
      this.player,
      (value) => this.grantXp(value),
      (relicId) => this.applyRelic(relicId),
    );
    this.teleporter?.update(dt, this.elapsed);
    this.effects.update(dt, this.camera, window.innerWidth, window.innerHeight);
    this.cameraShake = Math.max(0, this.cameraShake - dt * 2.4);

    if (!this.player.alive) {
      this.gameOver();
      this.refreshUi();
      return;
    }

    if (this.pendingLevelUps > 0) this.openLevelUp();
    this.refreshUi();
  }

  private updateTransition(dt: number): void {
    if (this.transitionPhase === 'none') return;
    this.transitionTimer -= dt;
    if (this.transitionPhase === 'out' && this.transitionTimer <= 0) {
      this.zone = this.pendingZone;
      this.loadZone(this.zone);
      this.player.heal(this.player.maxHp * GAME_CONFIG.zoneHealPct);
      this.player.invulnerability = Math.max(this.player.invulnerability, 1.2);
      this.transitionPhase = 'in';
      this.transitionTimer = 0.55;
      this.ui.fade(false);
      this.refreshUi();
    } else if (this.transitionPhase === 'in' && this.transitionTimer <= 0) {
      this.transitioning = false;
      this.transitionPhase = 'none';
    }
  }

  private updateTitleCamera(): void {
    const angle = this.elapsed * 0.035 + 0.55;
    this.camera.position.set(Math.cos(angle) * 38, 14.8 + Math.sin(this.elapsed * 0.07) * 0.4, Math.sin(angle) * 38);
    this.camera.lookAt(0, 6.8, -3);
    this.camera.updateMatrixWorld();
  }

  private updateCamera(dt: number): void {
    if (this.state === 'title') {
      this.updateTitleCamera();
      return;
    }
    const pitch = this.cameraPitch;
    const cosPitch = Math.cos(pitch);
    this.forward.set(
      -Math.sin(this.cameraYaw) * cosPitch,
      Math.sin(pitch),
      -Math.cos(this.cameraYaw) * cosPitch,
    );
    this.right.set(Math.cos(this.cameraYaw), 0, -Math.sin(this.cameraYaw));
    this.player.getCenterPosition(this.cameraTarget);
    this.cameraDesired
      .copy(this.cameraTarget)
      .addScaledVector(this.forward, -6.6)
      .addScaledVector(this.right, 0.8);
    this.cameraDesired.y += 0.85;
    const terrainFloor = this.world.heightAt(this.cameraDesired.x, this.cameraDesired.z) + 0.45;
    if (this.cameraDesired.y < terrainFloor) this.cameraDesired.y = terrainFloor;
    this.camera.position.copy(this.cameraDesired);
    this.cameraLook.copy(this.cameraTarget).addScaledVector(this.forward, 22);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(this.cameraLook);
    if (this.cameraShake > 0) {
      const strength = this.cameraShake;
      this.camera.position.x += (Math.random() * 2 - 1) * strength * 0.24;
      this.camera.position.y += (Math.random() * 2 - 1) * strength * 0.18;
      this.camera.position.z += (Math.random() * 2 - 1) * strength * 0.24;
      this.camera.rotation.z += (Math.random() * 2 - 1) * strength * 0.006;
    }
    this.camera.updateMatrixWorld();
    void dt;
  }

  /** 调试用：让当前相机中心射线精确穿过目标点（不改变正常玩法中的相机逻辑）。 */
  private aimCameraAtPoint(x: number, y: number, z: number): void {
    this.cameraShake = 0;
    this.tempPos.set(x, y, z);
    let yaw = Math.atan2(
      -(x - this.player.group.position.x),
      -(z - this.player.group.position.z),
    );
    let pitch = 0;
    for (let iteration = 0; iteration < 12; iteration++) {
      this.cameraYaw = yaw;
      this.cameraPitch = clamp(pitch, -0.38, 0.55);
      this.updateCamera(0);
      this.camera.getWorldDirection(this.aimDir);
      const actualYaw = Math.atan2(-this.aimDir.x, -this.aimDir.z);
      const actualPitch = Math.asin(clamp(this.aimDir.y, -1, 1));
      this.tempCenter.copy(this.tempPos).sub(this.camera.position);
      const distance = this.tempCenter.length();
      if (distance < 0.0001) break;
      this.tempCenter.multiplyScalar(1 / distance);
      const desiredYaw = Math.atan2(-this.tempCenter.x, -this.tempCenter.z);
      const desiredPitch = Math.asin(clamp(this.tempCenter.y, -1, 1));
      let yawError = desiredYaw - actualYaw;
      while (yawError > Math.PI) yawError -= Math.PI * 2;
      while (yawError < -Math.PI) yawError += Math.PI * 2;
      const pitchError = desiredPitch - actualPitch;
      yaw += yawError;
      pitch = clamp(pitch + pitchError, -0.38, 0.55);
      if (Math.abs(yawError) < 0.0003 && Math.abs(pitchError) < 0.0003) break;
    }
    this.cameraYaw = yaw;
    this.cameraPitch = clamp(pitch, -0.38, 0.55);
    this.updateCamera(0);
  }

  private handleShooting(): void {
    if (!this.input.mouseLeft) return;
    if (!this.player.tryShoot()) return;
    this.audio.play('shoot');
    this.cameraShake = Math.min(1, this.cameraShake + 0.035);

    this.player.getMuzzleWorldPosition(this.muzzlePos);
    this.camera.getWorldDirection(this.aimDir);
    this.aimPoint.copy(this.camera.position).addScaledVector(this.aimDir, 90);
    this.aimDir.copy(this.aimPoint).sub(this.muzzlePos).normalize();
    this.aimRight.setFromMatrixColumn(this.camera.matrixWorld, 0).normalize();
    const count = Math.max(1, Math.round(this.player.stats.projectiles));
    for (let i = 0; i < count; i++) {
      this.shotDir.copy(this.aimDir);
      if (count > 1) {
        const spread = (i - (count - 1) / 2) * 0.05;
        this.shotDir.addScaledVector(this.aimRight, spread).normalize();
      } else {
        this.shotDir.x += (this.rng() - 0.5) * 0.005;
        this.shotDir.y += (this.rng() - 0.5) * 0.005;
        this.shotDir.normalize();
      }
      const crit = this.rng() < this.player.stats.critChance;
      const damage =
        this.player.stats.damage *
        this.player.stats.projectileDamageMult *
        (crit ? this.player.stats.critMult : 1);
      this.projectiles.spawnFriendly(this.muzzlePos, this.shotDir, damage, crit, this.player.stats.pierce);
    }
  }

  private handlePulse(): void {
    if (!this.input.wasPressed('KeyE')) return;
    if (!this.player.tryPulse()) return;
    this.audio.play('pulse');
    this.cameraShake = Math.min(1, this.cameraShake + 0.35);
    this.player.getCenterPosition(this.tempCenter);
    this.tempCenter.y -= 0.7;
    this.effects.spawnRing(this.tempCenter, this.world.getZone().colors.accent, this.player.stats.pulseRadius, 0.55, 0.9);
    this.effects.spawnBurst(this.tempCenter, this.world.getZone().colors.accent, 28, {
      speed: 8,
      size: 0.2,
      life: 0.55,
      gravity: -3,
      upward: 0.15,
    });
    const targets = [...this.enemies.enemies];
    for (const enemy of targets) {
      if (!enemy.alive) continue;
      const distance = Math.hypot(
        enemy.group.position.x - this.player.group.position.x,
        enemy.group.position.z - this.player.group.position.z,
      );
      if (distance > this.player.stats.pulseRadius + enemy.radius) continue;
      this.tempPos.set(
        enemy.group.position.x,
        enemy.group.position.y + enemy.centerOffset,
        enemy.group.position.z,
      );
      const multiplier = enemy.boss || enemy.elite ? this.player.stats.bossDamageMult : 1;
      this.damageEnemy(enemy, this.player.stats.pulseDamage * multiplier, false, this.tempPos);
    }
  }

  private handleInteraction(): void {
    if (!this.input.wasPressed('KeyF')) return;
    if (this.pickups) {
      const chest = this.pickups.getNearestChest(this.player.group.position, 4.4);
      if (chest) {
        const relicId = this.pickRandomRelicId();
        if (this.pickups.openChest(chest, relicId)) {
          this.audio.play('chest');
          this.effects.spawnRing(chest.position, this.world.getZone().colors.accent, 3.8, 0.45, 0.65);
          this.cameraShake = Math.min(1, this.cameraShake + 0.12);
        }
        return;
      }
    }
    if (!this.teleporter) return;
    const distance = Math.hypot(
      this.player.group.position.x - this.teleporter.position.x,
      this.player.group.position.z - this.teleporter.position.z,
    );
    if (distance > 6.2) return;
    if (this.teleporter.currentState === 'idle') {
      this.activatePortal();
    } else if (this.teleporter.currentState === 'ready') {
      if (this.isFinalPortal) this.triggerVictory();
      else this.advanceZone();
    }
  }

  private activatePortal(): void {
    if (!this.teleporter || this.portalActive) return;
    this.portalActive = true;
    this.portalCharge = GAME_CONFIG.portalChargeSeconds;
    this.bossSpawnTimer = GAME_CONFIG.bossSpawnDelay;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.teleporter.setState('active');
    this.teleporter.setCharge(1);
    this.audio.play('portal');
    this.cameraShake = Math.min(1, this.cameraShake + 0.45);
    this.tempPos.copy(this.teleporter.position);
    this.tempPos.y += 0.25;
    this.effects.spawnRing(this.tempPos, this.world.getZone().colors.accent, 8.5, 0.9, 0.85);
    this.ui.toast('星门启动 · 守门者正在接近', 'phase');
  }

  private updatePortal(dt: number): void {
    if (!this.portalActive || !this.teleporter) return;
    if (!this.bossSpawned) {
      this.bossSpawnTimer -= dt;
      if (this.bossSpawnTimer <= 0) {
        this.spawnBoss();
        this.bossSpawned = true;
      }
    }
    this.portalCharge = Math.max(0, this.portalCharge - dt);
    this.teleporter.setCharge(1 - this.portalCharge / Math.max(1, GAME_CONFIG.portalChargeSeconds));
    if (this.bossDefeated && this.portalCharge <= 0) this.markPortalReady();
  }

  private markPortalReady(): void {
    if (!this.teleporter || this.teleporter.currentState === 'ready') return;
    this.teleporter.setState('ready');
    this.audio.play('portal');
    this.cameraShake = Math.min(1, this.cameraShake + 0.3);
    this.tempPos.copy(this.teleporter.position);
    this.tempPos.y += 0.25;
    this.effects.spawnRing(this.tempPos, 0x8ef7a4, 10, 1.0, 0.8);
    this.ui.toast(this.isFinalPortal ? '星门稳定 · 完成远征' : '星门稳定 · 前往下一区域', 'pulse');
  }

  private spawnBoss(): void {
    if (!this.teleporter) return;
    const point = this.findSpawnPoint(this.teleporter.position.x, this.teleporter.position.z, 12, 17);
    const scalers = difficultyScalers(this.runTime, this.zone);
    const boss = this.enemies.spawnBoss(point.x, point.z, {
      hpMult: scalers.hpMult * 1.18,
      damageMult: scalers.damageMult,
      speedMult: scalers.speedMult,
    }, this.world);
    this.audio.play('boss');
    this.cameraShake = Math.min(1.2, this.cameraShake + 0.65);
    this.tempPos.set(boss.group.position.x, boss.group.position.y + 0.2, boss.group.position.z);
    this.effects.spawnRing(this.tempPos, this.world.getZone().colors.bossAccent, 9, 1.0, 0.9);
    this.ui.toast('守门者降临', 'hunter');
  }

  private updateSpawning(dt: number): void {
    if (this.transitioning || !this.pickups) return;
    const scalers = difficultyScalers(this.runTime, this.zone);
    const portalBoost = this.portalActive ? (this.bossDefeated ? 1.2 : 1.7) : 1;
    const maxEnemies = GAME_CONFIG.maxEnemies + (this.portalActive ? 10 : 0);
    this.spawnTimer -= dt;
    if (this.spawnTimer > 0) return;
    this.spawnTimer = Math.max(
      0.34,
      (GAME_CONFIG.baseSpawnInterval / Math.max(0.2, scalers.spawnRateMult)) / portalBoost,
    );
    if (this.enemies.aliveCount >= maxEnemies) return;

    const kind = this.chooseEnemyKind();
    const eliteChance =
      0.045 +
      Math.min(0.12, (this.zone - 1) * 0.018) +
      Math.min(0.06, (this.runTime / 1500) * 0.06) +
      (this.portalActive ? 0.04 : 0);
    const elite = this.rng() < Math.min(0.28, eliteChance);
    const point = this.findSpawnPoint(
      this.player.group.position.x,
      this.player.group.position.z,
      WORLD_CONFIG.spawnMin,
      WORLD_CONFIG.spawnMax,
    );
    this.enemies.spawn(kind, elite, point.x, point.z, scalers, this.world);

    if (this.runTime > 150 && this.enemies.aliveCount < maxEnemies && this.rng() < 0.55) {
      const second = this.findSpawnPoint(
        this.player.group.position.x,
        this.player.group.position.z,
        WORLD_CONFIG.spawnMin,
        WORLD_CONFIG.spawnMax,
      );
      this.enemies.spawn(this.chooseEnemyKind(), false, second.x, second.z, scalers, this.world);
    }
  }

  private spawnInitialEnemies(): void {
    if (!this.pickups) return;
    const scalers = difficultyScalers(this.runTime, this.zone);
    for (let i = 0; i < GAME_CONFIG.initialEnemies; i++) {
      const point = this.findSpawnPoint(
        this.player.group.position.x,
        this.player.group.position.z,
        21,
        33,
      );
      this.enemies.spawn(this.chooseEnemyKind(), false, point.x, point.z, scalers, this.world);
    }
  }

  private summonAdds(count: number, x: number, z: number): void {
    if (!this.pickups) return;
    const maxEnemies = GAME_CONFIG.maxEnemies + (this.portalActive ? 10 : 0);
    const scalers = difficultyScalers(this.runTime, this.zone);
    for (let i = 0; i < count; i++) {
      if (this.enemies.aliveCount >= maxEnemies) break;
      const point = this.findSpawnPoint(x, z, 4.5, 9);
      this.enemies.spawn('crawler', this.rng() < 0.12, point.x, point.z, scalers, this.world);
    }
  }

  private findSpawnPoint(centerX: number, centerZ: number, minRadius: number, maxRadius: number): { x: number; z: number } {
    for (let attempt = 0; attempt < 28; attempt++) {
      const angle = this.rng() * Math.PI * 2;
      const radius = randRange(this.rng, minRadius, maxRadius);
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;
      if (Math.hypot(x, z) <= WORLD_CONFIG.playRadius - 4) return { x, z };
    }
    const angle = this.rng() * Math.PI * 2;
    const radius = this.rng() * (WORLD_CONFIG.playRadius - 8);
    return { x: Math.cos(angle) * radius, z: Math.sin(angle) * radius };
  }

  private chooseEnemyKind(): EnemyKind {
    const weights = getZone(this.zone).enemyWeights;
    const roll = this.rng();
    if (roll < weights.crawler) return 'crawler';
    if (roll < weights.crawler + weights.spitter) return 'spitter';
    return 'wisp';
  }

  private getEnemyContext(): EnemyUpdateContext {
    return {
      player: this.player,
      world: this.world,
      elapsed: this.elapsed,
      spawnBullet: (origin, direction, damage, speed, radius, boss) =>
        this.projectiles.spawnEnemy(origin, direction, damage, speed, radius, 4.6, boss),
      damagePlayer: (amount) => this.damagePlayer(amount),
      onBossSlam: (position, radius) => this.onBossSlam(position, radius),
      summonAdds: (count, x, z) => this.summonAdds(count, x, z),
    };
  }

  private getProjectileContext(): ProjectileContext {
    return {
      enemies: this.enemies.enemies,
      player: this.player,
      world: this.world,
      onEnemyHit: (enemy, damage, crit, hitPoint) =>
        this.damageEnemyWithStats(enemy, damage, crit, hitPoint),
      onPlayerHit: (damage) => this.damagePlayer(damage),
      onTerrainHit: (position, friendly) => {
        if (this.rng() > 0.45) return;
        this.effects.spawnBurst(position, friendly ? this.world.getZone().colors.accent : 0xff6a63, 2, {
          speed: 2.6,
          size: 0.1,
          life: 0.25,
          gravity: -4,
          upward: 0.1,
        });
      },
    };
  }

  private damageEnemyWithStats(enemy: Enemy, damage: number, crit: boolean, hitPoint: THREE.Vector3): void {
    const multiplier = enemy.boss || enemy.elite ? this.player.stats.bossDamageMult : 1;
    this.damageEnemy(enemy, damage * multiplier, crit, hitPoint);
  }

  private damageEnemy(enemy: Enemy, damage: number, crit: boolean, hitPoint: THREE.Vector3): void {
    const result = this.enemies.damageEnemy(enemy, damage);
    if (result.actual <= 0) return;
    this.tempCenter.set(
      enemy.group.position.x,
      enemy.group.position.y + enemy.centerOffset,
      enemy.group.position.z,
    );
    const variant = enemy.boss ? 'boss' : crit ? 'crit' : 'enemy';
    this.effects.spawnDamageNumber(this.tempCenter, String(Math.round(result.actual)), variant);
    this.effects.spawnBurst(
      hitPoint,
      this.world.getZone().colors.enemyAccent,
      crit ? 7 : 3,
      { speed: 4.5, size: 0.11, life: 0.26, gravity: -5, upward: 0.08 },
    );
    this.audio.play('hit');
    this.ui.pulseHitMarker();
    if (result.killed) this.handleKill(enemy);
  }

  private handleKill(enemy: Enemy): void {
    this.kills += 1;
    const colors = this.world.getZone().colors;
    this.tempCenter.set(
      enemy.group.position.x,
      enemy.group.position.y + enemy.centerOffset,
      enemy.group.position.z,
    );
    this.audio.play(enemy.boss ? 'boss' : 'kill');
    this.cameraShake = Math.min(1.2, this.cameraShake + (enemy.boss ? 0.9 : enemy.elite ? 0.28 : 0.12));
    this.effects.spawnBurst(this.tempCenter, enemy.boss ? colors.bossAccent : colors.enemyAccent, enemy.boss ? 52 : enemy.elite ? 22 : 13, {
      speed: enemy.boss ? 12 : 6.5,
      size: enemy.boss ? 0.3 : 0.18,
      life: enemy.boss ? 0.95 : 0.55,
      gravity: -6,
      upward: 0.25,
    });
    this.effects.spawnRing(
      this.tempPos.set(enemy.group.position.x, enemy.group.position.y + 0.1, enemy.group.position.z),
      enemy.boss ? colors.bossAccent : colors.enemyAccent,
      enemy.boss ? 12 : enemy.elite ? 4.8 : 2.8,
      enemy.boss ? 0.9 : 0.4,
      enemy.boss ? 0.9 : 0.55,
    );
    if (this.player.stats.lifesteal > 0) {
      const healed = this.player.heal(this.player.stats.lifesteal);
      if (healed > 0) {
        this.player.getCenterPosition(this.tempPos);
        this.tempPos.y += 0.7;
        this.effects.spawnDamageNumber(this.tempPos, `+${Math.round(healed)}`, 'heal');
      }
    }
    this.pickups?.spawnXp(enemy.group.position, enemy.xp);
    if (enemy.elite && this.pickups && this.rng() < 0.5) {
      this.pickups.spawnRelic(enemy.group.position, this.pickRandomRelicId());
    }
    if (enemy.boss) {
      this.bossDefeated = true;
      if (this.pickups) {
        this.pickups.spawnRelic(enemy.group.position, this.pickRandomRelicId());
        this.pickups.spawnRelic(enemy.group.position, this.pickRandomRelicId());
      }
      this.ui.toast('守门者已击败 · 星门正在稳定', 'hunter');
    }
  }

  private readonly onBossSlam = (position: THREE.Vector3, radius: number): void => {
    this.effects.spawnRing(
      this.tempPos.set(position.x, position.y + 0.12, position.z),
      this.world.getZone().colors.bossAccent,
      radius,
      0.62,
      0.85,
    );
    this.effects.spawnBurst(
      this.tempPos.set(position.x, position.y + 0.4, position.z),
      this.world.getZone().colors.bossAccent,
      20,
      { speed: 7.5, size: 0.22, life: 0.65, gravity: -4, upward: 0.15 },
    );
    this.audio.play('pulse');
    this.cameraShake = Math.min(1.2, this.cameraShake + 0.4);
  };

  private damagePlayer(amount: number): void {
    if (this.state !== 'playing') return;
    const actual = this.player.takeDamage(amount);
    if (actual <= 0) return;
    this.player.getCenterPosition(this.tempCenter);
    this.effects.spawnDamageNumber(this.tempCenter, String(Math.round(actual)), 'player');
    this.effects.spawnBurst(this.tempCenter, 0xff5d6c, 9, {
      speed: 4,
      size: 0.16,
      life: 0.4,
      gravity: -4,
      upward: 0.2,
    });
    this.audio.play('hurt');
    this.ui.flashDamage();
    this.cameraShake = Math.min(1.2, this.cameraShake + 0.5);
  }

  private grantXp(value: number): void {
    this.xp += value * this.player.stats.xpMult;
    while (this.xp >= xpForLevel(this.level)) {
      this.xp -= xpForLevel(this.level);
      this.level += 1;
      this.pendingLevelUps += 1;
    }
  }

  private openLevelUp(): void {
    if (this.state !== 'playing' || this.transitioning) return;
    if (this.pendingLevelUps <= 0) return;
    let choices = rollUpgradeChoices(this.rng, this.upgradeCounts, 3);
    while (choices.length === 0 && this.pendingLevelUps > 0) {
      this.pendingLevelUps -= 1;
      this.player.heal(this.player.maxHp * GAME_CONFIG.levelUpHealPct);
      choices = rollUpgradeChoices(this.rng, this.upgradeCounts, 3);
    }
    if (choices.length === 0) return;
    this.currentChoices = choices;
    this.player.heal(this.player.maxHp * GAME_CONFIG.levelUpHealPct);
    this.state = 'levelup';
    this.input.exitPointerLock();
    this.ui.showLevelUp(choices, this.level, this.upgradeCounts);
    this.audio.play('levelup');
  }

  private handleLevelUpKeys(): void {
    if (this.state !== 'levelup') return;
    const keys = ['Digit1', 'Digit2', 'Digit3'];
    for (let i = 0; i < keys.length; i++) {
      if (this.input.wasPressed(keys[i] as string, `Numpad${i + 1}`)) {
        const choice = this.currentChoices[i];
        if (choice) this.chooseUpgrade(choice.id);
        return;
      }
    }
  }

  private chooseUpgrade(id: string): void {
    if (this.state !== 'levelup') return;
    const def = this.currentChoices.find((choice) => choice.id === id) ?? UPGRADE_BY_ID[id];
    if (!def) return;
    this.upgradeCounts[id] = (this.upgradeCounts[id] ?? 0) + 1;
    this.pendingLevelUps = Math.max(0, this.pendingLevelUps - 1);
    this.currentChoices = [];
    const stats = computeStats(this.upgradeCounts, this.relicCounts, PLAYER_BASE);
    this.player.applyStats(stats, true);
    this.audio.play('ui');
    this.ui.toast(`强化 · ${def.name}`, def.icon);
    if (this.pendingLevelUps > 0) {
      this.ui.hideLevelUp();
      this.state = 'playing';
      this.openLevelUp();
    } else {
      this.ui.hideLevelUp();
      this.state = 'playing';
      this.input.requestPointerLock();
    }
    this.refreshUi();
  }

  private applyRelic(id: string): void {
    const def = RELIC_DEFS.find((item) => item.id === id);
    if (!def) return;
    this.relicCounts[id] = (this.relicCounts[id] ?? 0) + 1;
    const stats = computeStats(this.upgradeCounts, this.relicCounts, PLAYER_BASE);
    this.player.applyStats(stats, true);
    this.audio.play('relic');
    this.ui.toast(`遗物 · ${def.name}`, def.icon);
    this.player.getCenterPosition(this.tempPos);
    this.tempPos.y += 0.4;
    this.effects.spawnRing(this.tempPos, 0xffb45e, 3.6, 0.55, 0.8);
    this.effects.spawnBurst(this.tempPos, 0xffb45e, 18, {
      speed: 5,
      size: 0.16,
      life: 0.5,
      gravity: -2,
      upward: 0.35,
    });
    this.refreshUi();
  }

  private pickRandomRelicId(): string {
    const index = Math.floor(this.rng() * RELIC_DEFS.length);
    return (RELIC_DEFS[index] as (typeof RELIC_DEFS)[number]).id;
  }

  private get isFinalPortal(): boolean {
    return this.zone === GAME_CONFIG.totalZones && !this.endless;
  }

  private getObjective(): string {
    if (!this.teleporter) return '寻找星门';
    if (this.portalActive) {
      if (this.teleporter.currentState === 'ready') {
        return this.isFinalPortal ? '星门已稳定 · 完成远征' : '星门已稳定 · 进入下一区域';
      }
      if (!this.bossSpawned) return '守卫星门 · 守门者即将出现';
      if (this.bossDefeated) return `守卫星门充能 · ${Math.ceil(this.portalCharge)}s`;
      return `击败守门者 · 星门充能 ${Math.ceil(this.portalCharge)}s`;
    }
    const distance = Math.hypot(
      this.player.group.position.x - this.teleporter.position.x,
      this.player.group.position.z - this.teleporter.position.z,
    );
    return `寻找星门 · ${Math.round(distance)}m`;
  }

  private getInteractionPrompt(): string | null {
    if (this.state !== 'playing' || this.transitioning) return null;
    if (this.pickups) {
      const chest = this.pickups.getNearestChest(this.player.group.position, 4.4);
      if (chest) return '打开补给箱';
    }
    if (this.teleporter) {
      const distance = Math.hypot(
        this.player.group.position.x - this.teleporter.position.x,
        this.player.group.position.z - this.teleporter.position.z,
      );
      if (distance <= 6.2) {
        if (this.teleporter.currentState === 'idle') return '启动星门';
        if (this.teleporter.currentState === 'ready') {
          return this.isFinalPortal ? '完成远征' : '进入下一区域';
        }
      }
    }
    return null;
  }

  private refreshUi(): void {
    if (this.state === 'title') return;
    this.ui.setInteractPrompt(this.getInteractionPrompt());
    const zone = getZone(this.zone);
    const boss = this.enemies.boss;
    this.ui.updateHud({
      hp: Math.max(0, this.player.hp),
      maxHp: this.player.maxHp,
      level: this.level,
      xp: this.xp,
      xpToNext: xpForLevel(this.level),
      zoneNumber: this.zone,
      zoneName: zone.name,
      objective: this.getObjective(),
      time: this.runTime,
      threat: threatLevel(this.runTime, this.zone),
      kills: this.kills,
      pulseCooldown: this.player.pulseCooldown,
      pulseCooldownMax: this.player.pulseCooldownMax,
      dashCooldown: this.player.dashCooldown,
      dashCooldownMax: this.player.dashCooldownMax,
      relics: this.relicCounts,
      boss: boss && boss.alive
        ? {
            name: boss.name,
            title: zone.bossTitle,
            hp: boss.hp,
            maxHp: boss.maxHp,
          }
        : null,
    });
    this.ui.drawMinimap({
      playerX: this.player.group.position.x,
      playerZ: this.player.group.position.z,
      yaw: this.cameraYaw,
      enemies: this.enemies.enemies
        .filter((enemy) => enemy.alive && enemy.group.visible)
        .map((enemy) => ({
          x: enemy.group.position.x,
          z: enemy.group.position.z,
          elite: enemy.elite,
          boss: enemy.boss,
        })),
      chests: this.pickups
        ? this.pickups.chests.map((chest) => ({
            x: chest.position.x,
            z: chest.position.z,
            opened: chest.opened,
          }))
        : [],
      teleporterX: this.teleporter?.position.x ?? 0,
      teleporterZ: this.teleporter?.position.z ?? 0,
      teleporterState: this.teleporter?.currentState ?? 'idle',
    });
  }

  private pause(): void {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.input.exitPointerLock();
    this.ui.showPause();
  }

  private resume(): void {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.ui.hidePause();
    void this.audio.start();
    this.input.requestPointerLock();
  }

  private gameOver(): void {
    if (this.state !== 'playing') return;
    this.state = 'gameover';
    this.input.exitPointerLock();
    this.audio.play('gameover');
    this.recordRun(false);
    this.ui.showGameOver({
      zone: this.zone,
      time: this.runTime,
      kills: this.kills,
      level: this.level,
    });
  }

  private triggerVictory(): void {
    if (this.state !== 'playing') return;
    this.state = 'victory';
    this.input.exitPointerLock();
    this.audio.play('victory');
    this.recordRun(true);
    this.ui.showVictory({
      time: this.runTime,
      kills: this.kills,
      level: this.level,
      relics: Object.values(this.relicCounts).reduce((sum, count) => sum + count, 0),
    });
  }

  private advanceZone(): void {
    if (this.transitioning || this.state !== 'playing') return;
    this.transitioning = true;
    this.transitionPhase = 'out';
    this.transitionTimer = 0.55;
    this.pendingZone = this.zone + 1;
    this.ui.setInteractPrompt(null);
    this.ui.fade(true);
    this.audio.play('portal');
  }

  private continueEndless(): void {
    if (this.state !== 'victory') return;
    this.endless = true;
    this.zone += 1;
    this.player.heal(this.player.maxHp * GAME_CONFIG.zoneHealPct);
    this.ui.showGame();
    this.loadZone(this.zone);
    this.state = 'playing';
    this.ui.fade(false);
    void this.audio.start();
    this.input.requestPointerLock();
  }

  private startRun(seed?: number): void {
    this.runSeed = seed ?? ((Date.now() ^ Math.floor(Math.random() * 0xffffffff)) >>> 0);
    this.rng = mulberry32((this.runSeed ^ 0x9e3779b9) >>> 0);
    this.zone = 1;
    this.endless = false;
    this.runTime = 0;
    this.kills = 0;
    this.level = 1;
    this.xp = 0;
    this.pendingLevelUps = 0;
    this.upgradeCounts = {};
    this.relicCounts = {};
    this.currentChoices = [];
    this.portalActive = false;
    this.portalCharge = 0;
    this.bossSpawnTimer = 0;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.transitioning = false;
    this.transitionPhase = 'none';
    this.transitionTimer = 0;
    this.cameraShake = 0;
    this.cameraPitch = 0.06;
    this.ui.fade(false);
    this.ui.hideMenus();
    this.ui.showGame();
    this.player.reset(this.world, computeStats({}, {}, PLAYER_BASE), 0);
    this.audio.start().catch(() => undefined);
    this.audio.startAmbient();
    this.loadZone(1);
    this.state = 'playing';
    this.input.requestPointerLock();
  }

  private loadZone(zone: number): void {
    this.zone = zone;
    this.pickups?.dispose();
    this.pickups = null;
    this.teleporter?.dispose();
    this.teleporter = null;
    this.enemies.clear();
    this.projectiles.clear();
    this.effects.clear();

    this.world.loadZone(zone, zoneSeed(zone, this.runSeed));
    const zoneDef: ZoneDef = this.world.getZone();
    const landmarks = this.world.getLandmarks();
    this.enemies.setZone(zoneDef);
    this.teleporter = new Teleporter(this.scene, this.world, landmarks.teleporter, zoneDef.colors.accent);
    this.pickups = new PickupManager(this.scene, this.world, zoneDef, landmarks.chests);
    const yaw = Math.atan2(-landmarks.teleporter.x, -landmarks.teleporter.y);
    this.player.teleportToStart(this.world, yaw);
    this.player.setAccentColor(zoneDef.colors.accent);
    this.cameraYaw = yaw;
    this.cameraPitch = 0.06;

    this.portalActive = false;
    this.portalCharge = 0;
    this.bossSpawnTimer = 0;
    this.bossSpawned = false;
    this.bossDefeated = false;
    this.spawnTimer = 0.9;
    this.ui.flashZone(zone, zoneDef.name, zoneDef.tagline);
    this.ui.setInteractPrompt(null);
    this.spawnInitialEnemies();
    this.refreshUi();
  }

  private loadTitleScene(): void {
    this.pickups?.dispose();
    this.pickups = null;
    this.teleporter?.dispose();
    this.teleporter = null;
    this.enemies.clear();
    this.projectiles.clear();
    this.effects.clear();
    this.world.loadZone(1, WORLD_CONFIG.titleSeed);
    this.player.group.position.set(0, this.world.heightAt(0, 0), 0);
    this.player.setVisible(false);
    this.state = 'title';
    this.input.exitPointerLock();
    this.ui.showTitle(this.formatBestRecord());
    this.ui.setMuted(this.audio.isMuted);
  }

  private toggleMute(): void {
    const muted = this.audio.toggleMuted();
    this.ui.setMuted(muted);
    if (!muted) void this.audio.start();
  }

  private handleGlobalKeys(): void {
    if (this.input.wasPressed('KeyM')) this.toggleMute();
  }

  private loadBestRecord(): BestRecord | null {
    try {
      const raw = localStorage.getItem(BEST_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as Partial<BestRecord>;
      if (
        typeof parsed.zone !== 'number' ||
        typeof parsed.kills !== 'number' ||
        typeof parsed.time !== 'number' ||
        typeof parsed.level !== 'number' ||
        typeof parsed.cleared !== 'boolean'
      ) {
        return null;
      }
      return parsed as BestRecord;
    } catch {
      return null;
    }
  }

  private recordRun(cleared: boolean): void {
    const candidate: BestRecord = {
      zone: this.zone,
      kills: this.kills,
      time: this.runTime,
      level: this.level,
      cleared,
    };
    const current = this.loadBestRecord();
    if (!isBetterRecord(candidate, current)) return;
    try {
      localStorage.setItem(BEST_KEY, JSON.stringify(candidate));
    } catch {
      // 隐私模式下不影响本局。
    }
  }

  private formatBestRecord(): string {
    const best = this.loadBestRecord();
    if (!best) return '尚无记录';
    if (best.cleared) {
      return `通关 03 区 · ${formatTime(best.time)} · ${best.kills} 击杀`;
    }
    return `抵达 ${String(best.zone).padStart(2, '0')} 区 · ${formatTime(best.time)} · ${best.kills} 击杀`;
  }

  private resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  private render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  getSnapshot(): Record<string, unknown> {
    const zone = getZone(this.zone);
    const boss = this.enemies.boss;
    const teleporter = this.teleporter;
    const pickups = this.pickups;
    return {
      state: this.state,
      zone: this.zone,
      zoneName: zone.name,
      bossName: zone.bossName,
      time: this.runTime,
      kills: this.kills,
      level: this.level,
      xp: this.xp,
      xpToNext: xpForLevel(this.level),
      pendingLevelUps: this.pendingLevelUps,
      hp: this.player.hp,
      maxHp: this.player.maxHp,
      dashCooldown: this.player.dashCooldown,
      dashCooldownMax: this.player.dashCooldownMax,
      pulseCooldown: this.player.pulseCooldown,
      pulseCooldownMax: this.player.pulseCooldownMax,
      invulnerable: this.player.invulnerability,
      player: { x: this.player.group.position.x, z: this.player.group.position.z },
      camera: { yaw: this.cameraYaw, pitch: this.cameraPitch },
      enemies: this.enemies.aliveCount,
      enemyKinds: this.enemies.enemies.filter((enemy) => enemy.alive).map((enemy) => enemy.kind),
      boss: boss
        ? {
            name: boss.name,
            hp: boss.hp,
            maxHp: boss.maxHp,
            alive: boss.alive,
            x: boss.group.position.x,
            y: boss.group.position.y,
            z: boss.group.position.z,
            centerOffset: boss.centerOffset,
          }
        : null,
      bossSpawned: this.bossSpawned,
      bossDefeated: this.bossDefeated,
      portalActive: this.portalActive,
      portalCharge: this.portalCharge,
      teleporter: teleporter
        ? {
            x: teleporter.position.x,
            z: teleporter.position.z,
            state: teleporter.currentState,
          }
        : null,
      chests: pickups
        ? pickups.chests.map((chest) => ({
            x: chest.position.x,
            z: chest.position.z,
            opened: chest.opened,
          }))
        : [],
      relics: { ...this.relicCounts },
      upgrades: { ...this.upgradeCounts },
      objective: this.getObjective(),
      transitioning: this.transitioning,
      transitionPhase: this.transitionPhase,
      choices: this.currentChoices.map((choice) => choice.id),
      endless: this.endless,
      pointerLocked: this.input.pointerLocked,
      activeProjectiles: this.projectiles.activeCount,
      enemiesAlive: this.enemies.aliveCount,
      best: this.loadBestRecord(),
    };
  }

  getDebugApi(): Record<string, (...args: never[]) => unknown> {
    const asKind = (kind: string): EnemyKind => {
      if (kind === 'crawler' || kind === 'spitter' || kind === 'wisp') return kind;
      return 'crawler';
    };
    return {
      start: ((seed?: number) => {
        this.startRun(seed);
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      pause: (() => {
        this.pause();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      resume: (() => {
        this.resume();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      setCamera: ((yaw: number, pitch: number) => {
        this.cameraYaw = yaw;
        this.cameraPitch = clamp(pitch, -0.38, 0.55);
        this.updateCamera(0);
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      aimAtNearest: (() => {
        const alive = this.enemies.enemies
          .filter((enemy) => enemy.alive)
          .sort((a, b) => {
            const da = Math.hypot(
              a.group.position.x - this.player.group.position.x,
              a.group.position.z - this.player.group.position.z,
            );
            const db = Math.hypot(
              b.group.position.x - this.player.group.position.x,
              b.group.position.z - this.player.group.position.z,
            );
            return da - db;
          });
        const target = alive[0];
        if (!target) return this.getSnapshot();
        this.aimCameraAtPoint(
          target.group.position.x,
          target.group.position.y + target.centerOffset,
          target.group.position.z,
        );
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      aimAtBoss: (() => {
        const boss = this.enemies.boss;
        if (!boss) return this.getSnapshot();
        this.aimCameraAtPoint(
          boss.group.position.x,
          boss.group.position.y + boss.centerOffset,
          boss.group.position.z,
        );
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      grantXp: ((amount: number) => {
        this.grantXp(amount);
        if (this.pendingLevelUps > 0 && this.state === 'playing') this.openLevelUp();
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      grantUpgrade: ((id: string) => {
        this.upgradeCounts[id] = (this.upgradeCounts[id] ?? 0) + 1;
        this.player.applyStats(computeStats(this.upgradeCounts, this.relicCounts, PLAYER_BASE), true);
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      grantRelic: ((id: string) => {
        this.applyRelic(id);
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      spawnEnemy: ((kind: string, x: number, z: number, elite = false) => {
        const enemy = this.enemies.spawn(
          asKind(kind),
          elite,
          x,
          z,
          difficultyScalers(this.runTime, this.zone),
          this.world,
        );
        return { id: enemy.id, hp: enemy.hp };
      }) as (...args: never[]) => unknown,
      teleportPlayer: ((x: number, z: number) => {
        this.player.group.position.set(x, this.world.heightAt(x, z), z);
        this.updateCamera(0);
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      setHp: ((hp: number) => {
        this.player.hp = clamp(hp, 1, this.player.maxHp);
        this.player.alive = true;
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      setInvulnerable: ((seconds: number) => {
        this.player.invulnerability = Math.max(0, seconds);
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      killPlayer: (() => {
        this.player.invulnerability = 0;
        this.player.hp = 0;
        this.player.alive = false;
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      damagePlayer: ((amount: number) => {
        this.player.invulnerability = 0;
        this.damagePlayer(amount);
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      damageBoss: ((amount: number) => {
        const boss = this.enemies.boss;
        if (boss) {
          this.tempPos.set(boss.group.position.x, boss.group.position.y + boss.centerOffset, boss.group.position.z);
          this.damageEnemyWithStats(boss, amount, false, this.tempPos);
        }
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      killBoss: (() => {
        const boss = this.enemies.boss;
        if (boss) {
          this.tempPos.set(boss.group.position.x, boss.group.position.y + boss.centerOffset, boss.group.position.z);
          this.damageEnemyWithStats(boss, 1_000_000, false, this.tempPos);
        }
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      clearEnemies: (() => {
        for (const enemy of [...this.enemies.enemies]) {
          if (enemy.alive) {
            this.tempPos.set(enemy.group.position.x, enemy.group.position.y + enemy.centerOffset, enemy.group.position.z);
            this.damageEnemyWithStats(enemy, 1_000_000, false, this.tempPos);
          }
        }
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      activatePortal: (() => {
        this.activatePortal();
        this.refreshUi();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      finishCharge: (() => {
        if (this.portalActive) {
          this.portalCharge = 0;
          if (this.bossDefeated) this.markPortalReady();
          this.refreshUi();
        }
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      forcePortalReady: (() => {
        if (this.portalActive) {
          this.portalCharge = 0;
          this.bossDefeated = true;
          this.markPortalReady();
          this.refreshUi();
        }
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      advanceZone: (() => {
        this.advanceZone();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      continueEndless: (() => {
        this.continueEndless();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      enterZone: ((zone: number) => {
        this.zone = zone;
        this.transitioning = false;
        this.transitionPhase = 'none';
        this.ui.fade(false);
        this.loadZone(zone);
        this.state = 'playing';
        this.input.requestPointerLock();
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      openChest: ((index: number) => {
        const chest = this.pickups?.chests[index];
        if (chest && this.pickups) {
          this.pickups.openChest(chest, this.pickRandomRelicId());
          this.audio.play('chest');
          this.refreshUi();
        }
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      setPlayerVisible: ((visible: boolean) => {
        this.player.setVisible(visible);
        return this.getSnapshot();
      }) as (...args: never[]) => unknown,
      getSnapshot: (() => this.getSnapshot()) as (...args: never[]) => unknown,
    };
  }
}
