/**
 * 自動設置機（driveworks:block_placer）と自動破壊機（driveworks:block_breaker）
 *
 * Create の Deployer / Drill にあたる 2 つ。どちらもレッドストーンの
 * **立ち上がり 1 回につき 1 回**だけ動く（押しっぱなしでは連射しない）。
 *
 * ---------------------------------------------------------------------------
 * 在庫は隣のバニラのコンテナを使う
 * ---------------------------------------------------------------------------
 * カスタムブロックは `minecraft:inventory` を持てない（自前の在庫を持てない）。
 * ただし**隣に置いたバニラのチェスト・樽の中身は読める**ので、
 *   設置機 … 隣のコンテナから 1 個取り出して正面に置く
 *   破壊機 … 正面のブロックを壊して隣のコンテナに入れる（無ければその場に落とす）
 * という形にしている。中身の管理はプレイヤーがチェストでやる、という割り切り。
 *
 * 壊したときに得られるのは「そのブロック自身のアイテム」で、
 * 石を壊しても丸石ではなく石が出る（シルクタッチ相当）。機械なのでそういうものとした。
 */

import { ItemStack } from "@minecraft/server";
import {
  FACES,
  OFFSET,
  blockAt,
  blockKey,
  center,
  entitiesAt,
  isAir,
  isPassable,
  redstonePowerAt,
} from "./util.js";
import { getBlockSettings, clearSettings } from "./store.js";

export const PLACER_ID = "driveworks:block_placer";
export const BREAKER_ID = "driveworks:block_breaker";
export const LOADER_ID = "driveworks:loader";
export const UNLOADER_ID = "driveworks:unloader";

/** 壊してはいけない・置いてはいけないもの。 */
const PROTECTED = new Set([
  "minecraft:bedrock",
  "minecraft:barrier",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:structure_block",
  "minecraft:jigsaw",
  "minecraft:moving_block",
  "minecraft:end_portal",
  "minecraft:end_portal_frame",
  "minecraft:end_gateway",
]);

/** blockKey → 直前の通電状態（立ち上がり検出）。 */
const lastPowered = new Map();

function facingOf(block) {
  const saved = getBlockSettings(block)?.dir;
  if (typeof saved === "string" && OFFSET[saved]) return saved;
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

function targetOf(block) {
  const offset = OFFSET[facingOf(block)] ?? OFFSET.north;
  return {
    x: block.location.x + offset.x,
    y: block.location.y + offset.y,
    z: block.location.z + offset.z,
  };
}

/** 隣接 6 面から最初に見つかったコンテナ。 */
export function findContainer(block) {
  for (const face of FACES) {
    const offset = OFFSET[face];
    const neighbor = blockAt(block.dimension, {
      x: block.location.x + offset.x,
      y: block.location.y + offset.y,
      z: block.location.z + offset.z,
    });
    if (!neighbor) continue;
    try {
      const container = neighbor.getComponent("minecraft:inventory")?.container;
      if (container) return container;
    } catch {
      /* コンテナではない */
    }
  }
  return undefined;
}

/** ブロックとして置ける最初のアイテムを探す。 */
function findPlaceable(container) {
  const size = typeof container.size === "number" ? container.size : 27;
  for (let slot = 0; slot < size; slot += 1) {
    let item;
    try {
      item = container.getItem(slot);
    } catch {
      continue;
    }
    if (!item || PROTECTED.has(item.typeId)) continue;
    return { slot, item };
  }
  return undefined;
}

/** 正面に 1 個置く。 */
export function placeOnce(block) {
  const dimension = block.dimension;
  const target = blockAt(dimension, targetOf(block));
  if (!target || !isAir(target)) return "blocked";

  const container = findContainer(block);
  if (!container) return "no_container";

  const found = findPlaceable(container);
  if (!found) return "empty";

  try {
    target.setType(found.item.typeId);
  } catch {
    return "not_a_block"; // アイテムであってブロックではなかった
  }

  try {
    if (found.item.amount > 1) {
      found.item.amount -= 1;
      container.setItem(found.slot, found.item);
    } else {
      container.setItem(found.slot, undefined);
    }
  } catch {
    /* 減らせなくても設置は成立している */
  }
  return "placed";
}

/**
 * 壊したブロックの後始末（main.js がプレイヤーの破壊・爆発と同じ処理を渡す）。
 * setType で消すとブロックのイベントが飛ばないので、渡さないとウィンチの荷台や設定が残る。
 */
let afterBreak = () => {};
export function setAfterBreak(fn) {
  afterBreak = fn;
}

/** 正面の 1 個を壊す。 */
export function breakOnce(block) {
  const dimension = block.dimension;
  const target = blockAt(dimension, targetOf(block));
  if (!target || isAir(target)) return "empty";
  if (PROTECTED.has(target.typeId)) return "protected";

  let stack;
  try {
    stack = target.permutation.getItemStack(1);
  } catch {
    stack = undefined;
  }
  if (!stack) {
    try {
      stack = new ItemStack(target.typeId, 1);
    } catch {
      stack = undefined;
    }
  }

  const permutation = target.permutation;
  const location = { ...target.location };
  try {
    target.setType("minecraft:air");
  } catch (e) {
    console.warn(`[driveworks] 破壊に失敗: ${e}`);
    return "failed";
  }
  try {
    afterBreak(dimension, location, permutation);
  } catch (e) {
    console.warn(`[driveworks] 破壊の後始末に失敗: ${e}`);
  }

  if (!stack) return "broken";

  const container = findContainer(block);
  if (container) {
    let leftover;
    try {
      leftover = container.addItem(stack);
    } catch {
      leftover = stack;
    }
    if (!leftover) return "stored";
    stack = leftover;
  }

  try {
    dimension.spawnItem(stack, {
      x: block.location.x + 0.5,
      y: block.location.y + 1,
      z: block.location.z + 0.5,
    });
  } catch {
    /* 落とせなければ諦める */
  }
  return "dropped";
}

/** 立ち上がりでだけ動かす共通処理。 */
function onRisingEdge(block, action) {
  const key = blockKey(block.dimension.id, block.location);
  const powered = redstonePowerAt(block) > 0;
  const previous = lastPowered.get(key) === true;
  lastPowered.set(key, powered);
  if (!powered || previous) return "idle";
  return action(block);
}

export function runPlacer(block) {
  return onRisingEdge(block, placeOnce);
}

export function runBreaker(block) {
  return onRisingEdge(block, breakOnce);
}

export const blockPlacerComponent = {
  onTick(e) {
    runPlacer(e.block);
  },
};

export const blockBreakerComponent = {
  onTick(e) {
    runBreaker(e.block);
  },
};

// ---------------------------------------------------------------------------
// 投入口・回収口（ベルトと在庫をつなぐ）
//
// ベルトは物を運べるのに、チェストとの出し入れは手作業しかなかった。
// 設置機・破壊機と同じ「隣のバニラのコンテナを使う」やり方をそのまま流用する。
// ---------------------------------------------------------------------------

/** スタックから 1 個だけ取り出す。エンチャントや耐久を落とさないよう clone を優先する。 */
function singleOf(item) {
  const one = typeof item.clone === "function" ? item.clone() : new ItemStack(item.typeId, 1);
  one.amount = 1;
  return one;
}

/**
 * 隣のコンテナから 1 個取り出して、正面のマスへ落とす（ベルトの上に置く想定）。
 * 信号が来ているあいだ 4 tick ごとに 1 個。
 */
export function loadOnce(block) {
  const loc = targetOf(block);
  const target = blockAt(block.dimension, loc);
  if (!target || !isPassable(target)) return "blocked";

  const container = findContainer(block);
  if (!container) return "no_container";

  const size = typeof container.size === "number" ? container.size : 27;
  for (let slot = 0; slot < size; slot += 1) {
    let item;
    try {
      item = container.getItem(slot);
    } catch {
      continue;
    }
    if (!item) continue;

    try {
      block.dimension.spawnItem(singleOf(item), center(loc, loc.y + 0.5));
    } catch (e) {
      console.warn(`[driveworks] 投入に失敗: ${e}`);
      return "blocked";
    }
    // 落とせたぶんだけ在庫を減らす（順番を逆にすると消失しうる）
    if (item.amount > 1) {
      item.amount -= 1;
      container.setItem(slot, item);
    } else {
      container.setItem(slot, undefined);
    }
    return "loaded";
  }
  return "empty";
}

/**
 * 正面のマスに落ちているアイテムを隣のコンテナにしまう。
 * バニラのホッパーと同じで、**レッドストーン信号が来ているあいだは止まる**。
 */
export function unloadOnce(block) {
  const loc = targetOf(block);

  // 拾うものが無いときがほとんどなので、いちばん安い判定を先に置く
  // （redstonePowerAt は 6 面ぶんのブロック参照を伴う）。
  const items = entitiesAt(block.dimension, loc).filter((e) => e.typeId === "minecraft:item");
  if (items.length === 0) return "empty";
  if (redstonePowerAt(block) > 0) return "disabled";

  const container = findContainer(block);
  if (!container) return "no_container";

  for (const entity of items) {
    let stack;
    try {
      stack = entity.getComponent("minecraft:item")?.itemStack;
    } catch {
      continue;
    }
    if (!stack) continue;

    let leftover;
    try {
      leftover = container.addItem(stack);
    } catch {
      continue;
    }
    // addItem は入るぶんだけ入れて余りを返す。1 個も入らなければ床のまま。
    // 半端に入ったら床の 1 山を拾って余りを同じ場所に落とし直す（v2.7.1 までは床に元の数のまま残り、入ったぶん増えていた）
    if (leftover && leftover.amount >= stack.amount) continue;
    let at;
    try {
      at = entity.location;
      entity.remove();
    } catch {
      continue; // 直後に消えていた
    }
    if (leftover) block.dimension.spawnItem(leftover, at);
    return "stored";
  }
  return "full";
}

export const loaderComponent = {
  onTick(e) {
    if (redstonePowerAt(e.block) <= 0) return;
    loadOnce(e.block);
  },
};

export const unloaderComponent = {
  onTick(e) {
    unloadOnce(e.block);
  },
};

export function forgetMachine(dimensionId, location) {
  lastPowered.delete(blockKey(dimensionId, location));
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetMachines() {
  lastPowered.clear();
}
