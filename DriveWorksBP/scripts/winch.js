/**
 * 6.7 ウィンド吊り荷台（driveworks:winch_base + driveworks:cargo_platform）
 *
 * winch_base の 1 ブロック下に荷台をぶら下げ、信号オンで降ろし、オフで巻き上げる。
 * 搭乗者は rideable の座席に乗るので、荷台を teleport すれば一緒に動く。
 *
 * シャフトの深さは設置時に 1 度だけ測る（FR-W1）。
 * 測ったあとに誰かが床を作った場合は、移動のたびに足元を見ている
 * FR-W3 / FR-W6 側で止まるので、記録値より深く潜ることはない。
 */

import { world } from "@minecraft/server";
import { blockAt, blockKey, center, entityById, entityInColumn, isPassable, isSolidBlock, missedLongEnough, redstonePowerAt } from "./util.js";
import { getBlockSettings, getSettings, patchSettings, clearSettings } from "./store.js";

export const WINCH_ID = "driveworks:winch_base";
export const PLATFORM_ID = "driveworks:cargo_platform";

export const MAX_SHAFT = 64;
/** 4 tick あたりの移動量（FR-W3・FR-W4）。 */
export const SPEED = 0.1;

/** blockKey → { depth } 荷台が初期位置から何ブロック降りているか。 */
const state = new Map();

function stateOf(block) {
  const key = blockKey(block.dimension.id, block.location);
  let entry = state.get(key);
  if (!entry) {
    entry = { depth: 0 };
    state.set(key, entry);
  }
  return entry;
}

/** 直下に連続する通行可能なマスの数（1〜64）。 */
export function scanShaft(block) {
  const dimension = block.dimension;
  let count = 0;
  for (let i = 1; i <= MAX_SHAFT + 1; i += 1) {
    const b = blockAt(dimension, {
      x: block.location.x,
      y: block.location.y - i,
      z: block.location.z,
    });
    if (!isPassable(b)) break;
    count += 1;
    if (count >= MAX_SHAFT) break; // 65 以上でも 64 として記録する（FR-W1）
  }
  return Math.max(1, Math.min(MAX_SHAFT, count));
}

/** 荷台。ID で引けなければ真下の列（深さ h まで）にいる荷台を拾い直す。 */
function findEntity(dimension, id, loc, h = MAX_SHAFT) {
  return (
    entityById(world, id, dimension, PLATFORM_ID) ??
    entityInColumn(dimension, PLATFORM_ID, loc, loc.y - 1 - h, loc.y - 1)
  );
}

/** 設置時（FR-W1・FR-W2）。 */
export function initWinch(block) {
  const dimension = block.dimension;
  const saved = getBlockSettings(block) ?? {};
  const h = typeof saved.h === "number" ? saved.h : scanShaft(block);

  let entity = findEntity(dimension, saved.eid, block.location, h);
  if (!entity) {
    try {
      entity = dimension.spawnEntity(PLATFORM_ID, center(block.location, block.location.y - 1));
    } catch (e) {
      console.error(`[driveworks] 荷台の生成に失敗: ${e}`);
    }
  }
  patchSettings(dimension.id, block.location, { h, eid: entity?.id });
  return { h, entity };
}

/** 4 tick ごとの本体（FR-W3・FR-W4・FR-W6）。 */
export function runWinch(block) {
  const dimension = block.dimension;
  const cfg = getBlockSettings(block);
  if (!cfg) {
    initWinch(block);
    return "init";
  }
  let entity = findEntity(dimension, cfg.eid, block.location, cfg.h);
  if (entity && entity.id !== cfg.eid) patchSettings(dimension.id, block.location, { eid: entity.id }); // 拾い直した
  const key = blockKey(dimension.id, block.location);
  if (!missedLongEnough(key, !entity) && !entity) return "waiting"; // 読み込み直後で遅れているだけかもしれない
  if (!entity) {
    // 続けて見つからない＝倒された・消えた。ここで作り直す（置き直しを人にやらせない）
    entity = initWinch(block).entity;
    stateOf(block).depth = 0;
    if (!entity) return "no_platform";
    return "respawned";
  }

  const st = stateOf(block);
  const home = block.location.y - 1;
  const powered = redstonePowerAt(block) > 0;
  const current = entity.location;
  const shaft = typeof cfg.h === "number" ? cfg.h : MAX_SHAFT;

  let nextY;
  if (powered) {
    if (st.depth >= shaft) return "bottom";
    nextY = current.y - SPEED;
  } else {
    if (current.y >= home - 1e-6) {
      st.depth = 0;
      return "home";
    }
    nextY = Math.min(home, current.y + SPEED);
  }

  // 新しいマスへ踏み込むときだけ、その行き先が空いているか見る（FR-W3・FR-W6）。
  // 巻き上げの終点は winch_base の真下なので、1 つ上のマス（ベース自身）は見ない。
  const nextCell = Math.floor(nextY);
  if (nextCell !== Math.floor(current.y)) {
    if (isSolidBlock(blockAt(dimension, { x: current.x, y: nextCell, z: current.z }))) {
      return "jammed";
    }
  }

  try {
    entity.teleport({ x: current.x, y: nextY, z: current.z }, { keepVelocity: false });
  } catch {
    return "failed";
  }
  st.depth = Math.max(0, home - nextY);
  return powered ? "lowering" : "raising";
}

export const winchBaseComponent = {
  onPlace(e) {
    initWinch(e.block);
  },
  onTick(e) {
    runWinch(e.block);
  },
};

/** ベースが壊されたとき、荷台も同時に消す（FR-W7）。 */
export function removePlatformFor(dimension, location) {
  const cfg = getSettings(dimension.id, location);
  const entity = findEntity(dimension, cfg?.eid, location, cfg?.h);
  try {
    entity?.remove();
  } catch {
    /* すでに消えている */
  }
  state.delete(blockKey(dimension.id, location));
  clearSettings(dimension.id, location);
}

/** テスト用。 */
export function resetWinches() {
  state.clear();
}

export function winchState(block) {
  return { ...stateOf(block) };
}
