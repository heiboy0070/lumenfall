import * as THREE from 'three';
import type { World } from './world';
import { getGlowTexture } from './textures';

export type TeleporterState = 'idle' | 'active' | 'ready';

/** 区域星门：底座 + 竖直星环 + 能量膜 + 辅助灯柱。 */
export class Teleporter {
  readonly group = new THREE.Group();
  private readonly ring: THREE.Mesh;
  private readonly ringInner: THREE.Mesh;
  private readonly energy: THREE.Mesh;
  private readonly beam: THREE.Mesh;
  private readonly orbiters: THREE.Group;
  private readonly glow: THREE.Sprite;
  private readonly light: THREE.PointLight;
  private readonly accentMaterial: THREE.MeshStandardMaterial;
  private readonly energyMaterial: THREE.MeshBasicMaterial;
  private readonly beamMaterial: THREE.MeshBasicMaterial;
  private readonly glowMaterial: THREE.SpriteMaterial;
  private readonly padAccentMaterial: THREE.MeshBasicMaterial;
  private readonly baseColor: number;
  private readonly baseY: number;
  private readonly activeColor = 0xffb45e;
  private readonly readyColor = 0x8ef7a4;
  private state: TeleporterState = 'idle';
  private elapsed = 0;
  private charge = 0;

  constructor(scene: THREE.Scene, world: World, position: THREE.Vector2, baseColor: number) {
    this.baseColor = baseColor;
    const z = position.y;
    const y = world.heightAt(position.x, z);
    this.baseY = y;
    this.group.position.set(position.x, y, z);
    this.group.rotation.y = Math.atan2(-position.x, -z);

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0x0b141e,
      metalness: 0.72,
      roughness: 0.38,
      flatShading: true,
    });
    this.accentMaterial = new THREE.MeshStandardMaterial({
      color: baseColor,
      emissive: baseColor,
      emissiveIntensity: 0.8,
      metalness: 0.35,
      roughness: 0.3,
      flatShading: true,
    });
    this.energyMaterial = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.beamMaterial = new THREE.MeshBasicMaterial({
      color: baseColor,
      transparent: true,
      opacity: 0.08,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.padAccentMaterial = new THREE.MeshBasicMaterial({
      color: baseColor,
      toneMapped: false,
      transparent: true,
      opacity: 0.32,
    });
    this.glowMaterial = new THREE.SpriteMaterial({
      map: getGlowTexture(),
      color: baseColor,
      transparent: true,
      opacity: 0.38,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      toneMapped: false,
    });

    const pad = new THREE.Mesh(new THREE.CylinderGeometry(3.25, 3.75, 0.36, 12, 1), metalMat);
    pad.position.y = 0.08;
    pad.receiveShadow = true;
    pad.castShadow = true;
    this.group.add(pad);

    const padInner = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.8, 0.12, 12, 1), this.padAccentMaterial);
    padInner.position.y = 0.32;
    this.group.add(padInner);

    const outerPadRing = new THREE.Mesh(new THREE.TorusGeometry(3.0, 0.11, 4, 28), this.accentMaterial);
    outerPadRing.rotation.x = Math.PI / 2;
    outerPadRing.position.y = 0.34;
    this.group.add(outerPadRing);

    // 星环悬浮在底座上空，像一座悬在头顶的星门；第三人称镜头不会穿过它。
    const gateZ = -2.8;
    const gateY = 7.8;
    this.ring = new THREE.Mesh(new THREE.TorusGeometry(2.8, 0.22, 6, 32), this.accentMaterial);
    this.ring.position.set(0, gateY, gateZ);
    this.ring.castShadow = true;
    this.group.add(this.ring);

    this.ringInner = new THREE.Mesh(new THREE.TorusGeometry(2.2, 0.08, 4, 28), this.accentMaterial);
    this.ringInner.position.set(0, gateY, gateZ);
    this.group.add(this.ringInner);

    this.energy = new THREE.Mesh(new THREE.CircleGeometry(2.1, 32), this.energyMaterial);
    this.energy.position.set(0, gateY, gateZ);
    this.group.add(this.energy);

    // 顶部光束，充能越高越明亮。
    this.beam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.38, 0.74, 9.2, 8, 1, true),
      this.beamMaterial,
    );
    this.beam.position.set(0, 4.6, gateZ);
    this.group.add(this.beam);

    this.orbiters = new THREE.Group();
    this.orbiters.position.set(0, gateY, gateZ);
    for (let i = 0; i < 3; i++) {
      const angle = (i / 3) * Math.PI * 2;
      const orbiter = new THREE.Mesh(new THREE.OctahedronGeometry(0.16, 0), this.accentMaterial);
      orbiter.position.set(Math.cos(angle) * 3.25, Math.sin(angle) * 3.25, 0.45);
      this.orbiters.add(orbiter);
    }
    this.group.add(this.orbiters);

    this.glow = new THREE.Sprite(this.glowMaterial);
    this.glow.position.set(0, gateY, gateZ);
    this.glow.scale.setScalar(9);
    this.group.add(this.glow);

    this.light = new THREE.PointLight(baseColor, 2.2, 18, 1.6);
    this.light.position.set(0, 3.4, gateZ * 0.7);
    this.group.add(this.light);

    scene.add(this.group);
  }

  get position(): THREE.Vector3 {
    return this.group.position;
  }

  get currentState(): TeleporterState {
    return this.state;
  }

  setState(state: TeleporterState): void {
    this.state = state;
    const color =
      state === 'active' ? this.activeColor : state === 'ready' ? this.readyColor : this.baseColor;
    this.accentMaterial.color.setHex(color);
    this.accentMaterial.emissive.setHex(color);
    this.energyMaterial.color.setHex(color);
    this.beamMaterial.color.setHex(color);
    this.glowMaterial.color.setHex(color);
    this.padAccentMaterial.color.setHex(color);
    this.light.color.setHex(color);
    this.light.intensity = state === 'ready' ? 2.6 : state === 'active' ? 2.2 : 1.5;
    this.accentMaterial.emissiveIntensity = state === 'ready' ? 1.2 : state === 'active' ? 0.95 : 0.72;
    this.beamMaterial.opacity = state === 'ready' ? 0.16 : state === 'active' ? 0.065 : 0.02;
    this.energyMaterial.opacity = state === 'ready' ? 0.16 : state === 'active' ? 0.085 : 0.055;
    this.glowMaterial.opacity = state === 'ready' ? 0.28 : state === 'active' ? 0.22 : 0.17;
  }

  setCharge(progress: number): void {
    this.charge = Math.min(1, Math.max(0, progress));
  }

  update(dt: number, elapsed: number): void {
    this.elapsed += dt;
    const speed = this.state === 'active' ? 1.7 : this.state === 'ready' ? 0.65 : 0.35;
    this.ring.rotation.z += dt * speed;
    this.ringInner.rotation.z -= dt * speed * 1.6;
    this.orbiters.rotation.z += dt * speed * 2.2;
    this.orbiters.rotation.y = Math.sin(this.elapsed * 0.45) * 0.12;
    this.group.position.y = this.baseY + Math.sin(elapsed * 1.15) * 0.018;
    this.beam.scale.y = 0.55 + this.charge * 0.5 + Math.sin(elapsed * 2.2) * 0.025;
    this.beam.rotation.y += dt * 0.3;
    this.energyMaterial.opacity =
      (this.state === 'ready' ? 0.15 : this.state === 'active' ? 0.08 : 0.05) +
      Math.sin(elapsed * 2.4) * 0.012;
    this.glow.scale.setScalar((this.state === 'ready' ? 9.5 : this.state === 'active' ? 8 : 7) + Math.sin(elapsed * 1.7) * 0.3);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material?.dispose();
    });
    this.energyMaterial.dispose();
    this.beamMaterial.dispose();
    this.glowMaterial.dispose();
    this.padAccentMaterial.dispose();
  }
}
