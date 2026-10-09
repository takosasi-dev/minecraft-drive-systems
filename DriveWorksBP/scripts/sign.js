/**
 * 標識・看板（壁に張り付く薄板）。スニーク + 右クリックで右回りに 90 度ずつ回す。
 * 文字ブロック（driveworks:color を持つもの）は、ただの右クリックで色が 5 色を巡る。
 * 見た目と当たり判定は minecraft:transformation が回すので、ここはステートを書き換えるだけ。
 */

import { system } from "@minecraft/server";
import { RIGHT_OF } from "./util.js";

const STATE = "minecraft:cardinal_direction";

/** 次の向きに回す。右クリックの中は書き込めないので次 tick に回す。 */
export function rotateSign(block) {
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
    const next = RIGHT_OF[fresh.permutation.getState(STATE)] ?? "north";
    try {
      fresh.setPermutation(fresh.permutation.withState(STATE, next));
    } catch {
      /* 回せなければそのまま */
    }
  });
}

/** 文字ブロックの色（0〜4）。危険標識などこのステートが無いものは色替えしない。 */
const COLOR = "driveworks:color";
const COLOR_COUNT = 5;

/** 色を 1 つ進める（4 の次は 0）。回すときと同じく次 tick に書く。 */
export function cycleColor(block) {
  if (typeof block.permutation.getState(COLOR) !== "number") return;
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
    const now = fresh.permutation.getState(COLOR);
    if (typeof now !== "number") return;
    try {
      fresh.setPermutation(fresh.permutation.withState(COLOR, (now + 1) % COLOR_COUNT));
    } catch {
      /* 変えられなければそのまま */
    }
  });
}

export const signComponent = {
  onPlayerInteract(e) {
    if (e.player?.isSneaking) rotateSign(e.block);
    else cycleColor(e.block);
  },
};
