/**
 * 液体モードの共通部品（門・扉・アーム・メガピストン）。
 *
 * 液体モードの機構は、水・溶岩のマスにもブロックを置き、どいたら元の液体に戻す。
 * マスごとの元の液体は 1 文字で覚える: "w"=水源 / "l"=溶岩源 / "0"=戻さない。
 */

import { isAir } from "./util.js";

/** 液体モードを切り替える専用アイテム。 */
export const VALVE_ID = "driveworks:gate_valve";

/** 覚えた 1 文字 → 戻すブロック。 */
export const LIQUID_OF = { w: "minecraft:water", l: "minecraft:lava" };

/**
 * そのマスの液体。水源なら "w"/"l"、流れているだけなら "-"（戻さない。水源から勝手に流れてくる）。
 * 液体でなければ undefined。
 */
export function liquidCode(b) {
  const id = b?.typeId;
  if (id === "minecraft:flowing_water" || id === "minecraft:flowing_lava") return "-";
  if (id !== "minecraft:water" && id !== "minecraft:lava") return undefined;
  let depth = 0;
  try {
    depth = b.permutation.getState("liquid_depth") ?? 0;
  } catch {
    /* 読めなければ水源として扱う */
  }
  if (depth !== 0) return "-";
  return id === "minecraft:water" ? "w" : "l";
}

/** 覚えておく 1 文字（水源・溶岩源だけ。それ以外は "0"）。 */
export function memoCode(b) {
  const code = liquidCode(b);
  return code === "w" || code === "l" ? code : "0";
}

/** ブロックを置いてよい（＝空いている）マスか。液体モードなら液体も押しのける。 */
export function canFill(b, liq) {
  return isAir(b) || (!!liq && liquidCode(b) !== undefined);
}

/** どいたあとに置くブロック。液体モードで覚えていれば元の液体、それ以外は空気。 */
export function vacatedType(liq, code) {
  return (liq && LIQUID_OF[code]) || "minecraft:air";
}

/** 文字列の index 番目を書き換えたもの。 */
export function withFill(fill, index, code) {
  return fill.slice(0, index) + code + fill.slice(index + 1);
}
