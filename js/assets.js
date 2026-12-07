// ── Asset loading — failure-soft like the C++ game: a missing texture or
// font just falls back to procedural drawing, never blocks the frame loop.

import { PlayerSprites } from './sprites.js';
import { ITEM_DEFS } from './items.js';

function loadImage(src) {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

export const Assets = {
  sprites: null,          // PlayerSprites
  itemIcons: [],          // [ItemType] = HTMLImageElement | null
  chestClosed: null,
  chestOpen: null,
  effects: {},            // impact / spark / slash_up ...
  fontOk: false,
};

export async function loadAssets() {
  // Player atlas (the only hard requirement — the game draws nothing of the
  // body without it, exactly like the C++ texture failure path).
  Assets.sprites = new PlayerSprites();
  try { await Assets.sprites.load('assets/sprites/'); } catch { /* silent */ }

  // Item icons: models/things/<EnName>.png → assets/items/<EnName>.png
  const iconPromises = ITEM_DEFS.map((d) =>
    loadImage(`assets/items/${d.en.replace(/ /g, '')}.png`));
  const [icons, closed, open, ...fx] = await Promise.all([
    Promise.all(iconPromises),
    loadImage('assets/chests/chest_closed.png'),
    loadImage('assets/chests/chest_open.png'),
    loadImage('assets/effects/impact.png'),
    loadImage('assets/effects/spark.png'),
    loadImage('assets/effects/slash_up.png'),
    loadImage('assets/effects/slash_down.png'),
    loadImage('assets/effects/slash_left.png'),
    loadImage('assets/effects/slash_right.png'),
  ]);
  Assets.itemIcons = icons;
  Assets.chestClosed = closed;
  Assets.chestOpen = open;
  Assets.effects = {
    impact: fx[0], spark: fx[1],
    slash_up: fx[2], slash_down: fx[3],
    slash_left: fx[4], slash_right: fx[5],
  };

  // Font: subset-shipped Noto Sans SC. Failure → every text draw is skipped
  // (the C++ fontOk gate).
  try {
    const face = new FontFace('ApocSans',
      'url(assets/fonts/noto-sans-sc-subset.woff2)');
    await face.load();
    document.fonts.add(face);
    Assets.fontOk = true;
  } catch { /* silent: textless game */ }

  return Assets;
}
