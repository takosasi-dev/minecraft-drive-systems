/**
 * 駆動系ゴーグル（driveworks:goggles）
 *
 * 頭に装備しているあいだ、見ている driveworks ブロックの状態を
 * アクションバーに出し続ける。`/scriptevent driveworks:probe` の装備版。
 *
 * 表示は短い日本語と数字（v2.7.0 まで記号だったが、Minecraft のフォントに無く □ になっていた）。
 *   信号12   受けているレッドストーン信号の強さ
 *   3/5      アームの段数 / 門の開いた段数 / ウィンチの深さ / ロープの長さ
 *   速度2    速度段階
 *   押す数3  メガピストンが次に押すブロック数（押せないときは「押せない:理由」）
 *   詰まり   詰まり（門・扉は通せんぼしている相手も）
 *   停止中   一括停止スイッチで止められている
 */

import { EquipmentSlot, system, world } from "@minecraft/server";
import { redstonePowerAt, tierFromPower } from "./util.js";
import { getSettings } from "./store.js";
import { isPaused, SWITCH_ID } from "./pause.js";
import { craneSettings, craneState, BASE_ID as CRANE_BASE_ID } from "./crane.js";
import { gateSettings, gateState, lineCount, FRAME_ID as GATE_FRAME_ID } from "./gate.js";
import { hingeSettings, hingeState, HINGE_ID } from "./swing.js";
import { winchState, WINCH_ID } from "./winch.js";
import { CONTROLLER_ID as CAROUSEL_ID } from "./carousel.js";
import { MEGA_ID, scanPush } from "./mega_piston.js";
import { LIFT_ID, liftSettings } from "./lift.js";
import { REEL_ID, reelSettings } from "./rope.js";

export const GOGGLES_ID = "driveworks:goggles";

/** 何 tick おきに見るか。毎 tick だと視線の取得が積み上がる。 */
const SCAN_INTERVAL = 10;
/** 視線の届く距離。 */
const REACH = 12;

const PHASE_MARK = { closed: "閉", opening: "開き中", open: "開", closing: "閉じ中", retry: "詰まり" };

/** メガピストンが押せない理由（scanPush の reason）。immovable はチェスト等・岩盤・エンドストップ。 */
const PUSH_BLOCKED = { immovable: "動かせない物", full: "空きなし", unloaded: "未読込" };

function wearsGoggles(player) {
  try {
    const equippable = player.getComponent("minecraft:equippable");
    return equippable?.getEquipment(EquipmentSlot.Head)?.typeId === GOGGLES_ID;
  } catch {
    return false;
  }
}

/** ブロックごとの短い状態表示。driveworks のブロックでなければ undefined。 */
export function describe(block) {
  const typeId = block.typeId;
  if (!typeId.startsWith("driveworks:")) return undefined;

  const power = redstonePowerAt(block);
  const parts = [`信号${power}`];

  switch (typeId) {
    case CRANE_BASE_ID: {
      const { seg } = craneSettings(block);
      const st = craneState(block);
      parts.push(`${st.len}/${seg}`);
      if (st.jam) parts.push("詰まり");
      break;
    }
    case GATE_FRAME_ID: {
      const cfg = gateSettings(block);
      if (!cfg.configured) {
        parts.push("未設定");
        break;
      }
      const st = gateState(block);
      parts.push(`${st.cleared}/${lineCount(cfg)}`);
      if (cfg.ch > 0) parts.push(`ch${cfg.ch}`);
      // 「詰まり」だけだと原因が分からないので、通せんぼしている相手まで出す
      if (st.phase === "retry") parts.push(`詰まり:${st.blocker ?? "?"}`);
      break;
    }
    case HINGE_ID: {
      const cfg = hingeSettings(block);
      const st = hingeState(block.dimension.id, block.location);
      parts.push(`${cfg.w}x${cfg.h}`);
      parts.push(PHASE_MARK[st?.phase ?? "closed"] ?? "閉");
      // 「詰まり」だけだと原因が分からないので、通せんぼしている相手まで出す
      if (st?.phase === "retry") parts.push(st.blocker ?? "?");
      break;
    }
    case WINCH_ID: {
      const saved = getSettings(block.dimension.id, block.location);
      const depth = winchState(block).depth ?? 0;
      parts.push(`${depth.toFixed(1)}/${saved?.h ?? "?"}`);
      break;
    }
    case LIFT_ID: {
      const cfg = liftSettings(block);
      // いまの高さ / 上げ切る高さ と、床の大きさ
      parts.push(`${cfg.offset}/${cfg.height}`);
      parts.push(`${cfg.w}x${cfg.d}`);
      break;
    }
    case CAROUSEL_ID:
    case "driveworks:gear_controller":
    case "driveworks:belt":
    case "driveworks:belt_incline":
      parts.push(`速度${tierFromPower(power)}`);
      break;
    case MEGA_ID: {
      // 押せないときは理由を出す（scanPush と同じ判定。200 マス先まで getBlock する）
      const scan = scanPush(block);
      if (scan.ok) parts.push(scan.count > 0 ? `押す数${scan.count}` : "前が空");
      else parts.push(`押せない:${PUSH_BLOCKED[scan.reason] ?? scan.reason}`);
      break;
    }
    case REEL_ID: {
      const cfg = reelSettings(block);
      parts.push(`${cfg.len}/${cfg.length}`); // 垂らしている長さ / 設定した長さ
      break;
    }
    case SWITCH_ID:
      parts.push(block.permutation.getState("driveworks:active") === true ? "停止中" : "稼働中");
      break;
    default:
      break;
  }

  // 液体モード（門・扉・アーム・メガピストン）。設定キーはどれも liq
  if (getSettings(block.dimension.id, block.location)?.liq === true) parts.push("液体");
  if (typeId !== SWITCH_ID && isPaused(block)) parts.push("停止中");
  return parts.join(" ");
}

function scan() {
  let players;
  try {
    players = world.getAllPlayers();
  } catch {
    return;
  }

  for (const player of players) {
    if (!wearsGoggles(player)) continue;

    let hit;
    try {
      hit = player.getBlockFromViewDirection({ maxDistance: REACH });
    } catch {
      continue;
    }
    const block = hit?.block;
    if (!block) continue;

    const detail = describe(block);
    if (!detail) continue;

    try {
      player.onScreenDisplay.setActionBar({
        translate: "driveworks.goggles.line",
        with: { rawtext: [{ translate: `tile.${block.typeId}.name` }, { text: detail }] },
      });
    } catch {
      /* 表示できなくても支障はない */
    }
  }
}

export function registerGogglesLoop() {
  system.runInterval(scan, SCAN_INTERVAL);
}
