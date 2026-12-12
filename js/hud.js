// ── HUD / overlays — port of ui_hud.cpp, numbers from render-spec.md ─────
// Everything is drawn in the 800×800 logical view with textBaseline='top'
// so y values are ink-top, matching the SFML bounds used in the C++.

import {
  STAT_DISPLAY_SCALE, STAT_DISPLAY_MAX, WIN_DAYS, HOTBAR_SLOTS,
  CL_X, CL_Y, CL_W, CL_H, CL_ROW_X, CL_ROW_Y0, CL_ROW_W, CL_ROW_BOX,
  CL_ROW_H, CL_ROWS, CL_HINT_Y,
} from './config.js';
import {
  ITEM_DEFS, itemDef, panelRowFirst, recipeVisibleCount, recipeVisibleNth,
  recipeAt, craftRowStats, craftHintText, craftOverflow, craftOverflowText,
} from './items.js';
import { isHordeNight } from './enemy.js';
import { Assets } from './assets.js';

const FONT = (px) => `${px}px ApocSans`;

function itemIconDraw(ctx, type, x, y, box, alpha) {
  const icon = Assets.itemIcons[type];
  ctx.globalAlpha = alpha;
  if (icon) {
    const sc = Math.min(box / icon.width, box / icon.height);
    const w = icon.width * sc, h = icon.height * sc;
    ctx.drawImage(icon, x + (box - w) / 2, y + (box - h) / 2, w, h);
  } else {
    const c = itemDef(type).color;
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
    ctx.fillRect(x, y, box, box);
  }
  ctx.globalAlpha = 1;
}

// ── Three stat bars + bleeding + day row ─────────────────────────────────
export function drawHud(ctx, g) {
  if (!Assets.fontOk) return;
  const a = g.hudAlpha / 255;
  const s = g.survival;
  ctx.textBaseline = 'top';

  const labels = g.lang === 0
    ? ['生命值', '饥饿值', '口渴值'] : ['HP', 'Hunger', 'Thirst'];
  const colors = [[200, 40, 40], [160, 110, 50], [50, 120, 220]];
  const vals = [s.health, s.hunger.level, s.thirst.level];

  for (let i = 0; i < 3; i++) {
    const by = 14 + i * 22;
    const frac = Math.min(Math.max(vals[i] / MC_MAX, 0), 1);
    ctx.globalAlpha = a;
    ctx.font = FONT(15);
    ctx.fillStyle = '#ffffff';
    ctx.fillText(labels[i], 16, by - 3);
    ctx.fillStyle = 'rgb(30,30,30)';
    ctx.fillRect(80, by, 160, 14);
    let [r, gg, b] = colors[i];
    if (frac < 0.25) {
      r = Math.min(255, r * 1.6);
      gg = Math.min(255, gg * 1.3);
      b = Math.min(255, b * 1.6);
    }
    ctx.fillStyle = `rgb(${r | 0},${gg | 0},${b | 0})`;
    ctx.fillRect(80, by, 160 * frac, 14);
    ctx.fillStyle = 'rgb(210,210,210)';
    ctx.fillText(String(Math.round(vals[i] * STAT_DISPLAY_SCALE)), 246, by - 3);
  }
  ctx.globalAlpha = 1;

  // bleeding marker
  if (s.bleedStacks > 0) {
    ctx.globalAlpha = a;
    ctx.font = FONT(13);
    ctx.fillStyle = 'rgb(224,74,66)';
    const t = g.lang === 0 ? `流血 ×${s.bleedStacks}` : `Bleeding ×${s.bleedStacks}`;
    ctx.fillText(t, 282, 12);
    ctx.globalAlpha = 1;
  }

  // hairline + day row
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(240,200,80,0.376)';
  ctx.fillRect(16, 76, 224, 1);
  const horde = isHordeNight(g.days + 1);
  let dayText;
  if (g.days < WIN_DAYS) {
    dayText = g.lang === 0
      ? `第 ${g.days} / ${WIN_DAYS} 天` : `Day ${g.days} / ${WIN_DAYS}`;
    if (horde) dayText += g.lang === 0 ? ' · 今晚兽潮' : ' · HORDE';
  } else {
    dayText = g.lang === 0 ? `第 ${g.days} 天` : `Day ${g.days}`;
  }
  ctx.font = FONT(16);
  ctx.fillStyle = horde ? 'rgb(246,120,70)' : 'rgb(240,200,80)';
  ctx.fillText(dayText, 16, 80);

  // 24h clock, minutes snapped to 5, right-aligned to x=240
  const totalMin = Math.floor(g.timeOfDay * 1440);
  const hh = Math.floor(totalMin / 60) % 24;
  const mm = Math.floor((totalMin % 60) / 5) * 5;
  const clock = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  ctx.font = FONT(13);
  ctx.fillStyle = 'rgb(118,150,220)';
  ctx.textAlign = 'right';
  ctx.fillText(clock, 240, 80 + 1);
  ctx.textAlign = 'left';
  ctx.globalAlpha = 1;
}

const MC_MAX = 20; // internal 0..20 → display 0..100 (×5)

// ── Airdrop compass chip (top-right) ────────────────────────────────────
export function drawAirdropChip(ctx, g) {
  if (!Assets.fontOk || !g.airdrop) return;
  const a = g.hudAlpha / 255;
  const b = g.airdrop;
  ctx.textBaseline = 'top';
  ctx.font = FONT(15);
  const text = b.label;
  const textW = ctx.measureText(text).width;
  const boxW = 8 + 22 + 6 + textW + 8;
  const boxX = 784 - boxW;
  ctx.globalAlpha = a;
  ctx.fillStyle = 'rgba(0,0,0,0.588)';
  ctx.fillRect(boxX, 14, boxW, 26);
  ctx.lineWidth = 1;
  ctx.strokeStyle = b.guards > 0 ? 'rgba(235,70,70,0.51)' : 'rgba(255,170,60,0.51)';
  ctx.strokeRect(boxX + 0.5, 14.5, boxW - 1, 25);
  // arrow triangle rotated by bearing (deg clockwise from north)
  ctx.save();
  ctx.translate(boxX + 8 + 11, 14 + 13);
  ctx.rotate(b.deg * Math.PI / 180);
  ctx.fillStyle = 'rgb(255,170,60)';
  ctx.beginPath();
  ctx.moveTo(0, -7);
  ctx.lineTo(-5.5, 5);
  ctx.lineTo(5.5, 5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.fillStyle = 'rgb(255,214,150)';
  ctx.fillText(text, boxX + 8 + 22 + 6, 14 + 5);
  ctx.globalAlpha = 1;
}

// ── Hotbar ───────────────────────────────────────────────────────────────
export function drawHotbar(ctx, g) {
  if (!Assets.fontOk) return;
  const a = g.hudAlpha / 255;
  const inv = g.inv;
  const y0 = 740;
  ctx.textBaseline = 'top';

  for (let i = 0; i < HOTBAR_SLOTS; i++) {
    const x = 186 + i * 48;
    const st = inv.slots[i];
    ctx.globalAlpha = a;
    ctx.fillStyle = 'rgba(24,24,30,215)';
    ctx.fillRect(x, y0, 44, 44);
    if (i === inv.selected) {
      ctx.strokeStyle = 'rgb(240,200,80)';
      ctx.lineWidth = 3;
      ctx.strokeRect(x + 1.5, y0 + 1.5, 41, 41);
    } else {
      ctx.strokeStyle = 'rgb(95,95,105)';
      ctx.lineWidth = 1.5;
      ctx.strokeRect(x + 0.75, y0 + 0.75, 42.5, 42.5);
    }
    if (st.count > 0) {
      itemIconDraw(ctx, st.type, x + 6, y0 + 6, 32, a);
      const def = itemDef(st.type);
      if (def.cat === 2 /* Weapon */ || def.dur > 0) {
        const frac = Math.min(Math.max(st.durability / Math.max(1, def.dur), 0), 1);
        ctx.fillStyle = 'rgba(0,0,0,160)';
        ctx.globalAlpha = a;
        ctx.fillRect(x + 8, y0 + 34, 28, 4);
        ctx.fillStyle = frac > 0.5 ? 'rgb(110,200,110)'
          : frac > 0.25 ? 'rgb(240,200,80)' : 'rgb(224,64,56)';
        ctx.fillRect(x + 8, y0 + 34, 28 * frac, 4);
      }
      if (st.count > 1) {
        ctx.globalAlpha = a;
        ctx.font = FONT(13);
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'right';
        ctx.fillText(String(st.count), x + 40, y0 + 28);
        ctx.textAlign = 'left';
      }
    }
    ctx.globalAlpha = a;
    ctx.font = FONT(11);
    ctx.fillStyle = i === inv.selected ? 'rgb(240,200,80)' : 'rgb(130,130,140)';
    ctx.fillText(String(i + 1), x + 3, y0 + 2);
  }
  ctx.globalAlpha = 1;

  // selected item name above the bar
  const st = inv.slots[inv.selected];
  if (st.count > 0) {
    ctx.globalAlpha = a;
    ctx.font = FONT(16);
    ctx.fillStyle = 'rgba(240,200,80,235)';
    ctx.textAlign = 'center';
    ctx.fillText(itemDef(st.type)[g.lang === 0 ? 'zh' : 'en'], 400, 714);
    ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
  }
}

// ── Toast ────────────────────────────────────────────────────────────────
export function drawToast(ctx, g) {
  if (!Assets.fontOk || !g.toast || g.toast.timer <= 0) return;
  const fade = Math.min(Math.max(g.toast.timer / 0.4, 0), 1);
  ctx.textBaseline = 'top';
  ctx.font = FONT(18);
  const textW = ctx.measureText(g.toast.text).width;
  const x = (800 - textW) / 2 - 10;
  ctx.fillStyle = `rgba(0,0,0,${0.588 * fade})`;
  ctx.fillRect(x, 673, textW + 20, 28);
  ctx.fillStyle = `rgba(235,235,235,${fade})`;
  ctx.textAlign = 'center';
  ctx.fillText(g.toast.text, 400, 678);
  ctx.textAlign = 'left';
}

// ── District banner ──────────────────────────────────────────────────────
export function drawDistrictBanner(ctx, g) {
  if (!Assets.fontOk || !g.banner || g.banner.alpha <= 1) return;
  const a = Math.min(Math.max(g.banner.alpha, 0), 255) / 255;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.globalAlpha = a;
  ctx.font = FONT(30);
  ctx.fillStyle = 'rgba(240,200,80,1)';
  ctx.fillText(g.banner.name, 400, 150);
  ctx.font = FONT(14);
  ctx.fillStyle = 'rgba(200,200,200,1)';
  ctx.fillText(g.banner.sub, 400, 192);
  ctx.globalAlpha = 1;
  ctx.textAlign = 'left';
}

// ── Sleep hint ───────────────────────────────────────────────────────────
export function drawSleepHint(ctx, g) {
  if (!Assets.fontOk || !g.sleepHint) return;
  ctx.textBaseline = 'top';
  ctx.font = FONT(15);
  ctx.fillStyle = 'rgba(240,220,140,0.86)';
  ctx.textAlign = 'center';
  ctx.fillText(g.sleepHint, 400, g.inBuilding >= 0 ? 500 : 640);
  ctx.textAlign = 'left';
}

// ── Overlays ─────────────────────────────────────────────────────────────
// ── Crafting panel (C key) — port of ui_craft.cpp drawCraftPanel ───────────
// Modal over the FROZEN run (state flipped to pause on open — same contract
// as the chest panel). Lists ONLY craftable recipes; `craftSel` is the
// scroll anchor and `craftHover` the pointer row, both absolute visible
// indices, and the rows are painted from the SAME CL_* constants the click
// hit-test uses, so pixels and mouse cannot drift apart.
export function drawCraftPanel(ctx, g) {
  // modalDim(195) — darker than the pause dim: nothing behind matters.
  ctx.fillStyle = 'rgba(0,0,0,0.765)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  const zh = g.lang === 0;

  // Panel chrome: shadow + board, gold outline = live (the debug panel's is
  // cyan in C++; this port has no debug panel).
  ctx.fillStyle = 'rgba(0,0,0,0.588)';
  ctx.fillRect(CL_X + 4, CL_Y + 4, CL_W, CL_H);
  ctx.fillStyle = 'rgba(18,18,26,0.965)';
  ctx.fillRect(CL_X, CL_Y, CL_W, CL_H);
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgb(240,200,80)';
  ctx.strokeRect(CL_X + 1, CL_Y + 1, CL_W - 2, CL_H - 2);

  ctx.textAlign = 'center';
  ctx.font = FONT(30);
  ctx.fillStyle = 'rgb(240,200,80)';
  ctx.fillText(zh ? '制作' : 'CRAFTING', 400, 252);
  ctx.font = FONT(14);
  ctx.fillStyle = 'rgb(170,170,185)';
  ctx.fillText(zh ? '材料足够时显示 · 制作消耗材料'
    : 'shown when you have the materials - crafting spends them', 400, 288);

  const avail = recipeVisibleCount(g.inv);
  const emptyMsg = avail === 0;
  // Sliding window: paint ABSOLUTE rows [first, first+CL_ROWS) clipped to
  // `avail`, each on its screen row — so `craftSel` can never live outside
  // the picture, however many recipes exist.
  const first = panelRowFirst(g.craftSel, avail);
  ctx.textAlign = 'left';
  for (let nth = first; nth < avail && nth < first + CL_ROWS; nth++) {
    const r = recipeAt(recipeVisibleNth(g.inv, nth));
    const y = CL_ROW_Y0 + (nth - first) * CL_ROW_H;
    const on = nth === g.craftHover;
    ctx.fillStyle = on ? 'rgba(240,200,80,0.922)' : 'rgba(34,34,46,0.941)';
    ctx.fillRect(CL_ROW_X, y, CL_ROW_W, CL_ROW_BOX);
    ctx.lineWidth = on ? 2 : 1;
    const inset = on ? 1 : 0.5;
    ctx.strokeStyle = on ? 'rgb(255,236,170)' : 'rgb(110,110,124)';
    ctx.strokeRect(CL_ROW_X + inset, y + inset,
      CL_ROW_W - inset * 2, CL_ROW_BOX - inset * 2);

    // "> out ×N   <- in0×n + in1×n" (a count of 0 = no second ingredient)
    const od = itemDef(r.out);
    const i0 = itemDef(r.in[0].type);
    const i1 = itemDef(r.in[1].type);
    let line = on ? '> ' : '  ';
    line += zh ? od.zh : od.en;
    line += ` ×${r.outCount}`;
    line += zh ? '   ←  ' : '   <-  ';
    line += zh ? i0.zh : i0.en;
    if (r.in[0].count > 0) line += `×${r.in[0].count}`;
    if (r.in[1].count > 0) {
      line += ' + ';
      line += zh ? i1.zh : i1.en;
      line += `×${r.in[1].count}`;
    }
    ctx.font = FONT(18);
    ctx.fillStyle = on ? 'rgb(20,20,26)' : 'rgb(232,232,238)';
    ctx.fillText(line, CL_ROW_X + 12, y + 12);

    // Right-aligned decision numbers: WHY this row, not the one above.
    const chip = craftRowStats(zh, od);
    if (chip) {
      ctx.font = FONT(14);
      ctx.textAlign = 'right';
      ctx.fillStyle = on ? 'rgb(70,52,16)' : 'rgb(168,174,190)';
      ctx.fillText(chip, CL_ROW_X + CL_ROW_W - 12, y + 16);
      ctx.textAlign = 'left';
    }
  }

  // ONE footer line: the hint folds in the empty state, plus the overflow
  // marker counting what the window is hiding (a bare "……" would say
  // "something" without saying how much or which way).
  let foot = craftHintText(zh, emptyMsg, false);
  const of = craftOverflowText(zh, craftOverflow(first, avail));
  if (of) foot += `   ${of}`;
  ctx.textAlign = 'center';
  ctx.font = FONT(emptyMsg ? 16 : 14);
  ctx.fillStyle = emptyMsg ? 'rgb(200,200,200)' : 'rgb(150,150,150)';
  ctx.fillText(foot, 400, CL_HINT_Y);
  ctx.textAlign = 'left';
}

export function drawPauseOverlay(ctx, g) {
  ctx.fillStyle = 'rgba(0,0,0,0.627)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = FONT(44);
  ctx.fillStyle = 'rgb(240,200,80)';
  ctx.fillText(g.lang === 0 ? '暂停' : 'PAUSED', 400, 220);
  // Order matches the pause menu rows: Language / Settings / Continue /
  // Save / Load / Controls / Main Menu. Settings is the sound+gameplay
  // screen, reachable from the menu and from here.
  const items = g.lang === 0
    ? ['语言调整', '设置', '继续游戏', '保存', '读取', '操作说明', '返回主菜单']
    : ['Language', 'Settings', 'Continue', 'Save', 'Load', 'Controls',
      'Main Menu'];
  ctx.font = FONT(26);
  for (let i = 0; i < items.length; i++) {
    const hover = g.pauseHover === i;
    ctx.fillStyle = hover ? 'rgb(255,255,0)' : '#ffffff';
    ctx.fillText(`${hover ? '> ' : '   '}${items[i]}`, 400, 296 + i * 56);
  }
  ctx.font = FONT(18);
  ctx.fillStyle = 'rgb(150,150,150)';
  ctx.fillText(g.lang === 0 ? 'Esc 返回   鼠标点击选择' : 'Esc: back   click to choose',
    400, 706);
  ctx.textAlign = 'left';
}

export function drawDeathOverlay(ctx, g) {
  ctx.fillStyle = 'rgba(40,0,0,0.745)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = FONT(56);
  ctx.fillStyle = 'rgb(220,50,40)';
  ctx.fillText(g.lang === 0 ? '你死了' : 'YOU DIED', 400, 280);
  if (g.epilogue) {
    ctx.font = FONT(16);
    ctx.fillStyle = 'rgb(186,174,158)';
    ctx.fillText(g.epilogue, 400, 344);
  }
  ctx.font = FONT(20);
  ctx.fillStyle = 'rgb(200,200,200)';
  ctx.fillText(g.lang === 0 ? '任意键 重生   Esc 返回主菜单'
    : 'Any key: Respawn   Esc: Main Menu', 400, 400);
  ctx.textAlign = 'left';
}

export function drawWinOverlay(ctx, g) {
  ctx.fillStyle = 'rgba(10,30,20,0.667)';
  ctx.fillRect(0, 0, 800, 800);
  if (!Assets.fontOk) return;
  ctx.textBaseline = 'top';
  ctx.textAlign = 'center';
  ctx.font = FONT(56);
  ctx.fillStyle = 'rgb(100,220,100)';
  ctx.fillText(g.lang === 0 ? `你活了整整${WIN_DAYS}天`
    : `You survived ${WIN_DAYS} days`, 400, 280);
  ctx.font = FONT(20);
  ctx.fillStyle = 'rgb(220,220,200)';
  ctx.fillText(g.lang === 0 ? '末日圣所的门，真的存在。你走了进去。'
    : "The Last Sanctuary's door was real. You walked in.", 400, 400);
  ctx.fillStyle = 'rgb(200,200,200)';
  ctx.fillText(g.lang === 0 ? '任意键 新游戏   Esc 返回主菜单'
    : 'Any key: New Game   Esc: Main Menu', 400, 480);
  ctx.textAlign = 'left';
}
