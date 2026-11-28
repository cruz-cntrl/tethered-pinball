import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PHYSICS } from '../config/physics.ts';
import { lerp } from '../game/stepper.ts';
import type { TableDef } from '../config/table.ts';
import type { PinEvent, World } from '../physics/world.ts';
import type { Disc, DropTarget, Magnet, RampTrack } from '../physics/elements.ts';

interface Flash {
  mat: THREE.MeshStandardMaterial;
  base: number;
  peak: number;
  level: number;
}

const TARGET_HEIGHT = 0.28;
const RAMP_HALF = 0.17;
const RAMP_WALL = 0.13;

/**
 * Phase 2 playfield elements: ramps, drop targets, spinner, saucer and scoop, kickback, rollovers and the
 * captive target, plus event-driven flashes. Phase 3 upgrades the art; the event hooks stay.
 */
export class ElementsView {
  private readonly flashes = new Map<string, Flash>();
  private readonly targets = new Map<DropTarget, THREE.Mesh>();
  private readonly spinners: { mesh: THREE.Object3D; id: string }[] = [];
  private readonly kickers: { mesh: THREE.Mesh; id: string }[] = [];
  private readonly discMeshes: { mesh: THREE.Mesh; disc: Disc }[] = [];
  private readonly magnetMats: { mat: THREE.MeshStandardMaterial; magnet: Magnet }[] = [];

  constructor(field: THREE.Group, table: TableDef, world: World, env: THREE.Texture) {
    this.buildRamps(field, world.ramps, env);
    this.buildTargets(field, world, table);
    this.buildRollovers(field, table, env);
    this.buildSpinners(field, table, world, env);
    this.buildHoles(field, table, env);
    this.buildKickbacks(field, table, env);
    this.buildCaptiveTarget(field, table);
    this.buildDiscs(field, world);
    this.buildMagnets(field, world);
  }

  /** Register an emissive material that flashes when `key` fires. */
  addFlash(key: string, mat: THREE.MeshStandardMaterial, peak = 4): void {
    this.flashes.set(key, { mat, base: mat.emissiveIntensity, peak, level: 0 });
  }

  onEvent(e: PinEvent): void {
    switch (e.type) {
      case 'bumper':
      case 'sling':
      case 'rollover':
        this.flash(e.id);
        break;
      case 'standup':
        this.flash(e.id);
        break;
      case 'captive':
        this.flash('captiveTarget');
        break;
      case 'spinner':
        this.flash(e.id);
        break;
      case 'ramp':
        this.flash(`ramp:${e.id}`);
        break;
      case 'holeEnter':
      case 'holeEject':
        this.flash(`hole:${e.id}`);
        break;
      default:
        break;
    }
  }

  sync(world: World, dt: number, alpha = 1): void {
    for (const f of this.flashes.values()) {
      if (f.level <= 0) continue;
      f.level = Math.max(0, f.level - dt * 3.5);
      f.mat.emissiveIntensity = f.base + (f.peak - f.base) * f.level * f.level;
    }
    // Drop targets sink into the playfield when down and spring back up on reset.
    for (const [t, mesh] of this.targets) {
      const goal = t.down ? -TARGET_HEIGHT - 0.02 : TARGET_HEIGHT / 2;
      mesh.position.z += (goal - mesh.position.z) * Math.min(1, dt * (t.down ? 30 : 18));
    }
    for (const d of this.discMeshes) d.mesh.rotation.z = lerp(d.disc.prevAngle, d.disc.angle, alpha);
    for (const m of this.magnetMats) {
      m.mat.emissiveIntensity += ((m.magnet.active ? 2.2 + Math.sin(performance.now() / 60) * 0.6 : 0.15) - m.mat.emissiveIntensity) * Math.min(1, dt * 10);
    }
    for (const s of this.spinners) {
      const sp = world.spinners.find((x) => x.id === s.id);
      if (sp) s.mesh.rotation.x = lerp(sp.prevAngle, sp.angle, alpha);
    }
    for (const k of this.kickers) {
      const kb = world.kickbacks.find((x) => x.def.id === k.id);
      if (!kb) continue;
      const stroke = kb.firedAgo < 0.08 ? 0.12 : kb.firedAgo < 0.3 ? 0.12 * (1 - (kb.firedAgo - 0.08) / 0.22) : 0;
      k.mesh.position.y = (k.mesh.userData.y0 as number) + stroke;
      (k.mesh.material as THREE.MeshStandardMaterial).emissiveIntensity = kb.armed ? 1.2 : 0.05;
    }
  }

  private flash(key: string): void {
    const f = this.flashes.get(key);
    if (f) f.level = 1;
  }

  // ---------------------------------------------------------------------------------------------------------

  private buildRamps(field: THREE.Group, ramps: RampTrack[], env: THREE.Texture): void {
    for (const r of ramps) {
      const n = r.x.length;
      const floor: number[] = [];
      const walls: number[] = [];
      const idx: number[] = [];
      const widx: number[] = [];
      const railL: THREE.Vector3[] = [];
      const railR: THREE.Vector3[] = [];
      for (let i = 0; i < n; i++) {
        let lx = -r.ty[i];
        let ly = r.tx[i];
        const l = Math.hypot(lx, ly) || 1;
        lx /= l;
        ly /= l;
        const z = r.z[i];
        const ax = r.x[i] + lx * RAMP_HALF;
        const ay = r.y[i] + ly * RAMP_HALF;
        const bx = r.x[i] - lx * RAMP_HALF;
        const by = r.y[i] - ly * RAMP_HALF;
        floor.push(ax, ay, z, bx, by, z);
        walls.push(ax, ay, z, ax, ay, z + RAMP_WALL, bx, by, z, bx, by, z + RAMP_WALL);
        railL.push(new THREE.Vector3(ax, ay, z + RAMP_WALL));
        railR.push(new THREE.Vector3(bx, by, z + RAMP_WALL));
        if (i > 0) {
          const a = (i - 1) * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
          const w = (i - 1) * 4;
          widx.push(w, w + 1, w + 4, w + 1, w + 5, w + 4, w + 2, w + 6, w + 3, w + 3, w + 6, w + 7);
        }
      }
      const fg = new THREE.BufferGeometry();
      fg.setAttribute('position', new THREE.Float32BufferAttribute(floor, 3));
      fg.setIndex(idx);
      fg.computeVertexNormals();
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(walls, 3));
      wg.setIndex(widx);
      wg.computeVertexNormals();
      const plastic = new THREE.MeshStandardMaterial({
        color: r.def.color,
        emissive: r.def.color,
        emissiveIntensity: 0.15,
        roughness: 0.2,
        transparent: true,
        opacity: 0.55,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const floorMesh = new THREE.Mesh(fg, plastic);
      const wallMesh = new THREE.Mesh(wg, plastic);
      floorMesh.renderOrder = wallMesh.renderOrder = 2;
      field.add(floorMesh, wallMesh);
      this.addFlash(`ramp:${r.def.id}`, plastic, 1.4);
      const steel = new THREE.MeshStandardMaterial({ color: 0xc8ced4, metalness: 1, roughness: 0.2, envMap: env });
      for (const pts of [railL, railR]) {
        const curve = new THREE.CatmullRomCurve3(pts);
        field.add(new THREE.Mesh(new THREE.TubeGeometry(curve, pts.length, 0.012, 6, false), steel));
      }
    }
  }

  private buildTargets(field: THREE.Group, world: World, table: TableDef): void {
    // One atlas texture per bank (art on the front, bank colour on top, dark sides) = one draw per target.
    const mats = new Map<string, THREE.MeshStandardMaterial>();
    for (const bank of table.dropBanks) {
      const kind = bank.id === 'zombies' ? 'zombie' : 'relay';
      const tex = targetAtlas(kind);
      mats.set(bank.id, new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.3, roughness: 0.5 }));
    }
    for (const t of world.dropTargets) {
      const bank = table.dropBanks.find((b) => b.id === t.bank)!;
      const geo = new THREE.BoxGeometry(t.halfWidth * 2 - 0.01, t.depth, TARGET_HEIGHT);
      // Box faces in order +x, -x, +y, -y (front, toward the flippers), +z (top), -z; remap their UVs.
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let f = 0; f < 6; f++) {
        const [v0, v1] = f === 3 ? [0.25, 1] : f === 4 ? [0.14, 0.23] : [0.02, 0.1];
        for (let k = 0; k < 4; k++) uv.setY(f * 4 + k, v0 + uv.getY(f * 4 + k) * (v1 - v0));
      }
      const mesh = new THREE.Mesh(geo, mats.get(t.bank)!);
      mesh.rotation.z = Math.atan2(bank.b[1] - bank.a[1], bank.b[0] - bank.a[0]);
      mesh.position.set(t.x - (t.fx * t.depth) / 2, t.y - (t.fy * t.depth) / 2, TARGET_HEIGHT / 2);
      this.targets.set(t, mesh);
      field.add(mesh);
    }
  }

  private buildRollovers(field: THREE.Group, table: TableDef, env: THREE.Texture): void {
    // Wire rollover switches; the insert lights under them belong to the LampBank.
    const wire = new THREE.MeshStandardMaterial({ color: 0xd0d4d8, metalness: 1, roughness: 0.25, envMap: env });
    const wires = table.rollovers.map((r) => new THREE.TorusGeometry(0.075, 0.008, 6, 20).scale(1, 1.6, 1).translate(r.x, r.y, 0.01));
    field.add(new THREE.Mesh(mergeGeometries(wires), wire));
  }

  private buildSpinners(field: THREE.Group, table: TableDef, world: World, env: THREE.Texture): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0xb0b6bc, metalness: 1, roughness: 0.3, envMap: env });
    for (const s of table.spinners) {
      const [ax, ay] = s.a;
      const [bx, by] = s.b;
      const len = Math.hypot(bx - ax, by - ay);
      const pivot = new THREE.Group();
      pivot.position.set((ax + bx) / 2, (ay + by) / 2, 0.3);
      pivot.rotation.z = Math.atan2(by - ay, bx - ax);
      const holder = new THREE.Group();
      pivot.add(holder);
      const plateMat = new THREE.MeshStandardMaterial({ color: 0xcfd4d8, metalness: 0.9, roughness: 0.35, envMap: env, emissive: 0xffa040, emissiveIntensity: 0 });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(len - 0.08, 0.015, 0.22), plateMat);
      plate.position.z = -0.12;
      holder.add(plate);
      field.add(pivot);
      field.add(new THREE.Mesh(mergeGeometries([s.a, s.b].map(([x, y]) => new THREE.CylinderGeometry(0.02, 0.02, 0.32, 8).rotateX(Math.PI / 2).translate(x, y, 0.16))), steel));
      this.spinners.push({ mesh: holder, id: s.id });
      this.addFlash(s.id, plateMat, 1.5);
      void world;
    }
  }

  private buildHoles(field: THREE.Group, table: TableDef, env: THREE.Texture): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0xa8aeb4, metalness: 1, roughness: 0.3, envMap: env });
    const pit = new THREE.MeshBasicMaterial({ color: 0x000000 });
    const cups: THREE.BufferGeometry[] = [];
    const rings: THREE.BufferGeometry[] = [];
    for (const h of table.holes) {
      cups.push(new THREE.CircleGeometry(0.17, 28).translate(h.x, h.y, 0.003));
      rings.push(new THREE.TorusGeometry(0.175, 0.018, 8, 32).translate(h.x, h.y, 0.01));
      if (h.kind === 'scoop') {
        const hood = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.04, 24, 1, true, Math.PI * 0.5, Math.PI), steel);
        hood.rotation.x = Math.PI / 2;
        hood.position.set(h.x, h.y, 0.12);
        field.add(hood);
      }
      // Glow ring that flashes on catch / kick-out.
      const glowMat = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff7a10, emissiveIntensity: 0.2, transparent: true, opacity: 0.9 });
      const glow = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.25, 32), glowMat);
      glow.position.set(h.x, h.y, 0.004);
      field.add(glow);
      this.addFlash(`hole:${h.id}`, glowMat, 3);
    }
    field.add(new THREE.Mesh(mergeGeometries(cups), pit), new THREE.Mesh(mergeGeometries(rings), steel));
  }

  private buildKickbacks(field: THREE.Group, table: TableDef, env: THREE.Texture): void {
    for (const k of table.kickbacks) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x8a2a1a, emissive: 0xff3010, emissiveIntensity: 1.2, metalness: 0.4, roughness: 0.4, envMap: env });
      const head = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.08, 16), mat);
      head.position.set(k.x, k.y - k.r - 0.02, PHYSICS.ballRadius);
      head.userData.y0 = head.position.y;
      field.add(head);
      this.kickers.push({ mesh: head, id: k.id });
    }
  }

  /** Radar Dish: a spinning disc with a radar-scope face. */
  private buildDiscs(field: THREE.Group, world: World): void {
    for (const disc of world.discs) {
      const mat = new THREE.MeshStandardMaterial({ map: radarTexture(), emissive: 0x30ff90, emissiveMap: radarTexture(), emissiveIntensity: 0.55, roughness: 0.35, metalness: 0.3 });
      const mesh = new THREE.Mesh(new THREE.CircleGeometry(disc.def.r, 48), mat);
      mesh.position.set(disc.def.x, disc.def.y, 0.004);
      field.add(mesh);
      this.discMeshes.push({ mesh, disc });
    }
  }

  /** Signal Magnet: a coil cap that glows while it is energised. */
  private buildMagnets(field: THREE.Group, world: World): void {
    for (const magnet of world.magnets) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x241038, emissive: 0xb050ff, emissiveIntensity: 0.15, roughness: 0.4, transparent: true, opacity: 0.85 });
      const ring = new THREE.Mesh(new THREE.RingGeometry(magnet.def.r * 0.55, magnet.def.r, 40), mat);
      ring.position.set(magnet.def.x, magnet.def.y, 0.004);
      field.add(ring);
      this.magnetMats.push({ mat, magnet });
    }
  }

  private buildCaptiveTarget(field: THREE.Group, table: TableDef): void {
    for (const c of table.captives) {
      const mat = new THREE.MeshStandardMaterial({ color: 0x103030, emissive: 0x30ffe0, emissiveIntensity: 0.5, roughness: 0.4 });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.04, 0.2), mat);
      plate.position.set(c.x, c.targetY + PHYSICS.ballRadius + 0.05, 0.1);
      field.add(plate);
      this.addFlash('captiveTarget', mat, 4);
    }
  }
}

/** 64 x 128 atlas: rows 0-96 front art, 96-112 the bank colour (target tops), 112-128 dark (sides). */
function targetAtlas(kind: 'zombie' | 'relay'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = kind === 'zombie' ? '#7fd06a' : '#ffa030';
  g.fillRect(0, 96, 64, 16);
  g.fillStyle = '#1c1c1c';
  g.fillRect(0, 112, 64, 16);
  g.fillStyle = kind === 'zombie' ? '#2c3a2a' : '#3a2a12';
  g.fillRect(0, 0, 64, 96);
  g.fillStyle = kind === 'zombie' ? '#9fd48a' : '#ffb347';
  if (kind === 'zombie') {
    // Head-and-shoulders silhouette with the glowing chip.
    g.beginPath();
    g.ellipse(32, 38, 13, 15, 0, 0, Math.PI * 2);
    g.fill();
    g.fillRect(12, 56, 40, 30);
    g.fillStyle = '#40fff0';
    g.fillRect(36, 22, 7, 5);
  } else {
    g.beginPath();
    g.moveTo(36, 10);
    g.lineTo(20, 52);
    g.lineTo(32, 52);
    g.lineTo(26, 86);
    g.lineTo(46, 40);
    g.lineTo(33, 40);
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Radar-scope disc face: range rings, cross-hairs and a sweep wedge (the disc's rotation sweeps it). */
function radarTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#04140c';
  g.fillRect(0, 0, 256, 256);
  g.save();
  g.translate(128, 128);
  for (let i = 0; i < 40; i++) {
    g.fillStyle = `rgba(80,255,150,${(0.5 * (40 - i)) / 40})`;
    g.beginPath();
    g.moveTo(0, 0);
    g.arc(0, 0, 126, (-i * Math.PI) / 80, (-(i + 1) * Math.PI) / 80, true);
    g.fill();
  }
  g.restore();
  g.strokeStyle = 'rgba(120,255,170,0.75)';
  g.lineWidth = 2;
  for (const r of [40, 80, 120]) {
    g.beginPath();
    g.arc(128, 128, r, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.moveTo(8, 128);
  g.lineTo(248, 128);
  g.moveTo(128, 8);
  g.lineTo(128, 248);
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
