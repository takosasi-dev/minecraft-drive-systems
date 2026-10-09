/**
 * 効果音とパーティクルの再生。
 *
 * 識別子はどれも Mojang/bedrock-samples の resource_pack で実在を確かめたもの。
 * 実機の spawnParticle / playSound は**知らない識別子でも例外を投げず、黙って何も出さない**
 * （投げるのは未ロードのチャンクとワールドの外だけ）。v2.7.1 までは「候補を順に試して例外が出なければ採用」
 * していたので、存在しない minecraft:teleport_particle が採用されてエレベーターの演出が出ていなかった。
 *
 * ---------------------------------------------------------------------------
 * 機構の動作音は入れない（v1.1.1 で撤去）
 * ---------------------------------------------------------------------------
 * 門・扉・アーム・ウィンチ・回転台・メガピストンに割り当てていた音は、
 * 実際に遊んでみて「不要」という判断になったので全部外した。
 * 鳴らしているのはエレベーターの瞬間移動だけ（仕様書 FR-E4 で明示されている演出）。
 * また鳴らしたくなったら SOUNDS に足して各機構から playSfx() を呼ぶ。
 */

/** 用途 → 効果音の識別子（sounds/sound_definitions.json にあるもの）。 */
export const SOUNDS = {
  teleport: "mob.shulker.teleport",
};

/** 用途 → パーティクルの識別子（particles/*.json の identifier）。 */
export const PARTICLES = {
  teleport: "minecraft:villager_happy",
  marker: "minecraft:endrod",
  blocked: "minecraft:redstone_wire_dust_particle",
};

/**
 * 効果音を鳴らす。
 * @param options { volume, pitch }
 */
export function playSfx(dimension, location, name, options = {}) {
  const id = SOUNDS[name];
  if (!id) return false;
  try {
    dimension.playSound(id, location, options);
    return true;
  } catch {
    return false; // 未ロードのチャンクなど
  }
}

/** パーティクルを 1 つ出す。 */
export function spawnFx(dimension, location, name = "marker") {
  const id = PARTICLES[name];
  if (!id) return false;
  try {
    dimension.spawnParticle(id, location);
    return true;
  } catch {
    return false; // 未ロードのチャンクなど
  }
}
