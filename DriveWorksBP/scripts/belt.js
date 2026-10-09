/**
 * 6.2 ベルトコンベア（driveworks:belt / driveworks:belt_incline）
 *
 * どちらも `minecraft:tick`（4 tick 周期）で自己評価する。
 * ブロックごとに system.runInterval を持たせない（仕様書 4 章の禁止事項）。
 *
 *   右クリック           … 進行方向を 90 度ずつ時計回りに変更（FR-C1）
 *   スニーク + 右クリック … 傾斜ベルトの up / down を切り替え（仕様書に無い追加分）
 */

import { system } from "@minecraft/server";
import {
  OFFSET,
  actionBar,
  blockAt,
  blockKey,
  entitiesAt,
  isPlayer,
  isSolidBlock,
  redstonePowerAt,
  tierFromPower,
} from "./util.js";

export const BELT_ID = "driveworks:belt";
export const INCLINE_ID = "driveworks:belt_incline";

/** 速度段階ごとの 1 回（4 tick）あたりの移動距離（FR-C3）。 */
export const STEP_BY_TIER = [0, 0.2, 0.4];

/** 右クリックで回る順序（時計回り）。 */
const CLOCKWISE = { north: "east", east: "south", south: "west", west: "north" };

/** 正面を向いたときの左右。分岐ベルトが振り分ける先。 */
const RIGHT_OF = { north: "east", east: "south", south: "west", west: "north" };
const LEFT_OF = { north: "west", west: "south", south: "east", east: "north" };

export const SPLITTER_ID = "driveworks:belt_splitter";

function facingOf(block) {
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

function slopeOf(block) {
  const state = block.permutation.getState("driveworks:slope");
  return state === "down" ? "down" : "up";
}

/**
 * 指定した方向へ 1 回ぶん搬送する。
 * 直進ベルト・傾斜ベルト・分岐ベルトで共通の本体。
 *
 * @param only  渡したときは、この id のエンティティだけ動かす（分岐ベルトが向きごとに分けて呼ぶ）
 * @returns 動かしたエンティティの数（テストから確認するために返している）
 */
function conveyToward(block, dirName, dy, only) {
  const base = block.location;
  const dimension = block.dimension;

  // 判定はいちばん安いものから並べる。
  // ベルトは長く敷くものなので、大半のマスには何も乗っていない。
  // redstonePowerAt() は 6 面ぶんのブロック参照を伴うので、
  // 「運ぶものが無い」と分かった時点で打ち切ると 4 tick ごとの仕事が
  // getEntitiesAtBlockLocation 1 回だけで済む。
  const riders = entitiesAt(dimension, { x: base.x, y: base.y + 1, z: base.z });
  if (riders.length === 0) return 0;

  const tier = tierFromPower(redstonePowerAt(block));
  const step = STEP_BY_TIER[tier];
  if (step === 0) return 0; // 強度 0 は完全停止（FR-C3）

  const dir = OFFSET[dirName] ?? OFFSET.north;

  // 水平の移動先（FR-C4）。傾斜なら垂直の移動先も見る（FR-C7）。
  const ahead = { x: base.x + dir.x, y: base.y + 1, z: base.z + dir.z };
  if (isSolidBlock(blockAt(dimension, ahead))) return 0;
  if (dy !== 0) {
    const aheadVertical = { x: ahead.x, y: ahead.y + dy, z: ahead.z };
    if (isSolidBlock(blockAt(dimension, aheadVertical))) return 0;
  }

  let moved = 0;
  for (const entity of riders) {
    if (only && !only.has(entity.id)) continue;
    // スニーク中のプレイヤーはベルトの上で踏ん張れる（FR-C5）
    if (isPlayer(entity) && entity.isSneaking) continue;

    const from = entity.location;
    try {
      // teleport のオプションは付けない。環境によっては未知のキーで例外になるうえ、
      // ベルトは「毎回きっちり同じ距離だけ動かす」ものなので既定の挙動で足りる。
      entity.teleport({
        x: from.x + dir.x * step,
        y: from.y + dy * step,
        z: from.z + dir.z * step,
      });
      moved += 1;
    } catch {
      /* 直後に消えたエンティティなどは無視する */
    }
  }
  return moved;
}

/**
 * ベルト 1 個ぶんの搬送。
 * @param incline  傾斜ベルトなら true
 */
export function runBelt(block, incline) {
  const dy = incline ? (slopeOf(block) === "up" ? 1 : -1) : 0;
  return conveyToward(block, facingOf(block), dy);
}

/**
 * 分岐ベルト（driveworks:belt_splitter）。
 * 正面ではなく**左右へ交互に**流す。荷物を 2 本のラインへ均等に振り分けるためのもの。
 * 向きは荷物ごとに、乗ったときに右・左・右…と決め、降りるまで変えない
 * （v2.7.1 までは 1 回ごとに左右を入れ替えていたので、1 個だけ乗った荷物は行き来して出ていかなかった）。
 * 状態はメモリ上だけで持つ（読み込み直しで左右どちらから始まるかが変わるだけ）。
 */
/** blockKey → { left: 次に乗った荷物を左へ流すか, sides: エンティティ id → 向き（いま乗っているものだけ） } */
const splitState = new Map();

export function runSplitter(block) {
  const key = blockKey(block.dimension.id, block.location);
  const facing = facingOf(block);
  let st = splitState.get(key);
  if (!st) splitState.set(key, (st = { left: false, sides: new Map() }));

  const { x, y, z } = block.location;
  const right = RIGHT_OF[facing] ?? "east";
  const left = LEFT_OF[facing] ?? "west";
  // 片側がふさがっていたら、その側に決めた荷物も空いている側へ（でないと上に溜まり続ける）
  const shut = (side) => isSolidBlock(blockAt(block.dimension, { x: x + OFFSET[side].x, y: y + 1, z: z + OFFSET[side].z }));
  const open = { [right]: !shut(right), [left]: !shut(left) };
  const sides = new Map();
  for (const entity of entitiesAt(block.dimension, { x, y: y + 1, z })) {
    let side = st.sides.get(entity.id);
    if (!side) {
      side = st.left ? left : right;
      st.left = !st.left;
    }
    const other = side === right ? left : right;
    if (!open[side] && open[other]) side = other;
    sides.set(entity.id, side);
  }
  st.sides = sides; // 降りたものは忘れる

  let moved = 0;
  for (const side of new Set(sides.values())) {
    const only = new Set([...sides].filter(([, s]) => s === side).map(([id]) => id));
    moved += conveyToward(block, side, 0, only);
  }
  return moved;
}

export function resetSplitters() {
  splitState.clear();
}

/**
 * ステートの書き換え。
 *
 * 右クリックのハンドラの中は読み取り専用コンテキストなので、
 * その場で setPermutation すると例外になる。必ず次 tick に回して、
 * そのときブロックがまだ在るかを見てから書き換える。
 */
function applyState(block, name, value) {
  const dimension = block.dimension;
  const location = { ...block.location };
  const typeId = block.typeId;

  system.run(() => {
    let fresh;
    try {
      fresh = dimension.getBlock(location);
    } catch {
      return;
    }
    if (!fresh || fresh.typeId !== typeId) return;
    try {
      fresh.setPermutation(fresh.permutation.withState(name, value));
    } catch (e) {
      console.warn(`[driveworks] ベルトのステート更新に失敗: ${e}`);
    }
  });
}

/** 右クリックで進行方向を 90 度回す（FR-C1）。 */
function rotate(block, player) {
  const next = CLOCKWISE[facingOf(block)] ?? "north";
  applyState(block, "minecraft:cardinal_direction", next);
  if (player) actionBar(player, `driveworks.msg.belt.dir_${next}`);
}

/** スニーク右クリックで傾斜の向きを反転する。 */
function flipSlope(block, player) {
  const next = slopeOf(block) === "up" ? "down" : "up";
  applyState(block, "driveworks:slope", next);
  if (player) actionBar(player, `driveworks.msg.belt.slope_${next}`);
}

export const beltComponent = {
  onTick(e) {
    runBelt(e.block, false);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    rotate(e.block, e.player);
  },
};

export const beltSplitterComponent = {
  onTick(e) {
    runSplitter(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    rotate(e.block, e.player);
  },
};

export const beltInclineComponent = {
  onTick(e) {
    runBelt(e.block, true);
  },
  onPlayerInteract(e) {
    const player = e.player;
    if (!player) return;
    if (player.isSneaking) flipSlope(e.block, player);
    else rotate(e.block, player);
  },
};
