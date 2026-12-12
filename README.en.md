# Apocalypse — Web

[**中文**](README.md) | **English**

A zero-build, zero-dependency JavaScript port of the C++/SFML survival game
[**Apocalypse**](https://github.com/zezhengjiang/Apocalypse), rendered on a
single HTML5 canvas. No bundler, no framework, no npm install — open a static
server and play.

**Play:** https://zezhengjiang.github.io/apocalypse-web/

## The slice

This is a playable vertical slice of the full game:

- 25×25 room world with districts (Safe / Hazard / Normal) and a day/night
  clock (480 s per day, 30 days to win)
- survival stats (health / hunger / thirst / bleed), sprint, safe-zone rest
- zombies with alert/divert AI, melee combat, hit-stop, screen shake
- loot: ground pickups, airdrop crate with guards
- buildings you can enter/exit (interiors with wall plans and chests)
- placeables (bear trap, campfire), throwables (molotov, rattle), torch fuel
- midnight horde every 10 days, district banners, toasts, HUD, hotbar,
  pause/death/win overlays, bilingual UI (中文 / English)
- full backpack: 36 slots with icons, stack counts and durability bars, a
  hover tooltip (name, category, effect) and click-to-use / click-to-equip
- chests: one-key take-all, or a click-to-transfer panel (settings → 开箱方式)
- crafting: press **C** for the crafting panel — 14 recipes, only the ones
  whose materials are in the bag; click a row to craft it (the fresh output
  becomes selected), `Esc` closes; "materials short" and "inventory full"
  each get their own line
- settings screen (main menu and pause): master / sfx / ambience volume,
  language, screen shake, walk-over auto-pickup and chest looting mode,
  persisted in `localStorage`
- Web Audio sfx + ambience beds, HiDPI-crisp canvas (backing store tracks
  the displayed size × device pixel ratio)

Not in the slice (ported later): shops, trading, map, saves, NPC story
panels.

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | move (no diagonal) |
| Ctrl | sprint (needs hunger) |
| Space | swing |
| E | pick up / open chest / enter-exit building / place / throw / use |
| C | craft — the panel lists only recipes you can afford; click to craft, `Esc` closes |
| R | sleep till dawn (Safe zone, or a bed indoors) |
| B | backpack — click a hotbar slot to select, click a bag item to use/equip |
| 1–9 | select hotbar slot |
| M | mute |
| Esc | pause / back (in the settings screen: ↑↓ select, ←→ adjust, R reset) |

## Run locally

ES modules need `http://`, not `file://`:

```sh
python3 -m http.server 8000
# then open http://127.0.0.1:8000/
```

## Tests

`test/interaction.mjs` drives a real headless Chromium over the DevTools
protocol — menu → intro → movement → combat → pickups → chests → building
enter/exit → bag/pause → the crafting panel → sleep → the whole E verb chain
→ the settings screen → click-to-use backpack → chest transfer panel — and
fails on any console error. It needs a static server on `:8777` and
`chromium` on `PATH`:

```sh
python3 -m http.server 8777 &
node test/interaction.mjs
```

Validation URL hooks (used for screenshots, harmless otherwise):
`?autostart=1` skips the menu, `&tod=0.95` pins the clock,
`&state=dead|won|pause|bag|settings|chest|craft` frames an overlay, `&enter=1`,
`&swing=1`, `&horde=1`, `&debug=1`.

## Layout

```
index.html      canvas + module entry
js/main.js      run state, input, fixed-clamp loop, the 24-step update order
js/settings.js  persisted options (volumes, language, gameplay toggles)
js/*.js         ported modules (config, world, items, enemy, buildings, …)
assets/         sprites, icons, sounds, subset Noto Sans SC (woff2)
test/           CDP interaction test
```

Regenerate the font subset after adding on-screen text (every glyph the
canvas can draw must be inside it, otherwise CJK renders as tofu):

```sh
# collect characters from the sources, then re-subset
~/.local/bin/pyftsubset /path/to/NotoSansCJKsc-Regular.otf \
  --text-file=<all chars used in js/> --flavor=woff2 \
  --layout-features='*' --output-file=assets/fonts/noto-sans-sc-subset.woff2
```

The update order and constants mirror `src/game.cpp` / `game_update.cpp` of
the C++ game one-to-one; when in doubt the C++ side is the source of truth.
