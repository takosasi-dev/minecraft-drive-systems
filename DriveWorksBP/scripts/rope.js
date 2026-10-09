/**
 * ロープ＆フック（driveworks:rope_reel / rope / hook）
 *
 * 巻き上げ機から真下へ鎖を垂らし、先端のフックに乗ったものを一緒に上げ下げする。
 * アームが「硬い腕を伸ばす」のに対して、こちらは「吊るして運ぶ」担当。
 *
 * 鎖（rope）は当たり判定を持たないので通り抜けられる。
 * 荷重を受けるのは先端のフックだけで、フックのマスとその 1 つ上にいる
 * プレイヤー・Mob・アイテムを一緒に運ぶ。
 *
 * 伸ばした長さは設定に保存する（ワールドを読み込み直しても続きから畳める）。
 */

import { ModalFormData } from "@minecraft/server-ui";
import { actionBar, blockAt, canOverwrite, entitiesAt, redstonePowerAt } from "./util.js";
import { getBlockSettings, patchSettings, patchProgress, clearSettings } from "./store.js";
import { showForm } from "./forms.js";

export const REEL_ID = "driveworks:rope_reel";
export const ROPE_ID = "driveworks:rope";
export const HOOK_ID = "driveworks:hook";

export const MIN_LENGTH = 1;
export const MAX_LENGTH = 32;
export const DEFAULT_LENGTH = 8;

function clampLength(value) {
  const n = typeof value === "number" ? Math.round(value) : DEFAULT_LENGTH;
  return Math.max(MIN_LENGTH, Math.min(MAX_LENGTH, n));
}

export function reelSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  return {
    length: clampLength(saved.length),
    len: typeof saved.len === "number" ? Math.max(0, Math.round(saved.len)) : 0,
  };
}

function below(block, n) {
  return { x: block.location.x, y: block.location.y - n, z: block.location.z };
}

function saveLen(block, len) {
  patchProgress(block.dimension.id, block.location, { len });
}

/** フックのマスとその上にいるものを運ぶ。 */
function carry(dimension, hookLoc, dy) {
  const riders = [];
  for (const loc of [hookLoc, { x: hookLoc.x, y: hookLoc.y + 1, z: hookLoc.z }]) {
    for (const entity of entitiesAt(dimension, loc)) {
      if (entity.typeId.startsWith("driveworks:")) continue;
      riders.push(entity);
    }
  }
  for (const entity of riders) {
    try {
      const at = entity.location;
      entity.teleport({ x: at.x, y: at.y + dy, z: at.z });
    } catch {
      /* 直後に消えたエンティティは無視 */
    }
  }
  return riders.length;
}

/** 1 マス伸ばす。 */
export function extendRope(block) {
  const cfg = reelSettings(block);
  if (cfg.len >= cfg.length) return "done";

  const dimension = block.dimension;
  const nextLoc = below(block, cfg.len + 1);
  const target = blockAt(dimension, nextLoc);
  if (!target) return "blocked";
  if (!canOverwrite(target) && target.typeId !== HOOK_ID) return "blocked"; // 松明・レールなどは壊さない

  // いまのフックを鎖に替えてから、1 つ下へフックを出す
  if (cfg.len > 0) {
    const tip = blockAt(dimension, below(block, cfg.len));
    if (tip && tip.typeId === HOOK_ID) {
      try {
        tip.setType(ROPE_ID);
      } catch {
        return "blocked";
      }
    }
  }
  try {
    target.setType(HOOK_ID);
  } catch {
    return "blocked";
  }

  carry(dimension, below(block, cfg.len), -1);
  saveLen(block, cfg.len + 1);
  return "lowering";
}

/** 1 マス巻き上げる。 */
export function retractRope(block) {
  const cfg = reelSettings(block);
  if (cfg.len <= 0) return "done";

  const dimension = block.dimension;
  const hookLoc = below(block, cfg.len);
  const hook = blockAt(dimension, hookLoc);

  carry(dimension, hookLoc, 1);

  if (hook && (hook.typeId === HOOK_ID || hook.typeId === ROPE_ID)) {
    try {
      hook.setType("minecraft:air");
    } catch {
      return "blocked";
    }
  }
  const next = cfg.len - 1;
  if (next > 0) {
    const tip = blockAt(dimension, below(block, next));
    if (tip && tip.typeId === ROPE_ID) {
      try {
        tip.setType(HOOK_ID);
      } catch {
        /* 見た目だけの問題なので続行 */
      }
    }
  }
  saveLen(block, next);
  return next === 0 ? "done" : "raising";
}

/** 4 tick ごとの本体。 */
export function runReel(block) {
  return redstonePowerAt(block) > 0 ? extendRope(block) : retractRope(block);
}

function openConfig(player, block) {
  const cfg = reelSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.rope.title" })
        .slider({ translate: "driveworks.ui.rope.length" }, MIN_LENGTH, MAX_LENGTH, {
          defaultValue: cfg.length,
          valueStep: 1,
        }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（キーだけ残る）
      if (blockAt(dimension, location)?.typeId !== REEL_ID) return;
      const length = clampLength(Number(response.formValues?.[0]));
      patchSettings(dimension.id, location, { length });
      actionBar(player, "driveworks.msg.rope.configured", length);
    }
  );
}

export const ropeReelComponent = {
  onTick(e) {
    runReel(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    openConfig(e.player, e.block);
  },
};

/** リールが壊されたとき、垂れている鎖とフックを片付ける。 */
export function removeRopeFor(dimension, location) {
  const cfg = getBlockSettings({ dimension, location }) ?? {};
  const len = typeof cfg.len === "number" ? cfg.len : MAX_LENGTH;
  for (let i = 1; i <= Math.min(len, MAX_LENGTH); i += 1) {
    const target = blockAt(dimension, { x: location.x, y: location.y - i, z: location.z });
    if (!target || (target.typeId !== ROPE_ID && target.typeId !== HOOK_ID)) break;
    try {
      target.setType("minecraft:air");
    } catch {
      break;
    }
  }
  clearSettings(dimension.id, location);
}
