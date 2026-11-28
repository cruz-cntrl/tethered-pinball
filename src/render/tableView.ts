import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PHYSICS } from '../config/physics.ts';
import { lerp } from '../game/stepper.ts';
import type { Point, TableDef, WallDef } from '../config/table.ts';
import type { PinEvent, World } from '../physics/world.ts';
import { ElementsView } from './elementsView.ts';
import { LampBank } from './lamps.ts';
import type { LampMode, Mood } from '../game/game.ts';
import type { Flipper } from '../physics/flipper.ts';

const MAX_BALLS = 6;
const spinAxis = new THREE.Vector3();
const spinQ = new THREE.Quaternion();

/**
 * Phase 1 presentation: a readable, lit 3D table that mirrors the physics state exactly.
 * Phase 3 replaces the materials and art; the structure (one group in table space) stays.
 */
export class TableView {
  readonly scene = new THREE.Scene();
  /** Tilted by the playfield slope. Children use table coordinates via `field`. */
  readonly tilt = new THREE.Group();
  /** Table-space origin: (x, y) here equals physics (x, y), z is height above the playfield. */
  readonly field = new THREE.Group();
  /** World-space points the camera must keep in view. */
  readonly framePoints: THREE.Vector3[] = [];

  private readonly balls: THREE.Mesh[] = [];
  private readonly shadows: THREE.Mesh[] = [];
  private readonly flippers: THREE.Mesh[] = [];
  private readonly plunger = new THREE.Group();
  private shake = 0;
  private readonly env: THREE.Texture;
  private readonly elements: ElementsView;
  private readonly lampBank: LampBank;
  private readonly moodLights: { teal: THREE.PointLight; amber: THREE.PointLight } = {
    teal: new THREE.PointLight(0x40fff0, 6, 5, 1.6),
    amber: new THREE.PointLight(0xff8a2a, 5, 5, 1.6),
  };
  private mood: Mood = 'normal';
  private clock = 0;
  private readonly chrome: THREE.MeshStandardMaterial;
  private readonly captiveMat: THREE.MeshStandardMaterial;

  constructor(renderer: THREE.WebGLRenderer, table: TableDef, world: World) {
    const { scene } = this;
    scene.background = new THREE.Color(0x06070a);
    // Reflections go on metals only (explicit envMap), so matte surfaces keep the dark TETHERED palette.
    const pmrem = new THREE.PMREMGenerator(renderer);
    this.env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    this.tilt.rotation.x = THREE.MathUtils.degToRad(PHYSICS.slopeDeg);
    this.field.position.set(-table.width / 2, -table.height / 2, 0);
    this.tilt.add(this.field);
    scene.add(this.tilt);

    this.elements = new ElementsView(this.field, table, world, this.env);
    this.lampBank = new LampBank(this.field, table.lamps);
    // Polished steel with faint scuffs (roughness map) so you can see the ball roll and spin.
    this.chrome = new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 1, roughness: 1, roughnessMap: scuffTexture(), envMap: this.env });
    // The Relay Beacon captive ball: dark steel with a teal signal glow.
    this.captiveMat = new THREE.MeshStandardMaterial({ color: 0x3a4a4c, metalness: 1, roughness: 0.25, envMap: this.env, emissive: 0x20ffd8, emissiveIntensity: 0.35 });
    this.buildCabinet(table);
    this.buildWalls(table);
    this.buildPosts(table);
    this.buildFlippers(world.flippers);
    this.buildPlunger(table);
    this.buildBalls();
    this.buildLights(table);

    // Frame the cabinet top surface plus the apron.
    this.tilt.updateMatrixWorld(true);
    for (const [x, y] of [[-0.3, -0.9], [table.width + 0.3, -0.9], [-0.3, table.height + 0.15], [table.width + 0.3, table.height + 0.15]]) {
      this.framePoints.push(this.field.localToWorld(new THREE.Vector3(x, y, 0.6)));
    }
  }

  /** Gameplay events drive flashes and animations. */
  onEvent(e: PinEvent): void {
    this.elements.onEvent(e);
    if (e.type === 'rollover') this.lampBank.pulse(e.id);
  }

  /** Insert lights, as set by the rules. */
  setLamps(lamps: ReadonlyMap<string, LampMode>): void {
    for (const [id, mode] of lamps) this.lampBank.setMode(id, mode);
  }

  /** Lighting mood: normal, the red Hound Round, Chip Storm, the boss fight. */
  setMood(mood: Mood): void {
    this.mood = mood;
  }

  /** Cabinet shake from nudges (0..1). */
  kick(amount: number): void {
    this.shake = Math.min(1, this.shake + amount);
  }

  /**
   * Draw the world `alpha` (0..1) of the way from the previous physics step to the current one, so motion is
   * smooth however many steps landed in this frame.
   */
  sync(world: World, dt: number, alpha = 1): void {
    for (let i = 0; i < MAX_BALLS; i++) {
      const b = world.balls[i];
      const mesh = this.balls[i];
      const shadow = this.shadows[i];
      const on = !!b && b.active;
      mesh.visible = on;
      shadow.visible = on;
      if (!on) continue;
      const sink = b.held ? -0.07 : 0; // settles into a saucer or scoop
      const x = lerp(b.px, b.x, alpha);
      const y = lerp(b.py, b.y, alpha);
      const z = lerp(b.pz, b.z, alpha);
      mesh.position.set(x, y, PHYSICS.ballRadius + z + sink);
      mesh.material = b.captive ? this.captiveMat : this.chrome;
      // Spin the mesh by the simulated angular velocity (table frame) so roll, skid and english are visible.
      const w = Math.hypot(b.wx, b.wy, b.wz);
      if (w > 1e-6) {
        spinAxis.set(b.wx / w, b.wy / w, b.wz / w);
        spinQ.setFromAxisAngle(spinAxis, w * dt);
        mesh.quaternion.premultiply(spinQ);
      }
      shadow.position.set(x + 0.035, y - 0.05, z + 0.003);
      shadow.visible = !b.held;
    }
    this.elements.sync(world, dt, alpha);
    this.clock += dt;
    this.lampBank.update(dt, this.clock);
    this.applyMood();
    world.flippers.forEach((f, i) => {
      const m = this.flippers[i];
      m.position.set(f.px, f.py, 0);
      m.rotation.z = lerp(f.prevAngle, f.angle, alpha);
    });
    this.plunger.position.y = lerp(world.plunger.prevTipY, world.plunger.tipY, alpha);

    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 4);
      const s = this.shake * this.shake * 0.05;
      this.tilt.position.set((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, 0);
    } else {
      this.tilt.position.set(0, 0, 0);
    }
  }

  private applyMood(): void {
    const m = MOODS[this.mood];
    const wave = 1 + m.pulse * Math.sin(this.clock * 9);
    this.moodLights.teal.color.setHex(m.teal);
    this.moodLights.amber.color.setHex(m.amber);
    this.moodLights.teal.intensity = m.tealI * wave;
    this.moodLights.amber.intensity = m.amberI * wave;
  }

  // ---------------------------------------------------------------------------------------------------------

  private buildCabinet(table: TableDef): void {
    const W = table.width;
    const H = table.height;
    const playfield = new THREE.Mesh(
      new THREE.BoxGeometry(W, H + 1, 0.12),
      new THREE.MeshStandardMaterial({ map: playfieldTexture(W, H + 1, table.id), roughness: 0.5, metalness: 0 }),
    );
    playfield.position.set(W / 2, (H - 1) / 2, -0.06);
    this.field.add(playfield);

    const wood = new THREE.MeshStandardMaterial({ color: 0x2a1a10, roughness: 0.6, metalness: 0 });
    const sides = [
      new THREE.BoxGeometry(0.3, H + 1, 0.7).translate(-0.15, (H - 1) / 2, 0.23),
      new THREE.BoxGeometry(0.3, H + 1, 0.7).translate(W + 0.15, (H - 1) / 2, 0.23),
      new THREE.BoxGeometry(W + 0.6, 0.3, 0.7).translate(W / 2, H + 0.15, 0.23),
    ];
    this.field.add(new THREE.Mesh(mergeGeometries(sides), wood));

    // Apron: hides the drain like a real machine; balls pass under it.
    const apronShape = new THREE.Shape();
    apronShape.moveTo(0.05, -1);
    apronShape.lineTo(4.82, -1);
    apronShape.lineTo(4.82, 0.75);
    apronShape.lineTo(3.3, 0.42);
    apronShape.lineTo(1.57, 0.42);
    apronShape.lineTo(0.05, 0.75);
    const apron = new THREE.Mesh(
      new THREE.ExtrudeGeometry(apronShape, { depth: 0.05, bevelEnabled: false }),
      new THREE.MeshStandardMaterial({ color: 0x16181a, roughness: 0.45, metalness: 0.6, envMap: this.env, envMapIntensity: 0.6 }),
    );
    apron.position.z = 0.3;
    this.field.add(apron);
  }

  private buildWalls(table: TableDef): void {
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.28, metalness: 0.95, envMap: this.env });
    const guideMat = new THREE.MeshStandardMaterial({ color: 0x7c8288, roughness: 0.35, metalness: 0.9, envMap: this.env });
    const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.8 });
    const plastic = new THREE.MeshStandardMaterial({
      color: 0xff9a3c,
      emissive: 0xff6a00,
      emissiveIntensity: 0.35,
      roughness: 0.25,
      transparent: true,
      opacity: 0.85,
    });

    const rails: THREE.BufferGeometry[] = [];
    const guides: THREE.BufferGeometry[] = [];
    const rubbers: THREE.BufferGeometry[] = [];
    const caps: THREE.BufferGeometry[] = [];
    const bands: THREE.BufferGeometry[] = [];
    for (const w of table.walls) {
      if (w.look === 'none') continue;
      if (w.look === 'rail' || w.look === 'guide' || w.look === 'gate' || w.look === 'rampBox') {
        const into = w.look === 'rail' ? rails : guides;
        const thick = w.look === 'rail' ? 0.07 : w.look === 'gate' ? 0.02 : 0.05;
        const tall = w.look === 'rail' ? 0.5 : w.look === 'gate' ? 0.22 : 0.32;
        polylineBoxes(w, thick, tall, into);
      } else if (w.look === 'slingFace') {
        // White rubber band across the kicking face.
        polylineBoxes(w, 0.05, 0.2, bands);
      } else if (w.look === 'standup') {
        // Stand-up target: a lit plate on a short post; flashes when struck.
        const shape = new THREE.Shape(w.points.map(([x, y]) => new THREE.Vector2(x, y)));
        const mat = new THREE.MeshStandardMaterial({ color: 0x0c3a36, emissive: 0x30ffe0, emissiveIntensity: 0.45, roughness: 0.4 });
        this.field.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.26, bevelEnabled: false }), mat));
        this.elements.addFlash(w.switchId ?? '', mat, 3.5);
      } else if (w.look === 'sling') {
        const shape = new THREE.Shape(w.points.map(([x, y]) => new THREE.Vector2(x, y)));
        rubbers.push(new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false }));
        // Each sling gets its own plastic so it can flash when it fires.
        const mat = plastic.clone();
        this.field.add(new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false }).translate(0, 0, 0.3), mat));
        this.elements.addFlash((w.tag ?? '').replace('Body', ''), mat, 3);
      } else {
        const shape = new THREE.Shape(w.points.map(([x, y]) => new THREE.Vector2(x, y)));
        rubbers.push(new THREE.ExtrudeGeometry(shape, { depth: 0.24, bevelEnabled: false }));
        caps.push(new THREE.ExtrudeGeometry(shape, { depth: 0.035, bevelEnabled: false }).translate(0, 0, 0.3));
      }
    }
    if (bands.length) this.field.add(new THREE.Mesh(mergeGeometries(bands), new THREE.MeshStandardMaterial({ color: 0xe8e4da, roughness: 0.7 })));
    if (rails.length) this.field.add(new THREE.Mesh(mergeGeometries(rails), steel));
    if (guides.length) this.field.add(new THREE.Mesh(mergeGeometries(guides), guideMat));
    if (rubbers.length) this.field.add(new THREE.Mesh(mergeGeometries(rubbers), rubber));
    if (caps.length) this.field.add(new THREE.Mesh(mergeGeometries(caps), plastic));
  }

  private buildPosts(table: TableDef): void {
    const postGeo: THREE.BufferGeometry[] = [];
    const bumperBase: THREE.BufferGeometry[] = [];
    const coil: THREE.BufferGeometry[] = [];
    const cap = new THREE.MeshStandardMaterial({ color: 0x1f6f68, emissive: 0x00e0c0, emissiveIntensity: 0.9, roughness: 0.3, transparent: true, opacity: 0.9 });
    for (const p of table.posts) {
      if (p.look === 'post') {
        postGeo.push(new THREE.CylinderGeometry(p.r, p.r, 0.3, 20).rotateX(Math.PI / 2).translate(p.x, p.y, 0.15));
      } else {
        bumperBase.push(new THREE.CylinderGeometry(p.r, p.r, 0.26, 32).rotateX(Math.PI / 2).translate(p.x, p.y, 0.13));
        const capMat = cap.clone();
        this.field.add(new THREE.Mesh(new THREE.CylinderGeometry(p.r * 1.12, p.r * 1.12, 0.06, 32).rotateX(Math.PI / 2).translate(p.x, p.y, 0.31), capMat));
        this.elements.addFlash(p.tag ?? 'bumper', capMat, 4);
        coil.push(new THREE.CylinderGeometry(0.03, 0.07, 0.3, 12).rotateX(Math.PI / 2).translate(p.x, p.y, 0.49));
      }
    }
    const post = new THREE.MeshStandardMaterial({ color: 0x1c1c1c, roughness: 0.7 });
    const base = new THREE.MeshStandardMaterial({ color: 0x23282c, roughness: 0.5, metalness: 0.6, envMap: this.env });
    const copper = new THREE.MeshStandardMaterial({ color: 0xc46a2c, roughness: 0.3, metalness: 1, envMap: this.env });
    if (postGeo.length) this.field.add(new THREE.Mesh(mergeGeometries(postGeo), post));
    if (bumperBase.length) {
      this.field.add(new THREE.Mesh(mergeGeometries(bumperBase), base));
      this.field.add(new THREE.Mesh(mergeGeometries(coil), copper));
    }
  }

  private buildFlippers(flippers: Flipper[]): void {
    const f0 = flippers[0];
    const { r1, r2, length: L } = f0;
    const a = Math.PI / 2 - Math.asin((r1 - r2) / L);
    const shape = new THREE.Shape();
    shape.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    shape.absarc(0, 0, r1, a, Math.PI * 2 - a, false);
    shape.lineTo(L + Math.cos(-a) * r2, Math.sin(-a) * r2);
    shape.absarc(L, 0, r2, -a, a, false);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.012, bevelSegments: 2, curveSegments: 16 });
    geo.translate(0, 0, 0.02);
    const mat = new THREE.MeshStandardMaterial({ color: 0xe8e2d0, roughness: 0.35 });
    const pin = new THREE.MeshStandardMaterial({ color: 0xb0261c, roughness: 0.4 });
    for (const f of flippers) {
      const m = new THREE.Mesh(geo, mat);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.03, 16).rotateX(Math.PI / 2), pin);
      cap.position.z = 0.25;
      m.add(cap);
      m.position.set(f.px, f.py, 0);
      this.flippers.push(m);
      this.field.add(m);
    }
  }

  private buildPlunger(table: TableDef): void {
    const { x0, x1 } = table.plunger;
    const cx = (x0 + x1) / 2;
    const steel = new THREE.MeshStandardMaterial({ color: 0xb8bec4, roughness: 0.2, metalness: 1, envMap: this.env });
    const tip = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.08, 20), new THREE.MeshStandardMaterial({ color: 0x151515, roughness: 0.8 }));
    tip.position.set(cx, -0.04, PHYSICS.ballRadius);
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 1.4, 12), steel);
    rod.position.set(cx, -0.78, PHYSICS.ballRadius);
    this.plunger.add(tip, rod);
    this.field.add(this.plunger);
  }

  private buildBalls(): void {
    const geo = new THREE.SphereGeometry(PHYSICS.ballRadius, 40, 24);
    const shadowGeo = new THREE.PlaneGeometry(PHYSICS.ballRadius * 4.2, PHYSICS.ballRadius * 4.2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: blobTexture(), transparent: true, depthWrite: false, opacity: 0.75 });
    for (let i = 0; i < MAX_BALLS; i++) {
      const ball = new THREE.Mesh(geo, this.chrome);
      const shadow = new THREE.Mesh(shadowGeo, shadowMat);
      ball.visible = shadow.visible = false;
      this.balls.push(ball);
      this.shadows.push(shadow);
      this.field.add(shadow, ball);
    }
  }

  private buildLights(table: TableDef): void {
    this.scene.add(new THREE.HemisphereLight(0x9fb6c8, 0x1a120c, 0.5));
    const key = new THREE.DirectionalLight(0xfff1e0, 1.4);
    key.position.set(-3, -6, 12);
    this.scene.add(key);
    // Practical glows: teal from the Tesla coils, amber from the lower playfield.
    const { teal, amber } = this.moodLights;
    teal.position.set(2.45, 7.2, 1.2);
    amber.position.set(table.width / 2, 2.4, 1.4);
    this.field.add(teal, amber);
  }
}

const MOODS: Record<Mood, { teal: number; amber: number; tealI: number; amberI: number; pulse: number }> = {
  normal: { teal: 0x40fff0, amber: 0xff8a2a, tealI: 6, amberI: 5, pulse: 0 },
  hounds: { teal: 0xff2010, amber: 0xff3010, tealI: 7, amberI: 6, pulse: 0.35 },
  storm: { teal: 0x40fff0, amber: 0x40c0ff, tealI: 10, amberI: 7, pulse: 0.25 },
  boss: { teal: 0xc020ff, amber: 0xff2040, tealI: 9, amberI: 7, pulse: 0.5 },
};

function polylineBoxes(w: WallDef, thick: number, tall: number, out: THREE.BufferGeometry[]): void {
  const pts: readonly Point[] = w.closed ? [...w.points, w.points[0]] : w.points;
  for (let i = 0; i + 1 < pts.length; i++) {
    const [ax, ay] = pts[i];
    const [bx, by] = pts[i + 1];
    const len = Math.hypot(bx - ax, by - ay);
    if (len < 1e-6) continue;
    out.push(
      new THREE.BoxGeometry(len, thick, tall)
        .rotateZ(Math.atan2(by - ay, bx - ax))
        .translate((ax + bx) / 2, (ay + by) / 2, tall / 2),
    );
  }
  // Round joints so arcs read as one continuous rail.
  for (let i = 1; i + 1 < pts.length; i++) {
    out.push(new THREE.CylinderGeometry(thick / 2, thick / 2, tall, 10).rotateX(Math.PI / 2).translate(pts[i][0], pts[i][1], tall / 2));
  }
}

function playfieldTexture(w: number, h: number, tableId: string): THREE.CanvasTexture {
  const ppu = 96;
  const c = document.createElement('canvas');
  c.width = Math.round(w * ppu);
  c.height = Math.round(h * ppu);
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(c.width / 2, c.height * 0.45, 40, c.width / 2, c.height * 0.5, c.height * 0.6);
  // Ravenmoor: cold asylum steel. Halcyon: the station's violet signal glow.
  grad.addColorStop(0, tableId === 'halcyon' ? '#221a30' : '#1d2428');
  grad.addColorStop(1, '#0c0f11');
  g.fillStyle = grad;
  g.fillRect(0, 0, c.width, c.height);
  // Blueprint grid: the Halcyon Signal Corps schematic look.
  g.strokeStyle = 'rgba(120, 200, 210, 0.07)';
  g.lineWidth = 1;
  for (let x = 0; x <= c.width; x += ppu / 4) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, c.height);
    g.stroke();
  }
  for (let y = 0; y <= c.height; y += ppu / 4) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(c.width, y);
    g.stroke();
  }
  g.save();
  g.translate(c.width / 2, c.height * 0.56);
  g.fillStyle = 'rgba(255, 140, 40, 0.10)';
  g.font = `bold ${ppu * 0.42}px "Courier New", monospace`;
  g.textAlign = 'center';
  g.fillText('HALCYON', 0, 0);
  g.fillText('SIGNAL CORPS', 0, ppu * 0.5);
  g.restore();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function scuffTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgb(16,16,16)'; // base roughness ~0.06
  g.fillRect(0, 0, c.width, c.height);
  let seed = 1944;
  const rand = (): number => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 70; i++) {
    const v = 40 + Math.floor(rand() * 70);
    g.strokeStyle = `rgb(${v},${v},${v})`;
    g.lineWidth = 0.6 + rand() * 1.4;
    const x = rand() * c.width;
    const y = 12 + rand() * (c.height - 24);
    const a = rand() * Math.PI;
    const len = 4 + rand() * 18;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + Math.cos(a) * len, y + Math.sin(a) * len);
    g.stroke();
  }
  // One brighter maker's mark band.
  g.fillStyle = 'rgb(90,90,90)';
  g.fillRect(0, 62, c.width, 3);
  return new THREE.CanvasTexture(c);
}

function blobTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  grad.addColorStop(0, 'rgba(0,0,0,0.85)');
  grad.addColorStop(0.45, 'rgba(0,0,0,0.45)');
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
