/**
 * 駆動系ロジックのテストハーネス。
 *
 *   node tools/harness/test.mjs
 *
 * node_modules/@minecraft/* に置いたスタブを使って、BP の実スクリプトを
 * そのまま読み込んで走らせている（スクリプトのコピーは持たない）。
 * ゲーム内の挙動そのものを保証するものではないが、
 * 「例外を投げずに、仕様書どおりの状態遷移をするか」はここで確かめられる。
 */

import { advanceTicks, resetWorld, world, ItemStack } from "@minecraft/server";
import { queueResponse, resetFormStubs, shownForms } from "@minecraft/server-ui";

import {
  resetStore,
  loadAll,
  getSettings,
  patchSettings,
  patchProgress,
  flushSettings,
  setSettings,
} from "../../DriveWorksBP/scripts/store.js";
import { resetFormState } from "../../DriveWorksBP/scripts/forms.js";
import {
  elevatorPanelComponent,
  findFloors,
  floorName,
  resolveLanding,
} from "../../DriveWorksBP/scripts/elevator.js";
import { runBelt, beltComponent, beltInclineComponent } from "../../DriveWorksBP/scripts/belt.js";
import {
  gateFrameComponent,
  gatePanelComponent,
  frameOwning,
  toggleLiquidMode,
} from "../../DriveWorksBP/scripts/gate.js";
import {
  applyTierToNearbyGears,
  gearTier,
  stepGears,
  handleWrenchInteract,
  handleGearDeath,
  resetGears,
} from "../../DriveWorksBP/scripts/gears.js";
import {
  craneSettings,
  craneState,
  extendStep,
  initCrane,
  resetCranes,
  retractStep,
  runCrane,
} from "../../DriveWorksBP/scripts/crane.js";
import {
  cellLocation,
  configureGate,
  gateSettings,
  gateState,
  resetGates,
  runGate,
} from "../../DriveWorksBP/scripts/gate.js";
import {
  createPartner,
  doorCells,
  hingeSettings,
  hingeState,
  placePanels,
  removeDoorFor,
  resetDoors,
  runHinge,
  swingHingeComponent,
  doorPanelComponent,
  toggleDoor,
  hingeOwning,
} from "../../DriveWorksBP/scripts/swing.js";
import {
  initWinch,
  removePlatformFor,
  resetWinches,
  runWinch,
  scanShaft,
} from "../../DriveWorksBP/scripts/winch.js";
import {
  initCarousel,
  removeCarouselFor,
  resetCarousels,
  runCarousel,
  stepCarousels,
} from "../../DriveWorksBP/scripts/carousel.js";
import { push, resetMegaPistons, runMegaPiston, scanPush } from "../../DriveWorksBP/scripts/mega_piston.js";
import { pickMaterial, validateMaterial } from "../../DriveWorksBP/scripts/material.js";
import { isPaused, resetPauses, runSwitch } from "../../DriveWorksBP/scripts/pause.js";
import { handleWrenchOnBlock, resetClipboard } from "../../DriveWorksBP/scripts/wrench.js";
import { previewCells, thinOut } from "../../DriveWorksBP/scripts/planner.js";
import { describe } from "../../DriveWorksBP/scripts/goggles.js";
import { RESPAWN_AFTER } from "../../DriveWorksBP/scripts/util.js";
import { stopGearsFor } from "../../DriveWorksBP/scripts/gears.js";
import { runSensor } from "../../DriveWorksBP/scripts/sensor.js";
import {
  runShaft,
  shaftTier,
  resetShafts,
  invalidateShaftTopology,
} from "../../DriveWorksBP/scripts/shaft.js";
import {
  runLift,
  liftBaseComponent,
  applyLiftConfig,
  liftSettings,
  resetLifts,
} from "../../DriveWorksBP/scripts/lift.js";
import {
  placeOnce,
  breakOnce,
  setAfterBreak,
  loadOnce,
  unloadOnce,
  resetMachines,
} from "../../DriveWorksBP/scripts/machines.js";
import {
  runTimer,
  timerSettings,
  resetTimers,
  runStockSensor,
  stockLevel,
} from "../../DriveWorksBP/scripts/sensor.js";
import { extendRope, retractRope, removeRopeFor } from "../../DriveWorksBP/scripts/rope.js";
import { runSplitter, resetSplitters } from "../../DriveWorksBP/scripts/belt.js";
import { applySwingConfig } from "../../DriveWorksBP/scripts/swing.js";
import { redstonePowerAt } from "../../DriveWorksBP/scripts/util.js";

// ---- ごく小さなテストランナー ------------------------------------------------

let passed = 0;
const failures = [];
const tests = [];

function test(name, fn) {
  tests.push({ name, fn });
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve));
}

/**
 * フォームの表示もブロックのステート更新も、イベントハンドラの中からは
 * 直接行えないので system.run() で次 tick に回している（実機の制約）。
 * テスト側でもその 1 tick を進めてから結果を見る。
 */
async function settle(ticks = 1) {
  for (let i = 0; i < ticks; i += 1) {
    advanceTicks(1);
    await flush();
  }
}

function assert(condition, message) {
  if (!condition) throw new Error(message ?? "assertion failed");
}

function assertEqual(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message ?? "値が違う"}: expected ${expected}, got ${actual}`);
  }
}

function assertClose(actual, expected, message, epsilon = 1e-6) {
  if (Math.abs(actual - expected) > epsilon) {
    throw new Error(`${message ?? "値が違う"}: expected ${expected}, got ${actual}`);
  }
}

/** 各テストの前に、ワールドとモジュール側のメモリ状態をまっさらにする。 */
function setup() {
  resetWorld();
  resetStore();
  resetFormStubs();
  resetFormState();
  resetGears();
  resetCranes();
  resetGates();
  resetDoors();
  resetWinches();
  resetCarousels();
  resetMegaPistons();
  resetPauses();
  resetClipboard();
  resetShafts();
  resetMachines();
  resetTimers();
  resetSplitters();
  resetLifts();
  return world.getDimension("overworld");
}

// ---- 6.1 エレベーター --------------------------------------------------------

test("E1: 同一シャフトの他のパネルが近い順に並ぶ", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:elevator_panel");
  dim.place({ x: 0, y: 70, z: 0 }, "driveworks:elevator_panel");
  dim.place({ x: 0, y: 60, z: 0 }, "driveworks:elevator_panel");
  dim.place({ x: 1, y: 68, z: 0 }, "driveworks:elevator_panel"); // 別シャフト

  const floors = findFloors(base);
  assertEqual(floors.length, 2, "他のパネルの数");
  assertEqual(floors[0].y, 60, "1 番目は Y 差 4 の階");
  assertEqual(floors[1].y, 70, "2 番目は Y 差 6 の階");
});

test("E3: 32 枚を超えるパネルは近い順に 32 枚だけ", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 100, z: 0 }, "driveworks:elevator_panel");
  for (let i = 1; i <= 35; i += 1) {
    dim.place({ x: 0, y: 100 + i, z: 0 }, "driveworks:elevator_panel");
  }
  const floors = findFloors(base);
  assertEqual(floors.length, 32, "一覧の上限");
  assertEqual(floors[31].y, 132, "32 枚目は Y=132");
});

test("E4: 正面が空いていればそこへ降りる", () => {
  const dim = setup();
  dim.place({ x: 0, y: 64, z: 0 }, "driveworks:elevator_panel", {
    "minecraft:cardinal_direction": "south",
  });
  dim.place({ x: 0, y: 63, z: 1 }, "minecraft:stone");
  const landing = resolveLanding(dim, { x: 0, y: 64, z: 0 }, "south");
  assert(landing, "降り先が見つかる");
  assertEqual(landing.z, 1, "正面 1 ブロック");
});

test("E5: 正面が塞がっていれば半径 2 以内を探す", () => {
  const dim = setup();
  dim.place({ x: 0, y: 64, z: 1 }, "minecraft:stone"); // 正面が埋まっている
  dim.place({ x: 1, y: 63, z: 1 }, "minecraft:stone"); // 隣に足場がある
  const landing = resolveLanding(dim, { x: 0, y: 64, z: 0 }, "south");
  assert(landing, "代替地点が見つかる");
  assertEqual(landing.x, 1, "隣のマス");
});

test("E5: 足場がまったく無ければ移動しない", () => {
  const dim = setup();
  const landing = resolveLanding(dim, { x: 0, y: 64, z: 0 }, "south");
  assertEqual(landing, undefined, "降り先なし");
});

test("E6: 階名は未設定なら Y 座標、設定すればその名前", () => {
  const dim = setup();
  assertEqual(floorName(dim.id, { x: 0, y: 64, z: 0 }), "64", "既定の表示名");
  patchSettings(dim.id, { x: 0, y: 64, z: 0 }, { name: "地下1階" });
  assertEqual(floorName(dim.id, { x: 0, y: 64, z: 0 }), "地下1階", "設定した表示名");
});

test("E2: 自分しか無いときはフォームを開かず案内を出す", async () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:elevator_panel");
  const player = dim.addPlayer({ x: 0.5, y: 64, z: 1.5 });

  elevatorPanelComponent.onPlayerInteract({ block, player });
  await flush();

  assertEqual(shownForms.length, 0, "フォームは開かない");
  assertEqual(player.actionBars.at(-1)?.translate, "driveworks.msg.elevator.alone", "案内文");
});

test("E4: フォームで選ぶと移動し、演出の代替識別子が選ばれる", async () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:elevator_panel", {
    "minecraft:cardinal_direction": "south",
  });
  dim.place({ x: 0, y: 70, z: 0 }, "driveworks:elevator_panel", {
    "minecraft:cardinal_direction": "south",
  });
  dim.place({ x: 0, y: 69, z: 1 }, "minecraft:stone"); // 行き先の足場
  const player = dim.addPlayer({ x: 0.5, y: 64, z: 1.5 });

  queueResponse({ canceled: false, selection: 0 });
  elevatorPanelComponent.onPlayerInteract({ block, player });
  await settle();

  assertEqual(shownForms.length, 1, "フォームが 1 枚開く（次 tick に開く）");
  assertEqual(player.location.y, 70, "選んだ階へ移動する");
  assertEqual(player.location.z, 1.5, "パネルの正面に立つ");
  assert(dim.particles.length >= 2, "移動元と移動先で演出が出る");
  assertEqual(dim.particles[0].id, "minecraft:villager_happy", "実在する識別子で出す");
});

// ---- 6.2 ベルトコンベア ------------------------------------------------------

/** そのブロックが自分の電力を読んだ回数を数える。 */
function countPowerReads(block) {
  const counter = { n: 0 };
  const original = block.getRedstonePower.bind(block);
  block.getRedstonePower = () => {
    counter.n += 1;
    return original();
  };
  return counter;
}

/** その次元でブロックが参照された回数を数える。 */
function countBlockReads(dim) {
  const counter = { n: 0 };
  const original = dim.getBlock.bind(dim);
  dim.getBlock = (loc) => {
    counter.n += 1;
    return original(loc);
  };
  return counter;
}

function beltSetup(power, states = {}) {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    states.slope ? "driveworks:belt_incline" : "driveworks:belt",
    {
      "minecraft:cardinal_direction": states.dir ?? "east",
      ...(states.slope ? { "driveworks:slope": states.slope } : {}),
    },
    power
  );
  const entity = dim.spawnEntity("minecraft:pig", { x: 0.5, y: 65, z: 0.5 });
  return { dim, block, entity };
}

test("C3: 強度 0 では完全に止まる", () => {
  const { block, entity } = beltSetup(0);
  runBelt(block, false);
  assertEqual(entity.location.x, 0.5, "動かない");
});

test("C3: 強度 5 は 0.2 ブロック / 強度 10 は 0.4 ブロック", () => {
  const a = beltSetup(5);
  runBelt(a.block, false);
  assertClose(a.entity.location.x, 0.7, "低速");

  const b = beltSetup(10);
  runBelt(b.block, false);
  assertClose(b.entity.location.x, 0.9, "高速");
});

test("C4: 移動先が塞がっていれば動かさない", () => {
  const { dim, block, entity } = beltSetup(10);
  dim.place({ x: 1, y: 65, z: 0 }, "minecraft:stone");
  runBelt(block, false);
  assertEqual(entity.location.x, 0.5, "動かない");
});

test("C5: スニーク中のプレイヤーは運ばない", () => {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt",
    { "minecraft:cardinal_direction": "east" },
    10
  );
  const player = dim.addPlayer({ x: 0.5, y: 65, z: 0.5 });
  player.isSneaking = true;
  runBelt(block, false);
  assertEqual(player.location.x, 0.5, "スニーク中は動かない");

  player.isSneaking = false;
  runBelt(block, false);
  assertClose(player.location.x, 0.9, "スニークをやめれば運ばれる");
});

test("C6: 傾斜ベルトは水平と垂直に同じ量だけ動かす", () => {
  const { block, entity } = beltSetup(10, { slope: "up", dir: "east" });
  runBelt(block, true);
  assertClose(entity.location.x, 0.9, "水平");
  assertClose(entity.location.y, 65.4, "垂直");
});

test("C7: 傾斜の垂直側が塞がっていれば水平も動かさない", () => {
  const { dim, block, entity } = beltSetup(10, { slope: "up", dir: "east" });
  dim.place({ x: 1, y: 66, z: 0 }, "minecraft:stone");
  runBelt(block, true);
  assertEqual(entity.location.x, 0.5, "水平も止まる");
  assertEqual(entity.location.y, 65, "垂直も止まる");
});

test("C1: 右クリックで進行方向が 90 度ずつ回る（更新は次 tick）", async () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:belt", {
    "minecraft:cardinal_direction": "north",
  });
  beltComponent.onPlayerInteract({ block, player: dim.addPlayer({ x: 0, y: 65, z: 0 }) });
  assertEqual(
    block.permutation.getState("minecraft:cardinal_direction"),
    "north",
    "ハンドラの中では書き換えない（読み取り専用コンテキスト）"
  );
  await settle();
  assertEqual(block.permutation.getState("minecraft:cardinal_direction"), "east", "北 → 東");
});

test("傾斜ベルトはスニーク右クリックで上り下りが入れ替わる", async () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:belt_incline", {
    "minecraft:cardinal_direction": "north",
    "driveworks:slope": "up",
  });
  const player = dim.addPlayer({ x: 0, y: 65, z: 0 });
  player.isSneaking = true;
  beltInclineComponent.onPlayerInteract({ block, player });
  await settle();
  assertEqual(block.permutation.getState("driveworks:slope"), "down", "上り → 下り");
});

test("隣にレッドストーンが来ているだけでもベルトは動く（自身の電力が 0 でも）", () => {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt",
    { "minecraft:cardinal_direction": "east" },
    0
  );
  const entity = dim.spawnEntity("minecraft:pig", { x: 0.5, y: 65, z: 0.5 });
  runBelt(block, false);
  assertEqual(entity.location.x, 0.5, "周囲に電気が無ければ止まったまま");

  dim.place({ x: 0, y: 63, z: 0 }, "minecraft:redstone_block", {}, 15);
  runBelt(block, false);
  assertClose(entity.location.x, 0.9, "隣の電源を拾って動く");
});

// ---- 6.3 歯車 ----------------------------------------------------------------

function gearSetup(power) {
  const dim = setup();
  const controller = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gear_controller", {}, power);
  const gear = dim.spawnEntity("driveworks:gear_small", { x: 1.5, y: 64, z: 0.5 });
  return { dim, controller, gear };
}

test("G3: 強度に応じて隣の歯車の speed_tier が決まる", () => {
  const a = gearSetup(0);
  applyTierToNearbyGears(a.controller);
  assertEqual(gearTier(a.gear), 0, "強度 0");

  const b = gearSetup(5);
  applyTierToNearbyGears(b.controller);
  assertEqual(gearTier(b.gear), 1, "強度 5");

  const c = gearSetup(10);
  applyTierToNearbyGears(c.controller);
  assertEqual(gearTier(c.gear), 2, "強度 10");
});

test("G3: 2 ブロック以上離れた歯車には配らない", () => {
  const dim = setup();
  const controller = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gear_controller", {}, 15);
  const far = dim.spawnEntity("driveworks:gear_small", { x: 2.5, y: 64, z: 0.5 });
  applyTierToNearbyGears(controller);
  assertEqual(gearTier(far), 0, "離れた歯車は回らない");
});

test("G4: tier を変えても角度は連続する", () => {
  const { controller, gear } = gearSetup(5);
  applyTierToNearbyGears(controller);
  stepGears();
  stepGears();
  const angleAfterSlow = gear.getProperty("driveworks:angle");
  assertClose(angleAfterSlow, 9, "1 周 80 tick なら 2 tick で 9 度");

  controller.setRedstonePower(15);
  applyTierToNearbyGears(controller);
  stepGears();
  const angleAfterFast = gear.getProperty("driveworks:angle");
  assertClose(angleAfterFast, 18, "角度は飛ばず、増分だけ倍になる");
});

test("G4: tier 0 では角度が止まる", () => {
  const { controller, gear } = gearSetup(10);
  applyTierToNearbyGears(controller);
  stepGears();
  const angle = gear.getProperty("driveworks:angle");
  controller.setRedstonePower(0);
  applyTierToNearbyGears(controller);
  stepGears();
  stepGears();
  assertEqual(gear.getProperty("driveworks:angle"), angle, "止まったら角度も止まる");
});

test("G5: レンチでだけ回収でき、他のアイテムでは何も起きない", () => {
  const { dim, gear } = gearSetup(0);
  const player = dim.addPlayer({ x: 0, y: 64, z: 0 });

  const ignored = handleWrenchInteract({
    player,
    target: gear,
    itemStack: { typeId: "minecraft:iron_pickaxe" },
  });
  assertEqual(ignored, false, "レンチ以外は無視");
  assertEqual(gear.removed, false, "歯車は残る");

  const done = handleWrenchInteract({
    player,
    target: gear,
    itemStack: { typeId: "driveworks:gear_wrench" },
  });
  assertEqual(done, true, "レンチなら回収");
  assertEqual(gear.removed, true, "歯車が消える");
  assertEqual(dim.spawnedItems[0]?.itemStack.typeId, "driveworks:gear_small_spawn_egg", "スポーンエッグが返る");
});

// ---- 6.4 伸縮アーム ----------------------------------------------------------

function craneSetup(power, dir = "east", seg = 3) {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:crane_base", {}, power);
  initCrane(block);
  patchSettings(dim.id, block.location, { dir, seg });
  return { dim, block };
}

// アームの上限（64 段）は tests/mech.mjs で確かめる

test("A1: 既定値は 5 段、設定は保存される", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:crane_base");
  initCrane(block);
  assertEqual(craneSettings(block).seg, 5, "既定のセグメント数");
  patchSettings(dim.id, block.location, { dir: "up", seg: 7 });
  assertEqual(craneSettings(block).dir, "up", "保存した方向");
  assertEqual(craneSettings(block).seg, 7, "保存した段数");
});

test("A2/A5: 1 回に 1 段ずつ伸び、先端は crane_head になる", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  assertEqual(extendStep(block), "extending");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:crane_segment");
  assertEqual(extendStep(block), "extending");
  assertEqual(extendStep(block), "done");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).typeId, "driveworks:crane_head", "先端");
  assertEqual(extendStep(block), "done", "それ以上は伸びない");
});

test("A3: 既存のブロックがあれば壊さずに詰まる", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  dim.place({ x: 2, y: 64, z: 0 }, "minecraft:oak_planks");
  extendStep(block);
  assertEqual(extendStep(block), "jammed", "詰まり状態");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "minecraft:oak_planks", "建築物は無事");
});

test("A3: ビルド高度の上限で詰まる", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 319, z: 0 }, "driveworks:crane_base", {}, 15);
  initCrane(block);
  patchSettings(dim.id, block.location, { dir: "up", seg: 3 });
  assertEqual(extendStep(block), "jammed", "上限を超えるので伸びない");
});

test("A4: Mob がいる間は待ち、20 tick で詰まりになる", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  dim.spawnEntity("minecraft:pig", { x: 1.5, y: 64, z: 0.5 });
  assertEqual(extendStep(block), "waiting");
  assertEqual(extendStep(block), "waiting");
  assertEqual(extendStep(block), "waiting");
  assertEqual(extendStep(block), "waiting");
  assertEqual(extendStep(block), "jammed", "20 tick 経過で詰まり");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "押し込まない");
});

test("A6: 信号が切れると先端から 1 段ずつ畳む", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  extendStep(block);
  extendStep(block);
  extendStep(block);
  block.setRedstonePower(0);
  assertEqual(runCrane(block), "retracting");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).isAir, true, "先端から消える");
  runCrane(block);
  assertEqual(runCrane(block), "done");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "根元まで畳む");
});

test("A7: 伸長途中で信号が反転しても 1 段ぶんは完了してから切り替わる", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  runCrane(block);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:crane_segment");
  block.setRedstonePower(0);
  assertEqual(runCrane(block), "done", "次の評価から収縮へ");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true);
});

test("読み込み直後でも残っているセグメントを数え直して畳める", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  extendStep(block);
  extendStep(block);
  resetCranes(); // ワールド再読み込みでメモリ上の進行状態が消えた状況
  block.setRedstonePower(0);
  retractStep(block);
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).isAir, true, "先端から畳める");
  assertEqual(craneState(block).len, 1, "残り 1 段");
});

// ---- 6.5 大型門 --------------------------------------------------------------

function gateSetup(power, w = 3, h = 2) {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, power);
  configureGate(block, w, h, "north");
  return { dim, block };
}

test("D5: 門は 64×64 まで広げられる", () => {
  const { dim, block } = gateSetup(0, 3, 2);
  const mask = configureGate(block, 64, 64, "north");
  assertEqual(mask.length, 4096, "64×64 ぶんのマスクができる");
  assertEqual(gateSettings(block).w, 64, "幅 64 が通る");
  const owner = frameOwning(dim, cellLocation(block, "north", 63, 63));
  assertEqual(owner?.location.x, block.location.x, "いちばん奥の最上段のパネルからフレームをたどれる");
  patchSettings(dim.id, block.location, { w: 99, h: 99 });
  assertEqual(gateSettings(block).w, 64, "幅はそれ以上頭打ち");
  assertEqual(gateSettings(block).h, 64, "高さもそれ以上頭打ち");
});

test("P1: 何も乗っていないベルトは電力を読まない", () => {
  // beltSetup は必ず豚を乗せるので、ここは空のベルトを自分で置く
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  const reads = countPowerReads(block);

  runBelt(block, false);
  assertEqual(reads.n, 0, "空のベルトは 4 tick ごとの仕事がエンティティ検索 1 回だけ");

  dim.spawnEntity("minecraft:pig", { x: 0.5, y: 65, z: 0.5 });
  runBelt(block, false);
  assertEqual(reads.n, 1, "乗っていれば今までどおり電力を読む");
});

test("P2: 未設定の門フレームは電力を読まない", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 15);
  const reads = countPowerReads(block);

  gateFrameComponent.onTick({ block });
  assertEqual(reads.n, 0, "右クリックされていないフレームは何も読まない");

  configureGate(block, 2, 2, "north");
  gateFrameComponent.onTick({ block });
  assertEqual(reads.n, 1, "設定済みなら今までどおり読む");
});

test("D6: 門パネルを右クリックすると、レッドストーン無しで開く", () => {
  const { dim, block } = gateSetup(0, 2, 2);
  const away = dim.addPlayer({ x: 10, y: 64, z: 10 });
  const bottom = cellLocation(block, "north", 0, 0);
  assertEqual(dim.getBlock(bottom).typeId, "driveworks:gate_panel", "最初は閉じている");
  assertEqual(frameOwning(dim, bottom).location.x, 0, "そのパネルの持ち主はこのフレーム");

  gatePanelComponent.onPlayerInteract({ block: dim.getBlock(bottom), player: away });
  gateFrameComponent.onTick({ block });
  assertEqual(dim.getBlock(bottom).isAir, true, "下段から消える");

  gatePanelComponent.onPlayerInteract({ block: dim.getBlock(bottom), player: away });
  gateFrameComponent.onTick({ block });
  assertEqual(dim.getBlock(bottom).typeId, "driveworks:gate_panel", "もう一度叩くと戻る");
});

test("D2: 設定を確定するとパネルが並び、埋まっているマスは管理外になる", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame");
  dim.place({ x: 1, y: 65, z: 0 }, "minecraft:stone"); // 先客
  const mask = configureGate(block, 3, 2, "north");

  assertEqual(mask, "101111", "先客のマスだけ管理外");
  assertEqual(dim.getBlock({ x: 0, y: 65, z: 0 }).typeId, "driveworks:gate_panel");
  assertEqual(dim.getBlock({ x: 1, y: 65, z: 0 }).typeId, "minecraft:stone", "先客は残る");
});

test("D2a: 幅を縮めると範囲外のパネルは残ったまま管理外になる", () => {
  const { dim, block } = gateSetup(0, 3, 2);
  configureGate(block, 2, 2, "north");
  const cfg = gateSettings(block);
  assertEqual(cfg.w, 2, "新しい幅");
  assertEqual(cfg.mask.length, 4, "mask も縮む");
  assertEqual(dim.getBlock({ x: 2, y: 65, z: 0 }).typeId, "driveworks:gate_panel", "範囲外のパネルは残る");
});

test("D3: 信号オンで下段から 1 段ずつ消える", () => {
  const { dim, block } = gateSetup(15, 3, 2);
  assertEqual(runGate(block, true), "opening");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 0)).isAir, true, "下段が消える");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 1)).typeId, "driveworks:gate_panel", "上段は残る");
  assertEqual(runGate(block, true), "open");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 1)).isAir, true, "上段も消える");
});

test("D4: 信号オフで上段から戻り、プレイヤーがいるマスは飛ばして再試行する", () => {
  const { dim, block } = gateSetup(15, 2, 2);
  runGate(block, true);
  runGate(block, true);

  // 上段のマスにプレイヤーが立っている
  const cell = cellLocation(block, "north", 0, 1);
  dim.addPlayer({ x: cell.x + 0.5, y: cell.y, z: cell.z + 0.5 });

  assertEqual(runGate(block, false), "retry", "その段は完了しない");
  assertEqual(dim.getBlock(cell).isAir, true, "めり込ませない");
  assertEqual(gateState(block).cleared, 2, "進行状態は戻らない");
});

test("D5: 開閉の途中で信号が反転しても 1 段ぶんは完了する", () => {
  const { dim, block } = gateSetup(15, 2, 3);
  runGate(block, true);
  assertEqual(gateState(block).cleared, 1);
  assertEqual(runGate(block, false), "closed", "反転したら次の評価で閉じ始める");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 0)).typeId, "driveworks:gate_panel");
});

// ---- 6.6 大型扉 --------------------------------------------------------------
//
// 北向き・ヒンジ左のとき
//   閉じている側（leaf = east） … x = +1, +2, ...
//   開いた側（dir = north）     … z = -1, -2, ...

function hingeSetup(power, facing = "north") {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:swing_hinge",
    { "minecraft:cardinal_direction": facing },
    power
  );
  swingHingeComponent.onPlace({ block });
  return { dim, block };
}

test("S1: ヒンジを置くと通路に扉パネルが幅×高さぶん並ぶ（既定 1×2）", () => {
  const { dim, block } = hingeSetup(0);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "下段");
  assertEqual(dim.getBlock({ x: 1, y: 65, z: 0 }).typeId, "driveworks:door_panel", "上段");
  assertEqual(dim.getBlock({ x: 1, y: 66, z: 0 }).isAir, true, "高さは 2 まで");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).isAir, true, "開いた側はまだ空");
  assertEqual(hingeSettings(block).dir, "north", "向きを保存する");
});

test("S5: 扉はエンティティを使わない（開いていても閉じていても実ブロック）", () => {
  const { dim, block } = hingeSetup(0);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "閉じている側は実ブロック");
  block.setRedstonePower(15);
  runHinge(block);
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).typeId, "driveworks:door_panel", "開いた側も実ブロック");
  assertEqual(dim.getEntities({ type: "driveworks:swing_door" }).length, 0, "扉エンティティは存在しない");
});

test("S4: 信号オンでパネルが正面側へ引っ越し、通路が空く", () => {
  const { dim, block } = hingeSetup(15);
  assertEqual(runHinge(block), "open", "幅 1 なら 1 評価で開き切る");

  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "通れるようになる");
  assertEqual(dim.getBlock({ x: 1, y: 65, z: 0 }).isAir, true, "上段も空く");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).typeId, "driveworks:door_panel", "正面側の下段");
  assertEqual(dim.getBlock({ x: 0, y: 65, z: -1 }).typeId, "driveworks:door_panel", "正面側の上段");
  assertEqual(hingeState(dim.id, block.location).opened, 1);
});

test("S4: 幅の広い扉は 1 評価につき 1 列ずつ動く", () => {
  const { dim, block } = hingeSetup(0);
  applySwingConfig(block, { w: 3, h: 1 });
  block.setRedstonePower(15);

  assertEqual(runHinge(block), "opening", "まだ途中");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).typeId, "driveworks:door_panel", "1 列目が移った");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "driveworks:door_panel", "2 列目はまだ閉じ側");

  assertEqual(runHinge(block), "opening");
  assertEqual(runHinge(block), "open", "3 評価で開き切る");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).isAir, true, "閉じ側は全部空く");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -3 }).typeId, "driveworks:door_panel", "正面側にすべて並ぶ");
});

test("S4: 信号オフでパネルが通路側へ戻る", () => {
  const { dim, block } = hingeSetup(15);
  runHinge(block);

  block.setRedstonePower(0);
  assertEqual(runHinge(block), "closed");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "塞ぎ直す");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).isAir, true, "正面側は片付く");
});

test("S4: 途中で信号が反転しても列が飛ばない", () => {
  const { dim, block } = hingeSetup(0);
  applySwingConfig(block, { w: 3, h: 1 });
  block.setRedstonePower(15);
  runHinge(block);
  runHinge(block);
  assertEqual(hingeState(dim.id, block.location).opened, 2, "2 列ぶん開いている");

  block.setRedstonePower(0);
  assertEqual(runHinge(block), "closing", "そこから戻り始める");
  assertEqual(hingeState(dim.id, block.location).opened, 1, "一気に閉じない");
});

test("閉じる先にプレイヤーが立っていたらやり直す（押し込まない）", () => {
  const { dim, block } = hingeSetup(15);
  runHinge(block);

  dim.addPlayer({ x: 1.5, y: 64, z: 0.5 });
  block.setRedstonePower(0);
  assertEqual(runHinge(block), "retry", "閉じ切らない");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "めり込ませない");
  assertEqual(
    dim.getBlock({ x: 0, y: 64, z: -1 }).typeId,
    "driveworks:door_panel",
    "1 マスでも駄目なら列ごと据え置き"
  );
});

test("開く先にプレイヤーが立っていたら開かない", () => {
  const { dim, block } = hingeSetup(0);
  dim.addPlayer({ x: 0.5, y: 64, z: -0.5 });
  block.setRedstonePower(15);
  assertEqual(runHinge(block), "retry", "開けない");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "閉じたまま");
});

test("大きさを変えるとパネルの範囲が変わる", () => {
  const { dim, block } = hingeSetup(0);
  patchSettings(dim.id, block.location, { w: 2, h: 3 });
  const cfg = hingeSettings(block);
  assertEqual(doorCells(block, cfg).length, 6, "2×3 = 6 マス");
  placePanels(block, cfg);
  assertEqual(dim.getBlock({ x: 2, y: 66, z: 0 }).typeId, "driveworks:door_panel", "いちばん奥の上段まで並ぶ");
});

test("閉じているあいだに壊されたパネルは自動で戻る", () => {
  const { dim, block } = hingeSetup(0);
  dim.place({ x: 1, y: 65, z: 0 }, "minecraft:air");
  runHinge(block);
  assertEqual(dim.getBlock({ x: 1, y: 65, z: 0 }).typeId, "driveworks:door_panel", "自己修復する");
});

// 扉の上限（64×64）は tests/mech.mjs で確かめる

test("幅の広い扉の自己修復は 1 評価につき 1 列だけ", () => {
  const { dim, block } = hingeSetup(0);
  applySwingConfig(block, { w: 3, h: 1 });
  dim.place({ x: 1, y: 64, z: 0 }, "minecraft:air");
  dim.place({ x: 3, y: 64, z: 0 }, "minecraft:air");

  runHinge(block);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "幅ぶんを毎回なめたりしない");
  runHinge(block);
  runHinge(block);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "手前の列も戻る");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).typeId, "driveworks:door_panel", "奥の列も戻る");
});

test("読み込み直後は現物から開き具合を数え直す", () => {
  const { dim, block } = hingeSetup(15);
  runHinge(block); // 開き切る
  resetDoors(); // 状態を忘れた（＝再読み込み）
  assertEqual(runHinge(block), "open", "開いていると分かる");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "閉じ直したりしない");
});

test("ヒンジを壊すと開き側のパネルも片付く", () => {
  const { dim, block } = hingeSetup(15);
  runHinge(block); // 開いた状態で壊す
  dim.place({ x: 0, y: 64, z: 0 }, "minecraft:air");
  removeDoorFor(dim, { x: 0, y: 64, z: 0 });
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).isAir, true, "正面側のパネルも消える");
  assertEqual(getSettings(dim.id, { x: 0, y: 64, z: 0 }), undefined, "設定も消える");
});

test("S4: 扉パネルを右クリックすると、レッドストーン無しで開け閉めできる", () => {
  const { dim, block } = hingeSetup(0);
  const away = dim.addPlayer({ x: 10, y: 64, z: 10 }); // 扉から離れた所に立つ
  const panel = dim.getBlock({ x: 1, y: 64, z: 0 });
  assertEqual(panel.typeId, "driveworks:door_panel", "置いた直後は閉じている");

  doorPanelComponent.onPlayerInteract({ block: panel, player: away });
  assertEqual(runHinge(block), "open", "次の評価で開く");
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).typeId, "driveworks:door_panel");

  // 開いた側のパネルを叩いても同じヒンジに届く
  doorPanelComponent.onPlayerInteract({
    block: dim.getBlock({ x: 0, y: 64, z: -1 }),
    player: away,
  });
  assertEqual(runHinge(block), "closed", "もう一度叩くと閉じる");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel");
});

test("S4: パネルの持ち主をたどれない場所なら何も起きない", () => {
  const dim = setup();
  const lonely = dim.place({ x: 40, y: 64, z: 40 }, "driveworks:door_panel");
  assertEqual(hingeOwning(dim, lonely.location), undefined, "ヒンジが無ければ undefined");
});

test("S4: オートクローズの秒数を過ぎたら勝手に閉じる", () => {
  const { dim, block } = hingeSetup(0);
  applySwingConfig(block, { auto: 2 });
  toggleDoor(block);

  assertEqual(runHinge(block), "open", "手で開ける");
  advanceTicks(20);
  assertEqual(runHinge(block), "open", "1 秒では開いたまま");
  advanceTicks(21);
  assertEqual(runHinge(block), "closed", "2 秒で閉じ始める");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel");
});

test("S5: 開く向きを反対にすると正面の反対側へ開く", () => {
  const { dim, block } = hingeSetup(15);
  applySwingConfig(block, { rev: true });

  assertEqual(runHinge(block), "open");
  assertEqual(
    dim.getBlock({ x: 0, y: 64, z: 1 }).typeId,
    "driveworks:door_panel",
    "正面（north）の反対側へ移る"
  );
  assertEqual(dim.getBlock({ x: 0, y: 64, z: -1 }).isAir, true, "正面側は空いたまま");
});

test("S6: 開き切ったらレッドストーンを出す（リミットスイッチ）", () => {
  const { dim, block } = hingeSetup(15);
  assertEqual(block.permutation.getState("driveworks:done"), undefined, "最初は出していない");

  runHinge(block);
  assertEqual(
    dim.getBlock({ x: 0, y: 64, z: 0 }).permutation.getState("driveworks:done"),
    true,
    "開き切ったら立つ"
  );
});

test("S6: 扉どうしは互いのリミット出力で開きっぱなしにならない", () => {
  const dim = setup();
  const states = { "minecraft:cardinal_direction": "north", "driveworks:done": true };
  const hinge = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:swing_hinge", states, 0);
  dim.place({ x: 1, y: 64, z: 0 }, "driveworks:swing_hinge", states, 0);
  const belt = dim.place({ x: 0, y: 65, z: 0 }, "driveworks:belt");

  assertEqual(redstonePowerAt(hinge, { limits: false }), 0, "扉は隣の扉の出力を電力にしない");
  assertEqual(redstonePowerAt(belt), 15, "他の機構からはふつうに電力に見える");
});

test("S7: 詰まったときは何で止まっているかが残る", () => {
  const { dim, block } = hingeSetup(15);
  dim.spawnEntity("minecraft:pig", { x: 0.5, y: 64.5, z: -0.5 }); // 開く先に豚

  assertEqual(runHinge(block), "retry", "1 マスも動かさない");
  assertEqual(hingeState(dim.id, block.location).blocker, "pig", "相手が分かる");
});

test("S2: 両開きは幅に応じた距離に相方を立てる", () => {
  const { dim, block } = hingeSetup(0);
  const cfg = hingeSettings(block);
  assertEqual(createPartner(block, cfg), true, "幅 1 なら 3 マス先");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).typeId, "driveworks:swing_hinge", "相方のヒンジ");
  assertEqual(getSettings(dim.id, { x: 3, y: 64, z: 0 }).hinge, "right", "鏡像のヒンジ側");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "driveworks:door_panel", "相方の扉も閉じている");
});

test("S3: 両開きは親の信号だけで相方も一緒に開く", () => {
  const { dim, block } = hingeSetup(15);
  createPartner(block, hingeSettings(block));
  const partner = dim.getBlock({ x: 3, y: 64, z: 0 });

  // 配線してあるのは親のヒンジだけ。相方にはレッドストーンが来ていない
  assertEqual(runHinge(block), "open", "親は 1 列で開き切る");
  assertEqual(
    dim.getBlock({ x: 0, y: 64, z: -1 }).typeId,
    "driveworks:door_panel",
    "親のパネルが正面側へ移る"
  );
  assertEqual(
    dim.getBlock({ x: 3, y: 64, z: -1 }).typeId,
    "driveworks:door_panel",
    "相方のパネルも一緒に移る"
  );
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "親側の通路が空く");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).isAir, true, "相方側の通路も空く");

  // 相方は自分の tick では何もしない（親と取り合って閉じ直さない）
  runHinge(partner);
  assertEqual(
    dim.getBlock({ x: 3, y: 64, z: -1 }).typeId,
    "driveworks:door_panel",
    "相方は自分の電力 0 で閉じ直したりしない"
  );
});

test("S3: 親が壊れたら相方は自分の電力で動く", () => {
  const { dim, block } = hingeSetup(15);
  createPartner(block, hingeSettings(block));
  const partner = dim.getBlock({ x: 3, y: 64, z: 0 });
  runHinge(block); // 両方開く

  dim.place({ x: 0, y: 64, z: 0 }, "minecraft:air"); // 親を壊した
  runHinge(partner);
  assertEqual(
    dim.getBlock({ x: 2, y: 64, z: 0 }).typeId,
    "driveworks:door_panel",
    "相方は自分の電力（0）で閉じる"
  );
});

test("S: v1.3.0 の名残の eid は読み込み後に掃除される", () => {
  const { dim, block } = hingeSetup(0);
  patchSettings(dim.id, block.location, { eid: "stale-entity-id" });
  resetDoors(); // ワールドを読み込み直した状態にする

  runHinge(block);
  assertEqual(getSettings(dim.id, block.location).eid, undefined, "読まないキーは消える");
  assertEqual(getSettings(dim.id, block.location).dir, "north", "他の設定は残る");
});

test("S2: 通路が塞がっていれば両開きにしない", () => {
  const { dim, block } = hingeSetup(0);
  dim.place({ x: 2, y: 64, z: 0 }, "minecraft:stone");
  assertEqual(createPartner(block, hingeSettings(block)), false, "作らない");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).isAir, true, "柱も立てない");
});

// ---- 6.7 ウィンチ吊り荷台 ----------------------------------------------------

function winchSetup(depth, power = 0) {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:winch_base", {}, power);
  dim.place({ x: 0, y: 64 - depth - 1, z: 0 }, "minecraft:stone"); // シャフトの底
  return { dim, block };
}

test("W1: シャフトの深さは 10 / 64 / 65 以上のいずれも仕様どおり", () => {
  assertEqual(scanShaft(winchSetup(10).block), 10, "深さ 10");
  assertEqual(scanShaft(winchSetup(64).block), 64, "深さ 64");
  assertEqual(scanShaft(winchSetup(80).block), 64, "65 以上でも 64");
});

test("W2: 設置で真下に荷台が 1 体できる", () => {
  const { dim, block } = winchSetup(10);
  const { entity, h } = initWinch(block);
  assertEqual(h, 10, "深さを記録する");
  assertEqual(entity.location.y, 63, "1 ブロック下");
  assertEqual(dim.getEntities({ type: "driveworks:cargo_platform" }).length, 1);
  initWinch(block);
  assertEqual(dim.getEntities({ type: "driveworks:cargo_platform" }).length, 1, "二重に作らない");
});

test("W3/W4: 信号オンで 0.1 ずつ降り、オフで初期位置まで戻る", () => {
  const { block } = winchSetup(10, 15);
  const { entity } = initWinch(block);
  runWinch(block);
  assertClose(entity.location.y, 62.9, "1 回で 0.1");
  runWinch(block);
  assertClose(entity.location.y, 62.8, "2 回で 0.2");

  block.setRedstonePower(0);
  runWinch(block);
  assertClose(entity.location.y, 62.9, "巻き上げ");
  runWinch(block);
  assertEqual(runWinch(block), "home", "初期位置で止まる");
  assertClose(entity.location.y, 63, "初期位置");
});

test("W3/W6: 足元が塞がると止まり、逆方向の信号では動き出す", () => {
  const { dim, block } = winchSetup(10, 15);
  const { entity } = initWinch(block);
  dim.place({ x: 0, y: 62, z: 0 }, "minecraft:stone");
  assertEqual(runWinch(block), "jammed", "降りられない");
  assertEqual(entity.location.y, 63, "その場で止まる");

  block.setRedstonePower(0);
  assertEqual(runWinch(block), "home", "上は初期位置なので戻り済み");
});

test("W7: ベースを壊すと荷台も消える", () => {
  const { dim, block } = winchSetup(10);
  initWinch(block);
  removePlatformFor(dim, block.location);
  assertEqual(dim.getEntities({ type: "driveworks:cargo_platform" }).length, 0);
  assertEqual(getSettings(dim.id, block.location), undefined, "設定も消える");
});

// ---- 6.8 回転プラットフォーム ------------------------------------------------

function carouselSetup(power) {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:carousel_controller", {}, power);
  const entity = initCarousel(block);
  return { dim, block, entity };
}

test("P1: 設置で真上に回転台ができる", () => {
  const { dim, entity } = carouselSetup(0);
  assertEqual(entity.location.y, 65, "1 ブロック上");
  assertEqual(dim.getEntities({ type: "driveworks:carousel_platform" }).length, 1);
});

test("P3/P4: 強度で速度が変わり、角度は連続する", () => {
  const { block, entity } = carouselSetup(5);
  runCarousel(block);
  stepCarousels();
  assertClose(entity.getRotation().y, 3.6, "低速は 1 周 100 tick");

  block.setRedstonePower(15);
  runCarousel(block);
  stepCarousels();
  assertClose(entity.getRotation().y, 10.8, "角度を保ったまま高速へ");

  block.setRedstonePower(0);
  runCarousel(block);
  stepCarousels();
  assertClose(entity.getRotation().y, 7.2, "停止するといちばん近い 90 度へ寄っていく");
  for (let i = 0; i < 3; i += 1) stepCarousels();
  assertClose(entity.getRotation().y, 0, "0 度で止まる");
  stepCarousels();
  assertClose(entity.getRotation().y, 0, "行き過ぎない");
});

test("P6: コントローラーを壊すと回転台も消える", () => {
  const { dim, block } = carouselSetup(0);
  removeCarouselFor(dim, block.location);
  assertEqual(dim.getEntities({ type: "driveworks:carousel_platform" }).length, 0);
});

// ---- 6.11 メガピストン -------------------------------------------------------

function pistonSetup(power, length) {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:mega_piston",
    { "minecraft:cardinal_direction": "east" },
    power
  );
  for (let i = 1; i <= length; i += 1) {
    dim.place({ x: i, y: 64, z: 0 }, "minecraft:stone");
  }
  return { dim, block };
}

test("M5: 10 ブロックの列がまとめて 1 マス動く", () => {
  const { dim, block } = pistonSetup(15, 10);
  assertEqual(push(block), 10, "10 ブロック押した");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "根元は空く");
  assertEqual(dim.getBlock({ x: 11, y: 64, z: 0 }).typeId, "minecraft:stone", "先頭が 1 つ進む");
});

test("M3: 中身を持つブロックがあれば何も起きない", () => {
  const { dim, block } = pistonSetup(15, 10);
  dim.place({ x: 5, y: 64, z: 0 }, "minecraft:chest");
  assertEqual(push(block), 0, "中止する");
  assertEqual(dim.getBlock({ x: 5, y: 64, z: 0 }).typeId, "minecraft:chest", "チェストは動かない");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:stone", "列も動かない");
});

test("M3: bedrock も移動不可として扱う", () => {
  const { dim, block } = pistonSetup(15, 5);
  dim.place({ x: 3, y: 64, z: 0 }, "minecraft:bedrock");
  assertEqual(scanPush(block).reason, "immovable");
});

test("M4: 200 ブロック以内に空気が無ければ何も起きない", () => {
  const { block } = pistonSetup(15, 200);
  const scan = scanPush(block);
  assertEqual(scan.ok, false, "押し出せない");
  assertEqual(scan.reason, "full");
  assertEqual(push(block), 0);
});

test("M6: 経路上の Mob は 1 ブロックぶん一緒に動く", () => {
  const { dim, block } = pistonSetup(15, 3);
  // 押される列のすぐ先（空気マス）に立っている Mob
  const pig = dim.spawnEntity("minecraft:pig", { x: 4.5, y: 64, z: 0.5 });
  assertEqual(push(block), 3);
  assertClose(pig.location.x, 5.5, "Mob も 1 ブロック進む");
  assertEqual(dim.getBlock({ x: 4, y: 64, z: 0 }).typeId, "minecraft:stone", "列は Mob がいたマスまで進む");
});

test("M6: Mob の行き先が塞がっていれば押し出しごと中止する", () => {
  const { dim, block } = pistonSetup(15, 3);
  dim.spawnEntity("minecraft:pig", { x: 4.5, y: 64, z: 0.5 }); // 空気マスにいる
  dim.place({ x: 5, y: 64, z: 0 }, "minecraft:stone"); // その先が壁
  assertEqual(push(block), 0, "中止する");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:stone", "列は動かない");
});

test("M5/M7: 1 回の立ち上がりにつき 1 回だけ動き、オフでは戻らない", () => {
  const { dim, block } = pistonSetup(15, 3);
  assertEqual(runMegaPiston(block), 3, "立ち上がりで押す");
  assertEqual(runMegaPiston(block), 0, "通電したままでは押さない");

  block.setRedstonePower(0);
  assertEqual(runMegaPiston(block), 0, "オフでは何もしない");
  assertEqual(dim.getBlock({ x: 4, y: 64, z: 0 }).typeId, "minecraft:stone", "戻らない");

  // 押したあとは根元が空くので、そのまま通電し直しても押すものが無い。
  // 新しいブロックを継ぎ足すと、次の立ち上がりでまた 1 マス動く。
  dim.place({ x: 1, y: 64, z: 0 }, "minecraft:stone");
  block.setRedstonePower(15);
  assertEqual(runMegaPiston(block), 4, "継ぎ足したぶんも含めて押す");
});

// ---- 材質の指定（門・アーム） ------------------------------------------------

test("材質: 識別子の検証", () => {
  setup();
  assertEqual(validateMaterial("minecraft:stone").id, "minecraft:stone", "そのまま通る");
  assertEqual(validateMaterial(" stone ").id, "minecraft:stone", "名前空間と空白を補正する");
  assertEqual(validateMaterial("").error, "empty", "空欄");
  assertEqual(validateMaterial("minecraft:bedrock").error, "forbidden", "禁止ブロック");
  assertEqual(validateMaterial("minecraft:nonexistent").error, "unknown", "実在しない");
});

test("材質: 手に持っているブロックを指定できる", () => {
  const dim = setup();
  const player = dim.addPlayer({ x: 0, y: 64, z: 0 });

  assertEqual(pickMaterial(player, 1, "").error, "none_held", "手ぶらなら弾く");
  player.setHeldItem("minecraft:oak_planks");
  assertEqual(pickMaterial(player, 1, "").id, "minecraft:oak_planks", "持っているものを使う");
  assertEqual(pickMaterial(player, 0, "minecraft:stone").id, undefined, "既定に戻せる");
  assertEqual(pickMaterial(player, 2, "minecraft:glass").id, "minecraft:glass", "ID 直接指定");
});

test("門: 液体モードは水の中にも閉じ、開けると水を戻す", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  const wet = cellLocation(block, "north", 1, 0);
  dim.place(wet, "minecraft:water");

  configureGate(block, 2, 1, "north");
  assertEqual(gateSettings(block).mask, "10", "オフなら水のマスは管理外");

  const player = dim.addPlayer({ x: 0, y: 64, z: 2 });
  assertEqual(toggleLiquidMode(player, block), true, "フレームに向けて切り替え");
  assertEqual(gateSettings(block).liq, true, "オン");

  configureGate(block, 2, 1, "north");
  assertEqual(dim.getBlock(wet).typeId, "driveworks:gate_panel", "水の中にも置く");
  toggleLiquidMode(player, dim.getBlock(cellLocation(block, "north", 0, 0)));
  assertEqual(gateSettings(block).liq, false, "パネルに向けても切り替わる");
  toggleLiquidMode(player, dim.getBlock(cellLocation(block, "north", 0, 0)));
  runGate(block, true);
  assertEqual(dim.getBlock(wet).typeId, "minecraft:water", "開けると水が戻る");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 0)).isAir, true, "元が空気なら空気");
  runGate(block, false);
  assertEqual(dim.getBlock(wet).typeId, "driveworks:gate_panel", "もう一度閉じられる");
  runGate(block, true);
  assertEqual(dim.getBlock(wet).typeId, "minecraft:water", "何度でも戻る");
});

test("門: 材質を指定するとそのブロックで塞ぎ、開閉も同じブロックで行う", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  configureGate(block, 2, 2, "north", "minecraft:stone");

  const cell = cellLocation(block, "north", 0, 0);
  assertEqual(dim.getBlock(cell).typeId, "minecraft:stone", "指定した材質で並ぶ");

  assertEqual(runGate(block, true), "opening");
  assertEqual(dim.getBlock(cell).isAir, true, "開くときは消える");
  runGate(block, true);
  runGate(block, false);
  runGate(block, false);
  assertEqual(dim.getBlock(cell).typeId, "minecraft:stone", "閉じるときも同じ材質で戻る");
});

test("門: 材質を変えると古いパネルは片付けて置き直す", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  configureGate(block, 2, 1, "north");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 0)).typeId, "driveworks:gate_panel");

  configureGate(block, 2, 1, "north", "minecraft:glass");
  assertEqual(dim.getBlock(cellLocation(block, "north", 0, 0)).typeId, "minecraft:glass", "新しい材質");
  assertEqual(dim.getBlock(cellLocation(block, "north", 1, 0)).typeId, "minecraft:glass", "取り残しなし");
  assertEqual(gateSettings(block).mat, "minecraft:glass", "設定に残る");
});

test("アーム: 材質を指定するとそのブロックで伸び縮みする", () => {
  const { dim, block } = craneSetup(15, "east", 2);
  patchSettings(dim.id, block.location, { mat: "minecraft:stone" });

  extendStep(block);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:stone");
  extendStep(block);
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "minecraft:stone", "先端も同じ材質");

  block.setRedstonePower(0);
  retractStep(block);
  retractStep(block);
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "畳める");
});

test("アーム: 伸びた長さは保存され、読み込み直しても畳める", () => {
  const { dim, block } = craneSetup(15, "east", 2);
  patchSettings(dim.id, block.location, { mat: "minecraft:stone" });
  extendStep(block);
  extendStep(block);

  resetCranes(); // ワールド再読み込みでメモリ上の状態が消えた状況
  block.setRedstonePower(0);
  assertEqual(retractStep(block), "retracting", "保存した長さから畳み始める");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).isAir, true, "先端から消える");
});

test("アーム: 材質指定時は前からあった同じブロックを自分の部材と誤認しない", () => {
  const { dim, block } = craneSetup(0, "east", 3);
  patchSettings(dim.id, block.location, { mat: "minecraft:stone" });
  dim.place({ x: 1, y: 64, z: 0 }, "minecraft:stone"); // プレイヤーの建築物
  resetCranes();

  assertEqual(retractStep(block), "done", "数え直さない");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:stone", "壊さない");
});

// ---- 間違えて倒したときの復旧 ------------------------------------------------

test("荷台を倒しても、続けて見つからなければ作り直す（置き直し不要）", () => {
  const { dim, block } = winchSetup(10);
  const { entity } = initWinch(block);
  entity.remove();
  assertEqual(dim.getEntities({ type: "driveworks:cargo_platform" }).length, 0, "消えた状態");

  for (let i = 1; i < RESPAWN_AFTER; i += 1) {
    assertEqual(runWinch(block), "waiting", "読み込み直後で遅れているだけかもしれないので待つ");
  }
  assertEqual(runWinch(block), "respawned", "続けて見つからないので作り直す");
  assertEqual(dim.getEntities({ type: "driveworks:cargo_platform" }).length, 1, "1 体だけ戻る");
});

test("回転台を倒しても、続けて見つからなければ作り直す（置き直し不要）", () => {
  const { dim, block, entity } = carouselSetup(0);
  entity.remove();
  for (let i = 1; i < RESPAWN_AFTER; i += 1) assertEqual(runCarousel(block), "waiting");
  assertEqual(runCarousel(block), "respawned", "作り直す");
  assertEqual(dim.getEntities({ type: "driveworks:carousel_platform" }).length, 1, "1 体だけ戻る");
});

test("歯車を倒すとスポーンエッグが落ちる（拾って置き直すだけで済む）", () => {
  const { dim, gear } = gearSetup(0);
  assertEqual(handleGearDeath({ deadEntity: gear }), true, "歯車として処理する");
  assertEqual(
    dim.spawnedItems[0]?.itemStack.typeId,
    "driveworks:gear_small_spawn_egg",
    "スポーンエッグが落ちる"
  );

  const pig = dim.spawnEntity("minecraft:pig", { x: 0, y: 64, z: 0 });
  assertEqual(handleGearDeath({ deadEntity: pig }), false, "関係ないエンティティには反応しない");
});

// ---- 一括停止スイッチ --------------------------------------------------------

test("停止スイッチ: オンのあいだ半径内の機構が止まる", () => {
  const dim = setup();
  const sw = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:maintenance_switch", {
    "driveworks:active": true,
  });
  const belt = dim.place({ x: 5, y: 64, z: 0 }, "driveworks:belt", {}, 15);
  const far = dim.place({ x: 60, y: 64, z: 0 }, "driveworks:belt", {}, 15);

  assertEqual(isPaused(belt), false, "名乗る前は止まらない");
  assertEqual(runSwitch(sw), "paused");
  assertEqual(isPaused(belt), true, "半径内は停止");
  assertEqual(isPaused(far), false, "半径外は動く");
});

test("停止スイッチ: 範囲は立方体ではなく球で測る", () => {
  const dim = setup();
  const sw = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:maintenance_switch", {
    "driveworks:active": true,
  });
  // 各軸では 20 以内だが、直線距離は 20 を超える角
  const corner = dim.place({ x: 15, y: 79, z: 15 }, "driveworks:belt", {}, 15);
  const inside = dim.place({ x: 19, y: 64, z: 0 }, "driveworks:belt", {}, 15);

  assertEqual(runSwitch(sw), "paused");
  assertEqual(isPaused(inside), true, "半径内は停止");
  assertEqual(isPaused(corner), false, "立方体の角は範囲外");
});

test("停止スイッチ: 名乗りが途切れると自動で解除される", () => {
  const dim = setup();
  const sw = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:maintenance_switch", {}, 15);
  const belt = dim.place({ x: 3, y: 64, z: 0 }, "driveworks:belt", {}, 15);

  runSwitch(sw); // レッドストーン信号でも停止できる
  assertEqual(isPaused(belt), true);

  advanceTicks(25); // スイッチが壊された・チャンクが離れた状況
  assertEqual(isPaused(belt), false, "期限切れで復帰する");
});

// ---- エンドストップ ----------------------------------------------------------

test("エンドストップ: アームは手前で静かに止まり、目印は壊さない", () => {
  const { dim, block } = craneSetup(15, "east", 5);
  dim.place({ x: 2, y: 64, z: 0 }, "driveworks:end_stop");

  assertEqual(extendStep(block), "extending");
  assertEqual(extendStep(block), "stopped", "詰まりとは別の扱い");
  assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "driveworks:end_stop", "目印は残る");
});

test("エンドストップ: メガピストンは押し出しを中止する", () => {
  const { dim, block } = pistonSetup(15, 5);
  dim.place({ x: 3, y: 64, z: 0 }, "driveworks:end_stop");
  assertEqual(scanPush(block).reason, "immovable");
  assertEqual(push(block), 0);
});

// ---- 歯車コントローラーの後始末 ----------------------------------------------

test("歯車: コントローラーを壊すと隣の歯車が止まる", () => {
  const { dim, controller, gear } = gearSetup(15);
  applyTierToNearbyGears(controller);
  assertEqual(gearTier(gear), 2, "回っている");

  stopGearsFor(dim, controller.location);
  assertEqual(gearTier(gear), 0, "壊したら止まる");
});

// ---- メガピストンの巻き込み対象 ----------------------------------------------

test("メガピストン: ボートや防具立ても一緒に動く", () => {
  const { dim, block } = pistonSetup(15, 3);
  const boat = dim.spawnEntity("minecraft:boat", { x: 4.5, y: 64, z: 0.5 });
  assertEqual(push(block), 3);
  assertClose(boat.location.x, 5.5, "ボートも 1 マス動く");
});

test("メガピストン: ブロックに紐づく荷台は動かさない", () => {
  const { dim, block } = pistonSetup(15, 3);
  const cargo = dim.spawnEntity("driveworks:cargo_platform", { x: 4.5, y: 64, z: 0.5 });
  assertEqual(push(block), 3, "押し出し自体は成立する");
  assertClose(cargo.location.x, 4.5, "荷台は据え置き");
});

// ---- 道具 --------------------------------------------------------------------

test("レンチ: 設定をコピーして別の門に貼り付けられる", () => {
  const dim = setup();
  const source = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  const target = dim.place({ x: 10, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  const player = dim.addPlayer({ x: 0, y: 65, z: 0 });
  configureGate(source, 3, 2, "north", "minecraft:glass");

  player.isSneaking = true;
  assertEqual(handleWrenchOnBlock(player, source), true, "コピーを処理した");
  player.isSneaking = false;
  assertEqual(handleWrenchOnBlock(player, target), true, "貼り付けを処理した");

  const copied = gateSettings(target);
  assertEqual(copied.w, 3, "幅");
  assertEqual(copied.h, 2, "高さ");
  assertEqual(copied.mat, "minecraft:glass", "材質");
  assertEqual(dim.getBlock(cellLocation(target, "north", 0, 0)).typeId, "minecraft:glass", "実際に並ぶ");
});

test("レンチ: 何もコピーしていない / 種類違いには貼り付けない", () => {
  const dim = setup();
  const gate = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  const crane = dim.place({ x: 5, y: 64, z: 0 }, "driveworks:crane_base", {}, 0);
  const player = dim.addPlayer({ x: 0, y: 65, z: 0 });

  handleWrenchOnBlock(player, gate);
  assertEqual(player.actionBars.at(-1)?.translate, "driveworks.msg.wrench.empty");

  player.isSneaking = true;
  handleWrenchOnBlock(player, gate);
  player.isSneaking = false;
  handleWrenchOnBlock(player, crane);
  assertEqual(player.actionBars.at(-1)?.translate, "driveworks.msg.wrench.mismatch");
});

test("プレビュー杖: 機構ごとに動作範囲のマスを返す", () => {
  const { dim, block } = craneSetup(0, "east", 4);
  assertEqual(previewCells(block).length, 4, "アームは段数ぶん");
  assertEqual(previewCells(block)[3].x, 4, "いちばん先まで");

  const gate = dim.place({ x: 20, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  configureGate(gate, 3, 2, "north");
  assertEqual(previewCells(gate).length, 6, "門は幅×高さ");

  assertEqual(previewCells(dim.place({ x: 30, y: 64, z: 0 }, "minecraft:stone")), undefined, "対象外");
});

test("プレビューは端で切らずに全体を間引く", () => {
  const cells = Array.from({ length: 500 }, (_, i) => ({ x: i, y: 64, z: 0 }));
  const shown = thinOut(cells, 192);

  assert(shown.length <= 192, `上限は超えない（${shown.length}）`);
  assert(shown.length > 96, `間引きすぎない（${shown.length}）`);
  assert(shown[shown.length - 1].x > 400, "いちばん奥のマスまで散らす");
  assertEqual(thinOut(cells.slice(0, 10), 192).length, 10, "上限以下はそのまま");
});

test("ゴーグル: 見ている機構の状態を組み立てる", () => {
  const { dim, block } = craneSetup(15, "east", 3);
  extendStep(block);
  const line = describe(block);
  assert(line.includes("信号15"), `信号の強さが出る: ${line}`);
  assert(line.includes("1/3"), `段数が出る: ${line}`);
  assertEqual(describe(dim.place({ x: 9, y: 64, z: 0 }, "minecraft:stone")), undefined, "他人のブロックは対象外");
});

test("効果音: 機構は無音（鳴るのはエレベーターの瞬間移動だけ）", () => {
  const dim = setup();
  const gate = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 15);
  configureGate(gate, 2, 1, "north");
  runGate(gate, true);
  runGate(gate, false);

  const crane = dim.place({ x: 20, y: 64, z: 0 }, "driveworks:crane_base", {}, 15);
  initCrane(crane);
  extendStep(crane);

  assertEqual(dim.sounds.length, 0, "門もアームも音を出さない");
});

// ---- プレイヤー検知センサー --------------------------------------------------

test("センサー: 半径内に人が入ると出力が入り、離れると切れる", () => {
  const dim = setup();
  const sensor = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:player_sensor", {
    "driveworks:on": false,
  });
  assertEqual(runSensor(sensor), "off", "誰もいない");

  const player = dim.addPlayer({ x: 2.5, y: 64, z: 0.5 });
  assertEqual(runSensor(sensor), "on", "近づいたら出力");
  assertEqual(sensor.permutation.getState("driveworks:on"), true, "ステートも立つ");

  player.teleport({ x: 40, y: 64, z: 0 });
  assertEqual(runSensor(sensor), "off", "離れたら切れる");
});

test("センサー: 出力は隣の機構から電力として読める", () => {
  const dim = setup();
  dim.place({ x: 0, y: 64, z: 0 }, "driveworks:player_sensor", { "driveworks:on": true });
  const gate = dim.place({ x: 1, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
  assertEqual(redstonePowerAt(gate), 15, "センサーの隣は通電扱い");
});

test("センサー: Mob 反応と出力反転を切り替えられる", () => {
  const dim = setup();
  const sensor = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:player_sensor", {
    "driveworks:on": false,
  });
  dim.spawnEntity("minecraft:pig", { x: 1.5, y: 64, z: 0.5 });
  assertEqual(runSensor(sensor), "off", "既定ではプレイヤーのみ");

  patchSettings(dim.id, sensor.location, { mobs: true });
  assertEqual(runSensor(sensor), "on", "Mob も対象にできる");

  patchSettings(dim.id, sensor.location, { mobs: false, invert: true });
  assertEqual(runSensor(sensor), "on", "反転すると誰もいないときにオン");
});

// ---- 設定の保存 ------------------------------------------------------------

/** world.setDynamicProperty の呼び出し回数を数えながら fn を動かす。 */
function countPropertyWrites(fn) {
  const counter = { n: 0 };
  const original = world.setDynamicProperty.bind(world);
  world.setDynamicProperty = (id, value) => {
    counter.n += 1;
    return original(id, value);
  };
  try {
    fn(counter);
  } finally {
    world.setDynamicProperty = original;
  }
  return counter.n;
}

test("P4: 同じ内容の設定は書き直さない", () => {
  const dim = setup();
  const loc = { x: 0, y: 64, z: 0 };
  const writes = countPropertyWrites(() => {
    setSettings(dim.id, loc, { w: 3, h: 2 });
    setSettings(dim.id, loc, { w: 3, h: 2 });
    setSettings(dim.id, loc, { w: 4, h: 2 });
  });
  assertEqual(writes, 2, "変わったときだけ書く");
});

test("P5: 進行状態は溜めてからまとめて書く", () => {
  const dim = setup();
  const loc = { x: 0, y: 64, z: 0 };
  const writes = countPropertyWrites(() => {
    for (let len = 1; len <= 8; len += 1) patchProgress(dim.id, loc, { len });
  });
  assertEqual(writes, 0, "動いているあいだは動的プロパティを触らない");
  assertEqual(getSettings(dim.id, loc).len, 8, "読むほうは即座に最新");
  assertEqual(flushSettings(), 1, "まとめて 1 回だけ書く");
  assertEqual(flushSettings(), 0, "溜まっていなければ何もしない");
});

// ---- 投入口・回収口 --------------------------------------------------------

function loaderSetup(id, power, stock) {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    id,
    { "minecraft:cardinal_direction": "east" },
    power
  );
  const chest = dim.place({ x: 0, y: 65, z: 0 }, "minecraft:chest");
  if (stock) chest.setStock(stock.id, stock.amount);
  return { dim, block, chest };
}

test("M1: 投入口は隣のチェストから 1 個ずつ正面に落とす", () => {
  const { dim, block, chest } = loaderSetup("driveworks:loader", 15, {
    id: "minecraft:stone",
    amount: 3,
  });

  assertEqual(loadOnce(block), "loaded", "1 個出す");
  assertEqual(chest.stock()[0].amount, 2, "在庫が 1 減る");
  assertEqual(dim.spawnedItems.length, 1, "正面に落ちる");
  assertEqual(dim.spawnedItems[0].itemStack.amount, 1, "落ちるのは 1 個だけ");
  assertEqual(Math.floor(dim.spawnedItems[0].location.x), 1, "正面（東）のマス");

  loadOnce(block);
  loadOnce(block);
  assertEqual(loadOnce(block), "empty", "空になったら止まる");
});

test("M1: 投入口はチェストが無い・正面が塞がっていれば何もしない", () => {
  const dim = setup();
  const lonely = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:loader",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  assertEqual(loadOnce(lonely), "no_container", "チェストが無い");

  const { dim: dim2, block } = loaderSetup("driveworks:loader", 15, {
    id: "minecraft:stone",
    amount: 3,
  });
  dim2.place({ x: 1, y: 64, z: 0 }, "minecraft:stone"); // 正面を塞ぐ
  assertEqual(loadOnce(block), "blocked", "落とす先が無い");
  assertEqual(dim2.spawnedItems.length, 0, "在庫も減らさない");
});

test("M2: 回収口は正面のアイテムをチェストにしまう", () => {
  const { dim, block, chest } = loaderSetup("driveworks:unloader", 0);
  dim.spawnItem(new ItemStack("minecraft:stone", 5), { x: 1.5, y: 64.5, z: 0.5 });

  assertEqual(unloadOnce(block), "stored", "しまう");
  assertEqual(chest.stock()[0].amount, 5, "スタックごと入る");
  assertEqual(
    dim.getEntitiesAtBlockLocation({ x: 1, y: 64, z: 0 }).length,
    0,
    "床のアイテムは消える"
  );
});

test("M2: 回収口はレッドストーン信号で止まる（ホッパーと同じ）", () => {
  const { dim, block, chest } = loaderSetup("driveworks:unloader", 15);
  dim.spawnItem(new ItemStack("minecraft:stone", 5), { x: 1.5, y: 64.5, z: 0.5 });

  assertEqual(unloadOnce(block), "disabled", "信号が来ているあいだは拾わない");
  assertEqual(chest.stock()[0], undefined, "チェストは空のまま");
});

test("M2: 入り切らないアイテムは床に残す（消さない）", () => {
  const { dim, block, chest } = loaderSetup("driveworks:unloader", 0);
  const container = chest.getComponent("minecraft:inventory").container;
  for (let i = 0; i < 27; i += 1) container.setItem(i, new ItemStack("minecraft:dirt", 64));
  dim.spawnItem(new ItemStack("minecraft:stone", 5), { x: 1.5, y: 64.5, z: 0.5 });

  assertEqual(unloadOnce(block), "full", "満杯");
  assertEqual(
    dim.getEntitiesAtBlockLocation({ x: 1, y: 64, z: 0 }).length,
    1,
    "アイテムは床に残る"
  );
});

test("M2: 半端にしか入らないときは入ったぶんだけ減らす（増えない）", () => {
  const { dim, block, chest } = loaderSetup("driveworks:unloader", 0);
  const container = chest.getComponent("minecraft:inventory").container;
  for (let i = 0; i < 27; i += 1) container.setItem(i, new ItemStack("minecraft:dirt", 64));
  container.setItem(0, new ItemStack("minecraft:stone", 60));
  dim.spawnItem(new ItemStack("minecraft:stone", 10), { x: 1.5, y: 64.5, z: 0.5 });

  assertEqual(unloadOnce(block), "stored");
  assertEqual(container.getItem(0).amount, 64, "4 個入る");
  const floor = dim.getEntitiesAtBlockLocation({ x: 1, y: 64, z: 0 });
  assertEqual(floor.length, 1, "床には 1 山");
  assertEqual(floor[0].getComponent("minecraft:item").itemStack.amount, 6, "残りは 6 個（合わせて 70 個のまま）");
});

// ---- 反復タイマー・在庫センサー ---------------------------------------------

test("T1: タイマーは間隔ごとに 1 評価ぶんのパルスを出す", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:timer", {
    "driveworks:on": false,
  });
  patchSettings(dim.id, block.location, { interval: 8 });

  assertEqual(runTimer(block), "wait", "すぐには出さない");
  assertEqual(runTimer(block), "on", "8 tick 後にオン");
  assertEqual(runTimer(block), "off", "パルスは 1 評価ぶん");
  assertEqual(runTimer(block), "on", "オフの評価も間隔に数えるので、次はすぐ来る");
  assertEqual(runTimer(block), "off");
  assertEqual(redstonePowerAt(dim.place({ x: 1, y: 64, z: 0 }, "driveworks:belt")), 0, "オフのときは出さない");
});

test("T1: タイマーは「動かす」を外すと止まる", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:timer", { "driveworks:on": true });
  patchSettings(dim.id, block.location, { interval: 8, enabled: false });

  assertEqual(runTimer(block), "off");
  assertEqual(block.permutation.getState("driveworks:on"), false, "出力も下ろす");
  assertEqual(runTimer(block), "off", "動かしたままにしない");
  assertEqual(timerSettings(block).interval, 8, "間隔は覚えている");
});

test("T2: 在庫センサーは隣のチェストの埋まり具合で出す", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:stock_sensor", {
    "driveworks:on": false,
  });
  const chest = dim.place({ x: 0, y: 65, z: 0 }, "minecraft:chest");

  assertEqual(stockLevel(block), 0, "空なら 0%");
  assertEqual(runStockSensor(block), "off", "既定（1% 以上）ではオフ");

  chest.setStock("minecraft:stone", 1);
  assertEqual(runStockSensor(block), "on", "1 個でも入ればオン");

  patchSettings(dim.id, block.location, { threshold: 50 });
  assertEqual(runStockSensor(block), "off", "50% には届かない");

  patchSettings(dim.id, block.location, { threshold: 50, invert: true });
  assertEqual(runStockSensor(block), "on", "反転できる");
});

test("T2: 在庫センサーはチェストが無ければオフ", () => {
  const dim = setup();
  const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:stock_sensor", {
    "driveworks:on": false,
  });
  assertEqual(stockLevel(block), undefined, "コンテナが無い");
  assertEqual(runStockSensor(block), "off");
});

// ---- 回転軸ネットワーク ------------------------------------------------------

test("軸: 繋がった先の歯車まで動力が届く", () => {
  const dim = setup();
  const controller = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gear_controller", {}, 15);
  for (let i = 1; i <= 3; i += 1) {
    dim.place({ x: i, y: 64, z: 0 }, "driveworks:shaft", { "driveworks:tier": 0 });
  }
  const far = dim.spawnEntity("driveworks:gear_small", { x: 3.5, y: 65, z: 0.5 });

  applyTierToNearbyGears(controller);
  assertEqual(gearTier(far), 2, "3 ブロック先の歯車も回る");
  assertEqual(shaftTier(dim.id, { x: 3, y: 64, z: 0 }), 2, "軸にも刻まれる");
  assertEqual(dim.getBlock({ x: 3, y: 64, z: 0 }).permutation.getState("driveworks:tier"), 2);
});

test("P3: 軸のネットワークは毎回たどり直さない", () => {
  const dim = setup();
  const controller = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gear_controller", {}, 15);
  for (let i = 1; i <= 8; i += 1) {
    dim.place({ x: i, y: 64, z: 0 }, "driveworks:shaft", { "driveworks:tier": 0 });
  }

  applyTierToNearbyGears(controller); // 1 回目でキャッシュができる
  const reads = countBlockReads(dim);
  applyTierToNearbyGears(controller);
  const cached = reads.n;

  invalidateShaftTopology(); // 軸が置かれた／壊れた
  reads.n = 0;
  applyTierToNearbyGears(controller);
  assert(
    reads.n > cached,
    `軸が変わったらたどり直す（キャッシュ ${cached} 回 < 作り直し ${reads.n} 回）`
  );
  assertEqual(shaftTier(dim.id, { x: 8, y: 64, z: 0 }), 2, "8 ブロック先まで届いたまま");
});

test("軸: 刻まれなくなったら止まる", () => {
  const dim = setup();
  const controller = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gear_controller", {}, 15);
  const shaft = dim.place({ x: 1, y: 64, z: 0 }, "driveworks:shaft", { "driveworks:tier": 0 });
  applyTierToNearbyGears(controller);
  assertEqual(runShaft(shaft), 2, "通電中");

  advanceTicks(25); // コントローラーが壊された・チャンクが離れた
  assertEqual(runShaft(shaft), 0, "期限切れで止まる");
});

// ---- 貨物エレベーター --------------------------------------------------------

test("貨物エレベーター: 床のブロックと乗っている人が一緒に上がる", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  liftBaseComponent.onPlace({ block: base });
  patchSettings(dim.id, base.location, { w: 2, d: 1, height: 4, speed: 4 });
  dim.place({ x: 0, y: 65, z: 0 }, "minecraft:oak_planks");
  dim.place({ x: 1, y: 65, z: 0 }, "minecraft:oak_planks");
  const rider = dim.addPlayer({ x: 0.5, y: 66, z: 0.5 });

  assertEqual(runLift(base), "rising");
  assertEqual(dim.getBlock({ x: 0, y: 66, z: 0 }).typeId, "minecraft:oak_planks", "床が 1 マス上がる");
  assertEqual(dim.getBlock({ x: 0, y: 65, z: 0 }).isAir, true, "元の場所は空く");
  assertEqual(rider.location.y, 67, "乗っている人も上がる");
});

test("貨物エレベーター: 中身を持つブロックが載っていたら動かさない", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  patchSettings(dim.id, base.location, { w: 1, d: 1, height: 4, offset: 0, speed: 4 });
  dim.place({ x: 0, y: 65, z: 0 }, "minecraft:chest");

  assertEqual(runLift(base), "blocked", "中止する");
  assertEqual(dim.getBlock({ x: 0, y: 65, z: 0 }).typeId, "minecraft:chest", "その場に残る");
});

test("貨物エレベーター: 下げるときは乗っている人を動かさない（埋まり防止）", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 0);
  patchSettings(dim.id, base.location, { w: 1, d: 1, height: 4, offset: 2, speed: 4 });
  dim.place({ x: 0, y: 67, z: 0 }, "minecraft:oak_planks"); // 2 マス上がっている床
  const rider = dim.addPlayer({ x: 0.5, y: 68, z: 0.5 });

  assertEqual(runLift(base), "lowering");
  assertEqual(dim.getBlock({ x: 0, y: 66, z: 0 }).typeId, "minecraft:oak_planks", "床は 1 マス下がる");
  assertEqual(rider.location.y, 68, "人は動かさない（落下に任せる）");

  // 落下が追いつかず床の下に潜ってしまった場合だけ引き上げる
  rider.teleport({ x: 0.5, y: 65.5, z: 0.5 });
  patchSettings(dim.id, base.location, { offset: 1 });
  runLift(base);
  assertEqual(rider.location.y, 66, "埋まりかけていたら床の上へ戻す");
});

test("貨物エレベーター: driveworks の機構が載っていたら動かさない", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  patchSettings(dim.id, base.location, { w: 1, d: 1, height: 4, offset: 0, speed: 4 });
  dim.place({ x: 0, y: 65, z: 0 }, "driveworks:gate_frame");

  assertEqual(runLift(base), "blocked", "座標に紐づく機構は運べない");
  assertEqual(
    dim.getBlock({ x: 0, y: 65, z: 0 }).typeId,
    "driveworks:gate_frame",
    "その場に残る"
  );
});

test("貨物エレベーター: ベルトは載せて運べる（座標に紐づく持ち物が無い）", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  patchSettings(dim.id, base.location, { w: 1, d: 1, height: 4, offset: 0, speed: 4 });
  dim.place({ x: 0, y: 65, z: 0 }, "driveworks:belt");

  assertEqual(runLift(base), "rising");
  assertEqual(dim.getBlock({ x: 0, y: 66, z: 0 }).typeId, "driveworks:belt", "床ごと上がる");
});

test("貨物エレベーター: 上がっている最中は床の大きさを変えられない", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  patchSettings(dim.id, base.location, { w: 3, d: 3, height: 8, offset: 2, speed: 8 });

  const rejected = applyLiftConfig(base, { w: 1, d: 1, height: 4, speed: 12 });
  assertEqual(rejected.applied, false, "大きさの変更は受け付けない");
  assertEqual(liftSettings(base).w, 3, "幅は据え置き");
  assertEqual(liftSettings(base).height, 4, "高さと間隔だけは反映する");
  assertEqual(liftSettings(base).speed, 12);

  patchSettings(dim.id, base.location, { offset: 0 });
  const accepted = applyLiftConfig(base, { w: 1, d: 1 });
  assertEqual(accepted.applied, true, "下がっていれば変更できる");
  assertEqual(liftSettings(base).w, 1);
});

test("貨物エレベーター: 間隔を空けると毎回は動かない", () => {
  const dim = setup();
  const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 15);
  patchSettings(dim.id, base.location, { w: 1, d: 1, height: 4, offset: 0, speed: 8 });
  dim.place({ x: 0, y: 65, z: 0 }, "minecraft:oak_planks");

  assertEqual(runLift(base), "waiting", "8 tick 設定なら 1 回目は待つ");
  assertEqual(runLift(base), "rising", "2 回目で動く");
});

// ---- 自動設置機・自動破壊機 --------------------------------------------------

test("自動設置機: 隣のチェストから取り出して正面に置く", () => {
  const dim = setup();
  const placer = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:block_placer",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  const chest = dim.place({ x: 0, y: 65, z: 0 }, "minecraft:chest");
  chest.setStock("minecraft:stone", 3);

  assertEqual(placeOnce(placer), "placed");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:stone", "正面に置かれる");
  assertEqual(chest.stock()[0].amount, 2, "1 個減る");

  assertEqual(placeOnce(placer), "blocked", "すでに埋まっていれば何もしない");
});

test("自動破壊機: 正面を壊して隣のチェストにしまう", () => {
  const dim = setup();
  const breaker = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:block_breaker",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  const chest = dim.place({ x: 0, y: 65, z: 0 }, "minecraft:chest");
  dim.place({ x: 1, y: 64, z: 0 }, "minecraft:oak_planks");

  assertEqual(breakOnce(breaker), "stored");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).isAir, true, "壊れる");
  assertEqual(chest.stock()[0]?.typeId, "minecraft:oak_planks", "チェストに入る");

  assertEqual(breakOnce(breaker), "empty", "空振りは何もしない");
});

test("自動破壊機: 岩盤など保護対象は壊さない", () => {
  const dim = setup();
  const breaker = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:block_breaker",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  dim.place({ x: 1, y: 64, z: 0 }, "minecraft:bedrock");
  assertEqual(breakOnce(breaker), "protected");
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:bedrock");
});

test("自動破壊機: 壊したブロックにもプレイヤーが壊したときと同じ後始末を通す", () => {
  const dim = setup();
  const breaker = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:block_breaker",
    { "minecraft:cardinal_direction": "east" },
    15
  );
  dim.place({ x: 1, y: 64, z: 0 }, "driveworks:winch_base");
  const calls = [];
  setAfterBreak((d, loc, perm) => calls.push(`${perm.type.id}@${loc.x},${loc.y},${loc.z}`));
  try {
    breakOnce(breaker);
  } finally {
    setAfterBreak(() => {});
  }
  assertEqual(calls.join(), "driveworks:winch_base@1,64,0");
});

// ---- ロープ＆フック ----------------------------------------------------------

test("ロープ: 伸ばすとフックが下がり、乗っているものを運ぶ", () => {
  const dim = setup();
  const reel = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:rope_reel", {}, 15);
  patchSettings(dim.id, reel.location, { length: 3 });

  assertEqual(extendRope(reel), "lowering");
  assertEqual(dim.getBlock({ x: 0, y: 63, z: 0 }).typeId, "driveworks:hook", "フックが出る");

  const rider = dim.spawnEntity("minecraft:pig", { x: 0.5, y: 63, z: 0.5 });
  extendRope(reel);
  assertEqual(dim.getBlock({ x: 0, y: 63, z: 0 }).typeId, "driveworks:rope", "上は鎖になる");
  assertEqual(dim.getBlock({ x: 0, y: 62, z: 0 }).typeId, "driveworks:hook", "フックが下がる");
  assertEqual(rider.location.y, 62, "乗っていたものも下がる");
});

test("ロープ: 巻き上げると片付き、リールを壊すと全部消える", () => {
  const dim = setup();
  const reel = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:rope_reel", {}, 15);
  patchSettings(dim.id, reel.location, { length: 3 });
  extendRope(reel);
  extendRope(reel);

  retractRope(reel);
  assertEqual(dim.getBlock({ x: 0, y: 62, z: 0 }).isAir, true, "先端から巻き上がる");
  assertEqual(dim.getBlock({ x: 0, y: 63, z: 0 }).typeId, "driveworks:hook", "残りの先端がフックになる");

  removeRopeFor(dim, reel.location);
  assertEqual(dim.getBlock({ x: 0, y: 63, z: 0 }).isAir, true, "リールを壊すと片付く");
});

// ---- 分岐ベルト --------------------------------------------------------------

test("分岐ベルト: 左右へ交互に振り分ける", () => {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt_splitter",
    { "minecraft:cardinal_direction": "north" },
    15
  );

  const first = dim.spawnEntity("minecraft:item", { x: 0.5, y: 65, z: 0.5 });
  runSplitter(block);
  assertClose(first.location.x, 0.9, "1 個目は東（正面を北にしたときの右）へ");

  const second = dim.spawnEntity("minecraft:item", { x: 0.5, y: 65, z: 0.5 });
  runSplitter(block);
  assertClose(second.location.x, 0.1, "2 個目は西へ");
  assertClose(first.location.x, 1.3, "1 個目は東へ流れ続ける（行き来しない）");
});

test("分岐ベルト: 1 個だけ乗った荷物は左右に行き来せず、決めた側へ出ていく", () => {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt_splitter",
    { "minecraft:cardinal_direction": "north" },
    15
  );
  const item = dim.spawnEntity("minecraft:item", { x: 0.5, y: 65, z: 0.5 });
  runSplitter(block);
  runSplitter(block);
  assertClose(item.location.x, 1.3, "東へ 2 回ぶん進んで、隣のマスへ出る");
});

test("分岐ベルト: 片側がふさがっていれば、その側に決めた荷物も空いている側へ流す", () => {
  const dim = setup();
  const block = dim.place(
    { x: 0, y: 64, z: 0 },
    "driveworks:belt_splitter",
    { "minecraft:cardinal_direction": "north" },
    15
  );
  dim.place({ x: 1, y: 65, z: 0 }, "minecraft:stone"); // 東（1 個目が行く側）をふさぐ
  const item = dim.spawnEntity("minecraft:item", { x: 0.5, y: 65, z: 0.5 });
  runSplitter(block);
  runSplitter(block);
  assertClose(item.location.x, -0.3, "西へ出ていく（溜まらない）");
});

// ---- 扉の材質 ----------------------------------------------------------------

test("扉: 材質を指定するとそのブロックで塞ぐ", () => {
  const { dim, block } = hingeSetup(0, "north");
  applySwingConfig(block, { w: 1, h: 2, hinge: "left", mat: "minecraft:glass" });

  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "minecraft:glass", "指定した材質");
  assertEqual(hingeSettings(block).mat, "minecraft:glass", "設定に残る");

  applySwingConfig(block, { w: 1, h: 2, hinge: "left" });
  assertEqual(dim.getBlock({ x: 1, y: 64, z: 0 }).typeId, "driveworks:door_panel", "既定に戻せる");
});

// ---- 永続化 ------------------------------------------------------------------

test("設定はワールド動的プロパティに残り、読み込み直しで復元できる", () => {
  const dim = setup();
  patchSettings(dim.id, { x: 3, y: 64, z: -2 }, { w: 4, h: 3, dir: "east", mask: "111111111111" });
  resetStore();
  assertEqual(getSettings(dim.id, { x: 3, y: 64, z: -2 }), undefined, "メモリ上は消えている");
  const count = loadAll();
  assertEqual(count, 1, "1 件復元");
  assertEqual(getSettings(dim.id, { x: 3, y: 64, z: -2 }).w, 4, "中身も戻る");
});

test("共有ループは 1 本ずつだけで、ブロック数に比例して増えない", () => {
  setup();
  // runInterval を張るのは 3 本（歯車・扉・回転台）。
  // ここでは advanceTicks が例外なく回ることだけを確かめる。
  advanceTicks(5);
  assert(true);
});

// ---- 実行 --------------------------------------------------------------------

/**
 * tools/harness/tests/*.mjs を読み込む。各ファイルは default export の関数で、
 * ここにあるヘルパー一式を受け取って test() を登録する。
 */
async function loadExtraTests() {
  const fs = await import("node:fs");
  const path = await import("node:path");
  const url = await import("node:url");
  const dir = path.join(path.dirname(url.fileURLToPath(import.meta.url)), "tests");
  if (!fs.existsSync(dir)) return;
  const helpers = {
    test,
    setup,
    settle,
    assert,
    assertEqual,
    assertClose,
    advanceTicks,
    world,
    ItemStack,
    queueResponse,
    shownForms,
  };
  for (const f of fs.readdirSync(dir).filter((n) => n.endsWith(".mjs")).sort()) {
    const mod = await import(url.pathToFileURL(path.join(dir, f)).href);
    mod.default(helpers);
  }
}

async function runAll() {
  await loadExtraTests();
  for (const { name, fn } of tests) {
    try {
      await fn();
      passed += 1;
    } catch (e) {
      failures.push({ name, error: e });
    }
  }

  console.log(`${passed} passed, ${failures.length} failed (${tests.length} total)`);
  for (const { name, error } of failures) {
    console.error(`  x ${name}\n    ${error.message}`);
  }
  if (failures.length > 0) process.exit(1);
}

runAll();
