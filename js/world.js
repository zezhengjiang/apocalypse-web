// ── World: camera + room-border collision — port of src/world.cpp ────
import { ROOMS_N, WORLD_PX, ROOM_PX, WALL_THICK, DOOR_WIDTH } from './config.js';
import { districtFloorColor } from './district.js';

// Room-border collision: every room has a WALL_THICK rim, interrupted by
// a centred DOOR_WIDTH gap on each side that has a neighbouring room.
// Room interiors are fully walkable; outside the world is solid.
export function isWallAt(px, py) {
  if (px < 0 || py < 0 || px >= WORLD_PX || py >= WORLD_PX) return true;

  const rc = Math.floor(px / ROOM_PX);
  const rr = Math.floor(py / ROOM_PX);
  const lx = px - rc * ROOM_PX;
  const ly = py - rr * ROOM_PX;

  // Horizontal span of the top/bottom door gap (320..480).
  const d0 = (ROOM_PX - DOOR_WIDTH) * 0.5;
  const d1 = d0 + DOOR_WIDTH;
  const doorX = lx >= d0 && lx <= d1;
  const doorY = ly >= d0 && ly <= d1;

  if (ly < WALL_THICK && !(rr > 0 && doorX)) return true;
  if (ly >= ROOM_PX - WALL_THICK && !(rr < ROOMS_N - 1 && doorX)) return true;
  if (lx < WALL_THICK && !(rc > 0 && doorY)) return true;
  if (lx >= ROOM_PX - WALL_THICK && !(rc < ROOMS_N - 1 && doorY)) return true;
  return false;
}

// Floor colour of the 5×5-room super-block (district) containing this room.
export function roomFloorColor(br, bc) {
  if (br < 0 || br >= ROOMS_N || bc < 0 || bc >= ROOMS_N) return [30, 30, 30];
  return districtFloorColor(Math.floor(br / 5), Math.floor(bc / 5));
}

export function makeCamera() {
  return { cx: 0, cy: 0, tx: 0, ty: 0 };
}

// Lock the camera target onto the centre of the player's current room.
export function updateCameraTarget(cam, px, py) {
  let rc = Math.floor(px / ROOM_PX);
  let rr = Math.floor(py / ROOM_PX);
  rc = Math.min(Math.max(rc, 0), ROOMS_N - 1);
  rr = Math.min(Math.max(rr, 0), ROOMS_N - 1);
  cam.tx = (rc + 0.5) * ROOM_PX;
  cam.ty = (rr + 0.5) * ROOM_PX;
}

// Room index helpers
export function roomOf(px, py) {
  return {
    r: Math.min(Math.max(Math.floor(py / ROOM_PX), 0), ROOMS_N - 1),
    c: Math.min(Math.max(Math.floor(px / ROOM_PX), 0), ROOMS_N - 1),
  };
}
