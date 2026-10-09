/**
 * 6.8 乗れる回転プラットフォーム（driveworks:carousel_controller + carousel_platform）
 *
 * コントローラーが 4 tick ごとに強度を読んで tier を書き、
 * 回転そのものは共有の 1 tick ループが setRotation で進める。
 * tier が変わっても角度は持ち越すので、速度だけが切り替わる（FR-P4）。
 */

import { system, world } from "@minecraft/server";
import { blockKey, center, entityById, entityInColumn, missedLongEnough, redstonePowerAt, tierFromPower, wrapDegrees } from "./util.js";
import { getBlockSettings, getSettings, patchSettings, clearSettings } from "./store.js";

export const CONTROLLER_ID = "driveworks:carousel_controller";
export const PLATFORM_ID = "driveworks:carousel_platform";

const TIER_PROPERTY = "driveworks:speed_tier";

/** tier ごとの 1 周あたりの tick 数（FR-P4）。 */
export const TICKS_PER_TURN = [0, 100, 50];

/** 停止するとき、いちばん近い 90 度へ寄せる速さ（度/tick）。 */
export const ALIGN_STEP = 3.6;

/** 回転中のプラットフォーム。entityId → { angle } */
const spinning = new Map();

/** 回転台。ID で引けなければ真上のマスにいる回転台を拾い直す。 */
function findEntity(dimension, id, loc) {
  return entityById(world, id, dimension, PLATFORM_ID) ?? entityInColumn(dimension, PLATFORM_ID, loc, loc.y + 1, loc.y + 1);
}

/** 設置時（FR-P1）。真上 1 ブロックにプラットフォームを 1 体。 */
export function initCarousel(block) {
  const dimension = block.dimension;
  const saved = getBlockSettings(block) ?? {};
  let entity = findEntity(dimension, saved.eid, block.location);
  if (!entity) {
    try {
      entity = dimension.spawnEntity(PLATFORM_ID, center(block.location, block.location.y + 1));
    } catch (e) {
      console.error(`[driveworks] 回転台の生成に失敗: ${e}`);
    }
  }
  patchSettings(dimension.id, block.location, { eid: entity?.id });
  return entity;
}

/** 4 tick ごとの本体（FR-P3）。 */
export function runCarousel(block) {
  const cfg = getBlockSettings(block);
  if (!cfg) {
    initCarousel(block);
    return "init";
  }
  let entity = findEntity(block.dimension, cfg.eid, block.location);
  if (entity && entity.id !== cfg.eid) patchSettings(block.dimension.id, block.location, { eid: entity.id }); // 拾い直した
  const key = blockKey(block.dimension.id, block.location);
  if (!missedLongEnough(key, !entity) && !entity) return "waiting"; // 読み込み直後で遅れているだけかもしれない
  if (!entity) {
    // 続けて見つからない＝倒された。ここで作り直す（置き直しを人にやらせない）
    entity = initCarousel(block);
    if (!entity) return "no_platform";
    return "respawned";
  }

  const tier = tierFromPower(redstonePowerAt(block));
  try {
    // 値が変わったときだけ書く（4 tick ごとに毎回書くと無駄が積み上がる）
    if (entity.getDynamicProperty(TIER_PROPERTY) !== tier) {
      entity.setDynamicProperty(TIER_PROPERTY, tier);
    }
  } catch {
    return "failed";
  }
  if (!spinning.has(entity.id)) {
    let angle = 0;
    try {
      angle = entity.getRotation().y;
    } catch {
      /* 取れなければ 0 から */
    }
    spinning.set(entity.id, { angle, dimension: block.dimension });
  }
  return `tier${tier}`;
}

/** 回転を 1 tick ぶん進める。 */
export function stepCarousels() {
  if (spinning.size === 0) return;
  for (const [id, entry] of [...spinning]) {
    const entity = entityById(world, id, entry.dimension, PLATFORM_ID);
    if (!entity) {
      spinning.delete(id);
      continue;
    }
    let tier = 0;
    try {
      const value = entity.getDynamicProperty(TIER_PROPERTY);
      tier = typeof value === "number" ? Math.max(0, Math.min(2, value)) : 0;
    } catch {
      spinning.delete(id);
      continue;
    }
    // 停止したときは、いちばん近い 90 度へ寄せてから止まる。
    // 半端な角度で止まると床とプラットフォームの向きが合わず乗り降りしにくいため
    // （仕様書には無いが実機で扱いづらかったので追加）。
    if (tier === 0) {
      const target = Math.round(entry.angle / 90) * 90;
      const diff = target - entry.angle;
      if (Math.abs(diff) < 1e-6) continue;
      entry.angle += Math.sign(diff) * Math.min(ALIGN_STEP, Math.abs(diff));
      try {
        entity.setRotation({ x: 0, y: wrapDegrees(entry.angle) });
      } catch {
        spinning.delete(id);
      }
      continue;
    }

    entry.angle = wrapDegrees(entry.angle + 360 / TICKS_PER_TURN[tier]);
    try {
      entity.setRotation({ x: 0, y: entry.angle });
    } catch {
      spinning.delete(id);
    }
  }
}

export const carouselControllerComponent = {
  onPlace(e) {
    initCarousel(e.block);
  },
  onTick(e) {
    runCarousel(e.block);
  },
};

/** コントローラーが壊されたとき、プラットフォームも消す（FR-P6）。 */
export function removeCarouselFor(dimension, location) {
  const cfg = getSettings(dimension.id, location);
  const entity = findEntity(dimension, cfg?.eid, location);
  if (entity) spinning.delete(entity.id);
  try {
    entity?.remove();
  } catch {
    /* すでに消えている */
  }
  clearSettings(dimension.id, location);
}

export function registerCarouselLoop() {
  system.runInterval(stepCarousels, 1);
}

/** テスト用。 */
export function resetCarousels() {
  spinning.clear();
}

export function carouselAngle(entityId) {
  return spinning.get(entityId)?.angle;
}

export function carouselKey(dimensionId, location) {
  return blockKey(dimensionId, location);
}
