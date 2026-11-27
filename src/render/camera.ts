import * as THREE from 'three';

export interface ViewportInsets {
  /** CSS pixels reserved at each edge (DMD on top, safe areas). */
  top: number;
  bottom: number;
  side: number;
}

const tmp = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();

/**
 * Frames a set of world points inside the viewport minus the insets, looking at them from a fixed pitch
 * (degrees from straight down). Iterates because perspective makes the fit non-linear; converges in ~10 passes.
 */
export function fitCamera(camera: THREE.PerspectiveCamera, points: THREE.Vector3[], pitchDeg: number, width: number, height: number, insets: ViewportInsets): void {
  camera.aspect = width / height;
  camera.up.set(0, 0, 1);
  camera.updateProjectionMatrix();

  const pitch = (pitchDeg * Math.PI) / 180;
  const dir = new THREE.Vector3(0, -Math.sin(pitch), Math.cos(pitch));
  const target = new THREE.Vector3();
  for (const p of points) target.add(p);
  target.divideScalar(points.length);

  const ndcTop = 1 - (2 * insets.top) / height;
  const ndcBottom = -1 + (2 * insets.bottom) / height;
  const ndcLeft = -1 + (2 * insets.side) / width;
  const ndcRight = 1 - (2 * insets.side) / width;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));

  let dist = 20;
  for (let iter = 0; iter < 40; iter++) {
    camera.position.copy(target).addScaledVector(dir, dist);
    camera.lookAt(target);
    camera.updateMatrixWorld();
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const p of points) {
      tmp.copy(p).project(camera);
      minX = Math.min(minX, tmp.x);
      maxX = Math.max(maxX, tmp.x);
      minY = Math.min(minY, tmp.y);
      maxY = Math.max(maxY, tmp.y);
    }
    const scale = Math.max((maxX - minX) / (ndcRight - ndcLeft), (maxY - minY) / (ndcTop - ndcBottom));
    const offX = (minX + maxX) / 2 - (ndcLeft + ndcRight) / 2;
    const offY = (minY + maxY) / 2 - (ndcBottom + ndcTop) / 2;
    const halfH = dist * tanHalf;
    right.setFromMatrixColumn(camera.matrixWorld, 0);
    up.setFromMatrixColumn(camera.matrixWorld, 1);
    target.addScaledVector(right, offX * halfH * camera.aspect).addScaledVector(up, offY * halfH);
    dist *= scale;
    if (Math.abs(scale - 1) < 1e-4 && Math.abs(offX) < 1e-4 && Math.abs(offY) < 1e-4) break;
  }
  camera.position.copy(target).addScaledVector(dir, dist);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}
