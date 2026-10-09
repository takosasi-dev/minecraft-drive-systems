/**
 * プレイヤー検知センサー（driveworks:player_sensor）
 *
 * 半径内に対象がいるあいだレッドストーン信号を出す。門や扉と並べるだけで自動ドアになる。
 *
 * このアドオンで**唯一の「電力を出すブロック」**。
 * `minecraft:redstone_producer` を持つブロックは `redstone_consumer` を持てないので
 * 入力は読まない（読む必要も無い）。出力の有無は `driveworks:on` ステートで表し、
 * 他の機構は util.js の redstonePowerAt() がこのステートを見て 15 として扱う。
 * getRedstonePower() にフォールバックしないのは、自分が与えた電力を読み返して
 * 永久ラッチするのを構造的に防ぐため。
 */

import { ModalFormData } from "@minecraft/server-ui";
import { system } from "@minecraft/server";
import { actionBar, blockAt, blockKey, center, isPlayer } from "./util.js";
import { getBlockSettings, patchSettings, clearSettings } from "./store.js";
import { showForm } from "./forms.js";
import { findContainer } from "./machines.js";

export const SENSOR_ID = "driveworks:player_sensor";
export const STATE_ON = "driveworks:on";

export const MIN_RADIUS = 1;
export const MAX_RADIUS = 16;
export const DEFAULT_RADIUS = 4;

/** 検知対象。0 = プレイヤーのみ / 1 = プレイヤーと Mob */
const TARGET_PLAYERS = 0;

export function sensorSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const raw = typeof saved.radius === "number" ? saved.radius : DEFAULT_RADIUS;
  return {
    radius: Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, Math.round(raw))),
    mobs: saved.mobs === true,
    invert: saved.invert === true,
  };
}

/** 半径内に対象がいるか。 */
export function detects(block, cfg = sensorSettings(block)) {
  const origin = center(block.location, block.location.y + 0.5);
  let found = [];
  try {
    found = block.dimension.getEntities({
      location: origin,
      maxDistance: cfg.radius,
      excludeFamilies: ["driveworks"],
    });
  } catch {
    return false;
  }
  for (const entity of found) {
    if (isPlayer(entity)) return true;
    if (!cfg.mobs) continue;
    const t = entity.typeId;
    if (t === "minecraft:item" || t === "minecraft:xp_orb") continue;
    return true;
  }
  return false;
}

/** 4 tick ごと。ステートが変わったときだけ書き換える。 */
export function runSensor(block) {
  const cfg = sensorSettings(block);
  const on = cfg.invert ? !detects(block, cfg) : detects(block, cfg);
  const current = block.permutation.getState(STATE_ON) === true;
  if (on === current) return on ? "on" : "off";

  try {
    block.setPermutation(block.permutation.withState(STATE_ON, on));
  } catch (e) {
    console.warn(`[driveworks] センサーの更新に失敗: ${e}`);
  }
  return on ? "on" : "off";
}

function openConfig(player, block) {
  const cfg = sensorSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.sensor.title" })
        .slider({ translate: "driveworks.ui.sensor.radius" }, MIN_RADIUS, MAX_RADIUS, {
          defaultValue: cfg.radius,
          valueStep: 1,
        })
        .toggle({ translate: "driveworks.ui.sensor.mobs" }, { defaultValue: cfg.mobs })
        .toggle({ translate: "driveworks.ui.sensor.invert" }, { defaultValue: cfg.invert }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（設定のキーだけ残る）
      if (blockAt(dimension, location)?.typeId !== SENSOR_ID) return;
      const values = response.formValues ?? [];
      const radius = Math.max(MIN_RADIUS, Math.min(MAX_RADIUS, Math.round(Number(values[0]))));
      patchSettings(dimension.id, location, {
        radius,
        mobs: values[1] === true,
        invert: values[2] === true,
      });
      // 次の tick で読み直させる
      system.run(() => {
        const fresh = blockAt(dimension, location);
        if (fresh && fresh.typeId === SENSOR_ID) runSensor(fresh);
      });
      actionBar(player, "driveworks.msg.sensor.configured", radius);
    }
  );
}

export const playerSensorComponent = {
  onTick(e) {
    runSensor(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    openConfig(e.player, e.block);
  },
};

export function forgetSensor(dimensionId, location) {
  clearSettings(dimensionId, location);
}

// ---------------------------------------------------------------------------
// 反復タイマー（driveworks:timer）
//
// このアドオンには時間を刻むものが 1 つも無かった。自動化はたいてい
// 「一定間隔で 1 回動かす」から始まるので、そこだけを持つブロックを置く。
//
// 電力を出すブロックは redstone_consumer を持てない（このファイル冒頭の注記）ので、
// 入力では止められない。動かすかどうかはフォームの「有効」で決める。
//
// 出力は 1 評価（4 tick）ぶんのパルス。間隔の下限が 8 tick なのは、
// オンとオフにそれぞれ 1 評価ずつ要るため（4 tick では戻る間が無い）。
// ---------------------------------------------------------------------------

export const TIMER_ID = "driveworks:timer";

export const MIN_INTERVAL = 8;
export const MAX_INTERVAL = 200;
export const DEFAULT_INTERVAL = 20;

/** blockKey → 次のパルスまでの残り tick */
const countdown = new Map();

export function timerSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const raw = typeof saved.interval === "number" ? saved.interval : DEFAULT_INTERVAL;
  const interval = Math.max(MIN_INTERVAL, Math.min(MAX_INTERVAL, Math.round(raw / 4) * 4));
  return { interval, enabled: saved.enabled !== false };
}

function setOn(block, on) {
  try {
    block.setPermutation(block.permutation.withState(STATE_ON, on));
  } catch (e) {
    console.warn(`[driveworks] タイマーの更新に失敗: ${e}`);
  }
}

/** 4 tick ごと。間隔ごとに 1 評価ぶんのパルスを出す。 */
export function runTimer(block) {
  const cfg = timerSettings(block);
  const key = blockKey(block.dimension.id, block.location);
  const on = block.permutation.getState(STATE_ON) === true;

  if (!cfg.enabled) {
    countdown.delete(key);
    if (on) setOn(block, false);
    return "off";
  }

  // パルスは 1 評価ぶんで落とす（押しっぱなしにしない）。
  // この評価も次の間隔の一部なので 4 tick ぶん引いておく。
  // 引かないと「オンだった 1 評価」が毎周期おまけで乗り、間隔が 4 tick ずつ伸びる。
  if (on) {
    setOn(block, false);
    countdown.set(key, cfg.interval - 4);
    return "off";
  }

  const left = (countdown.get(key) ?? cfg.interval) - 4;
  if (left > 0) {
    countdown.set(key, left);
    return "wait";
  }
  setOn(block, true);
  countdown.set(key, cfg.interval);
  return "on";
}

function openTimerConfig(player, block) {
  const cfg = timerSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.timer.title" })
        .slider({ translate: "driveworks.ui.timer.interval" }, MIN_INTERVAL, MAX_INTERVAL, {
          defaultValue: cfg.interval,
          valueStep: 4,
        })
        .toggle({ translate: "driveworks.ui.timer.enabled" }, { defaultValue: cfg.enabled }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（設定のキーだけ残る）
      if (blockAt(dimension, location)?.typeId !== TIMER_ID) return;
      const values = response.formValues ?? [];
      const interval = Math.max(
        MIN_INTERVAL,
        Math.min(MAX_INTERVAL, Math.round(Number(values[0]) / 4) * 4)
      );
      const enabled = values[1] === true;
      patchSettings(dimension.id, location, { interval, enabled });
      countdown.delete(blockKey(dimension.id, location));
      if (enabled) actionBar(player, "driveworks.msg.timer.configured", interval);
      else actionBar(player, "driveworks.msg.timer.stopped");
    }
  );
}

export const timerComponent = {
  onTick(e) {
    runTimer(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    openTimerConfig(e.player, e.block);
  },
};

export function forgetTimer(dimensionId, location) {
  countdown.delete(blockKey(dimensionId, location));
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetTimers() {
  countdown.clear();
}

// ---------------------------------------------------------------------------
// 在庫センサー（driveworks:stock_sensor）
//
// 隣のコンテナの埋まり具合を見て信号を出す。
// 「チェストが空になったら投入口を止める」「満杯になったら破壊機を止める」用。
// ---------------------------------------------------------------------------

export const STOCK_ID = "driveworks:stock_sensor";

export const DEFAULT_THRESHOLD = 1;

export function stockSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const raw = typeof saved.threshold === "number" ? saved.threshold : DEFAULT_THRESHOLD;
  return {
    threshold: Math.max(0, Math.min(100, Math.round(raw))),
    invert: saved.invert === true,
  };
}

/**
 * 隣のコンテナの埋まり具合（%）。コンテナが無ければ undefined。
 * emptySlotsCount があれば 1 回で済むので、全スロット走査は保険。
 */
export function stockLevel(block) {
  const container = findContainer(block);
  if (!container) return undefined;

  const size = typeof container.size === "number" ? container.size : 27;
  if (size <= 0) return 0;

  if (typeof container.emptySlotsCount === "number") {
    return Math.round(((size - container.emptySlotsCount) / size) * 100);
  }
  let used = 0;
  for (let slot = 0; slot < size; slot += 1) {
    try {
      if (container.getItem(slot)) used += 1;
    } catch {
      /* 読めないスロットは空扱い */
    }
  }
  return Math.round((used / size) * 100);
}

/** 4 tick ごと。ステートが変わったときだけ書き換える。 */
export function runStockSensor(block) {
  const cfg = stockSettings(block);
  const level = stockLevel(block);
  const reached = level !== undefined && level >= cfg.threshold;
  const on = cfg.invert ? !reached : reached;

  const current = block.permutation.getState(STATE_ON) === true;
  if (on === current) return on ? "on" : "off";
  try {
    block.setPermutation(block.permutation.withState(STATE_ON, on));
  } catch (e) {
    console.warn(`[driveworks] 在庫センサーの更新に失敗: ${e}`);
  }
  return on ? "on" : "off";
}

function openStockConfig(player, block) {
  const cfg = stockSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.stock.title" })
        .slider({ translate: "driveworks.ui.stock.threshold" }, 0, 100, {
          defaultValue: cfg.threshold,
          valueStep: 5,
        })
        .toggle({ translate: "driveworks.ui.stock.invert" }, { defaultValue: cfg.invert }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（設定のキーだけ残る）
      if (blockAt(dimension, location)?.typeId !== STOCK_ID) return;
      const values = response.formValues ?? [];
      const threshold = Math.max(0, Math.min(100, Math.round(Number(values[0]))));
      const invert = values[1] === true;
      patchSettings(dimension.id, location, { threshold, invert });
      system.run(() => {
        const fresh = blockAt(dimension, location);
        if (fresh && fresh.typeId === STOCK_ID) runStockSensor(fresh);
      });
      // 反転なら「その割合未満のあいだオン」（runStockSensor）
      actionBar(player, invert ? "driveworks.msg.stock.below" : "driveworks.msg.stock.configured", threshold);
    }
  );
}

export const stockSensorComponent = {
  onTick(e) {
    runStockSensor(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    openStockConfig(e.player, e.block);
  },
};

export { TARGET_PLAYERS };
