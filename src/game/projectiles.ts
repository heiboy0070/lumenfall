import * as THREE from 'three';
import { GAME_CONFIG, WORLD_CONFIG } from './config';
import type { Enemy } from './enemies';
import type { Player } from './player';
import type { World } from './world';
import { clamp } from './rng';
import { getGlowTexture } from './textures';

export interface ProjectileContext {
  enemies: Enemy[];
  player: Player;
  world: World;
  onEnemyHit(enemy: Enemy, damage: number, crit: boolean, hitPoint: THREE.Vector3): void;
  onPlayerHit(damage: number): void;
  onTerrainHit(position: THREE.Vector3, friendly: boolean): void;
}

interface Projectile {
  active: boolean;
  sprite: THREE.Sprite;
  position: THREE.Vector3;
  previous: THREE.Vector3;
  velocity: THREE.Vector3;
  damage: number;
  crit: boolean;
  pierce: number;
  friendly: boolean;
  life: number;
  radius: number;
  hitIds: Set<number>;
}

const PROJECTILE_CAPACITY = 300;

/** 子弹/敌方弹幕池。使用发光 Sprite 和扫掠碰撞，避免高速穿透。 */
export class ProjectileManager {
  private readonly projectiles: Projectile[] = [];
  private readonly friendlyMaterial: THREE.SpriteMaterial;
  private readonly friendlyCritMaterial: THREE.SpriteMaterial;
  private readonly enemyMaterial: THREE.SpriteMaterial;
  private readonly enemyBossMaterial: THREE.SpriteMaterial;
  private readonly temp = new THREE.Vector3();

  constructor(scene: THREE.Scene) {
    this.friendlyMaterial = this.makeMaterial(0x9affef, 0.95);
    this.friendlyCritMaterial = this.makeMaterial(0xffe6a3, 1);
    this.enemyMaterial = this.makeMaterial(0xff5d6c, 0.95);
    this.enemyBossMaterial = this.makeMaterial(0xffa14a, 1);
    for (let i = 0; i < PROJECTILE_CAPACITY; i++) {
      const sprite = new THREE.Sprite(this.friendlyMaterial);
      sprite.visible = false;
      sprite.renderOrder = 8;
      scene.add(sprite);
      this.projectiles.push({
        active: false,
        sprite,
        position: new THREE.Vector3(),
        previous: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        damage: 0,
        crit: false,
        pierce: 0,
        friendly: true,
        life: 0,
        radius: 0.2,
        hitIds: new Set<number>(),
      });
    }
  }

  spawnFriendly(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    damage: number,
    crit: boolean,
    pierce: number,
    speed = 62,
    life = 1.65,
  ): void {
    const bullet = this.allocate();
    if (!bullet) return;
    bullet.active = true;
    bullet.friendly = true;
    bullet.position.copy(origin);
    bullet.previous.copy(origin);
    bullet.velocity.copy(direction).normalize().multiplyScalar(speed);
    bullet.damage = damage;
    bullet.crit = crit;
    bullet.pierce = pierce;
    bullet.life = life;
    bullet.radius = 0.2;
    bullet.hitIds.clear();
    bullet.sprite.material = crit ? this.friendlyCritMaterial : this.friendlyMaterial;
    bullet.sprite.scale.setScalar(crit ? 0.84 : 0.58);
    bullet.sprite.position.copy(origin);
    bullet.sprite.visible = true;
  }

  spawnEnemy(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    damage: number,
    speed = 18,
    radius = 0.25,
    life = 4.5,
    boss = false,
  ): void {
    const bullet = this.allocate();
    if (!bullet) return;
    bullet.active = true;
    bullet.friendly = false;
    bullet.position.copy(origin);
    bullet.previous.copy(origin);
    bullet.velocity.copy(direction).normalize().multiplyScalar(speed);
    bullet.damage = damage;
    bullet.crit = false;
    bullet.pierce = 0;
    bullet.life = life;
    bullet.radius = radius;
    bullet.hitIds.clear();
    bullet.sprite.material = boss ? this.enemyBossMaterial : this.enemyMaterial;
    bullet.sprite.scale.setScalar(boss ? 1.05 : 0.74);
    bullet.sprite.position.copy(origin);
    bullet.sprite.visible = true;
  }

  update(dt: number, context: ProjectileContext): void {
    const enemies = context.enemies;
    for (const bullet of this.projectiles) {
      if (!bullet.active) continue;
      bullet.previous.copy(bullet.position);
      bullet.position.addScaledVector(bullet.velocity, dt);
      bullet.life -= dt;
      if (bullet.life <= 0) {
        this.deactivate(bullet);
        continue;
      }
      if (bullet.position.y < context.world.heightAt(bullet.position.x, bullet.position.z) + 0.12) {
        context.onTerrainHit(this.temp.copy(bullet.position), bullet.friendly);
        this.deactivate(bullet);
        continue;
      }
      if (Math.hypot(bullet.position.x, bullet.position.z) > WORLD_CONFIG.playRadius + 12) {
        this.deactivate(bullet);
        continue;
      }

      if (bullet.friendly) {
        let consumed = false;
        for (const enemy of enemies) {
          if (!enemy.alive || bullet.hitIds.has(enemy.id)) continue;
          const centerX = enemy.group.position.x;
          const centerY = enemy.group.position.y + enemy.centerOffset;
          const centerZ = enemy.group.position.z;
          if (!this.sweepHitsSphere(bullet, centerX, centerY, centerZ, enemy.radius)) continue;
          bullet.hitIds.add(enemy.id);
          context.onEnemyHit(
            enemy,
            bullet.damage,
            bullet.crit,
            this.temp.set(centerX, centerY, centerZ),
          );
          if (bullet.pierce > 0) {
            bullet.pierce -= 1;
          } else {
            this.deactivate(bullet);
            consumed = true;
            break;
          }
        }
        if (consumed) continue;
      } else {
        if (!context.player.alive) {
          this.deactivate(bullet);
          continue;
        }
        const px = context.player.group.position.x;
        const py = context.player.group.position.y + 1.05;
        const pz = context.player.group.position.z;
        if (this.sweepHitsSphere(bullet, px, py, pz, GAME_CONFIG.playerRadius)) {
          context.onPlayerHit(bullet.damage);
          this.deactivate(bullet);
          continue;
        }
      }
      bullet.sprite.position.copy(bullet.position);
    }
  }

  clear(): void {
    for (const bullet of this.projectiles) this.deactivate(bullet);
  }

  get activeCount(): number {
    let count = 0;
    for (const bullet of this.projectiles) if (bullet.active) count++;
    return count;
  }

  private allocate(): Projectile | null {
    for (const bullet of this.projectiles) {
      if (!bullet.active) return bullet;
    }
    return null;
  }

  private deactivate(bullet: Projectile): void {
    bullet.active = false;
    bullet.sprite.visible = false;
  }

  private sweepHitsSphere(
    bullet: Projectile,
    centerX: number,
    centerY: number,
    centerZ: number,
    radius: number,
  ): boolean {
    const dx = bullet.position.x - bullet.previous.x;
    const dy = bullet.position.y - bullet.previous.y;
    const dz = bullet.position.z - bullet.previous.z;
    const lengthSq = dx * dx + dy * dy + dz * dz;
    let t = 0;
    if (lengthSq > 0.000001) {
      t = clamp(
        ((centerX - bullet.previous.x) * dx +
          (centerY - bullet.previous.y) * dy +
          (centerZ - bullet.previous.z) * dz) /
          lengthSq,
        0,
        1,
      );
    }
    const closestX = bullet.previous.x + dx * t;
    const closestY = bullet.previous.y + dy * t;
    const closestZ = bullet.previous.z + dz * t;
    const deltaX = centerX - closestX;
    const deltaY = centerY - closestY;
    const deltaZ = centerZ - closestZ;
    const threshold = radius + bullet.radius;
    return deltaX * deltaX + deltaY * deltaY + deltaZ * deltaZ <= threshold * threshold;
  }

  private makeMaterial(color: number, opacity: number): THREE.SpriteMaterial {
    return new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color,
      transparent: true,
      opacity,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });
  }
}
