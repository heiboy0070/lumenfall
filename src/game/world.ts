import * as THREE from 'three';
import { WORLD_CONFIG, getZone, type ZoneDef } from './config';
import { clamp, mulberry32, randRange, type Rng } from './rng';
import { getGlowTexture } from './textures';

export interface Landmarks {
  teleporter: THREE.Vector2;
  chests: THREE.Vector2[];
}

interface SkyAnchor {
  sun: [number, number, number];
  planet: [number, number, number];
  ringRotation: [number, number, number];
}

const SKY_ANCHORS: SkyAnchor[] = [
  { sun: [-86, 42, -128], planet: [86, 62, -168], ringRotation: [1.18, 0.18, 0.34] },
  { sun: [72, 48, -132], planet: [-92, 52, -160], ringRotation: [1.05, -0.2, 0.28] },
  { sun: [54, 34, -140], planet: [-86, 56, -160], ringRotation: [1.22, 0.12, 0.42] },
];

/** 负责低多边形地形、天空、植被、灯光和区域地标。 */
export class World {
  readonly group = new THREE.Group();
  private readonly scene: THREE.Scene;
  private zoneRoot: THREE.Group | null = null;
  private terrainMesh: THREE.Mesh | null = null;
  private hemiLight: THREE.HemisphereLight;
  private sunLight: THREE.DirectionalLight;
  private fireflyPoints: THREE.Points | null = null;
  private fireflyBase: Float32Array | null = null;
  private fireflyPhase: Float32Array | null = null;
  private fireflyCount = 0;
  private planet: THREE.Mesh | null = null;
  private planetRing: THREE.Mesh | null = null;
  private currentZone: ZoneDef = getZone(1);
  private seed: number = WORLD_CONFIG.titleSeed;
  private reserved: THREE.Vector2[] = [];
  private landmarks: Landmarks = { teleporter: new THREE.Vector2(36, 0), chests: [] };
  private crystalMaterials: THREE.MeshStandardMaterial[] = [];
  private disposed = false;

  constructor(scene: THREE.Scene) {
    this.scene = scene;
    scene.add(this.group);

    this.hemiLight = new THREE.HemisphereLight(0xffffff, 0x111111, 1.3);
    scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 2.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 1;
    this.sunLight.shadow.camera.far = 190;
    this.sunLight.shadow.camera.left = -68;
    this.sunLight.shadow.camera.right = 68;
    this.sunLight.shadow.camera.top = 68;
    this.sunLight.shadow.camera.bottom = -68;
    this.sunLight.shadow.bias = -0.0008;
    this.sunLight.shadow.normalBias = 0.035;
    scene.add(this.sunLight);
    scene.add(this.sunLight.target);
  }

  loadZone(zoneNumber: number, seed: number): Landmarks {
    this.disposeZone();
    this.currentZone = getZone(zoneNumber);
    this.seed = seed >>> 0;
    this.crystalMaterials = [];
    this.zoneRoot = new THREE.Group();
    this.zoneRoot.name = `zone-${this.currentZone.id}`;
    this.group.add(this.zoneRoot);

    this.landmarks = this.pickLandmarks(this.currentZone, this.seed);
    this.reserved = [
      new THREE.Vector2(0, 0),
      this.landmarks.teleporter.clone(),
      ...this.landmarks.chests.map((chest) => chest.clone()),
    ];

    this.terrainMesh = this.buildTerrain();
    this.zoneRoot.add(this.terrainMesh);
    this.buildSky(this.zoneRoot);
    this.buildDistantMountains(this.zoneRoot);
    this.buildProps(this.zoneRoot);
    this.buildFireflies(this.zoneRoot);
    this.configureAtmosphere();
    return this.landmarks;
  }

  getZone(): ZoneDef {
    return this.currentZone;
  }

  getLandmarks(): Landmarks {
    return this.landmarks;
  }

  /** 与地形网格顶点完全一致的高度函数。 */
  heightAt(x: number, z: number): number {
    const t = this.currentZone.terrain;
    const seed = this.seed;
    return (
      t.a1 * Math.sin(x * t.f1 + seed * 0.00013) * Math.cos(z * t.f2 + seed * 0.00017) +
      t.a2 * Math.sin((x + z) * t.f3 + seed * 0.00031) +
      t.a3 * Math.cos((x - z) * t.f4 + seed * 0.00047)
    );
  }

  clampToPlayArea(position: THREE.Vector3, margin = 0.6): void {
    const radius = WORLD_CONFIG.playRadius - margin;
    const distance = Math.hypot(position.x, position.z);
    if (distance > radius && distance > 0.0001) {
      const scale = radius / distance;
      position.x *= scale;
      position.z *= scale;
    }
  }

  randomPointAround(
    rng: Rng,
    centerX: number,
    centerZ: number,
    minRadius: number,
    maxRadius: number,
  ): THREE.Vector2 {
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = randRange(rng, 0, Math.PI * 2);
      const radius = randRange(rng, minRadius, maxRadius);
      const x = centerX + Math.cos(angle) * radius;
      const z = centerZ + Math.sin(angle) * radius;
      if (Math.hypot(x, z) <= WORLD_CONFIG.playRadius - 2) return new THREE.Vector2(x, z);
    }
    return new THREE.Vector2(centerX, centerZ);
  }

  update(dt: number, elapsed: number): void {
    if (this.planet) this.planet.rotation.y += dt * 0.008;
    if (this.planetRing) this.planetRing.rotation.z += dt * 0.012;
    for (const material of this.crystalMaterials) {
      material.emissiveIntensity = 0.92 + Math.sin(elapsed * 1.1 + material.id * 0.1) * 0.16;
    }
    if (this.fireflyPoints && this.fireflyBase && this.fireflyPhase) {
      const positions = this.fireflyPoints.geometry.getAttribute('position') as THREE.BufferAttribute;
      for (let i = 0; i < this.fireflyCount; i++) {
        const i3 = i * 3;
        const phase = this.fireflyPhase[i] as number;
        positions.array[i * 3] = (this.fireflyBase[i3] as number) + Math.sin(elapsed * 0.27 + phase) * 0.9;
        positions.array[i3 + 1] =
          (this.fireflyBase[i3 + 1] as number) + Math.sin(elapsed * 0.74 + phase * 1.7) * 0.55;
        positions.array[i3 + 2] =
          (this.fireflyBase[i3 + 2] as number) + Math.cos(elapsed * 0.22 + phase * 1.3) * 0.9;
      }
      positions.needsUpdate = true;
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.disposeZone();
    this.scene.remove(this.group);
    this.hemiLight.dispose();
    this.sunLight.dispose();
  }

  private disposeZone(): void {
    if (!this.zoneRoot) return;
    this.zoneRoot.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (Array.isArray(material)) material.forEach((item) => item.dispose());
      else material?.dispose();
    });
    this.group.remove(this.zoneRoot);
    this.zoneRoot = null;
    this.terrainMesh = null;
    this.fireflyPoints = null;
    this.fireflyBase = null;
    this.fireflyPhase = null;
    this.fireflyCount = 0;
    this.planet = null;
    this.planetRing = null;
  }

  private configureAtmosphere(): void {
    const colors = this.currentZone.colors;
    const anchor = SKY_ANCHORS[(this.currentZone.index - 1) % SKY_ANCHORS.length] as SkyAnchor;
    sceneBackground(this.scene, colors.skyTop);
    this.scene.fog = new THREE.FogExp2(colors.fog, this.currentZone.fogDensity);
    this.hemiLight.color.setHex(colors.hemiSky);
    this.hemiLight.groundColor.setHex(colors.hemiGround);
    this.hemiLight.intensity = 1.6;
    this.sunLight.color.setHex(colors.sun);
    this.sunLight.intensity = 2.8;
    this.sunLight.position.set(anchor.sun[0], anchor.sun[1], anchor.sun[2]);
    this.sunLight.target.position.set(0, 0, 0);
    this.sunLight.target.updateMatrixWorld();
  }

  private pickLandmarks(zone: ZoneDef, seed: number): Landmarks {
    const rng = mulberry32((seed ^ Math.floor(zone.index * 0x45d9f3b)) >>> 0);
    let teleporter = new THREE.Vector2(38, 0);
    for (let attempt = 0; attempt < 20; attempt++) {
      const angle = randRange(rng, 0, Math.PI * 2);
      const radius = randRange(rng, 34, 44);
      teleporter = new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
      if (teleporter.length() <= WORLD_CONFIG.playRadius - 6) break;
    }
    const chests: THREE.Vector2[] = [];
    for (let i = 0; i < 3; i++) {
      let candidate = new THREE.Vector2(-20, 20);
      for (let attempt = 0; attempt < 40; attempt++) {
        const angle = randRange(rng, 0, Math.PI * 2);
        const radius = randRange(rng, 14, 48);
        candidate = new THREE.Vector2(Math.cos(angle) * radius, Math.sin(angle) * radius);
        const tooCloseCenter = candidate.length() < 11;
        const tooCloseTeleporter = candidate.distanceTo(teleporter) < 11;
        const tooCloseChest = chests.some((chest) => chest.distanceTo(candidate) < 11);
        if (!tooCloseCenter && !tooCloseTeleporter && !tooCloseChest) break;
      }
      chests.push(candidate);
    }
    return { teleporter, chests };
  }

  private isReserved(x: number, z: number, extraRadius = 0): boolean {
    const point = new THREE.Vector2(x, z);
    const centerClear = 14.5 + extraRadius;
    if (point.length() < centerClear) return true;
    const teleporter = this.landmarks.teleporter;
    if (point.length() > 0 && point.distanceTo(teleporter) < 17.5 + extraRadius) return true;
    const teleporterLengthSq = teleporter.lengthSq();
    if (teleporterLengthSq > 1) {
      const t = clamp((x * teleporter.x + z * teleporter.y) / teleporterLengthSq, 0, 1);
      const corridorX = teleporter.x * t;
      const corridorZ = teleporter.y * t;
      if (point.length() < 36 && Math.hypot(x - corridorX, z - corridorZ) < 6 + extraRadius) {
        return true;
      }
    }
    for (const reserved of this.reserved) {
      const radius = reserved.lengthSq() === 0 ? centerClear : 5.5 + extraRadius;
      if (point.distanceTo(reserved) < radius) return true;
    }
    return false;
  }

  private buildTerrain(): THREE.Mesh {
    const { size, segments } = WORLD_CONFIG;
    const plane = new THREE.PlaneGeometry(size, size, segments, segments);
    plane.rotateX(-Math.PI / 2);
    const position = plane.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i);
      const z = position.getZ(i);
      position.setY(i, this.heightAt(x, z));
    }

    let geometry = plane.toNonIndexed();
    plane.dispose();
    const nonIndexedPosition = geometry.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(nonIndexedPosition.count * 3);
    const low = new THREE.Color(this.currentZone.colors.terrainLow);
    const mid = new THREE.Color(this.currentZone.colors.terrainMid);
    const high = new THREE.Color(this.currentZone.colors.terrainHigh);
    const color = new THREE.Color();
    const vertA = new THREE.Vector3();
    const vertB = new THREE.Vector3();
    const vertC = new THREE.Vector3();
    const normal = new THREE.Vector3();
    const edgeA = new THREE.Vector3();
    const edgeB = new THREE.Vector3();
    let minY = Infinity;
    let maxY = -Infinity;
    for (let i = 0; i < nonIndexedPosition.count; i++) {
      const y = nonIndexedPosition.getY(i);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
    }
    const { segments: _segments } = WORLD_CONFIG;
    const colorRng = mulberry32((this.seed ^ 0x51f15e) >>> 0);
    for (let i = 0; i < nonIndexedPosition.count; i += 3) {
      const i0 = i;
      const i1 = i + 1;
      const i2 = i + 2;
      vertA.fromBufferAttribute(nonIndexedPosition, i0);
      vertB.fromBufferAttribute(nonIndexedPosition, i1);
      vertC.fromBufferAttribute(nonIndexedPosition, i2);
      edgeA.subVectors(vertB, vertA);
      edgeB.subVectors(vertC, vertA);
      normal.crossVectors(edgeA, edgeB).normalize();
      const centerY = (vertA.y + vertB.y + vertC.y) / 3;
      const t = clamp((centerY - minY) / Math.max(0.0001, maxY - minY), 0, 1);
      if (t < 0.5) color.lerpColors(low, mid, t * 2);
      else color.lerpColors(mid, high, (t - 0.5) * 2);
      const jitter = 0.93 + colorRng() * 0.14;
      const slopeShade = clamp(0.82 + normal.y * 0.2, 0.78, 1.04);
      color.multiplyScalar(jitter * slopeShade);
      colors[i0 * 3] = color.r;
      colors[i0 * 3 + 1] = color.g;
      colors[i0 * 3 + 2] = color.b;
      colors[i1 * 3] = color.r;
      colors[i1 * 3 + 1] = color.g;
      colors[i1 * 3 + 2] = color.b;
      colors[i2 * 3] = color.r;
      colors[i2 * 3 + 1] = color.g;
      colors[i2 * 3 + 2] = color.b;
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.deleteAttribute('uv');
    geometry.computeVertexNormals();
    const material = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.94,
      metalness: 0.02,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.receiveShadow = true;
    mesh.name = 'terrain';
    geometry = mesh.geometry;
    return mesh;
  }

  private buildSky(root: THREE.Group): void {
    const colors = this.currentZone.colors;
    const anchor = SKY_ANCHORS[(this.currentZone.index - 1) % SKY_ANCHORS.length] as SkyAnchor;

    const skyGeometry = new THREE.SphereGeometry(240, 32, 18);
    const skyPosition = skyGeometry.getAttribute('position') as THREE.BufferAttribute;
    const skyColors = new Float32Array(skyPosition.count * 3);
    const top = new THREE.Color(colors.skyTop);
    const horizon = new THREE.Color(colors.skyHorizon);
    const bottom = new THREE.Color(colors.skyBottom);
    const skyColor = new THREE.Color();
    for (let i = 0; i < skyPosition.count; i++) {
      const normalizedY = skyPosition.getY(i) / 240;
      if (normalizedY >= 0) {
        const t = Math.pow(clamp(normalizedY, 0, 1), 0.68);
        skyColor.lerpColors(horizon, top, t);
      } else {
        const t = clamp(-normalizedY * 2.2, 0, 1);
        skyColor.lerpColors(horizon, bottom, t);
      }
      skyColors[i * 3] = skyColor.r;
      skyColors[i * 3 + 1] = skyColor.g;
      skyColors[i * 3 + 2] = skyColor.b;
    }
    skyGeometry.setAttribute('color', new THREE.BufferAttribute(skyColors, 3));
    const skyMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.BackSide,
      depthWrite: false,
      depthTest: false,
      fog: false,
      toneMapped: false,
    });
    const sky = new THREE.Mesh(skyGeometry, skyMaterial);
    sky.renderOrder = -30;
    sky.frustumCulled = false;
    root.add(sky);

    const starCount = 520;
    const starGeometry = new THREE.BufferGeometry();
    const starPositions = new Float32Array(starCount * 3);
    const starRng = mulberry32((this.seed ^ 0xabcdef) >>> 0);
    for (let i = 0; i < starCount; i++) {
      const theta = starRng() * Math.PI * 2;
      const phi = Math.acos(starRng() * 0.95 + 0.02);
      const radius = 205 + starRng() * 24;
      starPositions[i * 3] = Math.sin(phi) * Math.cos(theta) * radius;
      starPositions[i * 3 + 1] = Math.cos(phi) * radius * 0.72 + 14;
      starPositions[i * 3 + 2] = Math.sin(phi) * Math.sin(theta) * radius;
    }
    starGeometry.setAttribute('position', new THREE.BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsMaterial({
      color: 0xf2f6ff,
      size: 1.15,
      sizeAttenuation: false,
      transparent: true,
      opacity: 0.7,
      depthWrite: false,
      depthTest: true,
      fog: false,
      toneMapped: false,
    });
    const stars = new THREE.Points(starGeometry, starMaterial);
    stars.renderOrder = -24;
    root.add(stars);

    const sunPosition = new THREE.Vector3(anchor.sun[0], anchor.sun[1], anchor.sun[2]);
    const sun = new THREE.Mesh(
      new THREE.IcosahedronGeometry(7.5, 1),
      new THREE.MeshBasicMaterial({ color: colors.sun, fog: false, toneMapped: false }),
    );
    sun.position.copy(sunPosition);
    sun.renderOrder = -20;
    root.add(sun);

    const sunGlow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getGlowTexture(),
        color: colors.sun,
        transparent: true,
        opacity: 0.65,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        depthTest: true,
        fog: false,
        toneMapped: false,
      }),
    );
    sunGlow.position.copy(sunPosition);
    sunGlow.scale.setScalar(62);
    sunGlow.renderOrder = -19;
    root.add(sunGlow);

    const planetPosition = new THREE.Vector3(anchor.planet[0], anchor.planet[1], anchor.planet[2]);
    const planet = new THREE.Mesh(
      new THREE.IcosahedronGeometry(21, 3),
      new THREE.MeshStandardMaterial({
        color: colors.planet,
        roughness: 0.92,
        metalness: 0.05,
        flatShading: true,
        fog: false,
      }),
    );
    planet.position.copy(planetPosition);
    planet.rotation.set(0.3, 0.8, 0.12);
    planet.renderOrder = -18;
    root.add(planet);
    this.planet = planet;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(27, 43, 48, 1),
      new THREE.MeshBasicMaterial({
        color: colors.ring,
        transparent: true,
        opacity: 0.42,
        side: THREE.DoubleSide,
        depthWrite: false,
        fog: false,
        toneMapped: false,
      }),
    );
    ring.position.copy(planetPosition);
    ring.rotation.set(anchor.ringRotation[0], anchor.ringRotation[1], anchor.ringRotation[2]);
    ring.renderOrder = -17;
    root.add(ring);
    this.planetRing = ring;
  }

  private buildDistantMountains(root: THREE.Group): void {
    const rng = mulberry32((this.seed ^ 0x2222aa) >>> 0);
    const material = new THREE.MeshStandardMaterial({
      color: this.currentZone.colors.terrainLow,
      roughness: 1,
      metalness: 0,
      flatShading: true,
    });
    const geometry = new THREE.ConeGeometry(1, 1, 5, 1);
    for (let i = 0; i < 26; i++) {
      const angle = (i / 26) * Math.PI * 2 + randRange(rng, -0.1, 0.1);
      const radius = randRange(rng, 78, 118);
      const height = randRange(rng, 11, 32);
      const width = randRange(rng, 6, 15);
      const mountain = new THREE.Mesh(geometry, material);
      mountain.position.set(Math.cos(angle) * radius, height / 2 - 6, Math.sin(angle) * radius);
      mountain.scale.set(width, height, width);
      mountain.rotation.y = rng() * Math.PI;
      root.add(mountain);
    }
  }

  private buildProps(root: THREE.Group): void {
    const colors = this.currentZone.colors;
    const rng = mulberry32((this.seed ^ 0x9f1c4e) >>> 0);
    const leafMat = new THREE.MeshStandardMaterial({
      color: colors.leaf,
      flatShading: true,
      roughness: 0.88,
      emissive: colors.accent,
      emissiveIntensity: 0.045,
    });
    const leafAltMat = new THREE.MeshStandardMaterial({
      color: colors.leafAlt,
      flatShading: true,
      roughness: 0.88,
      emissive: colors.accent,
      emissiveIntensity: 0.03,
    });
    const trunkMat = new THREE.MeshStandardMaterial({
      color: colors.trunk,
      flatShading: true,
      roughness: 0.98,
    });
    const rockMat = new THREE.MeshStandardMaterial({
      color: colors.rock,
      flatShading: true,
      roughness: 0.97,
      metalness: 0.02,
    });
    const crystalMat = new THREE.MeshStandardMaterial({
      color: colors.crystal,
      emissive: colors.crystalEmissive,
      emissiveIntensity: 0.95,
      flatShading: true,
      roughness: 0.3,
      metalness: 0.1,
    });
    this.crystalMaterials.push(crystalMat);
    const monolithMat = new THREE.MeshStandardMaterial({
      color: colors.monolith,
      flatShading: true,
      roughness: 0.72,
      metalness: 0.35,
    });
    const runeMat = new THREE.MeshBasicMaterial({ color: colors.monolithGlow, toneMapped: false });

    const trunkGeo = new THREE.CylinderGeometry(0.32, 0.58, 3.8, 5, 1);
    const canopyGeo = new THREE.IcosahedronGeometry(1.45, 0);
    const canopySmallGeo = new THREE.IcosahedronGeometry(0.95, 0);
    const rockGeo = new THREE.DodecahedronGeometry(1.15, 0);
    const shardGeo = new THREE.ConeGeometry(0.42, 2.8, 5, 1);
    const monolithGeo = new THREE.BoxGeometry(2.0, 8.0, 1.8);
    const runeGeo = new THREE.BoxGeometry(0.12, 1.1, 0.09);

    const addTree = (x: number, z: number): void => {
      const tree = new THREE.Group();
      const scale = randRange(rng, 0.8, 1.55);
      tree.position.set(x, this.heightAt(x, z) - 0.1, z);
      tree.scale.setScalar(scale);
      tree.rotation.y = rng() * Math.PI * 2;
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.9;
      trunk.castShadow = true;
      tree.add(trunk);
      const canopy = new THREE.Mesh(canopyGeo, rng() > 0.45 ? leafMat : leafAltMat);
      canopy.position.set(0, 4.35, 0);
      canopy.scale.set(1, 1.15, 1);
      canopy.rotation.set(rng(), rng(), rng());
      canopy.castShadow = true;
      tree.add(canopy);
      const top = new THREE.Mesh(canopySmallGeo, rng() > 0.5 ? leafAltMat : leafMat);
      top.position.set(randRange(rng, -0.55, 0.55), 5.55, randRange(rng, -0.55, 0.55));
      top.rotation.set(rng(), rng(), rng());
      top.castShadow = true;
      tree.add(top);
      root.add(tree);
    };

    const addCrystalCluster = (x: number, z: number): void => {
      const cluster = new THREE.Group();
      cluster.position.set(x, this.heightAt(x, z) - 0.2, z);
      const shardCount = 3 + Math.floor(rng() * 3);
      for (let i = 0; i < shardCount; i++) {
        const shard = new THREE.Mesh(shardGeo, crystalMat);
        const angle = (i / shardCount) * Math.PI * 2 + rng() * 0.7;
        shard.position.set(Math.cos(angle) * rng() * 0.9, 0.4 + rng() * 0.5, Math.sin(angle) * rng() * 0.9);
        shard.rotation.set(randRange(rng, -0.25, 0.25), rng() * Math.PI, randRange(rng, -0.25, 0.25));
        shard.scale.set(randRange(rng, 0.6, 1.2), randRange(rng, 0.8, 1.8), randRange(rng, 0.6, 1.2));
        shard.castShadow = true;
        cluster.add(shard);
      }
      root.add(cluster);
    };

    const addRock = (x: number, z: number, scale = 1): void => {
      const rock = new THREE.Mesh(rockGeo, rockMat);
      rock.position.set(x, this.heightAt(x, z) + 0.35 * scale, z);
      rock.scale.set(randRange(rng, 0.7, 1.8) * scale, randRange(rng, 0.5, 1.3) * scale, randRange(rng, 0.7, 1.8) * scale);
      rock.rotation.set(rng() * Math.PI, rng() * Math.PI, rng() * Math.PI);
      rock.castShadow = true;
      root.add(rock);
    };

    const addMonolith = (x: number, z: number): void => {
      const monolith = new THREE.Group();
      monolith.position.set(x, this.heightAt(x, z), z);
      monolith.rotation.y = Math.atan2(-x, -z) + randRange(rng, -0.3, 0.3);
      const body = new THREE.Mesh(monolithGeo, monolithMat);
      body.position.y = 4;
      body.rotation.z = randRange(rng, -0.08, 0.08);
      body.castShadow = true;
      monolith.add(body);
      for (let i = 0; i < 3; i++) {
        const rune = new THREE.Mesh(runeGeo, runeMat);
        rune.position.set(randRange(rng, -0.55, 0.55), 2.4 + i * 1.8, 0.96);
        monolith.add(rune);
      }
      root.add(monolith);
    };

    const count = (base: number): number => base + Math.floor(rng() * base * 0.35);
    const scatter = (amount: number, minR: number, maxR: number, callback: (x: number, z: number) => void): void => {
      let placed = 0;
      let attempts = 0;
      while (placed < amount && attempts < amount * 12) {
        attempts++;
        const angle = rng() * Math.PI * 2;
        const radius = randRange(rng, minR, maxR);
        const x = Math.cos(angle) * radius;
        const z = Math.sin(angle) * radius;
        if (this.isReserved(x, z, 0.7)) continue;
        if (this.landmarks.teleporter.distanceTo(new THREE.Vector2(x, z)) < 8) continue;
        callback(x, z);
        placed++;
      }
    };

    scatter(count(36), 9, 57, addTree);
    scatter(count(22), 8, 56, addCrystalCluster);
    scatter(count(30), 8, 58, (x, z) => addRock(x, z));
    scatter(7, 16, 52, addMonolith);

    // 地图边缘的巨型晶簇/断崖，用作边界视觉引导。
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2 + randRange(rng, -0.1, 0.1);
      const radius = randRange(rng, 61, 69);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const rock = new THREE.Mesh(rockGeo, rockMat);
      const scale = randRange(rng, 3.3, 6.5);
      rock.position.set(x, this.heightAt(x, z) + scale * 0.6, z);
      rock.scale.set(scale, scale * randRange(rng, 0.8, 1.6), scale);
      rock.rotation.set(rng() * 2, rng() * 2, rng() * 2);
      root.add(rock);
    }
  }

  private buildFireflies(root: THREE.Group): void {
    const rng = mulberry32((this.seed ^ 0xfeef11) >>> 0);
    const count = 96;
    const positions = new Float32Array(count * 3);
    const base = new Float32Array(count * 3);
    const phase = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const angle = rng() * Math.PI * 2;
      const radius = randRange(rng, 4, 54);
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = this.heightAt(x, z) + randRange(rng, 1.2, 7.5);
      base[i * 3] = x;
      base[i * 3 + 1] = y;
      base[i * 3 + 2] = z;
      positions[i * 3] = x;
      positions[i * 3 + 1] = y;
      positions[i * 3 + 2] = z;
      phase[i] = rng() * Math.PI * 2;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      map: getGlowTexture(),
      color: this.currentZone.colors.particles,
      size: 0.58,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.64,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      alphaTest: 0.01,
      toneMapped: false,
    });
    const points = new THREE.Points(geometry, material);
    points.renderOrder = 4;
    root.add(points);
    this.fireflyPoints = points;
    this.fireflyBase = base;
    this.fireflyPhase = phase;
    this.fireflyCount = count;
  }
}

function sceneBackground(scene: THREE.Scene, color: number): void {
  scene.background = new THREE.Color(color);
}
