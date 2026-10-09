/**
 * 歯車レンチの設定コピー＆ペースト。
 *
 *   スニーク + 右クリック … その機構の設定を覚える
 *   右クリック            … 覚えた設定を同じ種類の機構に貼り付ける
 *
 * 同じ門やアームを何個も作るときに、1 個ずつフォームを開かなくて済む。
 * 覚えた内容はプレイヤーごとにメモリ上へ置く（ワールドをまたいで持ち越さない）。
 *
 * レンチを持っているあいだはブロック側の設定フォームを開かせない。
 * その判定は main.js の playerInteractWithBlock（beforeEvents）で行い、
 * ここには「何をコピーして何を貼るか」だけを置く。
 */

import { actionBar } from "./util.js";
import { configureGate, gateSettings, FRAME_ID } from "./gate.js";
import { applyCraneConfig, craneSettings, BASE_ID as CRANE_BASE_ID } from "./crane.js";
import { applySwingConfig, hingeSettings, HINGE_ID } from "./swing.js";
import { sensorSettings, stockSettings, timerSettings, SENSOR_ID, STOCK_ID, TIMER_ID } from "./sensor.js";
import { reelSettings, REEL_ID } from "./rope.js";
import { applyLiftConfig, liftSettings, LIFT_ID } from "./lift.js";
import { patchSettings } from "./store.js";

export const WRENCH_ID = "driveworks:gear_wrench";

/** playerId → { typeId, data } */
const clipboard = new Map();

/** 設定を読む関数の結果から keys だけ覚え、そのまま書き戻す種類（センサー・タイマー・ロープなど）。 */
function plain(settings, keys) {
  return {
    read: (block) => {
      const cfg = settings(block);
      return Object.fromEntries(keys.map((k) => [k, cfg[k]]));
    },
    write: (block, data) => patchSettings(block.dimension.id, block.location, data),
  };
}

/** 種類ごとに「何を覚えるか」と「どう貼るか」。write が { applied: false, reason } を返したら貼れなかった。 */
const HANDLERS = {
  [FRAME_ID]: {
    read: (block) => {
      const { w, h, dir, mat, auto, liq, pat, spd, ch } = gateSettings(block);
      return { w, h, dir, mat, auto, liq, pat, spd, ch };
    },
    write: (block, data) =>
      configureGate(block, data.w, data.h, data.dir, data.mat, data.auto, {
        liq: data.liq,
        pat: data.pat,
        spd: data.spd,
        ch: data.ch,
      }),
  },
  [CRANE_BASE_ID]: {
    read: (block) => {
      const { dir, seg, mat, liq } = craneSettings(block);
      return { dir, seg, mat, liq };
    },
    write: (block, data) => applyCraneConfig(block, data),
  },
  [HINGE_ID]: {
    read: (block) => {
      const { w, h, hinge, mat, liq, rev, auto } = hingeSettings(block);
      return { w, h, hinge, mat, liq, rev, auto };
    },
    write: (block, data) => applySwingConfig(block, data),
  },
  // v2.7.1 から。ロープは伸びている長さ（len）ではなく設定した長さだけ
  [SENSOR_ID]: plain(sensorSettings, ["radius", "mobs", "invert"]),
  [TIMER_ID]: plain(timerSettings, ["interval", "enabled"]),
  [STOCK_ID]: plain(stockSettings, ["threshold", "invert"]),
  [REEL_ID]: plain(reelSettings, ["length"]),
  [LIFT_ID]: {
    read: (block) => {
      const { w, d, height, speed } = liftSettings(block);
      return { w, d, height, speed };
    },
    // 上がっているあいだは床の大きさを変えられない（高さと速さだけ入る）
    write: (block, data) => applyLiftConfig(block, data),
  },
};

/** レンチが効くブロックか。 */
export function isWrenchTarget(typeId) {
  return Object.prototype.hasOwnProperty.call(HANDLERS, typeId);
}

/**
 * レンチでブロックを叩いたときの処理。
 * @returns 処理したら true（呼び出し側はフォームを開かない）
 */
export function handleWrenchOnBlock(player, block) {
  const handler = HANDLERS[block.typeId];
  if (!handler) return false;

  if (player.isSneaking) {
    let data;
    try {
      data = handler.read(block);
    } catch (e) {
      console.warn(`[driveworks] 設定のコピーに失敗: ${e}`);
      return true;
    }
    clipboard.set(player.id, { typeId: block.typeId, data });
    actionBar(player, "driveworks.msg.wrench.copied");
    return true;
  }

  const held = clipboard.get(player.id);
  if (!held) {
    actionBar(player, "driveworks.msg.wrench.empty");
    return true;
  }
  if (held.typeId !== block.typeId) {
    actionBar(player, "driveworks.msg.wrench.mismatch");
    return true;
  }

  let result;
  try {
    result = handler.write(block, held.data);
  } catch (e) {
    console.warn(`[driveworks] 設定の貼り付けに失敗: ${e}`);
    actionBar(player, "driveworks.msg.wrench.failed");
    return true;
  }
  if (result?.applied === false && result.reason === "lower_first") {
    actionBar(player, "driveworks.msg.lift.lower_first");
    return true;
  }
  actionBar(player, "driveworks.msg.wrench.pasted");
  return true;
}

/** テスト用。 */
export function resetClipboard() {
  clipboard.clear();
}

export function clipboardOf(playerId) {
  return clipboard.get(playerId);
}
