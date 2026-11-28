import * as THREE from 'three';
import type { World } from '../physics/world.ts';

const FLIPPER_PTS = 28;

/** `?debug=1`: collision geometry drawn over the table plus a live readout. */
export class DebugOverlay {
  private readonly flipperLines: THREE.LineSegments;
  private readonly readout: HTMLDivElement;
  private frames = 0;
  private fpsTime = 0;
  private fps = 0;

  constructor(field: THREE.Group, world: World) {
    const pts: number[] = [];
    const z = 0.02;
    for (const s of world.segments) pts.push(s.ax, s.ay, z, s.bx, s.by, z);
    for (const p of world.posts) circle(pts, p.x, p.y, p.r, z);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const mat = new THREE.LineBasicMaterial({ color: 0xff2050, depthTest: false, transparent: true });
    const statics = new THREE.LineSegments(geo, mat);
    statics.renderOrder = 10;
    field.add(statics);

    // Sensors (yellow): rollovers, saucer/scoop capture zones, kickback, spinner, ramp mouths; ramp tracks (cyan).
    const sens: number[] = [];
    for (const r of world.table.rollovers) circle(sens, r.x, r.y, r.r, z);
    for (const h of world.table.holes) circle(sens, h.x, h.y, 0.11, z);
    for (const k of world.table.kickbacks) circle(sens, k.x, k.y, k.r, z);
    for (const sp of world.table.spinners) sens.push(sp.a[0], sp.a[1], z, sp.b[0], sp.b[1], z);
    for (const r of world.ramps) sens.push(r.mouthAx, r.mouthAy, z, r.mouthBx, r.mouthBy, z);
    for (const d of world.discs) circle(sens, d.def.x, d.def.y, d.def.r, z, 48);
    for (const m of world.magnets) circle(sens, m.def.x, m.def.y, m.def.r, z, 36);
    const sgeo = new THREE.BufferGeometry();
    sgeo.setAttribute('position', new THREE.Float32BufferAttribute(sens, 3));
    const sensors = new THREE.LineSegments(sgeo, new THREE.LineBasicMaterial({ color: 0xffe040, depthTest: false, transparent: true }));
    sensors.renderOrder = 10;
    field.add(sensors);
    for (const r of world.ramps) {
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i < r.x.length; i++) pts.push(new THREE.Vector3(r.x[i], r.y[i], r.z[i] + 0.02));
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0x40e0ff, depthTest: false, transparent: true }));
      line.renderOrder = 10;
      field.add(line);
    }

    const fgeo = new THREE.BufferGeometry();
    fgeo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(world.flippers.length * FLIPPER_PTS * 6 * 3), 3));
    this.flipperLines = new THREE.LineSegments(fgeo, new THREE.LineBasicMaterial({ color: 0x40ff80, depthTest: false, transparent: true }));
    this.flipperLines.renderOrder = 10;
    this.flipperLines.frustumCulled = false;
    field.add(this.flipperLines);

    this.readout = document.createElement('div');
    this.readout.className = 'debug-readout';
    document.body.appendChild(this.readout);
  }

  update(world: World, dt: number, renderer: THREE.WebGLRenderer): void {
    // Flipper capsules: base circle, tip circle and the two tangent sides.
    const pos = this.flipperLines.geometry.getAttribute('position') as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    let k = 0;
    for (const f of world.flippers) {
      const pts: number[] = [];
      circle(pts, f.px, f.py, f.r1, 0.3, FLIPPER_PTS * 2);
      circle(pts, f.tipX, f.tipY, f.r2, 0.3, FLIPPER_PTS * 2);
      const nx = -f.dirY;
      const ny = f.dirX;
      for (const s of [1, -1]) pts.push(f.px + nx * f.r1 * s, f.py + ny * f.r1 * s, 0.3, f.tipX + nx * f.r2 * s, f.tipY + ny * f.r2 * s, 0.3);
      for (let i = 0; i < pts.length && k < arr.length; i++) arr[k++] = pts[i];
    }
    pos.needsUpdate = true;

    this.frames++;
    this.fpsTime += dt;
    if (this.fpsTime >= 0.5) {
      this.fps = this.frames / this.fpsTime;
      this.frames = 0;
      this.fpsTime = 0;
    }
    const b = world.playBalls[0];
    const info = renderer.info.render;
    this.readout.textContent =
      `${this.fps.toFixed(0)} fps · ${info.calls} draws · ${(info.triangles / 1000).toFixed(0)}k tris\n` +
      `sub-steps ${world.lastSubsteps} · balls ${world.playBalls.length} · searches ${world.ballSearches}\n` +
      (b
        ? `ball (${b.x.toFixed(2)}, ${b.y.toFixed(2)})  ${(b.speed / 10).toFixed(2)} m/s\n` +
          `${b.slip > 0.05 ? 'SKIDDING' : 'rolling'} · english ${((b.wz * 60) / (2 * Math.PI)).toFixed(0)} rpm`
        : 'no ball') +
      `\nplunger ${(world.plunger.pull * 100).toFixed(0)}%`;
  }
}

function circle(out: number[], cx: number, cy: number, r: number, z: number, n = 24): void {
  for (let i = 0; i < n / 2; i++) {
    const a0 = (i / (n / 2)) * Math.PI * 2;
    const a1 = ((i + 1) / (n / 2)) * Math.PI * 2;
    out.push(cx + Math.cos(a0) * r, cy + Math.sin(a0) * r, z, cx + Math.cos(a1) * r, cy + Math.sin(a1) * r, z);
  }
}
