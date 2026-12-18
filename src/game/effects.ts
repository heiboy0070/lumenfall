import * as THREE from 'three';
import { clamp, randRange } from './rng';

interface Particle {
  active: boolean;
  position: THREE.Vector3;
  velocity: THREE.Vector3;
  color: THREE.Color;
  size: number;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  alpha: number;
}

interface RingEffect {
  active: boolean;
  mesh: THREE.Mesh;
  life: number;
  maxLife: number;
  startRadius: number;
  endRadius: number;
  alpha: number;
}

interface DamageNumber {
  el: HTMLDivElement;
  active: boolean;
  life: number;
  maxLife: number;
  world: THREE.Vector3;
  driftX: number;
  driftY: number;
  scale: number;
}

export interface BurstOptions {
  speed?: number;
  size?: number;
  life?: number;
  gravity?: number;
  drag?: number;
  upward?: number;
  spread?: number;
}

const PARTICLE_CAPACITY = 420;
const RING_CAPACITY = 10;
const DAMAGE_CAPACITY = 44;

/** 所有战斗反馈：粒子、冲击环、伤害数字。 */
export class Effects {
  private readonly scene: THREE.Scene;
  private readonly particleGeometry: THREE.BufferGeometry;
  private readonly particleMaterial: THREE.ShaderMaterial;
  private readonly particlePoints: THREE.Points;
  private readonly particles: Particle[] = [];
  private readonly positionArray: Float32Array;
  private readonly colorArray: Float32Array;
  private readonly sizeArray: Float32Array;
  private readonly alphaArray: Float32Array;

  private readonly rings: RingEffect[] = [];
  private readonly damageNumbers: DamageNumber[] = [];
  private readonly damageLayer: HTMLElement;
  private readonly tmp = new THREE.Vector3();

  constructor(scene: THREE.Scene, damageLayer: HTMLElement) {
    this.scene = scene;
    this.damageLayer = damageLayer;
    this.positionArray = new Float32Array(PARTICLE_CAPACITY * 3);
    this.colorArray = new Float32Array(PARTICLE_CAPACITY * 3);
    this.sizeArray = new Float32Array(PARTICLE_CAPACITY);
    this.alphaArray = new Float32Array(PARTICLE_CAPACITY);

    for (let i = 0; i < PARTICLE_CAPACITY; i++) {
      this.particles.push({
        active: false,
        position: new THREE.Vector3(),
        velocity: new THREE.Vector3(),
        color: new THREE.Color(1, 1, 1),
        size: 0,
        life: 0,
        maxLife: 1,
        gravity: 0,
        drag: 0.05,
        alpha: 0,
      });
    }

    this.particleGeometry = new THREE.BufferGeometry();
    this.particleGeometry.setAttribute('position', new THREE.BufferAttribute(this.positionArray, 3));
    this.particleGeometry.setAttribute('aColor', new THREE.BufferAttribute(this.colorArray, 3));
    this.particleGeometry.setAttribute('aSize', new THREE.BufferAttribute(this.sizeArray, 1));
    this.particleGeometry.setAttribute('aAlpha', new THREE.BufferAttribute(this.alphaArray, 1));
    this.particleGeometry.setDrawRange(0, PARTICLE_CAPACITY);

    this.particleMaterial = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aAlpha;
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vColor = aColor;
          vAlpha = aAlpha;
          vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(aSize * (680.0 / max(1.0, -mvPosition.z)), 0.0, 64.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;
        void main() {
          vec2 centered = gl_PointCoord - vec2(0.5);
          float dist = length(centered);
          float falloff = smoothstep(0.5, 0.02, dist);
          if (falloff <= 0.001) discard;
          gl_FragColor = vec4(vColor, falloff * vAlpha);
        }
      `,
    });

    this.particlePoints = new THREE.Points(this.particleGeometry, this.particleMaterial);
    this.particlePoints.frustumCulled = false;
    this.particlePoints.renderOrder = 10;
    scene.add(this.particlePoints);

    const ringGeometry = new THREE.RingGeometry(0.78, 1, 48);
    for (let i = 0; i < RING_CAPACITY; i++) {
      const material = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(ringGeometry, material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.visible = false;
      mesh.renderOrder = 9;
      scene.add(mesh);
      this.rings.push({
        active: false,
        mesh,
        life: 0,
        maxLife: 1,
        startRadius: 0.5,
        endRadius: 4,
        alpha: 1,
      });
    }

    for (let i = 0; i < DAMAGE_CAPACITY; i++) {
      const el = document.createElement('div');
      el.className = 'damage-number';
      el.style.opacity = '0';
      this.damageLayer.appendChild(el);
      this.damageNumbers.push({
        el,
        active: false,
        life: 0,
        maxLife: 0.8,
        world: new THREE.Vector3(),
        driftX: 0,
        driftY: 0,
        scale: 1,
      });
    }
  }

  spawnBurst(position: THREE.Vector3, color: number, count: number, options: BurstOptions = {}): void {
    const {
      speed = 4,
      size = 0.16,
      life = 0.55,
      gravity = -8,
      drag = 1.8,
      upward = 0.25,
      spread = 1,
    } = options;
    const colorValue = new THREE.Color(color);
    let spawned = 0;
    for (let i = 0; i < this.particles.length && spawned < count; i++) {
      const particle = this.particles[i] as Particle;
      if (particle.active) continue;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const dirX = Math.sin(phi) * Math.cos(theta) * spread;
      const dirY = Math.cos(phi) * spread + upward;
      const dirZ = Math.sin(phi) * Math.sin(theta) * spread;
      const velocityScale = speed * randRange(Math.random, 0.35, 1);
      particle.active = true;
      particle.position.copy(position);
      particle.velocity.set(dirX * velocityScale, dirY * velocityScale, dirZ * velocityScale);
      particle.color.copy(colorValue);
      particle.size = size * randRange(Math.random, 0.6, 1.25);
      particle.life = life * randRange(Math.random, 0.6, 1.15);
      particle.maxLife = particle.life;
      particle.gravity = gravity;
      particle.drag = drag;
      particle.alpha = 1;
      this.writeParticle(i, particle);
      spawned++;
    }
  }

  spawnRing(position: THREE.Vector3, color: number, endRadius: number, duration = 0.4, alpha = 1): void {
    for (const ring of this.rings) {
      if (ring.active) continue;
      ring.active = true;
      ring.life = duration;
      ring.maxLife = duration;
      ring.startRadius = 0.25;
      ring.endRadius = endRadius;
      ring.alpha = alpha;
      ring.mesh.position.copy(position);
      ring.mesh.position.y += 0.08;
      ring.mesh.visible = true;
      const material = ring.mesh.material as THREE.MeshBasicMaterial;
      material.color.setHex(color);
      material.opacity = alpha;
      ring.mesh.scale.setScalar(ring.startRadius);
      return;
    }
  }

  spawnDamageNumber(
    worldPosition: THREE.Vector3,
    text: string,
    variant: 'enemy' | 'crit' | 'player' | 'heal' | 'boss' = 'enemy',
  ): void {
    let target = this.damageNumbers.find((entry) => !entry.active);
    if (!target) {
      target = this.damageNumbers.reduce((oldest, entry) =>
        entry.life < oldest.life ? entry : oldest,
      );
    }
    if (!target) return;
    target.active = true;
    target.world.copy(worldPosition);
    target.life = variant === 'crit' ? 0.95 : 0.72;
    target.maxLife = target.life;
    target.driftX = randRange(Math.random, -24, 24);
    target.driftY = variant === 'crit' ? -42 : -30;
    target.scale = variant === 'crit' ? 1.35 : variant === 'boss' ? 1.2 : 1;
    target.el.textContent = text;
    target.el.className = `damage-number damage-number--${variant}`;
    target.el.style.opacity = '1';
    target.el.style.transform = 'translate(-50%, -50%)';
    target.el.style.display = 'block';
  }

  update(dt: number, camera: THREE.Camera, viewportWidth: number, viewportHeight: number): void {
    let particleDirty = false;
    for (let i = 0; i < this.particles.length; i++) {
      const particle = this.particles[i] as Particle;
      if (!particle.active) {
        if (this.alphaArray[i] !== 0) {
          this.alphaArray[i] = 0;
          this.sizeArray[i] = 0;
          particleDirty = true;
        }
        continue;
      }
      particle.life -= dt;
      if (particle.life <= 0) {
        particle.active = false;
        this.alphaArray[i] = 0;
        this.sizeArray[i] = 0;
        particleDirty = true;
        continue;
      }
      particle.velocity.y += particle.gravity * dt;
      particle.velocity.multiplyScalar(Math.max(0, 1 - particle.drag * dt));
      particle.position.addScaledVector(particle.velocity, dt);
      particle.alpha = clamp(particle.life / particle.maxLife, 0, 1);
      this.writeParticle(i, particle);
      particleDirty = true;
    }
    if (particleDirty) {
      this.particleGeometry.attributes.position.needsUpdate = true;
      this.particleGeometry.attributes.aColor.needsUpdate = true;
      this.particleGeometry.attributes.aSize.needsUpdate = true;
      this.particleGeometry.attributes.aAlpha.needsUpdate = true;
    }

    for (const ring of this.rings) {
      if (!ring.active) continue;
      ring.life -= dt;
      if (ring.life <= 0) {
        ring.active = false;
        ring.mesh.visible = false;
        continue;
      }
      const t = 1 - clamp(ring.life / ring.maxLife, 0, 1);
      const eased = 1 - (1 - t) * (1 - t) * (1 - t);
      const radius = ring.startRadius + (ring.endRadius - ring.startRadius) * eased;
      ring.mesh.scale.setScalar(radius);
      const material = ring.mesh.material as THREE.MeshBasicMaterial;
      material.opacity = ring.alpha * (1 - t) * (1 - t);
    }

    for (const number of this.damageNumbers) {
      if (!number.active) continue;
      number.life -= dt;
      if (number.life <= 0) {
        number.active = false;
        number.el.style.display = 'none';
        continue;
      }
      const t = 1 - number.life / number.maxLife;
      this.tmp.copy(number.world).project(camera);
      if (this.tmp.z < -1 || this.tmp.z > 1) {
        number.el.style.display = 'none';
        continue;
      }
      const x = (this.tmp.x * 0.5 + 0.5) * viewportWidth;
      const y = (-this.tmp.y * 0.5 + 0.5) * viewportHeight;
      const rise = Math.sin(Math.min(1, t * 1.5) * Math.PI * 0.5) * 44;
      number.el.style.display = 'block';
      number.el.style.opacity = String(clamp(1 - Math.pow(t, 2.3), 0, 1));
      number.el.style.transform = `translate(-50%, -50%) translate(${x + number.driftX * t}px, ${y + number.driftY * t - rise}px) scale(${number.scale})`;
    }
  }

  clear(): void {
    for (let i = 0; i < this.particles.length; i++) {
      const particle = this.particles[i] as Particle;
      particle.active = false;
      this.alphaArray[i] = 0;
      this.sizeArray[i] = 0;
      this.writeParticle(i, particle);
    }
    this.particleGeometry.attributes.position.needsUpdate = true;
    this.particleGeometry.attributes.aColor.needsUpdate = true;
    this.particleGeometry.attributes.aSize.needsUpdate = true;
    this.particleGeometry.attributes.aAlpha.needsUpdate = true;
    for (const ring of this.rings) {
      ring.active = false;
      ring.mesh.visible = false;
    }
    for (const number of this.damageNumbers) {
      number.active = false;
      number.el.style.display = 'none';
    }
  }

  private writeParticle(index: number, particle: Particle): void {
    const offset3 = index * 3;
    this.positionArray[offset3] = particle.position.x;
    this.positionArray[offset3 + 1] = particle.position.y;
    this.positionArray[offset3 + 2] = particle.position.z;
    this.colorArray[offset3] = particle.color.r;
    this.colorArray[offset3 + 1] = particle.color.g;
    this.colorArray[offset3 + 2] = particle.color.b;
    this.sizeArray[index] = particle.size;
    this.alphaArray[index] = particle.alpha;
  }
}
