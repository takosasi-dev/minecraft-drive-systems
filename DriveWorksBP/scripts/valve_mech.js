/**
 * バルブ（driveworks:gate_valve）で扉・アーム・メガピストンの液体モードを切り替える。
 *
 * 門は gate.js の toggleLiquidMode が受け持つ。main.js はそちらが false を返したときだけ
 * ここを呼ぶ。ヒンジ・ベース本体だけでなく、扉のパネル・アームのセグメント／先端に向けても
 * 切り替えられる（本体が水に沈んでいても、水面から出ている部分で操作できるように）。
 */

import { actionBar } from "./util.js";
import { HINGE_ID, hingeOwning, toggleDoorLiquid } from "./swing.js";
import { BASE_ID, baseOwning, toggleCraneLiquid } from "./crane.js";
import { MEGA_ID, toggleMegaLiquid } from "./mega_piston.js";

/** block が属する機構の「切り替え関数」を探す。見つからなければ undefined。 */
function togglerFor(block) {
  if (block.typeId === MEGA_ID) return () => toggleMegaLiquid(block);
  if (block.typeId === HINGE_ID) return () => toggleDoorLiquid(block);
  if (block.typeId === BASE_ID) return () => toggleCraneLiquid(block);

  // アームを先に見る（6 方向 × 64 マスで済む）。扉は 64×4×64 マスをなめるので後回し。
  const base = baseOwning(block.dimension, block.location);
  if (base) return () => toggleCraneLiquid(base);
  const hinge = hingeOwning(block.dimension, block.location);
  if (hinge) return () => toggleDoorLiquid(hinge);
  return undefined;
}

/**
 * 液体モードを切り替える。
 * @returns 扉・アーム・メガピストンのどれかだったら true
 */
export function toggleMechanismLiquid(player, block) {
  const toggle = togglerFor(block);
  if (!toggle) return false;
  // メガピストンは押し込むだけで液体を戻さないので、オンの案内を分ける
  const on = block.typeId === MEGA_ID ? "driveworks.msg.mega.liquid_on" : "driveworks.msg.liquid_on";
  actionBar(player, toggle() ? on : "driveworks.msg.liquid_off");
  return true;
}
