const COLS = 128;
const ROWS = 32;
const DOT = 4;

/**
 * 128x32 amber dot-matrix display. Text is rasterised at native resolution, then each pixel is drawn as a dot.
 * Redraws only when the content changes. Phase 4 adds the animation system and a proper bitmap font.
 */
export class Dmd {
  readonly canvas: HTMLCanvasElement;
  private readonly src: CanvasRenderingContext2D;
  private readonly out: CanvasRenderingContext2D;
  private current = '';

  constructor(parent: HTMLElement) {
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'dmd';
    this.canvas.width = COLS * DOT;
    this.canvas.height = ROWS * DOT;
    parent.appendChild(this.canvas);
    const off = document.createElement('canvas');
    off.width = COLS;
    off.height = ROWS;
    this.src = off.getContext('2d', { willReadFrequently: true })!;
    this.out = this.canvas.getContext('2d')!;
  }

  show(line1: string, line2 = ''): void {
    const key = `${line1}\n${line2}`;
    if (key === this.current) return;
    this.current = key;
    const s = this.src;
    s.fillStyle = '#000';
    s.fillRect(0, 0, COLS, ROWS);
    s.fillStyle = '#fff';
    s.textAlign = 'center';
    s.textBaseline = 'middle';
    if (line2) {
      s.font = 'bold 11px monospace';
      s.fillText(line1, COLS / 2, 10, COLS - 4);
      s.font = '8px monospace';
      s.fillText(line2, COLS / 2, 24, COLS - 4);
    } else {
      s.font = 'bold 13px monospace';
      s.fillText(line1, COLS / 2, ROWS / 2, COLS - 4);
    }
    const px = s.getImageData(0, 0, COLS, ROWS).data;
    const o = this.out;
    o.fillStyle = '#0a0503';
    o.fillRect(0, 0, this.canvas.width, this.canvas.height);
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const v = px[(y * COLS + x) * 4];
        o.fillStyle = v > 160 ? '#ff8a1f' : v > 70 ? '#a04a10' : '#2a1206';
        o.beginPath();
        o.arc(x * DOT + DOT / 2, y * DOT + DOT / 2, DOT * 0.38, 0, Math.PI * 2);
        o.fill();
      }
    }
  }
}
