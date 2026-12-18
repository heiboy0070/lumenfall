import * as THREE from 'three';
import { GAME_CONFIG, type PlayerStats } from './config';
import { clamp, damp } from './rng';
import type { World } from './world';
import { createGlowSprite } from './textures';
import type { Input } from './input';

export interface PlayerUpdateResult {
  moving: boolean;
  dashStarted: boolean;
}

/** 第三人称星陨游侠：移动、冲刺、射击冷却与程序化骨骼摆动。 */
export class Player {
  readonly group = new THREE.Group();
  readonly model = new THREE.Group();
  readonly stats: PlayerStats;
  hp: number;
  maxHp: number;
  alive = true;
  invulnerability = 0;
  dashTimer = 0;
  dashCooldown = 0;
  dashCooldownMax = 2.2;
  pulseCooldown = 0;
  pulseCooldownMax = 9;
  fireCooldown = 0;
  yaw = 0;

  private dashDirection = new THREE.Vector3(0, 0, -1);
  private readonly moveDirection = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly right = new THREE.Vector3();
  private readonly leftLeg: THREE.Group;
  private readonly rightLeg: THREE.Group;
  private readonly leftArm: THREE.Group;
  private readonly rightArm: THREE.Group;
  private readonly gunGroup: THREE.Group;
  private readonly muzzle: THREE.Object3D;
  private readonly muzzleFlash: THREE.Sprite;
  private readonly muzzleFlashMaterial: THREE.SpriteMaterial;
  private readonly torso: THREE.Mesh;
  private readonly backpackCells: THREE.Mesh[] = [];
  private readonly visorMaterial: THREE.MeshStandardMaterial;
  private walkTime = 0;
  private moveBlend = 0;
  private recoil = 0;
  private flash = 0;
  private modelBob = 0;
  private baseGunZ = -0.42;

  constructor(scene: THREE.Scene) {
    this.group.name = 'player';
    this.group.add(this.model);
    scene.add(this.group);

    const armorMat = new THREE.MeshStandardMaterial({
      color: 0x2f7b84,
      metalness: 0.35,
      roughness: 0.38,
      flatShading: true,
      emissive: 0x0a2f36,
      emissiveIntensity: 0.22,
    });
    const armorDarkMat = new THREE.MeshStandardMaterial({
      color: 0x0c1822,
      metalness: 0.5,
      roughness: 0.46,
      flatShading: true,
    });
    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x7b8d96,
      metalness: 0.72,
      roughness: 0.32,
      flatShading: true,
    });
    const jointMat = new THREE.MeshStandardMaterial({
      color: 0x182228,
      metalness: 0.25,
      roughness: 0.7,
      flatShading: true,
    });
    this.visorMaterial = new THREE.MeshStandardMaterial({
      color: 0xffb45e,
      emissive: 0xff8a2e,
      emissiveIntensity: 1.6,
      roughness: 0.2,
      metalness: 0.2,
      flatShading: true,
    });
    const cellMat = new THREE.MeshStandardMaterial({
      color: 0x62f7e5,
      emissive: 0x2bd9c8,
      emissiveIntensity: 1.25,
      roughness: 0.3,
      metalness: 0.15,
      flatShading: true,
    });

    const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.28, 0.36), armorDarkMat);
    pelvis.position.y = 0.94;
    pelvis.castShadow = true;
    this.model.add(pelvis);

    this.torso = new THREE.Mesh(new THREE.BoxGeometry(0.74, 0.78, 0.44), armorMat);
    this.torso.position.y = 1.32;
    this.torso.castShadow = true;
    this.model.add(this.torso);

    const chestPlate = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.1), armorDarkMat);
    chestPlate.position.set(0, 1.44, -0.25);
    chestPlate.castShadow = true;
    this.model.add(chestPlate);

    const backpack = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.26), armorDarkMat);
    backpack.position.set(0, 1.35, 0.34);
    backpack.castShadow = true;
    this.model.add(backpack);
    for (let i = 0; i < 3; i++) {
      const cell = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.15, 0.04), cellMat);
      cell.position.set(-0.16 + i * 0.16, 1.4, 0.485);
      this.model.add(cell);
      this.backpackCells.push(cell);
    }

    const backGlow = createGlowSprite(0x62f7e5, 1.25, 0.35);
    backGlow.position.set(0, 1.36, 0.42);
    this.model.add(backGlow);

    const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.31, 1), armorMat);
    head.position.y = 1.96;
    head.castShadow = true;
    this.model.add(head);

    const visor = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.14, 0.09), this.visorMaterial);
    visor.position.set(0, 1.97, -0.27);
    this.model.add(visor);

    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 4), metalMat);
    antenna.position.set(0.2, 2.28, -0.02);
    antenna.rotation.z = -0.2;
    this.model.add(antenna);
    const antennaTip = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), cellMat);
    antennaTip.position.set(0.24, 2.49, -0.02);
    this.model.add(antennaTip);

    const shoulderLeft = new THREE.Mesh(new THREE.DodecahedronGeometry(0.23, 0), armorMat);
    shoulderLeft.position.set(-0.49, 1.57, 0);
    shoulderLeft.castShadow = true;
    this.model.add(shoulderLeft);
    const shoulderRight = new THREE.Mesh(new THREE.DodecahedronGeometry(0.23, 0), armorMat);
    shoulderRight.position.set(0.49, 1.57, 0);
    shoulderRight.castShadow = true;
    this.model.add(shoulderRight);

    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.52, 1.54, 0);
    const leftUpper = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.44, 0.23), jointMat);
    leftUpper.position.y = -0.23;
    leftUpper.castShadow = true;
    this.leftArm.add(leftUpper);
    const leftFore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.2), armorMat);
    leftFore.position.y = -0.62;
    leftFore.castShadow = true;
    this.leftArm.add(leftFore);
    this.model.add(this.leftArm);

    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.52, 1.54, 0);
    const rightUpper = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.44, 0.23), jointMat);
    rightUpper.position.y = -0.23;
    rightUpper.castShadow = true;
    this.rightArm.add(rightUpper);
    const rightFore = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.42, 0.2), armorMat);
    rightFore.position.y = -0.62;
    rightFore.castShadow = true;
    this.rightArm.add(rightFore);
    this.rightArm.rotation.x = -0.95;
    this.model.add(this.rightArm);

    this.leftLeg = new THREE.Group();
    this.leftLeg.position.set(-0.22, 0.86, 0);
    const leftThigh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.4, 0.27), armorDarkMat);
    leftThigh.position.y = -0.2;
    leftThigh.castShadow = true;
    this.leftLeg.add(leftThigh);
    const leftShin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.4, 0.23), armorMat);
    leftShin.position.y = -0.59;
    leftShin.castShadow = true;
    this.leftLeg.add(leftShin);
    const leftBoot = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.18, 0.38), jointMat);
    leftBoot.position.set(0, -0.83, -0.05);
    leftBoot.castShadow = true;
    this.leftLeg.add(leftBoot);
    this.model.add(this.leftLeg);

    this.rightLeg = new THREE.Group();
    this.rightLeg.position.set(0.22, 0.86, 0);
    const rightThigh = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.4, 0.27), armorDarkMat);
    rightThigh.position.y = -0.2;
    rightThigh.castShadow = true;
    this.rightLeg.add(rightThigh);
    const rightShin = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.4, 0.23), armorMat);
    rightShin.position.y = -0.59;
    rightShin.castShadow = true;
    this.rightLeg.add(rightShin);
    const rightBoot = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.18, 0.38), jointMat);
    rightBoot.position.set(0, -0.83, -0.05);
    rightBoot.castShadow = true;
    this.rightLeg.add(rightBoot);
    this.model.add(this.rightLeg);

    this.gunGroup = new THREE.Group();
    this.gunGroup.position.set(0.38, 1.36, this.baseGunZ);
    const gunBody = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.22, 0.72), metalMat);
    gunBody.position.z = -0.18;
    gunBody.castShadow = true;
    this.gunGroup.add(gunBody);
    const gunStock = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.28), armorDarkMat);
    gunStock.position.set(0, 0, 0.28);
    gunStock.castShadow = true;
    this.gunGroup.add(gunStock);
    const barrel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.78, 6), metalMat);
    barrel.rotation.x = Math.PI / 2;
    barrel.position.set(0, 0.025, -0.88);
    barrel.castShadow = true;
    this.gunGroup.add(barrel);
    const barrelTip = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.16, 0.14), armorDarkMat);
    barrelTip.position.set(0, 0.03, -1.25);
    this.gunGroup.add(barrelTip);
    const gunCell = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.3), cellMat);
    gunCell.position.set(0, 0.15, -0.08);
    this.gunGroup.add(gunCell);
    this.muzzle = new THREE.Object3D();
    this.muzzle.position.set(0, 0.03, -1.35);
    this.gunGroup.add(this.muzzle);
    this.muzzleFlash = createGlowSprite(0xffb45e, 0.9, 0.9);
    this.muzzleFlashMaterial = this.muzzleFlash.material as THREE.SpriteMaterial;
    this.muzzleFlash.position.set(0, 0.03, -1.38);
    this.muzzleFlash.visible = false;
    this.gunGroup.add(this.muzzleFlash);
    this.model.add(this.gunGroup);

    const suitLight = new THREE.PointLight(0x9fe9ff, 2.1, 9, 2);
    suitLight.position.set(0, 1.35, -0.2);
    this.model.add(suitLight);

    this.stats = {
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
    this.hp = this.stats.maxHp;
    this.maxHp = this.stats.maxHp;
    this.dashCooldownMax = this.stats.dashCooldown;
    this.pulseCooldownMax = this.stats.pulseCooldown;
  }

  applyStats(next: PlayerStats, healForMaxIncrease = false): void {
    const oldMax = this.maxHp;
    this.stats.damage = next.damage;
    this.stats.fireRate = next.fireRate;
    this.stats.moveSpeed = next.moveSpeed;
    this.stats.critChance = next.critChance;
    this.stats.critMult = next.critMult;
    this.stats.projectiles = next.projectiles;
    this.stats.projectileDamageMult = next.projectileDamageMult;
    this.stats.pierce = next.pierce;
    this.stats.pickupRadius = next.pickupRadius;
    this.stats.xpMult = next.xpMult;
    this.stats.dashCooldown = next.dashCooldown;
    this.stats.pulseCooldown = next.pulseCooldown;
    this.stats.pulseDamage = next.pulseDamage;
    this.stats.pulseRadius = next.pulseRadius;
    this.stats.lifesteal = next.lifesteal;
    this.stats.bossDamageMult = next.bossDamageMult;
    this.stats.maxHp = next.maxHp;
    this.maxHp = next.maxHp;
    this.dashCooldownMax = next.dashCooldown;
    this.pulseCooldownMax = next.pulseCooldown;
    this.dashCooldown = Math.min(this.dashCooldown, this.dashCooldownMax);
    this.pulseCooldown = Math.min(this.pulseCooldown, this.pulseCooldownMax);
    if (healForMaxIncrease && this.maxHp > oldMax) {
      this.hp = Math.min(this.maxHp, this.hp + (this.maxHp - oldMax));
    }
    this.hp = clamp(this.hp, 0, this.maxHp);
  }

  reset(world: World, stats: PlayerStats, yaw: number): void {
    this.applyStats(stats, false);
    this.maxHp = stats.maxHp;
    this.hp = stats.maxHp;
    this.stats.maxHp = stats.maxHp;
    this.alive = true;
    this.invulnerability = 0;
    this.dashTimer = 0;
    this.dashCooldown = 0;
    this.pulseCooldown = 0;
    this.fireCooldown = 0;
    this.recoil = 0;
    this.flash = 0;
    this.model.visible = true;
    this.group.visible = true;
    this.group.position.set(0, world.heightAt(0, 0), 0);
    this.yaw = yaw;
    this.group.rotation.y = yaw;
    this.model.position.y = 0;
    this.walkTime = 0;
    this.moveBlend = 0;
  }

  teleportToStart(world: World, yaw: number): void {
    this.group.position.set(0, world.heightAt(0, 0), 0);
    this.yaw = yaw;
    this.group.rotation.y = yaw;
    this.dashTimer = 0;
    this.invulnerability = Math.max(this.invulnerability, 1.2);
    this.model.visible = true;
    this.group.visible = true;
  }

  setAccentColor(color: number): void {
    this.muzzleFlashMaterial.color.setHex(color);
  }

  updateMovement(dt: number, input: Input, world: World, cameraYaw: number): PlayerUpdateResult {
    let dashStarted = false;
    this.invulnerability = Math.max(0, this.invulnerability - dt);
    this.dashCooldown = Math.max(0, this.dashCooldown - dt);
    this.pulseCooldown = Math.max(0, this.pulseCooldown - dt);
    this.fireCooldown = Math.max(0, this.fireCooldown - dt);
    if (!this.alive) {
      return { moving: false, dashStarted };
    }

    this.forward.set(-Math.sin(cameraYaw), 0, -Math.cos(cameraYaw));
    this.right.set(Math.cos(cameraYaw), 0, -Math.sin(cameraYaw));
    const forwardInput = (input.isDown('KeyW', 'ArrowUp') ? 1 : 0) - (input.isDown('KeyS', 'ArrowDown') ? 1 : 0);
    const rightInput = (input.isDown('KeyD', 'ArrowRight') ? 1 : 0) - (input.isDown('KeyA', 'ArrowLeft') ? 1 : 0);
    this.moveDirection.set(0, 0, 0);
    this.moveDirection.addScaledVector(this.forward, forwardInput);
    this.moveDirection.addScaledVector(this.right, rightInput);
    if (this.moveDirection.lengthSq() > 0) this.moveDirection.normalize();
    const moving = this.moveDirection.lengthSq() > 0.001;

    if (input.wasPressed('Space') && this.dashCooldown <= 0) {
      this.dashDirection.copy(moving ? this.moveDirection : this.forward);
      this.dashTimer = GAME_CONFIG.dashDuration;
      this.dashCooldown = this.stats.dashCooldown;
      this.invulnerability = Math.max(this.invulnerability, GAME_CONFIG.dashInvulnerability);
      dashStarted = true;
    }

    if (this.dashTimer > 0) {
      this.dashTimer = Math.max(0, this.dashTimer - dt);
      this.group.position.addScaledVector(this.dashDirection, GAME_CONFIG.dashSpeed * dt);
    } else if (moving) {
      this.group.position.addScaledVector(this.moveDirection, this.stats.moveSpeed * dt);
    }
    world.clampToPlayArea(this.group.position, 0.8);
    this.group.position.y = world.heightAt(this.group.position.x, this.group.position.z);
    this.yaw = cameraYaw;
    this.group.rotation.y = cameraYaw;
    this.moveBlend = damp(this.moveBlend, moving ? 1 : 0, 10, dt);
    this.walkTime += dt * (moving ? 1 : 0.35) * 9.5;
    this.modelBob = Math.sin(this.walkTime * 2) * 0.028 * this.moveBlend;
    this.model.position.y = this.modelBob;
    this.recoil = damp(this.recoil, 0, 16, dt);
    this.flash = Math.max(0, this.flash - dt * 16);
    this.animateModel();
    return { moving, dashStarted };
  }

  tryShoot(): boolean {
    if (!this.alive || this.fireCooldown > 0) return false;
    this.fireCooldown = 1 / Math.max(0.1, this.stats.fireRate);
    this.recoil = 1;
    this.flash = 1;
    return true;
  }

  tryPulse(): boolean {
    if (!this.alive || this.pulseCooldown > 0) return false;
    this.pulseCooldown = this.stats.pulseCooldown;
    return true;
  }

  takeDamage(amount: number): number {
    if (!this.alive || this.invulnerability > 0) return 0;
    const actual = Math.min(this.hp, Math.max(0, amount));
    this.hp -= actual;
    this.invulnerability = GAME_CONFIG.playerHitInvulnerability;
    if (this.hp <= 0) {
      this.hp = 0;
      this.alive = false;
    }
    return actual;
  }

  heal(amount: number): number {
    if (!this.alive) return 0;
    const actual = Math.min(this.maxHp - this.hp, Math.max(0, amount));
    this.hp += actual;
    return actual;
  }

  getMuzzleWorldPosition(target: THREE.Vector3): void {
    this.group.updateMatrixWorld(true);
    this.muzzle.getWorldPosition(target);
  }

  getCenterPosition(target: THREE.Vector3): void {
    target.set(this.group.position.x, this.group.position.y + 1.1, this.group.position.z);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  private animateModel(): void {
    const stride = Math.sin(this.walkTime) * 0.58 * this.moveBlend;
    this.leftLeg.rotation.x = stride;
    this.rightLeg.rotation.x = -stride;
    this.leftArm.rotation.x = -stride * 0.7;
    this.rightArm.rotation.x = -0.95 + stride * 0.16;
    this.torso.rotation.y = Math.sin(this.walkTime * 0.5) * 0.04 * this.moveBlend;
    this.leftArm.rotation.z = -0.08 - Math.abs(stride) * 0.1;
    this.rightArm.rotation.z = 0.1 + Math.abs(stride) * 0.06;
    this.gunGroup.position.z = this.baseGunZ + this.recoil * 0.12;
    this.gunGroup.position.y = 1.36 + Math.sin(this.walkTime * 2) * 0.018 * this.moveBlend;
    this.gunGroup.rotation.x = this.recoil * 0.06;
    this.gunGroup.rotation.y = -0.03;
    this.muzzleFlash.visible = this.flash > 0.02;
    const flashScale = 0.5 + this.flash * 1.15;
    this.muzzleFlash.scale.setScalar(flashScale);
    this.muzzleFlashMaterial.opacity = clamp(this.flash, 0, 1) * 0.9;
    const cellGlow = 1.15 + Math.sin(this.walkTime * 0.6) * 0.18;
    for (const cell of this.backpackCells) {
      const material = cell.material as THREE.MeshStandardMaterial;
      material.emissiveIntensity = cellGlow;
    }
    this.visorMaterial.emissiveIntensity = 1.45 + Math.sin(this.walkTime * 0.9) * 0.2;
  }
}
