import * as THREE from 'three';
import './styles.css';

// Phase 0 placeholder: a framed, tilted table and DMD so the deploy pipeline has something real to show.
const app = document.getElementById('app')!;

const dmd = document.createElement('canvas');
dmd.className = 'dmd';
dmd.width = 128 * 4;
dmd.height = 32 * 4;
app.appendChild(dmd);
drawDmd(dmd, 'TETHERED PINBALL', 'TABLE UNDER CONSTRUCTION');

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080a);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);

const table = new THREE.Group();
table.rotation.x = THREE.MathUtils.degToRad(6.5); // real playfield slope; camera supplies the view angle
scene.add(table);

const playfield = new THREE.Mesh(
  new THREE.BoxGeometry(5, 10, 0.2),
  new THREE.MeshStandardMaterial({ color: 0x4a3322, roughness: 0.55 }),
);
table.add(playfield);

const railMat = new THREE.MeshStandardMaterial({ color: 0x8a8f96, metalness: 0.9, roughness: 0.35 });
for (const [w, h, x, y] of [
  [0.2, 10.4, -2.6, 0], [0.2, 10.4, 2.6, 0], [5.4, 0.2, 0, 5.1],
] as const) {
  const rail = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), railMat);
  rail.position.set(x, y, 0.25);
  table.add(rail);
}

const chip = new THREE.Mesh(
  new THREE.SphereGeometry(0.17, 32, 16),
  new THREE.MeshStandardMaterial({ color: 0xc8d0d8, metalness: 1, roughness: 0.15, emissive: 0x00ffc8, emissiveIntensity: 0.25 }),
);
chip.position.z = 0.27;
table.add(chip);

scene.add(new THREE.HemisphereLight(0x9fb4c8, 0x140c08, 0.8));
const key = new THREE.PointLight(0x7fffe0, 30, 20);
key.position.set(0, 2, 6);
scene.add(key);

function resize(): void {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h);
  camera.aspect = w / h;
  // Fit the whole table (5 x 10 units) in portrait and landscape.
  const fit = Math.max(1, 0.62 / camera.aspect);
  camera.position.set(0, -6.5 * fit, 11.5 * fit);
  camera.lookAt(0, 0.4, 0);
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

renderer.setAnimationLoop((t) => {
  const s = t / 1000;
  chip.position.set(Math.sin(s * 0.9) * 1.6, Math.sin(s * 1.7) * 3.5, 0.27);
  renderer.render(scene, camera);
});

function drawDmd(c: HTMLCanvasElement, line1: string, line2: string): void {
  const off = document.createElement('canvas');
  off.width = 128; off.height = 32;
  const o = off.getContext('2d')!;
  o.fillStyle = '#000'; o.fillRect(0, 0, 128, 32);
  o.fillStyle = '#fff'; o.textAlign = 'center'; o.textBaseline = 'middle';
  o.font = 'bold 11px monospace'; o.fillText(line1, 64, 10);
  o.font = '7px monospace'; o.fillText(line2, 64, 24);
  const px = o.getImageData(0, 0, 128, 32).data;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0a0503'; g.fillRect(0, 0, c.width, c.height);
  for (let y = 0; y < 32; y++) for (let x = 0; x < 128; x++) {
    const on = px[(y * 128 + x) * 4] > 90;
    g.fillStyle = on ? '#ff8a1f' : '#2a1206';
    g.beginPath(); g.arc(x * 4 + 2, y * 4 + 2, 1.5, 0, Math.PI * 2); g.fill();
  }
}
