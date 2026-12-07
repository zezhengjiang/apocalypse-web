// ── Player sprite atlas — port of player_sprites.cpp / .hpp ──────────────
// 12 frames (4 dirs × 3 steps), ONE uniform scale shared by every frame,
// anchor = idle-frame content centre horizontally / content top vertically.
// The metrics ARE the collision box: [x±halfWidth] × [y, y+drawHeight].

import { SPRITE_PX, Dir, Frame } from './config.js';

const DIR_FILE = { [Dir.Down]: 'forward', [Dir.Up]: 'backward',
  [Dir.Left]: 'left', [Dir.Right]: 'right' };
const FRAME_FILE = { [Frame.Idle]: 'idle', [Frame.StepLeft]: 'step_left',
  [Frame.StepRight]: 'step_right' };

export const kDirCount = 4;
export const kFrameCount = 3;

function measureContent(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const w = canvas.width, h = canvas.height;
  const px = ctx.getImageData(0, 0, w, h).data;
  let x0 = 0, x1 = 0, y0 = 0, y1 = 0, any = false;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (px[(y * w + x) * 4 + 3] > 8) {
        if (!any) { x0 = x1 = x; y0 = y1 = y; any = true; }
        else {
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
    }
  }
  if (!any) return null;
  return { x0, x1, y0, y1, any: true,
    width: () => x1 - x0 + 1, height: () => y1 - y0 + 1,
    centerX: () => (x0 + x1 + 1) / 2 };
}

function loadImage(src) {
  // failure-soft: a missing frame resolves null and is skipped below, so one
  // 404 degrades the atlas instead of aborting the whole load.
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export class PlayerSprites {
  constructor() {
    this.ok = false;
    this.frameScale = 0;
    this.halfWidth = 0;
    this.drawHeight = 0;
    this.boxes = [];      // [dir][frame] = ContentBox | null
    this.canvases = [];   // [dir][frame] = source canvas
    this.originX = [0, 0, 0, 0];
    this.originY = [];    // [dir][frame]
    this.tintCache = new Map();
  }

  async load(root = 'assets/sprites/') {
    const names = [];
    for (let d = 0; d < kDirCount; d++) {
      this.boxes.push([null, null, null]);
      this.canvases.push([null, null, null]);
      this.originY.push([0, 0, 0]);
      for (let f = 0; f < kFrameCount; f++) {
        names.push([d, f, `${root}face_${DIR_FILE[d]}_${FRAME_FILE[f]}.png`]);
      }
    }
    // All 12 frames in parallel: over the network a serial chain is what
    // makes first paint crawl.
    const imgs = await Promise.all(names.map((n) => loadImage(n[2])));
    names.forEach(([d, f], i) => {
      const img = imgs[i];
      if (!img || !img.width) return; // null stays null (failure-soft)
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      c.getContext('2d').drawImage(img, 0, 0);
      this.canvases[d][f] = c;
      this.boxes[d][f] = measureContent(c);
    });

    let maxW = 0, maxH = 0;
    for (let d = 0; d < kDirCount; d++)
      for (let f = 0; f < kFrameCount; f++) {
        const b = this.boxes[d][f];
        if (b) { maxW = Math.max(maxW, b.width()); maxH = Math.max(maxH, b.height()); }
      }
    this.frameScale = maxW > 0 && maxH > 0
      ? Math.min(SPRITE_PX / maxW, SPRITE_PX / maxH) : 0;

    let maxHalfW = 0;
    for (let d = 0; d < kDirCount; d++)
      for (let f = 0; f < kFrameCount; f++) {
        const b = this.boxes[d][f];
        const ref = this.boxes[d][0];
        if (b && ref) {
          const cx0 = ref.centerX();
          maxHalfW = Math.max(maxHalfW,
            Math.abs(b.x0 - cx0), Math.abs(b.x1 + 1 - cx0));
        }
      }
    this.halfWidth = maxHalfW * this.frameScale;
    this.drawHeight = maxH * this.frameScale;

    for (let d = 0; d < kDirCount; d++) {
      let ref = this.boxes[d][0];
      if (!ref)
        for (let f = 0; f < kFrameCount && !ref; f++) ref = this.boxes[d][f];
      this.originX[d] = ref ? ref.centerX() : 0;
      for (let f = 0; f < kFrameCount; f++)
        this.originY[d][f] = this.boxes[d][f] ? this.boxes[d][f].y0 : 0;
    }
    this.ok = this.frameScale > 0;
    return this;
  }

  // Multiplicative tint (SFML sf::Sprite::setColor semantics), cached per
  // (dir, frame, rgb): a handful of flash/body colours × 12 frames.
  tinted(d, f, r, g, b) {
    const key = `${d},${f},${r},${g},${b}`;
    let c = this.tintCache.get(key);
    if (c) return c;
    const src = this.canvases[d][f];
    if (!src) return null;
    c = document.createElement('canvas');
    c.width = src.width;
    c.height = src.height;
    const ctx = c.getContext('2d');
    ctx.drawImage(src, 0, 0);
    if (r !== 255 || g !== 255 || b !== 255) {
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(0, 0, c.width, c.height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(src, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
    }
    this.tintCache.set(key, c);
    return c;
  }

  // (x, y) = anchor in the current transform (world or screen space).
  draw(ctx, d, f, x, y, tint) {
    if (!this.ok || !this.boxes[d] || !this.boxes[d][f]) return;
    const s = this.frameScale;
    const src = tint
      ? this.tinted(d, f, tint[0], tint[1], tint[2])
      : this.canvases[d][f];
    if (!src) return;
    ctx.drawImage(src,
      x - this.originX[d] * s, y - this.originY[d][f] * s,
      src.width * s, src.height * s);
  }
}
