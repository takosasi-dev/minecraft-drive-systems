/**
 * 6.1 エレベーター（driveworks:elevator_panel）
 *
 *   右クリック          … 同一シャフト（同じ X,Z）のパネル一覧を出して瞬間移動
 *   スニーク + 右クリック … このパネルの階名を編集
 *
 * シャフトの探索は Y 座標が近い順に外へ広げ、32 枚そろった時点で打ち切る（FR-E3）。
 * ±256 を総なめしないので、右クリック 1 回あたりの getBlock 回数は最悪でも 64 回程度。
 */

import { ActionFormData, ModalFormData } from "@minecraft/server-ui";
import { OFFSET, actionBar, blockAt, center, isAir, isPassable, isSolidBlock } from "./util.js";
import { getSettings, patchSettings } from "./store.js";
import { showForm } from "./forms.js";
import { playSfx, spawnFx } from "./sfx.js";

export const PANEL_ID = "driveworks:elevator_panel";

/** 一覧に出す最大枚数（FR-E3）。 */
const MAX_FLOORS = 32;
/** 探索する上下の範囲（FR-E1）。 */
const SEARCH_RANGE = 256;
/** 移動先が塞がっていたときに代替を探す半径（FR-E5）。 */
const RESCUE_RADIUS = 2;
/** 階名の最大文字数（FR-E6）。 */
export const MAX_FLOOR_NAME = 16;

/**
 * 移動元・移動先の演出（FR-E4）。
 * 実機に存在しない識別子は sfx.js 側で候補を順に試して回避する。
 */
function playEffects(dimension, location) {
  const at = { x: location.x, y: location.y + 0.5, z: location.z };
  spawnFx(dimension, at, "teleport");
  playSfx(dimension, at, "teleport");
}

/** このパネルの表示名。未設定なら設置時の Y 座標（FR-E6）。 */
export function floorName(dimensionId, location) {
  const name = getSettings(dimensionId, location)?.name;
  return typeof name === "string" && name.length > 0 ? name : String(Math.floor(location.y));
}

/**
 * 同じ X,Z にある他のパネルを、Y 座標が近い順に最大 32 枚返す（FR-E1・FR-E3）。
 */
export function findFloors(block) {
  const dimension = block.dimension;
  const { x, y, z } = block.location;
  const found = [];

  for (let d = 1; d <= SEARCH_RANGE && found.length < MAX_FLOORS; d += 1) {
    for (const ny of [y + d, y - d]) {
      if (found.length >= MAX_FLOORS) break;
      const other = blockAt(dimension, { x, y: ny, z });
      if (!other || other.typeId !== PANEL_ID) continue;
      found.push({ x, y: ny, z });
    }
  }
  return found;
}

/**
 * 降り立てる場所か。足元が固体・自分の位置と頭上が通行可能（FR-E5）。
 */
function isLandable(dimension, loc) {
  const feet = blockAt(dimension, loc);
  const head = blockAt(dimension, { x: loc.x, y: loc.y + 1, z: loc.z });
  const floor = blockAt(dimension, { x: loc.x, y: loc.y - 1, z: loc.z });
  if (!feet || !head || !floor) return false;
  return isAir(feet) && isPassable(head) && isSolidBlock(floor);
}

/**
 * 移動先の座標を決める。塞がっていれば半径 2 以内を近い順に探す。
 * 見つからなければ undefined（FR-E5）。
 */
export function resolveLanding(dimension, panelLocation, facing) {
  const offset = OFFSET[facing] ?? OFFSET.north;
  const front = {
    x: panelLocation.x + offset.x,
    y: panelLocation.y,
    z: panelLocation.z + offset.z,
  };
  if (isLandable(dimension, front)) return front;

  const candidates = [];
  for (let dx = -RESCUE_RADIUS; dx <= RESCUE_RADIUS; dx += 1) {
    for (let dz = -RESCUE_RADIUS; dz <= RESCUE_RADIUS; dz += 1) {
      if (dx === 0 && dz === 0) continue;
      candidates.push({ x: front.x + dx, y: front.y, z: front.z + dz, d: dx * dx + dz * dz });
    }
  }
  candidates.sort((a, b) => a.d - b.d);
  for (const c of candidates) {
    const loc = { x: c.x, y: c.y, z: c.z };
    if (isLandable(dimension, loc)) return loc;
  }
  return undefined;
}

function facingOf(block) {
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

/** 選ばれた階へ飛ぶ（FR-E4・FR-E5）。 */
function travel(player, dimension, target) {
  const panel = blockAt(dimension, target);
  if (!panel || panel.typeId !== PANEL_ID) {
    actionBar(player, "driveworks.msg.elevator.gone");
    return;
  }

  const landing = resolveLanding(dimension, target, facingOf(panel));
  if (!landing) {
    actionBar(player, "driveworks.msg.elevator.no_space");
    return;
  }

  const from = { ...player.location };
  try {
    player.teleport(center(landing, landing.y), { dimension });
  } catch (e) {
    console.error(`[driveworks] エレベーターの移動に失敗: ${e}`);
    actionBar(player, "driveworks.msg.elevator.no_space");
    return;
  }
  playEffects(dimension, from);
  playEffects(dimension, center(landing, landing.y));
  actionBar(player, "driveworks.msg.elevator.moved", floorName(dimension.id, landing));
}

/** 階の一覧フォーム（FR-E1〜E3）。 */
function openFloorList(player, block) {
  const dimension = block.dimension;
  const floors = findFloors(block);

  if (floors.length === 0) {
    actionBar(player, "driveworks.msg.elevator.alone");
    return;
  }

  showForm(
    player,
    () => {
      const form = new ActionFormData()
        .title({ translate: "driveworks.ui.elevator.title" })
        .body({ translate: "driveworks.ui.elevator.body" });
      for (const loc of floors) {
        form.button(`${floorName(dimension.id, loc)}  §7Y=${loc.y}`);
      }
      return form;
    },
    (response) => {
      const target = floors[response.selection];
      if (target) travel(player, dimension, target);
    }
  );
}

/** 階名の編集フォーム（FR-E6）。 */
function openRename(player, block) {
  const dimension = block.dimension;
  const location = { ...block.location };
  const current = floorName(dimension.id, location);

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.elevator.rename_title" })
        .textField({ translate: "driveworks.ui.elevator.rename_label" }, current, {
          defaultValue: current,
        }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（設定のキーだけ残る）
      if (blockAt(dimension, location)?.typeId !== PANEL_ID) return;
      const raw = response.formValues?.[0];
      const name = typeof raw === "string" ? raw.trim().slice(0, MAX_FLOOR_NAME) : "";
      patchSettings(dimension.id, location, { name: name.length > 0 ? name : undefined });
      if (name.length > 0) actionBar(player, "driveworks.msg.elevator.renamed", name);
      else actionBar(player, "driveworks.msg.elevator.name_cleared");
    }
  );
}

export const elevatorPanelComponent = {
  onPlayerInteract(e) {
    const player = e.player;
    if (!player) return;
    if (player.isSneaking) openRename(player, e.block);
    else openFloorList(player, e.block);
  },
};
