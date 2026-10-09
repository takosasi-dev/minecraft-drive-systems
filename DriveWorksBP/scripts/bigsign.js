/**
 * 大判標識（big2_sign_* / big3_sign_* / big{w}x{h}_sign_*）。w×h ブロックで 1 枚の絵になる。
 * big3_sign_* は 3x3 の略記。
 *
 * 各ブロックは driveworks:part（0..w*h-1）で自分の切れ端を出す。
 * part = 行 * w + 列。行は下から、列は正面から見て左から数える（0 が左下）。
 *
 * 置いた 1 個はステートの初期値（part n = 手に持った絵専用、gen_signs.cjs の bigBlock）で置かれるので、
 * 次 tick に左下（part 0）へ直し、残りを「正面から見て右」と上へ並べる。
 * 前提: cardinal_direction はプレイヤーが置いたときに向いていた方角
 * （'north' では板がブロックの北端＝目の前の壁側に付き、絵は南を向く）。
 * 向いている方角の右手側がそのまま「正面から見て右」なので RIGHT_OF を使う。
 *
 * 1 枚でも壊すと同じ標識の残りも消える（アイテムは壊した 1 個ぶんだけ落ちる）。
 * プレイヤーが壊したときはコンポーネント、爆発は main.js の blockExplode から removeBigSign。
 * ピストンでは動かない（gen_signs.cjs の bigBlock が immovable）。
 *
 * 大判標識を手に持っていると、見ているところに置いたら並ぶ範囲をパーティクルで出す（ふさがったマスは赤）。
 */

import { BlockPermutation, ItemStack, system, world } from "@minecraft/server";
import { OFFSET, PLANTS, RIGHT_OF, actionBar, add, center, facingFromYaw } from "./util.js";
import { spawnFx } from "./sfx.js";

const DIR = "minecraft:cardinal_direction";
const PART = "driveworks:part";
/** 16 部品以上の看板（9x9 など）だけが持つ上位。part の値は手持ち用を含めて 16 個までなので k = part + 16 * part_hi。 */
const PART_HI = "driveworks:part_hi";
const AIR = "minecraft:air";

/** 並べる先にあっても上書きしてよい草花と薄い雪（アイテムは落とさない。util.js の PLANTS）。 */
const CLEARABLE = PLANTS;
/**
 * 見ているブロックがこれなら、置いた看板はそのマスに入る（Bedrock の置き換えられるブロック）。
 * 花・苗木・キノコは置き換えられず、見ている面の隣に置かれる。
 */
const REPLACED_ON_PLACE = new Set([
  "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:large_fern",
  "minecraft:deadbush", "minecraft:short_dry_grass", "minecraft:tall_dry_grass", "minecraft:seagrass",
  "minecraft:snow_layer", "minecraft:vine", "minecraft:crimson_roots", "minecraft:warped_roots",
  "minecraft:nether_sprouts",
]);

/** 何 tick おきに、手に持った大判標識の並ぶ範囲を描くか。 */
const PREVIEW_INTERVAL = 10;
/** 視線の届く距離（手が届く距離より少し先まで）。 */
const PREVIEW_REACH = 7;

/** typeId から [横, 縦] のブロック数。大判でなければ null。 */
export function bigDims(typeId) {
  const m = /^driveworks:big(\d)(?:x(\d))?_sign_/.exec(typeId ?? "");
  return m ? [Number(m[1]), Number(m[2] ?? m[1])] : null;
}

/** 横のブロック数。大判でなければ 0。 */
export function bigSize(typeId) {
  return bigDims(typeId)?.[0] ?? 0;
}

/** permutation の部品番号。 */
function partOf(perm) {
  return (perm.getState(PART) ?? 0) + 16 * (perm.getState(PART_HI) ?? 0);
}

/** 部品番号 k のステート（n = 部品の数）。 */
function partStates(k, n) {
  return n > 15 ? { [PART]: k % 16, [PART_HI]: Math.floor(k / 16) } : { [PART]: k };
}

/** part 0 の位置から、part k の位置。 */
function cellOf(origin, dir, w, k) {
  const right = OFFSET[RIGHT_OF[dir] ?? "east"];
  return add(add(origin, right, k % w), OFFSET.up, Math.floor(k / w));
}

/** part k の位置から part 0 の位置。 */
function originOf(loc, dir, w, k) {
  const right = OFFSET[RIGHT_OF[dir] ?? "east"];
  return add(add(loc, right, -(k % w)), OFFSET.up, -Math.floor(k / w));
}

function getBlock(dimension, loc) {
  try {
    return dimension.getBlock(loc);
  } catch {
    return undefined;
  }
}

/** 部品を置いてよいマスか（空気か、上書きしてよい草花）。 */
function isFree(block) {
  return !!block && (block.isAir || CLEARABLE.has(block.typeId));
}

/** part 0 を loc に置くとき、ふさがっている最初のマス。すべて空いていれば undefined。 */
function firstBlocked(dimension, loc, typeId, dir) {
  const [w, h] = bigDims(typeId) ?? [0, 0];
  for (let k = 1; k < w * h; k += 1) {
    const cell = cellOf(loc, dir, w, k);
    if (!isFree(getBlock(dimension, cell))) return cell;
  }
  return undefined;
}

/** part 0 を loc に置くとき、残りのマスがすべて空気か。 */
export function canSpread(dimension, loc, typeId, dir) {
  return !firstBlocked(dimension, loc, typeId, dir);
}

/**
 * プレイヤーが置いた 1 個（手持ち用の値）を part 0 にして残りを並べる。1 マスでも空いていなければ何も置かず、
 * 置いた 1 個を消してアイテムを足元に返す。
 */
export function spreadBigSign(dimension, loc) {
  const block = getBlock(dimension, loc);
  const typeId = block?.typeId;
  const dims = bigDims(typeId);
  if (!dims || partOf(block.permutation) < dims[0] * dims[1]) return false;
  const [w, h] = dims;
  const dir = block.permutation.getState(DIR) ?? "north";
  if (!canSpread(dimension, loc, typeId, dir)) {
    block.setType(AIR);
    dimension.spawnItem(new ItemStack(typeId, 1), { x: loc.x + 0.5, y: loc.y + 0.5, z: loc.z + 0.5 });
    return false;
  }
  for (let k = 0; k < w * h; k += 1) {
    getBlock(dimension, cellOf(loc, dir, w, k))?.setPermutation(
      BlockPermutation.resolve(typeId, { [DIR]: dir, ...partStates(k, w * h) })
    );
  }
  return true;
}

/** loc にあった大判標識（壊された permutation）の残りの部品を消す。 */
export function removeBigSign(dimension, loc, permutation) {
  // BlockPermutation に typeId は無い（type.id だけ。v2.6.11 まではここで止まっていた）
  const typeId = permutation?.type?.id;
  const dims = bigDims(typeId);
  if (!dims) return;
  const [w, h] = dims;
  const dir = permutation.getState(DIR) ?? "north";
  const broken = partOf(permutation);
  if (broken >= w * h) return; // 並べる前に壊された
  const origin = originOf(loc, dir, w, broken);
  for (let k = 0; k < w * h; k += 1) {
    if (k === broken) continue;
    const b = getBlock(dimension, cellOf(origin, dir, w, k));
    if (b?.typeId !== typeId) continue;
    if (b.permutation.getState(DIR) !== dir || partOf(b.permutation) !== k) continue;
    b.setType(AIR);
  }
}

/**
 * 手に持った大判標識を、いま見ているところに置いたら並ぶマス。外周と、ふさがっているマス（blocked）だけ返す。
 * 大判標識を持っていない・何も見ていなければ undefined。
 */
export function heldPreview(player) {
  const item = player.getComponent("minecraft:inventory")?.container?.getItem(player.selectedSlotIndex);
  const dims = bigDims(item?.typeId);
  if (!dims) return undefined;
  const hit = player.getBlockFromViewDirection({ maxDistance: PREVIEW_REACH });
  if (!hit?.block) return undefined;
  // 草や薄い雪を見ているときはそのマスに置かれる
  const loc = REPLACED_ON_PLACE.has(hit.block.typeId)
    ? hit.block.location
    : add(hit.block.location, OFFSET[String(hit.face).toLowerCase()] ?? OFFSET.up);
  const dir = facingFromYaw(player.getRotation().y);
  const [w, h] = dims;
  const cells = [];
  for (let k = 0; k < w * h; k += 1) {
    const cell = cellOf(loc, dir, w, k);
    const blocked = k > 0 && !isFree(getBlock(player.dimension, cell));
    const col = k % w;
    const row = Math.floor(k / w);
    if (blocked || col === 0 || col === w - 1 || row === 0 || row === h - 1) cells.push({ ...cell, blocked });
  }
  return cells;
}

function drawHeldPreviews() {
  for (const player of world.getAllPlayers()) {
    let cells;
    try {
      cells = heldPreview(player);
    } catch {
      continue;
    }
    for (const c of cells ?? []) spawnFx(player.dimension, center(c, c.y + 0.5), c.blocked ? "blocked" : "marker");
  }
}

export function registerBigSignPreview() {
  system.runInterval(drawHeldPreviews, PREVIEW_INTERVAL);
}

export const bigSignComponent = {
  /** 置く前に場所が足りるか見て、足りなければ置かせず、ふさいでいるマスを伝える。 */
  beforeOnPlayerPlace(e) {
    const perm = e.permutationToPlace;
    const typeId = perm.type.id;
    const cell = firstBlocked(e.block.dimension, e.block.location, typeId, perm.getState(DIR) ?? "north");
    if (!cell) return;
    e.cancel = true;
    const [w, h] = bigDims(typeId);
    const player = e.player;
    // before イベントの中は読み取り専用なので、表示は次 tick に
    if (player) system.run(() => actionBar(player, "driveworks.msg.bigsign.blocked", w, h, cell.x, cell.y, cell.z));
  },
  /** 並べるのは次 tick（スクリプトで置いた part 0..n-1 では何もしない）。 */
  onPlace(e) {
    const dimension = e.block.dimension;
    const loc = { ...e.block.location };
    system.run(() => spreadBigSign(dimension, loc));
  },
  // 2.0.0 のフック名は onPlayerBreak（onPlayerDestroy は呼ばれない。v2.7.1 まで壊しても残りが消えなかった）
  onPlayerBreak(e) {
    const dimension = e.block.dimension;
    const loc = { ...e.block.location };
    const perm = e.brokenBlockPermutation;
    system.run(() => removeBigSign(dimension, loc, perm));
  },
};
