/**
 * 6.11 メガピストン（driveworks:mega_piston）
 *
 * バニラのピストン機構は一切使わない独自実装。押し出し専用で、引き込みは無い（FR-M7）。
 * レッドストーン入力の立ち上がり 1 回につき、最大 200 ブロックの連なりを 1 マス押す。
 *
 * 手順は「調べてから動かす」の 2 段階。
 *   1. 押し出し方向へ非 air が続く数を数える。中身を持つブロックや bedrock 等が
 *      混ざっていたら何もしない（FR-M3）。200 マス全部が埋まっていても何もしない（FR-M4）。
 *   2. 空気に近い側から 1 マスずつコピーして、根元を air にする（FR-M5）。
 *
 * 中身を持つブロック（チェスト等）は移動対象から外すのではなく、
 * 「見つけたら押し出し自体を中止する」。中身を失わせないための仕様書 8 章の禁止事項。
 *
 * 液体モード（liq）では、水・溶岩のマスも「空いているマス」として扱い、そこへ押し込む。
 * 門・扉・アームと違って**戻すものは無い**（引き込みが無いので、押し込んだ先の液体は消えたまま）。
 * そのため fill は持たない。液体モードでないときは今までどおり、液体も押して動かす
 * 1 ブロックとして数える。
 */

import { OFFSET, blockAt, blockKey, entitiesAt, isSolidBlock, redstonePowerAt } from "./util.js";
import { getBlockSettings, patchSettings, clearSettings } from "./store.js";
import { canFill } from "./liquid.js";

export const MEGA_ID = "driveworks:mega_piston";

/** 一度に押せる上限（FR-M2）。 */
export const MAX_PUSH = 200;

/** 中身の有無に関係なく動かしてはいけないブロック（FR-M3）。 */
const IMMOVABLE_IDS = new Set([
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
  // 「ここで止まれ」の目印。押し出しの終端としても使える。
  "driveworks:end_stop",
]);

/**
 * 押し出しで一緒に動かさないエンティティ。
 * ブロックに紐づいて位置を管理しているものは、動かすと管理データとずれる。
 */
const ANCHORED_ENTITIES = new Set([
  "driveworks:cargo_platform",
  "driveworks:carousel_platform",
]);

/** blockKey → 直前の通電状態（立ち上がり検出用）。 */
const lastPowered = new Map();

/** 中身を持つブロックか（チェスト・樽・かまど・シュルカーボックスなど）。 */
export function hasInventory(block) {
  try {
    return !!block.getComponent("minecraft:inventory");
  } catch {
    return false;
  }
}

export function isImmovable(block) {
  if (!block) return true; // 未ロード・ワールド外は触らない
  if (IMMOVABLE_IDS.has(block.typeId)) return true;
  return hasInventory(block);
}

function facingOf(block) {
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

/** 設定（液体モードだけ）。 */
export function megaSettings(block) {
  return { liq: getBlockSettings(block)?.liq === true };
}

/**
 * 液体モードを切り替える（バルブ用）。
 * @returns 切り替えたあとの値
 */
export function toggleMegaLiquid(block) {
  const on = !megaSettings(block).liq;
  patchSettings(block.dimension.id, block.location, { liq: on });
  return on;
}

/**
 * 押し出せるかどうかを調べる。
 * @returns { ok: true, count } / { ok: false, reason }
 */
export function scanPush(block) {
  const dir = OFFSET[facingOf(block)] ?? OFFSET.north;
  const dimension = block.dimension;
  const base = block.location;
  const { liq } = megaSettings(block);

  for (let i = 1; i <= MAX_PUSH; i += 1) {
    const loc = { x: base.x + dir.x * i, y: base.y + dir.y * i, z: base.z + dir.z * i };
    const target = blockAt(dimension, loc);
    if (!target) return { ok: false, reason: "unloaded" };
    // 液体モードなら液体のマスも空き扱い（押し込んだ先の液体は消える）
    if (canFill(target, liq)) return { ok: true, count: i - 1, dir };
    if (isImmovable(target)) return { ok: false, reason: "immovable" };
  }
  // 200 マス全部が移動可能なブロックで埋まっていた（FR-M4）
  return { ok: false, reason: "full" };
}

/**
 * 押し出しを実行する。
 * @returns 押したブロック数。中止したときは 0。
 */
export function push(block) {
  const scan = scanPush(block);
  if (!scan.ok) return 0;
  const { count, dir } = scan;
  if (count === 0) return 0;

  const dimension = block.dimension;
  const base = block.location;
  const cellAt = (i) => ({ x: base.x + dir.x * i, y: base.y + dir.y * i, z: base.z + dir.z * i });

  // --- エンティティの検査（FR-M6）。行き先が塞がっていたら押し出し自体を中止する。
  //
  // 見る範囲は 1〜count+1。count+1 は scanPush が空気と判定したマスで、
  // ここへは count のブロックが入ってくるので、立っている者は退かす必要がある。
  // その行き先（count+2）はスキャン範囲の外だが、塞がっていたら中止する
  // ——通すとブロックの中に人を残すことになるため、仕様書 FR-M6 より
  // 少しだけ止まりやすい側に倒してある（README 3 章に記載）。
  const movers = [];
  for (let i = 1; i <= count + 1; i += 1) {
    const loc = cellAt(i);
    for (const entity of entitiesAt(dimension, loc)) {
      // 生き物・アイテムだけでなく、ボート・トロッコ・防具立て・歯車も巻き込む。
      // ブロックに紐づく扉や荷台だけは動かさない（管理データとずれるため）。
      if (ANCHORED_ENTITIES.has(entity.typeId)) continue;
      const dest = cellAt(i + 1);
      if (isSolidBlock(blockAt(dimension, dest))) return 0;
      movers.push(entity);
    }
  }

  // --- ブロックのシフト。
  // 先に 1〜count+1 のブロック参照を全部そろえてから書き込む。
  // 参照が取れない（未ロード等）ことに気づくのが書き込みの途中だと、
  // 半分だけ写った列が残ってしまうため。
  // ここまで来れば「参照は全部ある」ので、あとは setPermutation の失敗だけが
  // 途中中断の余地として残る（それは API 側の異常なので防ぎようがない）。
  const chain = [];
  for (let i = 1; i <= count + 1; i += 1) {
    const cell = blockAt(dimension, cellAt(i));
    if (!cell) return 0;
    chain.push(cell);
  }

  // 空気に近い側から 1 つずつ写す（FR-M5）。
  for (let i = count; i >= 1; i -= 1) {
    const src = chain[i - 1];
    const dst = chain[i];
    try {
      // BlockPermutation はイミュータブルなのでそのまま渡す。
      // clone() はこの環境に存在せず `TypeError: not a function` になる（実機で確認）。
      dst.setPermutation(src.permutation);
    } catch (e) {
      console.error(`[driveworks] メガピストンのコピーに失敗: ${e}`);
      return 0;
    }
  }
  const root = chain[0];
  try {
    root?.setType("minecraft:air");
  } catch (e) {
    console.error(`[driveworks] メガピストンの根元の消去に失敗: ${e}`);
  }


  // --- 巻き込んだエンティティを 1 ブロックぶん運ぶ。
  for (const entity of movers) {
    try {
      const loc = entity.location;
      entity.teleport({ x: loc.x + dir.x, y: loc.y + dir.y, z: loc.z + dir.z }, { keepVelocity: true });
    } catch {
      /* 直後に消えたエンティティは無視する */
    }
  }

  return count;
}

/** 4 tick ごとの本体。立ち上がりでだけ押す（FR-M5）。 */
export function runMegaPiston(block) {
  const key = blockKey(block.dimension.id, block.location);
  const powered = redstonePowerAt(block) > 0;
  const previous = lastPowered.get(key) === true;
  lastPowered.set(key, powered);

  if (!powered || previous) return 0;
  return push(block);
}

export const megaPistonComponent = {
  onTick(e) {
    runMegaPiston(e.block);
  },
};

export function forgetMegaPiston(dimensionId, location) {
  lastPowered.delete(blockKey(dimensionId, location));
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetMegaPistons() {
  lastPowered.clear();
}
