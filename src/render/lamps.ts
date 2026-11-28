import * as THREE from 'three';
import type { LampDef } from '../config/table.ts';
import type { LampMode } from '../game/game.ts';

const CELL = 64;
const OFF = 0.1;
const ON = 1.35;

/**
 * Every insert light on the table in one instanced mesh (one draw call). Labels and shapes come from a texture
 * atlas; each instance picks its cell with a per-instance UV offset and gets its colour x brightness through
 * instanceColor. Lamp modes (off / on / blink / fast) come from the rules; flashes come from switch hits.
 */
export class LampBank {
  private readonly mesh: THREE.InstancedMesh;
  private readonly defs: LampDef[];
  private readonly index = new Map<string, number>();
  private readonly modes: LampMode[];
  private readonly flash: Float32Array;
  private readonly level: Float32Array;
  private readonly color = new THREE.Color();
  private readonly base: THREE.Color[];

  constructor(field: THREE.Group, defs: LampDef[]) {
    this.defs = defs;
    this.modes = defs.map(() => 'off');
    this.flash = new Float32Array(defs.length);
    this.level = new Float32Array(defs.length);
    this.base = defs.map((d) => new THREE.Color(d.color));

    // Atlas: one cell per distinct (shape, label).
    const keys = [...new Set(defs.map((d) => `${d.shape}|${d.label ?? ''}`))];
    const cols = Math.ceil(Math.sqrt(keys.length));
    const rows = Math.ceil(keys.length / cols);
    const canvas = document.createElement('canvas');
    canvas.width = cols * CELL;
    canvas.height = rows * CELL;
    const g = canvas.getContext('2d')!;
    keys.forEach((k, i) => drawCell(g, (i % cols) * CELL, Math.floor(i / cols) * CELL, k));
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;

    const geo = new THREE.PlaneGeometry(1, 1);
    const offsets = new Float32Array(defs.length * 2);
    defs.forEach((d, i) => {
      const k = keys.indexOf(`${d.shape}|${d.label ?? ''}`);
      offsets[i * 2] = (k % cols) / cols;
      offsets[i * 2 + 1] = 1 - (Math.floor(k / cols) + 1) / rows;
    });
    geo.setAttribute('uvOffset', new THREE.InstancedBufferAttribute(offsets, 2));

    const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false });
    const scale = new THREE.Vector2(1 / cols, 1 / rows);
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.cellScale = { value: scale };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute vec2 uvOffset;\nuniform vec2 cellScale;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = vMapUv * cellScale + uvOffset;');
    };

    this.mesh = new THREE.InstancedMesh(geo, mat, defs.length);
    this.mesh.renderOrder = 1;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    defs.forEach((d, i) => {
      this.index.set(d.id, i);
      const size = d.r * 2;
      q.setFromAxisAngle(new THREE.Vector3(0, 0, 1), d.shape === 'arrow' ? (((d.angle ?? 90) - 90) * Math.PI) / 180 : 0);
      m.compose(new THREE.Vector3(d.x, d.y, 0.005), q, new THREE.Vector3(size, size, 1));
      this.mesh.setMatrixAt(i, m);
      this.mesh.setColorAt(i, this.color.copy(this.base[i]).multiplyScalar(OFF));
    });
    field.add(this.mesh);
  }

  setMode(id: string, mode: LampMode): void {
    const i = this.index.get(id);
    if (i !== undefined) this.modes[i] = mode;
  }

  /** Brief flash when a switch under the lamp is hit (independent of its mode). */
  pulse(id: string): void {
    const i = this.index.get(id);
    if (i !== undefined) this.flash[i] = 1;
  }

  update(dt: number, time: number): void {
    const slow = Math.floor(time * 3) % 2 === 0;
    const fast = Math.floor(time * 8) % 2 === 0;
    for (let i = 0; i < this.defs.length; i++) {
      const mode = this.modes[i];
      const target = mode === 'on' || (mode === 'blink' && slow) || (mode === 'fast' && fast) ? ON : OFF;
      // Incandescent-style ramp up / fade down.
      this.level[i] += (target - this.level[i]) * Math.min(1, dt * (target > this.level[i] ? 30 : 12));
      this.flash[i] = Math.max(0, this.flash[i] - dt * 4);
      const v = Math.max(this.level[i], this.flash[i] * ON);
      this.mesh.setColorAt(i, this.color.copy(this.base[i]).multiplyScalar(v));
    }
    this.mesh.instanceColor!.needsUpdate = true;
  }
}

function drawCell(g: CanvasRenderingContext2D, x: number, y: number, key: string): void {
  const [shape, label] = key.split('|');
  const c = CELL / 2;
  g.save();
  g.translate(x, y);
  // White artwork: instanceColor tints it.
  const grad = g.createRadialGradient(c, c, 3, c, c, c);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.65, 'rgba(235,235,235,0.9)');
  grad.addColorStop(1, 'rgba(200,200,200,0)');
  g.fillStyle = grad;
  if (shape === 'arrow') {
    g.beginPath();
    g.moveTo(c, 4);
    g.lineTo(CELL - 8, CELL - 6);
    g.lineTo(c, CELL - 18);
    g.lineTo(8, CELL - 6);
    g.closePath();
    g.fill();
  } else {
    g.beginPath();
    g.arc(c, c, c - 2, 0, Math.PI * 2);
    g.fill();
  }
  if (label) {
    g.fillStyle = 'rgba(20,8,0,0.9)';
    g.font = `bold ${label.length > 1 ? 22 : 32}px "Courier New", monospace`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(label, c, c + 2);
  }
  g.restore();
}
