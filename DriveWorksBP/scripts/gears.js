/**
 * 6.3 回転歯車・回転軸（gear_small / gear_large / gear_waterwheel / gear_windmill）
 *
 * 歯車はエンティティ、動力の判定はブロック（driveworks:gear_controller）。
 * コントローラーは 4 tick ごとに自分のレッドストーン強度を読み、
 * 隣接する歯車エンティティの動的プロパティ `driveworks:speed_tier` を書き換える（FR-G3）。
 *
 * 見た目の回転は「角度をスクリプトが持ち、エンティティプロパティ
 * `driveworks:angle` に毎 tick 書き込む」方式。
 * アニメーションを差し替える方式だと切り替えた瞬間に角度が 0 に戻ってしまい、
 * FR-G4 の「tier 変更時に角度が飛ばない」を満たせないため。
 */

import { GameMode, ItemStack, system, world } from "@minecraft/server";
import { center, entityById, redstonePowerAt, tierFromPower, wrap360 } from "./util.js";
import { bindGearSink, driveNetwork } from "./shaft.js";

export const GEAR_FAMILY = "driveworks_gear";
export const GEAR_IDS = [
  "driveworks:gear_small",
  "driveworks:gear_large",
  "driveworks:gear_waterwheel",
  "driveworks:gear_windmill",
];

const TIER_PROPERTY = "driveworks:speed_tier";
const ANGLE_PROPERTY = "driveworks:angle";

/** tier ごとの 1 周にかかる tick 数（FR-G4）。 */
export const TICKS_PER_TURN = [0, 80, 40];

/** 回転中の歯車。entityId → { angle } */
const spinning = new Map();

/** tier を読む（未設定は 0）。 */
export function gearTier(entity) {
  const value = entity.getDynamicProperty(TIER_PROPERTY);
  return typeof value === "number" ? Math.max(0, Math.min(2, value)) : 0;
}

/** tier を書く。値が変わっても角度はそのまま（FR-G4）。 */
export function setGearTier(entity, tier) {
  if (gearTier(entity) === tier) return false;
  entity.setDynamicProperty(TIER_PROPERTY, tier);
  return true;
}

/** 回転ループの管理対象に入れる。 */
function track(entity) {
  if (spinning.has(entity.id)) return;
  let current;
  try {
    current = entity.getProperty(ANGLE_PROPERTY);
  } catch {
    current = 0;
  }
  spinning.set(entity.id, {
    angle: typeof current === "number" ? current : 0,
    dimension: entity.dimension,
    typeId: entity.typeId,
  });
}

/**
 * コントローラーの周囲 1 ブロック以内（上下左右前後）の歯車に tier を配る（FR-G3）。
 * 大型歯車は 2 ブロックぶんの見た目なので、少し広めに拾ってから軸ごとに絞る。
 */
export function applyTierToNearbyGears(block) {
  const tier = tierFromPower(redstonePowerAt(block));
  // 隣接 1 マス（FR-G3 のとおり）＋ 軸を辿った先のネットワーク
  const near = setTierNear(block.dimension, block.location, tier);
  const net = driveNetwork(block, tier);
  return near + net.gears;
}

// 軸ネットワークから歯車へ tier を配るための橋渡し。
// shaft.js が gears.js を import すると循環するので、こちら側から差し込む。
bindGearSink((gear, tier) => {
  try {
    setGearTier(gear, tier);
    track(gear);
    return true;
  } catch {
    return false;
  }
});

/**
 * 座標のまわりの歯車に tier を書く。
 * コントローラーが壊されたときに 0 を配るためにも使う
 * （これが無いと、壊したあとも歯車が最後の速度で回り続ける）。
 */
export function setTierNear(dimension, location, tier) {
  const origin = center(location, location.y + 0.5);

  let gears;
  try {
    gears = dimension.getEntities({
      location: origin,
      maxDistance: 3,
      families: [GEAR_FAMILY],
    });
  } catch {
    return 0;
  }

  let count = 0;
  for (const gear of gears) {
    const d = gear.location;
    if (Math.abs(d.x - origin.x) > 1.5) continue;
    if (Math.abs(d.y - origin.y) > 1.5) continue;
    if (Math.abs(d.z - origin.z) > 1.5) continue;
    try {
      setGearTier(gear, tier);
      track(gear);
      count += 1;
    } catch {
      /* 直後に消えた歯車は無視する */
    }
  }
  return count;
}

/** 回転を 1 tick ぶん進める。 */
export function stepGears() {
  if (spinning.size === 0) return;
  for (const [id, entry] of [...spinning]) {
    const entity = entityById(world, id, entry.dimension, entry.typeId);
    if (!entity) {
      // アンロード or 撤去。コントローラーが次に動くとき登録し直される。
      spinning.delete(id);
      continue;
    }
    let tier;
    try {
      tier = gearTier(entity);
    } catch {
      spinning.delete(id);
      continue;
    }
    if (tier === 0) continue; // 停止中は角度をそのまま保つ
    entry.angle = wrap360(entry.angle + 360 / TICKS_PER_TURN[tier]);
    try {
      entity.setProperty(ANGLE_PROPERTY, entry.angle);
    } catch {
      spinning.delete(id);
    }
  }
}

export const gearControllerComponent = {
  onTick(e) {
    applyTierToNearbyGears(e.block);
  },
};

/** コントローラーが壊されたとき、隣の歯車を止める。 */
export function stopGearsFor(dimension, location) {
  return setTierNear(dimension, location, 0);
}

/**
 * 歯車の回収（FR-G5）。
 * `driveworks:gear_wrench` を持って右クリックしたときだけ撤去し、
 * それ以外の攻撃・爆発ではダメージを受けない（entity JSON の damage_sensor 側）。
 */
export function handleWrenchInteract(event) {
  const { player, target, itemStack } = event;
  if (!player || !target) return false;
  if (itemStack?.typeId !== "driveworks:gear_wrench") return false;
  if (!GEAR_IDS.includes(target.typeId)) return false;

  const dimension = target.dimension;
  const location = { ...target.location };
  const typeId = target.typeId;

  try {
    target.remove();
  } catch {
    return false;
  }
  spinning.delete(target.id);

  // クリエイティブでは無限に増えないよう返さない。
  if (player.getGameMode?.() !== GameMode.Creative) {
    try {
      dimension.spawnItem(new ItemStack(`${typeId}_spawn_egg`, 1), location);
    } catch {
      /* 返せなくても撤去自体は成立させる */
    }
  }
  return true;
}

/**
 * 歯車が倒された（/kill・クリエイティブでの殴打など）ときは、
 * 対応するスポーンエッグを落とす。
 * 歯車はブロックに紐づかない独立したエンティティなので自動では戻せないが、
 * 拾って置き直すだけで済むようにしておく。
 */
export function handleGearDeath(event) {
  const entity = event?.deadEntity;
  if (!entity || !GEAR_IDS.includes(entity.typeId)) return false;

  spinning.delete(entity.id);
  try {
    entity.dimension.spawnItem(new ItemStack(`${entity.typeId}_spawn_egg`, 1), entity.location);
  } catch {
    /* 落とせなくても処理は続ける */
  }
  return true;
}

/**
 * 歯車を置いたときの位置合わせ。
 * スポーンエッグは狙った面のどこにでも湧くので、ブロックの中心へ寄せて
 * 近くのプレイヤーの向きに合わせて 90 度単位で回す（FR-G1 の見た目の隙間対策）。
 */
export function alignSpawnedGear(entity) {
  if (!GEAR_IDS.includes(entity.typeId)) return;
  const loc = entity.location;
  const snapped = {
    x: Math.floor(loc.x) + 0.5,
    y: Math.floor(loc.y),
    z: Math.floor(loc.z) + 0.5,
  };

  let yaw = 0;
  try {
    const near = entity.dimension.getPlayers({ location: loc, maxDistance: 8 })[0];
    if (near) yaw = Math.round(near.getRotation().y / 90) * 90;
  } catch {
    /* プレイヤーが取れなければ既定の向きのまま */
  }

  try {
    entity.teleport(snapped, { rotation: { x: 0, y: yaw } });
  } catch {
    /* 位置合わせに失敗しても動作自体には影響しない */
  }
  track(entity);
}

export function registerGearLoop() {
  system.runInterval(stepGears, 1);
}

/** テスト用。 */
export function resetGears() {
  spinning.clear();
}

export function trackedGearCount() {
  return spinning.size;
}
