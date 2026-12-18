import * as THREE from 'three';
import type { ZoneDef } from './config';
import type { Player } from './player';
import type { World } from './world';
import { RELIC_BY_ID } from './upgrades';
import { createGlowSprite, getGlowTexture } from './textures';
import { clamp, damp } from './rng';

export interface Chest {
  id: number;
  group: THREE.Group;
  lid: THREE.Group;
  opened: boolean;
  openProgress: number;
  position: THREE.Vector3;
  beacon: THREE.Sprite;
  beam: THREE.Mesh;
  seamMaterial: THREE.MeshBasicMaterial;
}

interface XpOrb {
  active: boolean;
  sprite: THREE.Sprite;
  position: THREE.Vector3;
  baseY: number;
  value: number;
  phase: number;
  collected: boolean;
}

interface RelicPickup {
  active: boolean;
  group: THREE.Group;
  position: THREE.Vector3;
  baseY: number;
  relicId: string;
  phase: number;
  material: THREE.MeshStandardMaterial;
  glow: THREE.Sprite;
}

const XP_CAPACITY = 180;
const RELIC_CAPACITY = 8;

/** 经验球、遗物掉落与宝箱。 */
export class PickupManager {
  readonly root = new THREE.Group();
  readonly chests: Chest[] = [];
  private readonly scene: THREE.Scene;
  private readonly world: World;
  private readonly zone: ZoneDef;
  private readonly xpOrbs: XpOrb[] = [];
  private readonly relicPickups: RelicPickup[] = [];
  private readonly xpMaterial: THREE.SpriteMaterial;
  private readonly temp = new THREE.Vector3();
  private elapsed = 0;

  constructor(scene: THREE.Scene, world: World, zone: ZoneDef, chestPositions: THREE.Vector2[]) {
    this.scene = scene;
    this.world = world;
    this.zone = zone;
    scene.add(this.root);

    this.xpMaterial = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: 0xa9fff2,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    for (let i = 0; i < XP_CAPACITY; i++) {
      const sprite = new THREE.Sprite(this.xpMaterial);
      sprite.visible = false;
      this.root.add(sprite);
      this.xpOrbs.push({
        active: false,
        sprite,
        position: new THREE.Vector3(),
        baseY: 0,
        value: 0,
        phase: 0,
        collected: false,
      });
    }

    for (let i = 0; i < RELIC_CAPACITY; i++) {
      const group = new THREE.Group();
      const material = new THREE.MeshStandardMaterial({
        color: 0xffb45e,
        emissive: 0xffb45e,
        emissiveIntensity: 1.2,
        roughness: 0.25,
        metalness: 0.4,
        flatShading: true,
      });
      const gem = new THREE.Mesh(new THREE.OctahedronGeometry(0.38, 0), material);
      gem.rotation.set(0.3, 0.4, 0.1);
      group.add(gem);
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(0.52, 0.045, 4, 18),
        new THREE.MeshBasicMaterial({
          color: 0xffb45e,
          transparent: true,
          opacity: 0.7,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
          toneMapped: false,
        }),
      );
      ring.rotation.x = Math.PI / 2;
      group.add(ring);
      const glow = createGlowSprite(0xffb45e, 2.2, 0.45);
      group.add(glow);
      group.visible = false;
      this.root.add(group);
      this.relicPickups.push({
        active: false,
        group,
        position: new THREE.Vector3(),
        baseY: 0,
        relicId: '',
        phase: 0,
        material,
        glow,
      });
    }

    chestPositions.forEach((position, index) => this.createChest(position, index));
  }

  spawnXp(position: THREE.Vector3, value: number): void {
    const orb = this.xpOrbs.find((entry) => !entry.active);
    if (!orb) return;
    orb.active = true;
    orb.sprite.visible = true;
    orb.position.set(position.x, 0, position.z);
    orb.position.y = this.world.heightAt(position.x, position.z) + 0.8;
    orb.baseY = orb.position.y;
    orb.value = value;
    orb.phase = Math.random() * Math.PI * 2;
    orb.collected = false;
    orb.sprite.scale.setScalar(0.42 + Math.min(0.25, value * 0.03));
    orb.sprite.position.copy(orb.position);
  }

  spawnRelic(position: THREE.Vector3, relicId: string): void {
    const pickup = this.relicPickups.find((entry) => !entry.active);
    if (!pickup) return;
    const def = RELIC_BY_ID[relicId];
    const color =
      def?.rarity === 'epic' ? 0xc49bff : def?.rarity === 'legendary' ? 0xff8f5a : 0xffb45e;
    pickup.active = true;
    pickup.group.visible = true;
    pickup.relicId = relicId;
    pickup.phase = Math.random() * Math.PI * 2;
    pickup.material.color.setHex(color);
    pickup.material.emissive.setHex(color);
    pickup.glow.material.color.setHex(color);
    pickup.group.position.set(position.x, this.world.heightAt(position.x, position.z) + 1.4, position.z);
    pickup.position.copy(pickup.group.position);
    pickup.baseY = pickup.group.position.y;
    pickup.group.scale.setScalar(1);
  }

  getNearestChest(position: THREE.Vector3, maxDistance = 4.4): Chest | null {
    let best: Chest | null = null;
    let bestDistance = maxDistance;
    for (const chest of this.chests) {
      if (chest.opened) continue;
      const distance = Math.hypot(position.x - chest.position.x, position.z - chest.position.z);
      if (distance < bestDistance) {
        best = chest;
        bestDistance = distance;
      }
    }
    return best;
  }

  openChest(chest: Chest, relicId: string): boolean {
    if (chest.opened) return false;
    chest.opened = true;
    chest.beacon.visible = false;
    chest.beam.visible = false;
    this.spawnRelic(chest.position, relicId);
    return true;
  }

  update(
    dt: number,
    elapsed: number,
    player: Player,
    onXp: (value: number) => void,
    onRelic: (relicId: string) => void,
  ): void {
    this.elapsed = elapsed;
    const playerX = player.group.position.x;
    const playerY = player.group.position.y + 1.05;
    const playerZ = player.group.position.z;
    const pickupRadius = player.stats.pickupRadius;

    for (const orb of this.xpOrbs) {
      if (!orb.active) continue;
      const dx = playerX - orb.position.x;
      const dz = playerZ - orb.position.z;
      const distance = Math.hypot(dx, dz);
      if (player.alive && distance < pickupRadius) {
        const pull = 1 - Math.exp(-8.5 * dt);
        orb.position.x += dx * pull;
        orb.position.z += dz * pull;
        orb.position.y += (playerY - orb.position.y) * pull;
        if (distance < 1.15) {
          orb.active = false;
          orb.sprite.visible = false;
          onXp(orb.value);
          continue;
        }
      } else {
        orb.position.y = orb.baseY + Math.sin(elapsed * 2.5 + orb.phase) * 0.16;
      }
      orb.sprite.position.copy(orb.position);
    }

    for (const pickup of this.relicPickups) {
      if (!pickup.active) continue;
      const dx = playerX - pickup.position.x;
      const dz = playerZ - pickup.position.z;
      const distance = Math.hypot(dx, dz);
      if (player.alive && distance < Math.max(5.2, pickupRadius * 0.85)) {
        const pull = 1 - Math.exp(-4.6 * dt);
        pickup.position.x += dx * pull;
        pickup.position.z += dz * pull;
        pickup.position.y += (playerY - pickup.position.y) * pull;
        if (distance < 1.35) {
          pickup.active = false;
          pickup.group.visible = false;
          onRelic(pickup.relicId);
          continue;
        }
      } else {
        pickup.position.y = pickup.baseY + Math.sin(elapsed * 1.8 + pickup.phase) * 0.18;
      }
      pickup.group.position.copy(pickup.position);
      pickup.group.rotation.y += dt * 1.5;
      pickup.group.scale.setScalar(1 + Math.sin(elapsed * 3 + pickup.phase) * 0.05);
    }

    for (const chest of this.chests) {
      chest.position.copy(chest.group.position);
      if (chest.opened) {
        chest.openProgress = Math.min(1, chest.openProgress + dt * 2.1);
        const eased = 1 - Math.pow(1 - chest.openProgress, 3);
        chest.lid.rotation.x = -eased * 1.22;
        chest.seamMaterial.opacity = 0.2 + (1 - eased) * 0.7;
      } else {
        chest.beacon.position.y = 2.45 + Math.sin(elapsed * 1.7 + chest.id * 1.4) * 0.18;
      }
    }
  }

  dispose(): void {
    for (const chest of this.chests) {
      chest.group.traverse((object) => {
        const mesh = object as THREE.Mesh;
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
        if (Array.isArray(material)) material.forEach((item) => item.dispose());
        else material?.dispose();
      });
    }
    this.chests.length = 0;
    this.xpMaterial.dispose();
    this.relicPickups.forEach((pickup) => {
      pickup.material.dispose();
    });
    this.root.removeFromParent();
    this.scene.remove(this.root);
  }

  private createChest(position: THREE.Vector2, index: number): void {
    const group = new THREE.Group();
    const z = position.y;
    group.position.set(position.x, this.world.heightAt(position.x, z), z);
    group.rotation.y = Math.atan2(-position.x, -z);

    const baseMat = new THREE.MeshStandardMaterial({
      color: 0x101b25,
      metalness: 0.6,
      roughness: 0.42,
      flatShading: true,
    });
    const trimMat = new THREE.MeshStandardMaterial({
      color: this.zone.colors.accent,
      emissive: this.zone.colors.accent,
      emissiveIntensity: 0.65,
      metalness: 0.35,
      roughness: 0.35,
      flatShading: true,
    });
    const seamMaterial = new THREE.MeshBasicMaterial({
      color: this.zone.colors.monolithGlow,
      transparent: true,
      opacity: 0.85,
      toneMapped: false,
    });

    const base = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.72, 1.12), baseMat);
    base.position.y = 0.42;
    base.castShadow = true;
    base.receiveShadow = true;
    group.add(base);

    const frontTrim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.1, 0.08), trimMat);
    frontTrim.position.set(0, 0.76, 0.57);
    group.add(frontTrim);
    const seam = new THREE.Mesh(new THREE.BoxGeometry(1.22, 0.05, 0.04), seamMaterial);
    seam.position.set(0, 0.81, 0.58);
    group.add(seam);

    const lid = new THREE.Group();
    lid.position.set(0, 0.8, -0.56);
    const lidMesh = new THREE.Mesh(new THREE.BoxGeometry(1.55, 0.3, 1.12), baseMat);
    lidMesh.position.set(0, 0.15, 0.56);
    lidMesh.castShadow = true;
    lid.add(lidMesh);
    const lidTrim = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.08, 0.08), trimMat);
    lidTrim.position.set(0, 0.31, 1.12);
    lid.add(lidTrim);
    group.add(lid);

    const beacon = createGlowSprite(this.zone.colors.accent, 2.7, 0.42);
    beacon.position.y = 2.45;
    group.add(beacon);
    const beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.22, 3.0, 5, 1, true),
      new THREE.MeshBasicMaterial({
        color: this.zone.colors.accent,
        transparent: true,
        opacity: 0.11,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
    );
    beam.position.y = 1.6;
    group.add(beam);

    this.root.add(group);
    this.chests.push({
      id: index,
      group,
      lid,
      opened: false,
      openProgress: 0,
      position: group.position.clone(),
      beacon,
      beam,
      seamMaterial,
    });
  }
}
