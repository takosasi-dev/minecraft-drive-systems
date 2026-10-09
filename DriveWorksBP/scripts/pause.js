/**
 * 一括停止スイッチ（driveworks:maintenance_switch）
 *
 * 工事中に門が閉じてきたりアームが伸びてきたりしないよう、
 * 半径 20 マスの driveworks 機構をまとめて一時停止する。
 *
 * 仕組みは「生きているスイッチが自分を名乗り続ける」方式。
 * スイッチ自身が 4 tick ごとに現在 tick つきで登録し、
 * 各機構は「最近名乗ったスイッチが近くにあるか」だけを見る。
 * こうしておくと、スイッチを壊した・チャンクが離れた場合に
 * 登録が自然に期限切れになり、後始末の取りこぼしで
 * 機構が永久に止まったままになる事故が起きない。
 */

import { system } from "@minecraft/server";
import { actionBar, blockKey, redstonePowerAt } from "./util.js";

export const SWITCH_ID = "driveworks:maintenance_switch";
export const STATE_ACTIVE = "driveworks:active";

/** 停止させる半径（マス）。 */
export const PAUSE_RADIUS = 20;
/** 名乗りが切れたとみなすまでの tick 数（4 tick 周期 + 余裕）。 */
const STALE_TICKS = 20;

/** blockKey → { dimensionId, x, y, z, tick } */
const active = new Map();

function isOn(block) {
  const state = block.permutation.getState(STATE_ACTIVE);
  return state === true;
}

/** スイッチが「停止中」を名乗る。 */
function announce(block) {
  const { x, y, z } = block.location;
  active.set(blockKey(block.dimension.id, block.location), {
    dimensionId: block.dimension.id,
    x,
    y,
    z,
    tick: system.currentTick,
  });
}

function forget(dimensionId, location) {
  active.delete(blockKey(dimensionId, location));
}

/**
 * この機構が停止中か。
 * 半径内に「最近名乗ったスイッチ」があれば true。
 *
 * 距離は**球で測る**。軸ごとに ±20 で見ると 41×41×41 の立方体になり、
 * 「半径 20 マス」という表示（driveworks.msg.pause.on）と食い違うため。
 */
const PAUSE_RADIUS_SQUARED = PAUSE_RADIUS * PAUSE_RADIUS;

export function isPaused(block) {
  if (active.size === 0) return false;
  const now = system.currentTick;
  const { x, y, z } = block.location;
  const dimensionId = block.dimension.id;

  for (const [key, entry] of active) {
    if (now - entry.tick > STALE_TICKS) {
      active.delete(key); // 期限切れ。壊された or 未ロード
      continue;
    }
    if (entry.dimensionId !== dimensionId) continue;
    const dx = entry.x - x;
    const dy = entry.y - y;
    const dz = entry.z - z;
    if (dx * dx + dy * dy + dz * dz > PAUSE_RADIUS_SQUARED) continue;
    return true;
  }
  return false;
}

/** 4 tick ごと。オンのあいだ名乗り続ける。 */
export function runSwitch(block) {
  // レッドストーン信号でも入れられるようにしておく（工事用の遠隔停止）。
  const on = isOn(block) || redstonePowerAt(block) > 0;
  if (on) announce(block);
  else forget(block.dimension.id, block.location);
  return on ? "paused" : "running";
}

/** 右クリックでオン / オフを切り替える。 */
function toggle(block, player) {
  const dimension = block.dimension;
  const location = { ...block.location };
  const next = !isOn(block);

  // ハンドラの中は読み取り専用コンテキストなので次 tick に回す。
  system.run(() => {
    let fresh;
    try {
      fresh = dimension.getBlock(location);
    } catch {
      return;
    }
    if (!fresh || fresh.typeId !== SWITCH_ID) return;
    try {
      fresh.setPermutation(fresh.permutation.withState(STATE_ACTIVE, next));
    } catch (e) {
      console.warn(`[driveworks] 停止スイッチの切り替えに失敗: ${e}`);
      return;
    }
    if (next) announce(fresh);
    else forget(dimension.id, location);
  });

  if (next) actionBar(player, "driveworks.msg.pause.on", PAUSE_RADIUS);
  // 信号でも止めている（runSwitch）ので、来ているあいだは右クリックで切っても止まったまま
  else if (redstonePowerAt(block) > 0) actionBar(player, "driveworks.msg.pause.powered");
  else actionBar(player, "driveworks.msg.pause.off");
}

export const maintenanceSwitchComponent = {
  onTick(e) {
    runSwitch(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    toggle(e.block, e.player);
  },
};

export function forgetSwitch(dimensionId, location) {
  forget(dimensionId, location);
}

/** テスト用。 */
export function resetPauses() {
  active.clear();
}

export function pausedCount() {
  return active.size;
}
