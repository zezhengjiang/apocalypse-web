# Apocalypse — Web

A zero-build, zero-dependency JavaScript port of the C++/SFML survival game
[**Apocalypse**](https://github.com/zezhengjiang/Apocalypse), rendered on a
single HTML5 canvas. No bundler, no framework, no npm install — open a static
server and play.

**Play:** https://zezhengjiang.github.io/apocalypse-web/

## The slice

This is a playable vertical slice of the full game:

- 25×25 room world with districts (Safe / Hazard / Normal) and a day/night
  clock (480 s per day, 50 days to win)
- survival stats (health / hunger / thirst / bleed), sprint, safe-zone rest
- zombies with alert/divert AI, melee combat, hit-stop, screen shake
- loot: ground pickups, one-key chests, airdrop crate with guards
- buildings you can enter/exit (interiors with wall plans and chests)
- placeables (bear trap, campfire), throwables (molotov, rattle), torch fuel
- midnight horde every 10 days, district banners, toasts, HUD, hotbar,
  backpack panel, pause/death/win overlays, bilingual UI (中文 / English)
- Web Audio sfx + ambience beds

Not in the slice (ported later): crafting stations, shops, trading, map,
saves, NPC story panels.

## Controls

| Key | Action |
| --- | --- |
| WASD / arrows | move (no diagonal) |
| Ctrl | sprint (needs hunger) |
| Space | swing |
| E | pick up / open chest / enter-exit building / place / throw / use |
| R | sleep till dawn (Safe zone, or a bed indoors) |
| B | backpack (click a slot to swap with the selected hotbar slot) |
| 1–9 | select hotbar slot |
| M | mute |
| Esc | pause / back |

## Run locally

ES modules need `http://`, not `file://`:

```sh
python3 -m http.server 8000
# then open http://127.0.0.1:8000/
```

## Tests

`test/interaction.mjs` drives a real headless Chromium over the DevTools
protocol — menu → intro → movement → combat → pickups → chests → building
enter/exit → bag/pause → sleep → the whole E verb chain — and fails on any
console error. It needs a static server on `:8777` and `chromium` on `PATH`:

```sh
python3 -m http.server 8777 &
node test/interaction.mjs
```

Validation URL hooks (used for screenshots, harmless otherwise):
`?autostart=1` skips the menu, `&tod=0.95` pins the clock, `&state=dead|won|pause`
frames an overlay, `&enter=1`, `&swing=1`, `&horde=1`, `&debug=1`.

## Layout

```
index.html      canvas + module entry
js/main.js      run state, input, fixed-clamp loop, the 24-step update order
js/*.js         ported modules (config, world, items, enemy, buildings, …)
assets/         sprites, icons, sounds, subset Noto Sans SC (woff2)
test/           CDP interaction test
```

The update order and constants mirror `src/game.cpp` / `game_update.cpp` of
the C++ game one-to-one; when in doubt the C++ side is the source of truth.
