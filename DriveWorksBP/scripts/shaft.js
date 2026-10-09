/**
 * 回転軸ネットワーク（driveworks:shaft）
 *
 * 歯車コントローラーの隣 1 マスしか回せなかったのを、
 * **軸を繋いだ先まで動力が届く**ようにするための仕組み。
 * Create でいう回転の伝達にあたる（仕様書 2 章では非スコープだったが、
 * 要望を受けて追加した。仕様書 14 章の「未確定事項」に対する回答でもある）。
 *
 * ---------------------------------------------------------------------------
 * 伝え方
 * ---------------------------------------------------------------------------
 * コントローラーが 4 tick ごとに、自分から繋がっている軸を幅優先で辿り
 * （最大 64 ブロック）、各軸に「今 tick に tier いくつで通電した」と刻む。
 * 軸は自分の tick で「最近刻まれたか」を見るだけ。刻まれていなければ 0 に戻る。
 *
 * この「生きている側が名乗り続ける」形にしておくと、
 * コントローラーを壊した・チャンクが離れた場合に自然に止まる。
 * 後始末の取りこぼしで回りっぱなしになる事故が起きない（pause.js と同じ考え方）。
 *
 * 歯車への配り方は、軸 1 本ごとに周囲を検索すると重いので、
 * ネットワーク全体を 1 回の検索で拾ってから、各歯車が
 * 「どれかの軸に隣接しているか」を Set 参照で判定する。
 */

import { system } from "@minecraft/server";
import { FACES, OFFSET, blockAt, blockKey } from "./util.js";

export const SHAFT_ID = "driveworks:shaft";
export const STATE_TIER = "driveworks:tier";
export const GEAR_FAMILY = "driveworks_gear";

/** 1 つのコントローラーが辿れる軸の数。 */
export const MAX_NODES = 64;
/** 刻みが切れたとみなすまでの tick 数。 */
const STALE_TICKS = 20;

/** blockKey → { tick, tier } */
const stamped = new Map();

/**
 * コントローラーごとの探索結果。
 * blockKey → { nodes, cells, origin, radius, tick, topology }
 *
 * これが無いと、コントローラー 1 台につき 4 tick ごとに
 * 「64 ノードの幅優先探索（最大 384 回のブロック参照）」が走る。
 * 軸の形は滅多に変わらないので、変わったときだけ組み直す。
 */
const networks = new Map();

/** 軸の増減で上がる版数。上がったキャッシュは次の参照で作り直される。 */
let topology = 0;

/**
 * 軸が置かれた・壊れたことを知らせる（main.js のブロックイベントから呼ぶ）。
 *
 * ponytail: 爆発やコマンドでの撤去などイベントが飛ばない壊れ方は拾えない。
 * その取りこぼしは NETWORK_TTL の作り直しが吸収する（最大 5 秒ずれる）。
 * 秒未満で追随させたいなら、軸側の onTick から自分の所属を申告させる作りに変える。
 */
export function invalidateShaftTopology() {
  topology += 1;
}

/** キャッシュを作り直すまでの上限（tick）。イベントの取りこぼし対策。 */
const NETWORK_TTL = 100;

function cellKey(loc) {
  return `${Math.floor(loc.x)},${Math.floor(loc.y)},${Math.floor(loc.z)}`;
}

/**
 * コントローラーから繋がっている軸を辿る。
 * @returns 辿った軸の座標配列（コントローラー自身は含まない）
 */
export function collectNetwork(block) {
  const dimension = block.dimension;
  const seen = new Set([cellKey(block.location)]);
  const nodes = [];
  const queue = [block.location];

  while (queue.length > 0 && nodes.length < MAX_NODES) {
    const current = queue.shift();
    for (const face of FACES) {
      const offset = OFFSET[face];
      const loc = { x: current.x + offset.x, y: current.y + offset.y, z: current.z + offset.z };
      const key = cellKey(loc);
      if (seen.has(key)) continue;
      seen.add(key);

      const next = blockAt(dimension, loc);
      if (!next || next.typeId !== SHAFT_ID) continue;

      nodes.push(loc);
      queue.push(loc);
      if (nodes.length >= MAX_NODES) break;
    }
  }
  return nodes;
}

/** 軸に「今 tick に tier いくつで通電した」と刻み、見た目も合わせる。 */
function stamp(dimension, loc, tier) {
  const key = blockKey(dimension.id, loc);
  const previous = stamped.get(key);
  stamped.set(key, { tick: system.currentTick, tier });

  // 見た目は tier が変わったときだけ触る。回りっぱなしの定常状態では
  // ブロック参照が 0 回になる（ここが 4 tick ごとに 64 回走っていた）。
  // ずれても軸自身の onTick（runShaft）が刻みを見て直す。
  if (previous && previous.tier === tier) return;

  const block = blockAt(dimension, loc);
  if (!block || block.typeId !== SHAFT_ID) return;
  if (block.permutation.getState(STATE_TIER) === tier) return;
  try {
    block.setPermutation(block.permutation.withState(STATE_TIER, tier));
  } catch {
    /* 見た目が変わらないだけなので握りつぶす */
  }
}

/**
 * コントローラーのネットワーク（軸の並びと、それを覆う球）を返す。
 * 軸の増減が無いあいだはキャッシュをそのまま使う。
 */
function networkOf(block) {
  const key = blockKey(block.dimension.id, block.location);
  const hit = networks.get(key);
  if (hit && hit.topology === topology && system.currentTick - hit.tick < NETWORK_TTL) {
    return hit;
  }

  const nodes = collectNetwork(block);
  const cells = new Set();
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (const loc of nodes) {
    cells.add(cellKey(loc));
    minX = Math.min(minX, loc.x);
    minY = Math.min(minY, loc.y);
    minZ = Math.min(minZ, loc.z);
    maxX = Math.max(maxX, loc.x);
    maxY = Math.max(maxY, loc.y);
    maxZ = Math.max(maxZ, loc.z);
  }

  const net = {
    nodes,
    cells,
    origin:
      nodes.length === 0
        ? undefined
        : {
            x: (minX + maxX) / 2 + 0.5,
            y: (minY + maxY) / 2 + 0.5,
            z: (minZ + maxZ) / 2 + 0.5,
          },
    radius:
      nodes.length === 0
        ? 0
        : Math.sqrt((maxX - minX) ** 2 + (maxY - minY) ** 2 + (maxZ - minZ) ** 2) / 2 + 3,
    tick: system.currentTick,
    topology,
  };
  networks.set(key, net);
  return net;
}

/**
 * ネットワーク全体に tier を配り、軸に隣接する歯車も回す。
 * @returns { shafts, gears }
 */
export function driveNetwork(block, tier) {
  const dimension = block.dimension;
  const { nodes, cells, origin, radius } = networkOf(block);

  for (const loc of nodes) stamp(dimension, loc, tier);
  if (nodes.length === 0) return { shafts: 0, gears: 0 };

  let gears;
  try {
    gears = dimension.getEntities({ location: origin, maxDistance: radius, families: [GEAR_FAMILY] });
  } catch {
    return { shafts: nodes.length, gears: 0 };
  }

  let count = 0;
  for (const gear of gears) {
    if (!touchesNetwork(gear.location, cells)) continue;
    if (applyToGear(gear, tier)) count += 1;
  }
  return { shafts: nodes.length, gears: count };
}

/** 歯車のマスか、その 6 面のどれかが軸なら「繋がっている」。 */
function touchesNetwork(location, cells) {
  const base = { x: Math.floor(location.x), y: Math.floor(location.y), z: Math.floor(location.z) };
  if (cells.has(cellKey(base))) return true;
  for (const face of FACES) {
    const offset = OFFSET[face];
    if (cells.has(cellKey({ x: base.x + offset.x, y: base.y + offset.y, z: base.z + offset.z }))) {
      return true;
    }
  }
  return false;
}

/** gears.js の setGearTier / track を後から差し込む（循環 import を避けるため）。 */
let applyToGear = () => false;

export function bindGearSink(fn) {
  applyToGear = fn;
}

/** 4 tick ごと。刻まれていなければ止まる。 */
export function runShaft(block) {
  const entry = stamped.get(blockKey(block.dimension.id, block.location));
  const alive = entry && system.currentTick - entry.tick <= STALE_TICKS;
  const tier = alive ? entry.tier : 0;

  if (block.permutation.getState(STATE_TIER) === tier) return tier;
  try {
    block.setPermutation(block.permutation.withState(STATE_TIER, tier));
  } catch {
    /* 見た目が変わらないだけ */
  }
  return tier;
}

export const shaftComponent = {
  onTick(e) {
    runShaft(e.block);
  },
};

export function forgetShaft(dimensionId, location) {
  invalidateShaftTopology();
  stamped.delete(blockKey(dimensionId, location));
}

/** テスト用。 */
export function resetShafts() {
  networks.clear();
  stamped.clear();
}

export function shaftTier(dimensionId, location) {
  return stamped.get(blockKey(dimensionId, location))?.tier ?? 0;
}
