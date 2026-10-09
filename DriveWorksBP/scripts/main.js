/**
 * 統合駆動系アドオン — エントリポイント
 *
 * 使用API: @minecraft/server 2.0.0 / @minecraft/server-ui 2.0.0（安定版のみ）
 * 名前空間: すべて `driveworks:`
 *
 * 実装している機構（仕様書 6 章）:
 *   6.1  エレベーター            … elevator.js
 *   6.2  ベルトコンベア          … belt.js
 *   6.3  回転歯車・水車・風車     … gears.js
 *   6.4  伸縮アーム              … crane.js
 *   6.5  大型門（消えて開く）     … gate.js
 *   6.6  大型扉（90 度ぶん引っ越す）… swing.js
 *   6.7  ウィンド吊り荷台        … winch.js
 *   6.8  乗れる回転プラットフォーム … carousel.js
 *   6.11 メガピストン            … mega_piston.js
 *
 * 周期実行はすべてブロックの `minecraft:tick`（4 tick）で行う。
 * ブロックごとの system.runInterval は使わない（仕様書 4 章）。
 * スクリプト側の runInterval は「見た目の角度を進める共有ループ」2 本と
 * ゴーグルの視線スキャン（10 tick）だけで、
 * ブロック数に比例して増えることはない。
 */

import { system, world } from "@minecraft/server";

import { loadAll, clearSettings, startStoreFlush } from "./store.js";
import { actionBar, noteTick } from "./util.js";
import { isPaused, maintenanceSwitchComponent, forgetSwitch, SWITCH_ID } from "./pause.js";
import { handleWrenchOnBlock, isWrenchTarget, WRENCH_ID } from "./wrench.js";
import { showPreview, PLANNER_ID } from "./planner.js";
import { openIndex, GUIDE_BOOK_ID } from "./book.js";
import { registerGogglesLoop } from "./goggles.js";
import {
  playerSensorComponent,
  forgetSensor,
  SENSOR_ID,
  timerComponent,
  forgetTimer,
  TIMER_ID,
  stockSensorComponent,
  STOCK_ID,
} from "./sensor.js";
import { shaftComponent, forgetShaft, invalidateShaftTopology, SHAFT_ID } from "./shaft.js";
import { liftBaseComponent, forgetLift, LIFT_ID } from "./lift.js";
import {
  blockPlacerComponent,
  blockBreakerComponent,
  forgetMachine,
  setAfterBreak,
  PLACER_ID,
  BREAKER_ID,
  LOADER_ID,
  UNLOADER_ID,
  loaderComponent,
  unloaderComponent,
} from "./machines.js";
import { ropeReelComponent, removeRopeFor, REEL_ID } from "./rope.js";
import { elevatorPanelComponent, PANEL_ID as ELEVATOR_ID } from "./elevator.js";
import { beltComponent, beltInclineComponent, beltSplitterComponent } from "./belt.js";
import { doorPanelComponent } from "./swing.js";
import { gatePanelComponent, toggleLiquidMode } from "./gate.js";
import { VALVE_ID } from "./liquid.js";
import { toggleMechanismLiquid } from "./valve_mech.js";
import { signComponent } from "./sign.js";
import { bigSignComponent, registerBigSignPreview, removeBigSign } from "./bigsign.js";
import {
  gearControllerComponent,
  registerGearLoop,
  handleWrenchInteract,
  alignSpawnedGear,
  handleGearDeath,
  stopGearsFor,
} from "./gears.js";

const GEAR_CONTROLLER_ID = "driveworks:gear_controller";
import {
  craneBaseComponent,
  applyPlacementFacing,
  forgetCrane,
  BASE_ID as CRANE_BASE_ID,
} from "./crane.js";
import { gateFrameComponent, forgetGate, FRAME_ID as GATE_FRAME_ID } from "./gate.js";
import { swingHingeComponent, removeDoorFor, HINGE_ID } from "./swing.js";
import { winchBaseComponent, removePlatformFor, WINCH_ID } from "./winch.js";
import {
  carouselControllerComponent,
  removeCarouselFor,
  registerCarouselLoop,
  CONTROLLER_ID as CAROUSEL_ID,
} from "./carousel.js";
import { megaPistonComponent, forgetMegaPiston, MEGA_ID } from "./mega_piston.js";
import { registerDevCommands } from "./dev.js";

/**
 * onTick が呼ばれた記録を残してから本体に渡す。
 * `/scriptevent driveworks:probe` で「そのブロックの tick が回っているか」を
 * 実機で確かめられるようにするためのラッパー（コストは Map への 1 回の書き込みだけ）。
 */
function instrument(id, component) {
  if (typeof component.onTick !== "function") return component;
  const inner = component.onTick.bind(component);
  return {
    ...component,
    onTick(e) {
      noteTick(id, e.block, system.currentTick);
      // 一括停止スイッチの範囲内なら動かさない。
      // スイッチ自身は名乗り続ける必要があるので対象外。
      if (id !== SWITCH_ID && isPaused(e.block)) return;
      inner(e);
    },
  };
}

system.beforeEvents.startup.subscribe(({ blockComponentRegistry }) => {
  const register = (id, component) =>
    blockComponentRegistry.registerCustomComponent(id, instrument(id, component));

  register("driveworks:elevator_panel", elevatorPanelComponent);
  register("driveworks:belt", beltComponent);
  register("driveworks:sign", signComponent);
  register("driveworks:big_sign", bigSignComponent);
  register("driveworks:belt_incline", beltInclineComponent);
  register("driveworks:gear_controller", gearControllerComponent);
  register("driveworks:crane_base", craneBaseComponent);
  register("driveworks:gate_frame", gateFrameComponent);
  register("driveworks:swing_hinge", swingHingeComponent);
  register("driveworks:winch_base", winchBaseComponent);
  register("driveworks:carousel_controller", carouselControllerComponent);
  register("driveworks:mega_piston", megaPistonComponent);
  register("driveworks:maintenance_switch", maintenanceSwitchComponent);
  register("driveworks:player_sensor", playerSensorComponent);
  register("driveworks:shaft", shaftComponent);
  register("driveworks:lift_base", liftBaseComponent);
  register("driveworks:block_placer", blockPlacerComponent);
  register("driveworks:block_breaker", blockBreakerComponent);
  register("driveworks:rope_reel", ropeReelComponent);
  register("driveworks:belt_splitter", beltSplitterComponent);
  register("driveworks:loader", loaderComponent);
  register("driveworks:unloader", unloaderComponent);
  register("driveworks:timer", timerComponent);
  register("driveworks:stock_sensor", stockSensorComponent);
  register("driveworks:door_panel", doorPanelComponent);
  register("driveworks:gate_panel", gatePanelComponent);
});

/** 置いた直後に「何をすればいいか」を一言出す（設定するまで無反応な機構があるため）。 */
const PLACE_HINTS = {
  "driveworks:gate_frame": "driveworks.msg.hint.gate",
  "driveworks:crane_base": "driveworks.msg.hint.crane",
  "driveworks:swing_hinge": "driveworks.msg.hint.swing",
  "driveworks:winch_base": "driveworks.msg.hint.winch",
  "driveworks:carousel_controller": "driveworks.msg.hint.carousel",
  "driveworks:mega_piston": "driveworks.msg.hint.mega",
  "driveworks:belt": "driveworks.msg.hint.belt",
  "driveworks:belt_incline": "driveworks.msg.hint.belt",
  "driveworks:elevator_panel": "driveworks.msg.hint.elevator",
  "driveworks:gear_controller": "driveworks.msg.hint.gear",
  "driveworks:maintenance_switch": "driveworks.msg.hint.pause",
  "driveworks:end_stop": "driveworks.msg.hint.end_stop",
  "driveworks:player_sensor": "driveworks.msg.hint.sensor",
  "driveworks:shaft": "driveworks.msg.hint.shaft",
  "driveworks:lift_base": "driveworks.msg.hint.lift",
  "driveworks:block_placer": "driveworks.msg.hint.placer",
  "driveworks:block_breaker": "driveworks.msg.hint.breaker",
  "driveworks:rope_reel": "driveworks.msg.hint.rope",
  "driveworks:belt_splitter": "driveworks.msg.hint.splitter",
  "driveworks:loader": "driveworks.msg.hint.loader",
  "driveworks:unloader": "driveworks.msg.hint.unloader",
  "driveworks:timer": "driveworks.msg.hint.timer",
  "driveworks:stock_sensor": "driveworks.msg.hint.stock",
};

/**
 * ブロックが失われたときの後始末。
 * 破壊・爆発のどちらからも同じ処理に入る。
 */
function onBlockLost(dimension, location, typeId) {
  switch (typeId) {
    case CRANE_BASE_ID:
      forgetCrane(dimension.id, location);
      break;
    case GATE_FRAME_ID:
      forgetGate(dimension.id, location);
      break;
    case HINGE_ID:
      removeDoorFor(dimension, location);
      break;
    case WINCH_ID:
      removePlatformFor(dimension, location);
      break;
    case CAROUSEL_ID:
      removeCarouselFor(dimension, location);
      break;
    case MEGA_ID:
      forgetMegaPiston(dimension.id, location);
      break;
    case ELEVATOR_ID:
      clearSettings(dimension.id, location);
      break;
    case GEAR_CONTROLLER_ID:
      // これをやらないと、コントローラーを壊したあとも歯車が回り続ける。
      stopGearsFor(dimension, location);
      break;
    case SWITCH_ID:
      forgetSwitch(dimension.id, location);
      break;
    case SENSOR_ID:
      forgetSensor(dimension.id, location);
      break;
    case SHAFT_ID:
      forgetShaft(dimension.id, location);
      break;
    case LIFT_ID:
      forgetLift(dimension.id, location);
      break;
    case PLACER_ID:
    case BREAKER_ID:
    case LOADER_ID:
    case UNLOADER_ID:
      forgetMachine(dimension.id, location);
      break;
    case TIMER_ID:
      forgetTimer(dimension.id, location);
      break;
    case STOCK_ID:
      forgetSensor(dimension.id, location);
      break;
    case REEL_ID:
      removeRopeFor(dimension, location);
      break;
    default:
      break;
  }
}

function registerWorldEvents() {
  world.afterEvents.playerPlaceBlock?.subscribe((e) => {
    const typeId = e.block?.typeId;
    if (!typeId || !e.player) return;
    if (typeId === CRANE_BASE_ID) applyPlacementFacing(e.block, e.player);
    if (typeId === SHAFT_ID) invalidateShaftTopology();

    const hint = PLACE_HINTS[typeId];
    if (hint) actionBar(e.player, hint);
  });

  /**
   * レンチ・プレビュー杖・ガイドブックを持っているあいだは、
   * ブロック側の設定フォームを開かせずにこちらで処理する。
   * beforeEvents は読み取り専用コンテキストなので、実処理は次 tick に回す。
   */
  world.beforeEvents.playerInteractWithBlock?.subscribe((e) => {
    // 押し続けると 2 回目以降が isFirstEvent: false で何度も来る。カスタムコンポーネントの onPlayerInteract には
    // isFirstEvent が無いので、driveworks のブロックへの繰り返しはここで取り消す
    // （門・扉のパネルが開け閉めを繰り返す、看板の色が回り続ける、を防ぐ。速く押し直すのは 1 回ずつ通る）
    if (e.isFirstEvent === false && e.block?.typeId?.startsWith("driveworks:")) {
      e.cancel = true;
      return;
    }
    const itemId = e.itemStack?.typeId;
    if (itemId !== WRENCH_ID && itemId !== PLANNER_ID && itemId !== GUIDE_BOOK_ID && itemId !== VALVE_ID) return;

    const player = e.player;
    const dimension = e.block?.dimension;
    const location = e.block ? { ...e.block.location } : undefined;
    if (!player || !dimension || !location) return;

    // 押し続けると 2 回目以降は isFirstEvent が false で何度も来る。取り消しだけして処理は 1 回に
    const repeat = e.isFirstEvent === false;

    if (itemId === VALVE_ID) {
      e.cancel = true;
      if (repeat) return;
      system.run(() => {
        const fresh = dimension.getBlock(location);
        if (fresh && !toggleLiquidMode(player, fresh) && !toggleMechanismLiquid(player, fresh)) {
          actionBar(player, "driveworks.msg.valve.unsupported");
        }
      });
      return;
    }

    if (itemId === GUIDE_BOOK_ID) {
      e.cancel = true;
      if (repeat) return;
      system.run(() => openIndex(player));
      return;
    }

    // 対象外のブロックなら邪魔しない（ふつうの右クリックとして通す）
    const target = dimension.getBlock(location);
    if (!target) return;
    if (itemId === WRENCH_ID && !isWrenchTarget(target.typeId)) return;

    e.cancel = true;
    if (repeat) return;
    system.run(() => {
      const fresh = dimension.getBlock(location);
      if (!fresh) return;
      if (itemId === WRENCH_ID) handleWrenchOnBlock(player, fresh);
      else showPreview(player, fresh);
    });
  });

  // 空中でガイドブックを使ったとき（ブロックに向けていない場合）。
  world.afterEvents.itemUse?.subscribe((e) => {
    if (e.itemStack?.typeId !== GUIDE_BOOK_ID) return;
    openIndex(e.source);
  });

  world.afterEvents.playerBreakBlock?.subscribe((e) => {
    const typeId = e.brokenBlockPermutation?.type?.id;
    if (!typeId || !typeId.startsWith("driveworks:")) return;
    onBlockLost(e.dimension, e.block.location, typeId);
  });

  // 自動破壊機で壊したときも同じ後始末（setType ではブロックのイベントが飛ばない）
  setAfterBreak((dimension, location, permutation) => {
    const typeId = permutation?.type?.id;
    if (!typeId?.startsWith("driveworks:")) return;
    onBlockLost(dimension, location, typeId);
    removeBigSign(dimension, location, permutation);
  });

  world.afterEvents.blockExplode?.subscribe((e) => {
    const typeId = e.explodedBlockPermutation?.type?.id;
    if (!typeId || !typeId.startsWith("driveworks:")) return;
    onBlockLost(e.dimension, e.block.location, typeId);
    // 大判標識は欠けた残りも消す（大判でなければ何もしない）
    removeBigSign(e.dimension, e.block.location, e.explodedBlockPermutation);
  });

  // 歯車の回収はレンチでの右クリックだけ（FR-G5）。
  world.afterEvents.playerInteractWithEntity?.subscribe((e) => {
    handleWrenchInteract(e);
  });

  // スポーンエッグで置いた歯車をブロックの中心へ寄せる。
  world.afterEvents.entitySpawn?.subscribe((e) => {
    if (e.entity) alignSpawnedGear(e.entity);
  });

  // 歯車を倒してしまったらスポーンエッグを落とす（置き直しを 1 クリックで済ませる）。
  world.afterEvents.entityDie?.subscribe((e) => {
    handleGearDeath(e);
  });
}

/** 起動する。設定がまだ読めなければ何もせず false。 */
function boot() {
  const count = loadAll();
  if (count === null) return false;
  startStoreFlush();
  registerWorldEvents();
  registerGearLoop();
  registerCarouselLoop();
  registerGogglesLoop();
  registerBigSignPreview();
  registerDevCommands();
  console.warn(`[driveworks] 起動しました（設定 ${count} 件）`);
  return true;
}

// worldLoad が来ればそれで、来ない環境では次 tick で起動する（二重起動はしない）。
let booted = false;
function bootOnce() {
  if (booted) return;
  try {
    booted = boot();
  } catch (e) {
    booted = true; // 途中まで登録したかもしれないので、やり直さない
    console.error(`[driveworks] 起動に失敗: ${e}`);
  }
  // 設定が読めなかったら次の tick にもう一度（worldLoad でも呼ばれる）
  if (!booted) system.run(bootOnce);
}

world.afterEvents.worldLoad?.subscribe(bootOnce);
system.run(bootOnce);
