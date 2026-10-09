// プレイヤーに出す案内（アクションバー）が、実際の動きと食い違わないこと。

import { configureGate, cellLocation, gateFrameComponent, gatePanelComponent } from "../../../DriveWorksBP/scripts/gate.js";
import { swingHingeComponent, doorPanelComponent, runHinge, applySwingConfig, hingeSettings } from "../../../DriveWorksBP/scripts/swing.js";
import { timerComponent, stockSensorComponent } from "../../../DriveWorksBP/scripts/sensor.js";
import { maintenanceSwitchComponent } from "../../../DriveWorksBP/scripts/pause.js";
import { handleWrenchOnBlock } from "../../../DriveWorksBP/scripts/wrench.js";
import { toggleMechanismLiquid } from "../../../DriveWorksBP/scripts/valve_mech.js";
import { elevatorPanelComponent } from "../../../DriveWorksBP/scripts/elevator.js";
import { describe } from "../../../DriveWorksBP/scripts/goggles.js";

export default function ({ test, setup, settle, assertEqual, queueResponse }) {
  const last = (player) => player.actionBars.at(-1)?.translate;
  const north = { "minecraft:cardinal_direction": "north" };

  test("TX1: 信号で開いている途中の門パネルは、右クリックしても閉じたと言わない", () => {
    const dim = setup();
    const frame = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:gate_frame", {}, 15);
    configureGate(frame, 1, 2, "north");
    gateFrameComponent.onTick({ block: frame }); // 下の段だけ開く
    const top = dim.getBlock(cellLocation(frame, "north", 0, 1));
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    gatePanelComponent.onPlayerInteract({ block: top, player });
    assertEqual(last(player), "driveworks.msg.hand_powered");
    gateFrameComponent.onTick({ block: frame });
    assertEqual(dim.getBlock(top.location).isAir, true, "信号どおり開き切る");
  });

  test("TX2: 連動チャンネルで開いた門は閉じられないが、手で開けた門は閉じられる", () => {
    const dim = setup();
    const gate = (x) => {
      const frame = dim.place({ x, y: 64, z: 0 }, "driveworks:gate_frame", {}, 0);
      configureGate(frame, 1, 2, "north", undefined, undefined, { ch: 7 });
      return frame;
    };
    const a = gate(0);
    const b = gate(10);
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    const panel = (frame) => dim.getBlock(cellLocation(frame, "north", 0, 1));
    gatePanelComponent.onPlayerInteract({ block: panel(a), player });
    assertEqual(last(player), "driveworks.msg.gate.hand_open");
    gateFrameComponent.onTick({ block: a });
    gateFrameComponent.onTick({ block: b });
    gatePanelComponent.onPlayerInteract({ block: panel(b), player });
    assertEqual(last(player), "driveworks.msg.hand_powered", "a の信号で開いている");
    gatePanelComponent.onPlayerInteract({ block: panel(a), player });
    assertEqual(last(player), "driveworks.msg.gate.hand_close", "自分で開けたぶんは閉じられる");
  });

  test("TX3: 信号で開いた扉のパネルも閉じられないと案内し、持ち主の無いパネルはそう言う", () => {
    const dim = setup();
    const hinge = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:swing_hinge", north, 15);
    swingHingeComponent.onPlace({ block: hinge });
    assertEqual(runHinge(hinge), "open");
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    doorPanelComponent.onPlayerInteract({ block: dim.getBlock({ x: 0, y: 64, z: -1 }), player });
    assertEqual(last(player), "driveworks.msg.hand_powered");
    assertEqual(runHinge(hinge), "open", "開いたまま");

    const lonely = dim.place({ x: 40, y: 64, z: 40 }, "driveworks:door_panel");
    doorPanelComponent.onPlayerInteract({ block: lonely, player });
    assertEqual(last(player), "driveworks.msg.panel.no_owner");
  });

  test("TX4: 反転した在庫センサーは「未満でオン」、止めたタイマーは「止めました」", async () => {
    const dim = setup();
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    const stock = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:stock_sensor");
    queueResponse({ canceled: false, formValues: [50, true] });
    stockSensorComponent.onPlayerInteract({ block: stock, player });
    await settle();
    assertEqual(last(player), "driveworks.msg.stock.below");
    assertEqual(player.actionBars.at(-1).with[0], "50");

    await settle(20); // フォームを閉じた直後のクールダウン
    const timer = dim.place({ x: 2, y: 64, z: 0 }, "driveworks:timer");
    queueResponse({ canceled: false, formValues: [40, false] });
    timerComponent.onPlayerInteract({ block: timer, player });
    await settle();
    assertEqual(last(player), "driveworks.msg.timer.stopped");
  });

  test("TX5: レンチは扉の開く向きと自動で閉じる秒数も写す", () => {
    const dim = setup();
    const hinge = (x) => {
      const block = dim.place({ x, y: 64, z: 0 }, "driveworks:swing_hinge", north, 0);
      swingHingeComponent.onPlace({ block });
      return block;
    };
    const src = hinge(0);
    const dst = hinge(10);
    applySwingConfig(src, { w: 2, rev: true, auto: 7 });
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    player.isSneaking = true;
    handleWrenchOnBlock(player, src);
    player.isSneaking = false;
    handleWrenchOnBlock(player, dst);
    assertEqual(last(player), "driveworks.msg.wrench.pasted");
    assertEqual(hingeSettings(dst).rev, true, "開く向き");
    assertEqual(hingeSettings(dst).auto, 7, "自動で閉じる秒数");
    assertEqual(hingeSettings(dst).w, 2);
  });

  test("TX6: 信号の来ている一括停止スイッチを切っても「再開しました」と言わない", () => {
    const dim = setup();
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    const sw = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:maintenance_switch", { "driveworks:active": true }, 15);
    maintenanceSwitchComponent.onPlayerInteract({ block: sw, player });
    assertEqual(last(player), "driveworks.msg.pause.powered");
    const free = dim.place({ x: 4, y: 64, z: 0 }, "driveworks:maintenance_switch", { "driveworks:active": true }, 0);
    maintenanceSwitchComponent.onPlayerInteract({ block: free, player });
    assertEqual(last(player), "driveworks.msg.pause.off");
  });

  test("TX7: メガピストンの液体モードは「戻らない」案内、ゴーグルは押せない理由を出す", () => {
    const dim = setup();
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    const mega = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:mega_piston", { "minecraft:cardinal_direction": "east" });
    toggleMechanismLiquid(player, mega);
    assertEqual(last(player), "driveworks.msg.mega.liquid_on");

    dim.place({ x: 1, y: 64, z: 0 }, "minecraft:stone");
    dim.place({ x: 2, y: 64, z: 0 }, "driveworks:end_stop");
    const line = describe(mega);
    assertEqual(line.includes("押せない:動かせない物"), true, line);
  });

  test("TX8: 階名を空にしたら「消しました」", async () => {
    const dim = setup();
    const player = dim.addPlayer({ x: 5, y: 64, z: 5 });
    player.isSneaking = true;
    const panel = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:elevator_panel");
    queueResponse({ canceled: false, formValues: ["  "] });
    elevatorPanelComponent.onPlayerInteract({ block: panel, player });
    await settle();
    assertEqual(last(player), "driveworks.msg.elevator.name_cleared");
  });
}
