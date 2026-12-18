import * as THREE from 'three';
import {
  BOSS_DEF,
  ENEMY_DEFS,
  type EnemyKind,
  type ZoneDef,
} from './config';
import type { Player } from './player';
import type { World } from './world';
import { createGlowSprite } from './textures';

export type EnemyType = EnemyKind | 'boss';

export interface FlashMaterial {
  material: THREE.MeshStandardMaterial;
  baseEmissive: number;
  baseIntensity: number;
}

export interface Enemy {
  id: number;
  kind: EnemyType;
  name: string;
  boss: boolean;
  elite: boolean;
  group: THREE.Group;
  hp: number;
  maxHp: number;
  damage: number;
  speed: number;
  radius: number;
  centerOffset: number;
  xp: number;
  alive: boolean;
  attackCooldown: number;
  shootCooldown: number;
  summonCooldown: number;
  hitFlash: number;
  enraged: boolean;
  hover: boolean;
  flashMaterials: FlashMaterial[];
  updateVisual: (dt: number, elapsed: number, flash: number, enraged: boolean) => void;
}

export interface EnemyScaling {
  hpMult: number;
  damageMult: number;
  speedMult: number;
}

export interface EnemyUpdateContext {
  player: Player;
  world: World;
  elapsed: number;
  spawnBullet: (
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    damage: number,
    speed?: number,
    radius?: number,
    boss?: boolean,
  ) => void;
  damagePlayer: (amount: number) => void;
  onBossSlam: (position: THREE.Vector3, radius: number) => void;
  summonAdds: (count: number, x: number, z: number) => void;
}

interface EnemyMaterials {
  body: THREE.MeshStandardMaterial;
  accent: THREE.MeshStandardMaterial;
  eye: THREE.MeshBasicMaterial;
  core: THREE.MeshStandardMaterial;
}

interface BuiltModel {
  root: THREE.Group;
  visual: THREE.Group;
  centerOffset: number;
  radius: number;
  flashMaterials: FlashMaterial[];
  updateVisual: (dt: number, elapsed: number, flash: number, enraged: boolean) => void;
}

function addPart(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  sx: number,
  sy: number,
  sz: number,
  rx = 0,
  ry = 0,
  rz = 0,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(sx, sy, sz);
  mesh.rotation.set(rx, ry, rz);
  mesh.castShadow = true;
  parent.add(mesh);
  return mesh;
}

/** 敌人、Boss、低多边形模型与 AI。 */
export class EnemyManager {
  readonly enemies: Enemy[] = [];
  readonly root = new THREE.Group();
  boss: Enemy | null = null;
  private readonly scene: THREE.Scene;
  private zone: ZoneDef;
  private nextId = 1;
  private elapsed = 0;
  private readonly boxGeo = new THREE.BoxGeometry(1, 1, 1);
  private readonly icoGeo = new THREE.IcosahedronGeometry(1, 0);
  private readonly octaGeo = new THREE.OctahedronGeometry(1, 0);
  private readonly coneGeo = new THREE.ConeGeometry(1, 1, 5, 1);
  private readonly cylGeo = new THREE.CylinderGeometry(1, 1, 1, 6, 1);
  private readonly torusGeo = new THREE.TorusGeometry(1, 0.16, 4, 20);
  private readonly dodecaGeo = new THREE.DodecahedronGeometry(1, 0);
  private readonly temp = new THREE.Vector3();
  private readonly temp2 = new THREE.Vector3();

  constructor(scene: THREE.Scene, zone: ZoneDef) {
    this.scene = scene;
    this.zone = zone;
    scene.add(this.root);
  }

  setZone(zone: ZoneDef): void {
    this.zone = zone;
  }

  spawn(kind: EnemyKind, elite: boolean, x: number, z: number, scaling: EnemyScaling, world: World): Enemy {
    const def = ENEMY_DEFS[kind];
    const eliteScale = elite ? BOSS_DEF.eliteScale : 1;
    const hp = Math.max(1, Math.round(def.hp * scaling.hpMult * (elite ? BOSS_DEF.eliteHpMult : 1)));
    const damage = def.damage * scaling.damageMult * (elite ? BOSS_DEF.eliteDamageMult : 1);
    const speed = def.speed * scaling.speedMult;
    const xp = def.xp * (elite ? BOSS_DEF.eliteXpMult : 1);
    const built = this.buildModel(kind, elite, false);
    const enemy: Enemy = {
      id: this.nextId++,
      kind,
      name: elite ? `精英·${def.name}` : def.name,
      boss: false,
      elite,
      group: built.root,
      hp,
      maxHp: hp,
      damage,
      speed,
      radius: def.radius * eliteScale,
      centerOffset: built.centerOffset * eliteScale,
      xp,
      alive: true,
      attackCooldown: 0.45 + Math.random() * 0.5,
      shootCooldown: 0.8 + Math.random() * 1.4,
      summonCooldown: 0,
      hitFlash: 0,
      enraged: false,
      hover: kind === 'wisp',
      flashMaterials: built.flashMaterials,
      updateVisual: built.updateVisual,
    };
    const y = world.heightAt(x, z) + (enemy.hover ? 2.15 + Math.random() * 0.6 : 0);
    enemy.group.position.set(x, y, z);
    enemy.group.scale.setScalar(eliteScale);
    if (elite) {
      const aura = createGlowSprite(0xffd27a, 2.6, 0.32);
      aura.position.y = 1.0;
      enemy.group.add(aura);
    }
    this.root.add(enemy.group);
    this.enemies.push(enemy);
    return enemy;
  }

  spawnBoss(x: number, z: number, scaling: EnemyScaling, world: World): Enemy {
    const built = this.buildModel('boss', false, true);
    const hp = Math.max(1, Math.round(BOSS_DEF.hp * scaling.hpMult));
    const damage = BOSS_DEF.damage * scaling.damageMult;
    const enemy: Enemy = {
      id: this.nextId++,
      kind: 'boss',
      name: this.zone.bossName,
      boss: true,
      elite: false,
      group: built.root,
      hp,
      maxHp: hp,
      damage,
      speed: BOSS_DEF.speed * scaling.speedMult,
      radius: BOSS_DEF.radius,
      centerOffset: built.centerOffset,
      xp: BOSS_DEF.xp,
      alive: true,
      attackCooldown: 1.9,
      shootCooldown: 3.8,
      summonCooldown: 8.5,
      hitFlash: 0,
      enraged: false,
      hover: false,
      flashMaterials: built.flashMaterials,
      updateVisual: built.updateVisual,
    };
    enemy.group.position.set(x, world.heightAt(x, z), z);
    this.root.add(enemy.group);
    this.enemies.push(enemy);
    this.boss = enemy;
    return enemy;
  }

  damageEnemy(enemy: Enemy, amount: number): { actual: number; killed: boolean } {
    if (!enemy.alive) return { actual: 0, killed: false };
    const actual = Math.min(enemy.hp, Math.max(0, amount));
    enemy.hp -= actual;
    enemy.hitFlash = 0.15;
    if (enemy.hp <= 0) {
      enemy.hp = 0;
      enemy.alive = false;
      enemy.group.visible = false;
      if (this.boss === enemy) this.boss = null;
      return { actual, killed: true };
    }
    return { actual, killed: false };
  }

  clear(): void {
    for (const enemy of this.enemies) {
      enemy.group.removeFromParent();
      this.disposeEnemyMaterials(enemy);
    }
    this.enemies.length = 0;
    this.boss = null;
    this.nextId = 1;
  }

  get aliveCount(): number {
    let count = 0;
    for (const enemy of this.enemies) if (enemy.alive) count++;
    return count;
  }

  update(dt: number, context: EnemyUpdateContext): void {
    this.elapsed = context.elapsed;
    this.pruneDead();
    const player = context.player;
    const world = context.world;
    const playerX = player.group.position.x;
    const playerZ = player.group.position.z;

    for (const enemy of this.enemies) {
      if (!enemy.alive) continue;
      enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
      enemy.attackCooldown = Math.max(0, enemy.attackCooldown - dt);
      enemy.shootCooldown = Math.max(0, enemy.shootCooldown - dt);
      enemy.summonCooldown = Math.max(0, enemy.summonCooldown - dt);

      const dx = playerX - enemy.group.position.x;
      const dz = playerZ - enemy.group.position.z;
      const distance = Math.hypot(dx, dz);
      const normalizedX = distance > 0.001 ? dx / distance : 0;
      const normalizedZ = distance > 0.001 ? dz / distance : 1;
      const speedFactor = enemy.boss && enemy.enraged ? 1.22 : 1;
      const speed = enemy.speed * speedFactor;

      if (player.alive) {
        if (enemy.kind === 'crawler') {
          if (distance > 1.85) {
            enemy.group.position.x += normalizedX * speed * dt;
            enemy.group.position.z += normalizedZ * speed * dt;
          } else if (enemy.attackCooldown <= 0) {
            context.damagePlayer(enemy.damage);
            enemy.attackCooldown = 1.05;
          }
        } else if (enemy.kind === 'spitter') {
          if (distance < 9) {
            enemy.group.position.x -= normalizedX * speed * dt;
            enemy.group.position.z -= normalizedZ * speed * dt;
          } else if (distance > 16) {
            enemy.group.position.x += normalizedX * speed * dt;
            enemy.group.position.z += normalizedZ * speed * dt;
          } else {
            const strafe = Math.sin(this.elapsed * 1.2 + enemy.id) * 0.55;
            enemy.group.position.x += -normalizedZ * speed * 0.55 * strafe * dt;
            enemy.group.position.z += normalizedX * speed * 0.55 * strafe * dt;
          }
          if (distance < 34 && enemy.shootCooldown <= 0) {
            this.shootAtPlayer(enemy, player, context, 17, 0.25, false);
            enemy.shootCooldown = 2.2;
          }
        } else if (enemy.kind === 'wisp') {
          if (distance > 14) {
            enemy.group.position.x += normalizedX * speed * dt;
            enemy.group.position.z += normalizedZ * speed * dt;
          } else if (distance < 7) {
            enemy.group.position.x -= normalizedX * speed * dt;
            enemy.group.position.z -= normalizedZ * speed * dt;
          } else {
            const orbit = Math.sin(this.elapsed * 0.85 + enemy.id) * 0.7;
            enemy.group.position.x += -normalizedZ * speed * 0.5 * orbit * dt;
            enemy.group.position.z += normalizedX * speed * 0.5 * orbit * dt;
          }
          if (distance < 32 && enemy.shootCooldown <= 0) {
            this.shootAtPlayer(enemy, player, context, 16, 0.22, false);
            enemy.shootCooldown = 2.35;
          }
        } else if (enemy.kind === 'boss') {
          if (!enemy.enraged && enemy.hp < enemy.maxHp * 0.5) {
            enemy.enraged = true;
            enemy.attackCooldown = Math.min(enemy.attackCooldown, 0.8);
            enemy.shootCooldown = Math.min(enemy.shootCooldown, 1.2);
            context.onBossSlam(enemy.group.position, 11);
          }
          if (distance > 6.3) {
            enemy.group.position.x += normalizedX * speed * dt;
            enemy.group.position.z += normalizedZ * speed * dt;
          }
          if (distance < 8.2 && enemy.attackCooldown <= 0) {
            this.temp.set(enemy.group.position.x, enemy.group.position.y + 0.15, enemy.group.position.z);
            context.onBossSlam(this.temp, 7.2);
            if (distance < 7.2) context.damagePlayer(enemy.damage * 1.15);
            enemy.attackCooldown = enemy.enraged ? 2.05 : 2.85;
          }
          if (enemy.shootCooldown <= 0) {
            const projectileCount = enemy.enraged ? 16 : 12;
            this.temp.set(enemy.group.position.x, enemy.group.position.y + 1.2, enemy.group.position.z);
            for (let i = 0; i < projectileCount; i++) {
              const angle = (i / projectileCount) * Math.PI * 2 + this.elapsed * 0.35;
              this.temp2.set(Math.cos(angle), 0, Math.sin(angle));
              context.spawnBullet(
                this.temp,
                this.temp2,
                enemy.damage * 0.55,
                enemy.enraged ? 18 : 16,
                0.27,
                true,
              );
            }
            enemy.shootCooldown = enemy.enraged ? 4.1 : 5.3;
          }
          if (enemy.summonCooldown <= 0) {
            context.summonAdds(enemy.enraged ? 4 : 3, enemy.group.position.x, enemy.group.position.z);
            enemy.summonCooldown = enemy.enraged ? 12 : 16;
          }
        }
      }

      world.clampToPlayArea(enemy.group.position, enemy.radius + 1.5);
      if (distance > 0.001) enemy.group.rotation.y = Math.atan2(normalizedX, normalizedZ);
      if (enemy.hover) {
        enemy.group.position.y =
          world.heightAt(enemy.group.position.x, enemy.group.position.z) +
          2.2 +
          Math.sin(this.elapsed * 1.65 + enemy.id) * 0.24;
      } else {
        enemy.group.position.y = world.heightAt(enemy.group.position.x, enemy.group.position.z);
      }
      enemy.updateVisual(dt, this.elapsed, enemy.hitFlash, enemy.enraged);
      this.applyFlash(enemy);
    }

    this.separateEnemies(world);
    for (const enemy of this.enemies) {
      if (!enemy.alive || enemy.hover) continue;
      enemy.group.position.y = world.heightAt(enemy.group.position.x, enemy.group.position.z);
    }
  }

  private applyFlash(enemy: Enemy): void {
    for (const entry of enemy.flashMaterials) {
      if (enemy.hitFlash > 0) {
        entry.material.emissive.setHex(0xffffff);
        entry.material.emissiveIntensity = entry.baseIntensity + Math.min(1, enemy.hitFlash * 9) * 2.1;
      } else {
        entry.material.emissive.setHex(entry.baseEmissive);
        entry.material.emissiveIntensity = entry.baseIntensity;
      }
    }
  }

  private separateEnemies(world: World): void {
    for (let i = 0; i < this.enemies.length; i++) {
      const a = this.enemies[i] as Enemy;
      if (!a.alive || a.boss) continue;
      for (let j = i + 1; j < this.enemies.length; j++) {
        const b = this.enemies[j] as Enemy;
        if (!b.alive || b.boss) continue;
        const dx = b.group.position.x - a.group.position.x;
        const dz = b.group.position.z - a.group.position.z;
        const distance = Math.hypot(dx, dz);
        const minDistance = (a.radius + b.radius) * 0.72;
        if (distance > 0.0001 && distance < minDistance) {
          const push = (minDistance - distance) * 0.5;
          const nx = dx / distance;
          const nz = dz / distance;
          a.group.position.x -= nx * push;
          a.group.position.z -= nz * push;
          b.group.position.x += nx * push;
          b.group.position.z += nz * push;
        }
      }
    }
    for (const enemy of this.enemies) {
      if (enemy.alive) world.clampToPlayArea(enemy.group.position, enemy.radius + 1.2);
    }
  }

  private shootAtPlayer(
    enemy: Enemy,
    player: Player,
    context: EnemyUpdateContext,
    speed: number,
    radius: number,
    boss: boolean,
  ): void {
    const origin = this.temp.set(
      enemy.group.position.x,
      enemy.group.position.y + enemy.centerOffset,
      enemy.group.position.z,
    );
    const target = this.temp2.set(
      player.group.position.x,
      player.group.position.y + 1.05,
      player.group.position.z,
    );
    const direction = target.clone().sub(origin).normalize();
    context.spawnBullet(origin.clone(), direction, enemy.damage, speed, radius, boss);
  }

  private pruneDead(): void {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      const enemy = this.enemies[i] as Enemy;
      if (enemy.alive) continue;
      enemy.group.removeFromParent();
      this.disposeEnemyMaterials(enemy);
      this.enemies.splice(i, 1);
    }
  }

  private disposeEnemyMaterials(enemy: Enemy): void {
    enemy.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material?.dispose();
    });
  }

  private buildModel(kind: EnemyType, elite: boolean, boss: boolean): BuiltModel {
    const colors = this.zone.colors;
    const materials: EnemyMaterials = {
      body: new THREE.MeshStandardMaterial({
        color: boss ? colors.bossBody : colors.enemyBody,
        roughness: 0.55,
        metalness: 0.25,
        flatShading: true,
        emissive: boss ? colors.bossAccent : elite ? colors.enemyAccent : 0x000000,
        emissiveIntensity: boss ? 0.1 : elite ? 0.22 : 0,
      }),
      accent: new THREE.MeshStandardMaterial({
        color: boss ? colors.bossAccent : colors.enemyAccent,
        emissive: boss ? colors.bossCore : colors.enemyAccent,
        emissiveIntensity: 0.34,
        roughness: 0.35,
        metalness: 0.25,
        flatShading: true,
      }),
      eye: new THREE.MeshBasicMaterial({
        color: boss ? colors.bossCore : colors.enemyEye,
        toneMapped: false,
      }),
      core: new THREE.MeshStandardMaterial({
        color: boss ? colors.bossCore : colors.enemyAccent,
        emissive: boss ? colors.bossCore : colors.enemyAccent,
        emissiveIntensity: boss ? 1.9 : 1.1,
        roughness: 0.3,
        metalness: 0.15,
        flatShading: true,
      }),
    };
    const root = new THREE.Group();
    const visual = new THREE.Group();
    root.add(visual);
    const flashMaterials: FlashMaterial[] = [
      {
        material: materials.body,
        baseEmissive: materials.body.emissive.getHex(),
        baseIntensity: materials.body.emissiveIntensity,
      },
      {
        material: materials.accent,
        baseEmissive: materials.accent.emissive.getHex(),
        baseIntensity: materials.accent.emissiveIntensity,
      },
    ];

    if (kind === 'crawler') {
      addPart(visual, this.icoGeo, materials.body, 0, 0.72, 0, 0.7, 0.5, 1.02);
      addPart(visual, this.icoGeo, materials.accent, 0, 0.8, 0.78, 0.4, 0.35, 0.46);
      addPart(visual, this.boxGeo, materials.body, 0, 0.58, 0.95, 0.44, 0.12, 0.34);
      addPart(visual, this.octaGeo, materials.eye, -0.17, 0.94, 1.02, 0.1, 0.1, 0.1);
      addPart(visual, this.octaGeo, materials.eye, 0.17, 0.94, 1.02, 0.1, 0.1, 0.1);
      for (let i = -1; i <= 1; i++) {
        addPart(visual, this.coneGeo, materials.accent, i * 0.3, 1.2, -0.12, 0.13, 0.38, 0.13, -0.35, 0, 0);
      }
      const legs: THREE.Mesh[] = [];
      for (const side of [-1, 1]) {
        for (const front of [-1, 1]) {
          const leg = addPart(
            visual,
            this.boxGeo,
            materials.body,
            side * 0.62,
            0.24,
            front * 0.34,
            0.13,
            0.53,
            0.13,
            0,
            0,
            side * 0.55,
          );
          legs.push(leg);
        }
      }
      return {
        root,
        visual,
        centerOffset: 0.78,
        radius: ENEMY_DEFS.crawler.radius,
        flashMaterials,
        updateVisual: (_dt, elapsed) => {
          visual.position.y = Math.sin(elapsed * 6.2 + _dt * 0) * 0.035;
          legs.forEach((leg, index) => {
            leg.rotation.x = Math.sin(elapsed * 7.2 + index * 1.7) * 0.35;
          });
        },
      };
    }

    if (kind === 'spitter') {
      addPart(visual, this.coneGeo, materials.body, 0, 0.7, 0, 0.48, 1.5, 0.48);
      for (let i = 0; i < 4; i++) {
        const angle = (i / 4) * Math.PI * 2;
        addPart(
          visual,
          this.coneGeo,
          materials.accent,
          Math.cos(angle) * 0.38,
          0.26,
          Math.sin(angle) * 0.38,
          0.2,
          0.55,
          0.2,
          0,
          0,
          0,
        );
      }
      addPart(visual, this.icoGeo, materials.accent, 0, 1.68, 0, 0.58, 0.54, 0.58);
      const spout = addPart(visual, this.coneGeo, materials.body, 0, 1.72, 0.54, 0.28, 0.6, 0.28, Math.PI / 2, 0, 0);
      addPart(visual, this.octaGeo, materials.eye, 0, 1.75, 0.9, 0.17, 0.17, 0.26);
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        addPart(
          visual,
          this.coneGeo,
          materials.accent,
          Math.cos(angle) * 0.45,
          2.24,
          Math.sin(angle) * 0.45,
          0.12,
          0.5,
          0.12,
          0.4,
          0,
          angle,
        );
      }
      return {
        root,
        visual,
        centerOffset: 1.35,
        radius: ENEMY_DEFS.spitter.radius,
        flashMaterials,
        updateVisual: (_dt, elapsed) => {
          visual.rotation.z = Math.sin(elapsed * 1.35) * 0.025;
          visual.position.y = Math.sin(elapsed * 2.1) * 0.035;
          spout.rotation.z = Math.sin(elapsed * 2.4) * 0.1;
          materials.core.emissiveIntensity = 1.1 + Math.sin(elapsed * 3.5) * 0.3;
        },
      };
    }

    if (kind === 'wisp') {
      addPart(visual, this.icoGeo, materials.accent, 0, 0, 0, 0.42, 0.42, 0.42);
      const outer = addPart(visual, this.torusGeo, materials.body, 0, 0, 0, 0.62, 0.62, 0.62, Math.PI / 2, 0, 0);
      const outer2 = addPart(visual, this.torusGeo, materials.accent, 0, 0, 0, 0.78, 0.78, 0.78, 0, Math.PI / 2, 0);
      for (let i = 0; i < 3; i++) {
        const angle = (i / 3) * Math.PI * 2;
        addPart(
          visual,
          this.coneGeo,
          materials.body,
          Math.cos(angle) * 0.5,
          0,
          Math.sin(angle) * 0.5,
          0.12,
          0.42,
          0.12,
          0,
          0,
          angle,
        );
      }
      const glow = createGlowSprite(this.zone.colors.enemyAccent, 1.9, 0.38);
      visual.add(glow);
      return {
        root,
        visual,
        centerOffset: 0.22,
        radius: ENEMY_DEFS.wisp.radius,
        flashMaterials,
        updateVisual: (_dt, elapsed) => {
          visual.rotation.y = elapsed * 0.55;
          visual.position.y = Math.sin(elapsed * 2.2) * 0.12;
          outer.rotation.z = elapsed * 0.9;
          outer2.rotation.x = elapsed * 0.7;
          materials.core.emissiveIntensity = 1.4 + Math.sin(elapsed * 3.8) * 0.35;
        },
      };
    }

    // Boss：区域守门者。
    addPart(visual, this.boxGeo, materials.body, -0.85, 1.15, 0, 0.9, 2.25, 0.95);
    addPart(visual, this.boxGeo, materials.body, 0.85, 1.15, 0, 0.9, 2.25, 0.95);
    addPart(visual, this.dodecaGeo, materials.body, 0, 3.55, 0, 2.25, 1.9, 1.65);
    addPart(visual, this.icoGeo, materials.body, 0, 5.35, 0.15, 1.0, 0.9, 1.16);
    addPart(visual, this.octaGeo, materials.eye, 0, 5.42, 1.09, 0.32, 0.22, 0.16);
    addPart(visual, this.octaGeo, materials.core, 0, 3.55, 1.38, 0.6, 0.66, 0.32);
    for (const side of [-1, 1]) {
      addPart(visual, this.icoGeo, materials.accent, side * 1.65, 4.48, 0, 0.76, 0.7, 0.78);
      addPart(visual, this.boxGeo, materials.body, side * 2.06, 3.0, 0.1, 0.68, 2.2, 0.72);
      addPart(visual, this.icoGeo, materials.accent, side * 2.14, 1.75, 0.3, 0.58, 0.52, 0.6);
      addPart(visual, this.coneGeo, materials.accent, side * 1.3, 5.65, 0, 0.32, 1.0, 0.32, 0, 0, side * 0.25);
    }
    addPart(visual, this.octaGeo, materials.accent, 0, 6.35, 0.05, 0.38, 0.65, 0.38);
    addPart(visual, this.torusGeo, materials.accent, 0, 3.55, 0.4, 1.6, 1.6, 1.6, Math.PI / 2, 0, 0);
    const coreGlow = createGlowSprite(this.zone.colors.bossCore, 3.4, 0.32);
    coreGlow.position.set(0, 3.55, 1.1);
    visual.add(coreGlow);
    const bossLight = new THREE.PointLight(this.zone.colors.bossCore, 2.8, 13, 2);
    bossLight.position.set(0, 3.6, 1.5);
    visual.add(bossLight);
    return {
      root,
      visual,
      centerOffset: 3.25,
      radius: BOSS_DEF.radius,
      flashMaterials,
      updateVisual: (dt, elapsed, _flash, enraged) => {
        visual.position.y = Math.sin(elapsed * 1.25) * 0.16;
        visual.rotation.y = Math.sin(elapsed * 0.6) * 0.035;
        materials.core.emissiveIntensity = (enraged ? 2.7 : 1.8) + Math.sin(elapsed * 4.2) * 0.3;
        materials.accent.emissiveIntensity = (enraged ? 0.9 : 0.36) + Math.sin(elapsed * 2.2) * 0.08;
        coreGlow.scale.setScalar((enraged ? 5.2 : 4.2) + Math.sin(elapsed * 2.7) * 0.25);
        const pulse = 1 + Math.sin(elapsed * 2.1) * 0.025;
        materials.core.emissiveIntensity += pulse - 1;
      },
    };
  }
}
