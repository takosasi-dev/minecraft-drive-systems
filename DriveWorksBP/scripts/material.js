/**
 * 門・アームを「好きなブロック」で作るための材質選択。
 *
 * 設定は `mat`（ブロックの識別子）1 つだけ。未設定なら既定の専用ブロック
 * （門なら `driveworks:gate_panel`、アームなら `driveworks:crane_segment`）を使う。
 * つまり**何も触らなければ今までどおり**。
 *
 * 選び方は 3 つ。フォームのドロップダウンで切り替える。
 *   0 既定          … 専用ブロックに戻す
 *   1 手に持っているブロック … いちいち ID を打たなくていい
 *   2 ID を直接指定  … 下のテキスト欄に `minecraft:stone` などを書く
 *
 * 材料は消費しない（見た目を変えるための機能なので、在庫管理はしない）。
 */

import { BlockPermutation } from "@minecraft/server";

export const MODE_DEFAULT = 0;
export const MODE_HAND = 1;
export const MODE_ID = 2;

/**
 * 指定させないブロック。
 * 動かせない前提のもの・置いても意味が無いものを弾いておく。
 */
const FORBIDDEN = new Set([
  "minecraft:air",
  "minecraft:bedrock",
  "minecraft:barrier",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:structure_block",
  "minecraft:structure_void",
  "minecraft:jigsaw",
  "minecraft:moving_block",
  "minecraft:end_portal",
  "minecraft:end_gateway",
  "minecraft:water",
  "minecraft:flowing_water",
  "minecraft:lava",
  "minecraft:flowing_lava",
]);

/** いま手に持っているアイテムの識別子。 */
export function heldItemId(player) {
  try {
    const inventory = player.getComponent("minecraft:inventory");
    const container = inventory?.container;
    if (!container) return undefined;
    const slot = typeof player.selectedSlotIndex === "number" ? player.selectedSlotIndex : 0;
    return container.getItem(slot)?.typeId;
  } catch {
    return undefined;
  }
}

/**
 * ブロックとして実在するか確かめる。
 * @returns { id } または { error: "empty" | "forbidden" | "unknown" }
 */
export function validateMaterial(rawId) {
  if (typeof rawId !== "string") return { error: "empty" };
  const trimmed = rawId.trim();
  if (trimmed.length === 0) return { error: "empty" };

  const id = trimmed.includes(":") ? trimmed : `minecraft:${trimmed}`;
  if (FORBIDDEN.has(id)) return { error: "forbidden" };

  try {
    BlockPermutation.resolve(id);
  } catch {
    return { error: "unknown" };
  }
  return { id };
}

/**
 * フォームの入力から材質を決める。
 * @returns { id }        … 採用する識別子（undefined なら既定に戻す）
 *          { error, ... } … 入力が不正。呼び出し側が案内を出して設定は変えない
 */
export function pickMaterial(player, mode, rawId) {
  if (mode === MODE_HAND) {
    const held = heldItemId(player);
    if (!held) return { error: "none_held" };
    return validateMaterial(held);
  }
  if (mode === MODE_ID) return validateMaterial(rawId);
  return { id: undefined }; // 既定に戻す
}

/** 表示用の短い名前（`minecraft:stone` → `stone`）。 */
export function shortName(id) {
  if (typeof id !== "string") return "";
  const at = id.indexOf(":");
  return at >= 0 ? id.slice(at + 1) : id;
}
