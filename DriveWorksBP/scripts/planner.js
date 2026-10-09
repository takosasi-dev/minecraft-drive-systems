/**
 * 設営プレビュー杖（driveworks:planner）
 *
 * 機構に向けて右クリックすると、その機構が「これから動く範囲」を
 * パーティクルで数秒表示する。置く前・動かす前に経路が見えるので、
 * 建築物に突っ込んで詰まる事故を減らせる。
 *
 * 表示するだけで、機構の設定には一切触らない。
 */

import { system } from "@minecraft/server";
import { OFFSET, actionBar, blockAt, canOverwrite, center, isEndStop } from "./util.js";
import { spawnFx } from "./sfx.js";
import { craneSettings, BASE_ID as CRANE_BASE_ID } from "./crane.js";
import { gateSettings, cellLocation, FRAME_ID as GATE_FRAME_ID } from "./gate.js";
import { hingeSettings, doorCells, openCells, HINGE_ID } from "./swing.js";
import { WINCH_ID } from "./winch.js";
import { CONTROLLER_ID as CAROUSEL_ID } from "./carousel.js";
import { MEGA_ID, MAX_PUSH } from "./mega_piston.js";
import { LIFT_ID, floorCells, liftSettings } from "./lift.js";
import { REEL_ID, MAX_LENGTH as ROPE_MAX } from "./rope.js";
import { getBlockSettings } from "./store.js";

export const PLANNER_ID = "driveworks:planner";

/** 一度に描く上限（多すぎると重いので頭を打つ）。 */
const MAX_CELLS = 192;

/**
 * 上限を超えるぶんは間引く。
 * 先頭から切ると幅 16 の扉や 32 段のアームで「手前だけ光って奥が見えない」に
 * なるので、全体に散らして形が分かるようにする。
 */
export function thinOut(cells, max) {
  if (cells.length <= max) return cells;
  const stride = Math.ceil(cells.length / max);
  const out = [];
  for (let i = 0; i < cells.length; i += stride) out.push(cells[i]);
  return out;
}
/** 何 tick おきに何回描くか（10 × 6 = 3 秒）。 */
const DRAW_INTERVAL = 10;
const DRAW_TIMES = 6;

function facingOf(block) {
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

function ahead(block, dir, i) {
  const offset = OFFSET[dir] ?? OFFSET.north;
  return {
    x: block.location.x + offset.x * i,
    y: block.location.y + offset.y * i,
    z: block.location.z + offset.z * i,
  };
}

/**
 * その機構が動く範囲のマス一覧。
 * 対応していないブロックなら undefined。
 */
export function previewCells(block) {
  const typeId = block.typeId;

  if (typeId === CRANE_BASE_ID) {
    const { dir, seg } = craneSettings(block);
    const cells = [];
    for (let i = 1; i <= seg; i += 1) cells.push(ahead(block, dir, i));
    return cells;
  }

  if (typeId === GATE_FRAME_ID) {
    const cfg = gateSettings(block);
    const cells = [];
    for (let j = 0; j < cfg.h; j += 1) {
      for (let i = 0; i < cfg.w; i += 1) cells.push(cellLocation(block, cfg.dir, i, j));
    }
    return cells;
  }

  if (typeId === HINGE_ID) {
    // 閉じた位置と開いた位置の両方。開く先が塞がっていると開けないため。
    const cfg = hingeSettings(block);
    return [...doorCells(block, cfg), ...openCells(block, cfg)];
  }

  if (typeId === WINCH_ID) {
    const saved = getBlockSettings(block);
    const depth = typeof saved?.h === "number" ? saved.h : 8;
    const cells = [];
    for (let i = 1; i <= depth; i += 1) {
      cells.push({ x: block.location.x, y: block.location.y - i, z: block.location.z });
    }
    return cells;
  }

  if (typeId === LIFT_ID) {
    // いまの床の位置と、上げ下げしたときに通る範囲の両方を出す。
    // 「床がどこにあるのか分からない」がいちばん詰まるところなので、
    // 現在位置は必ず含める。
    const cfg = liftSettings(block);
    const cells = floorCells(block, cfg);
    for (let up = 1; up <= cfg.height; up += 1) {
      for (const loc of floorCells(block, { ...cfg, offset: up })) cells.push(loc);
    }
    return cells;
  }

  if (typeId === REEL_ID) {
    const saved = getBlockSettings(block);
    const length = typeof saved?.length === "number" ? saved.length : Math.min(8, ROPE_MAX);
    const cells = [];
    for (let i = 1; i <= length; i += 1) {
      cells.push({ x: block.location.x, y: block.location.y - i, z: block.location.z });
    }
    return cells;
  }

  if (typeId === CAROUSEL_ID) {
    // 回転台は真上 1 マス（見た目は 3×3 に広がる）
    const base = { x: block.location.x, y: block.location.y + 1, z: block.location.z };
    const cells = [];
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dz = -1; dz <= 1; dz += 1) {
        cells.push({ x: base.x + dx, y: base.y, z: base.z + dz });
      }
    }
    return cells;
  }

  if (typeId === MEGA_ID) {
    const dir = facingOf(block);
    const cells = [];
    for (let i = 1; i <= Math.min(MAX_PUSH, MAX_CELLS); i += 1) {
      const loc = ahead(block, dir, i);
      const target = blockAt(block.dimension, loc);
      if (!target) break;
      cells.push(loc);
      // 空気に当たったらそこが押し出しの終わり
      if (target.isAir || isEndStop(target)) break;
    }
    return cells;
  }

  if (typeId === "driveworks:belt" || typeId === "driveworks:belt_incline") {
    const dir = facingOf(block);
    const slope = block.permutation.getState("driveworks:slope");
    const next = ahead(block, dir, 1);
    const cells = [{ x: next.x, y: next.y + 1, z: next.z }];
    if (typeId === "driveworks:belt_incline") {
      cells.push({ x: next.x, y: next.y + 1 + (slope === "down" ? -1 : 1), z: next.z });
    }
    return cells;
  }

  if (typeId === "driveworks:gear_controller") {
    const cells = [];
    for (const face of ["up", "down", "north", "south", "east", "west"]) {
      const offset = OFFSET[face];
      cells.push({
        x: block.location.x + offset.x,
        y: block.location.y + offset.y,
        z: block.location.z + offset.z,
      });
    }
    return cells;
  }

  return undefined;
}

/**
 * 数秒かけて点滅表示する。
 * 塞がっているマスも同じ色で出す（そこで止まる、が一目で分かるように、
 * 塞がっているマスは 2 段重ねにして濃く見せる）。
 */
export function showPreview(player, block) {
  const cells = previewCells(block);
  if (!cells || cells.length === 0) {
    actionBar(player, "driveworks.msg.planner.unsupported");
    return 0;
  }

  const dimension = block.dimension;
  const limited = thinOut(cells, MAX_CELLS);

  const draw = (times) => {
    for (const loc of limited) {
      const at = center(loc, loc.y + 0.5);
      spawnFx(dimension, at, "marker");
      const target = blockAt(dimension, loc);
      if (target && !canOverwrite(target)) {
        // 塞がっているマスは濃く（同じ座標にもう 1 つ出す）
        spawnFx(dimension, { x: at.x, y: at.y + 0.25, z: at.z }, "marker");
      }
    }
    if (times > 1) system.runTimeout(() => draw(times - 1), DRAW_INTERVAL);
  };

  draw(DRAW_TIMES);
  actionBar(player, "driveworks.msg.planner.shown", limited.length);
  return limited.length;
}

/** レンチと同じく、対応ブロックかどうかを外から聞けるようにしておく。 */
export function isPlannerTarget(block) {
  const cells = previewCells(block);
  return Array.isArray(cells) && cells.length > 0;
}
