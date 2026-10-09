// 歯車レンチの設定コピー（v2.7.1 でセンサー・タイマー・在庫センサー・ロープリール・貨物エレベーターに広げた）。

import { handleWrenchOnBlock, isWrenchTarget, resetClipboard } from "../../../DriveWorksBP/scripts/wrench.js";
import { sensorSettings } from "../../../DriveWorksBP/scripts/sensor.js";
import { reelSettings } from "../../../DriveWorksBP/scripts/rope.js";
import { liftSettings } from "../../../DriveWorksBP/scripts/lift.js";
import { patchSettings } from "../../../DriveWorksBP/scripts/store.js";

export default function ({ test, setup, assert, assertEqual }) {
  const copyPaste = (dim, from, to) => {
    resetClipboard();
    const player = dim.addPlayer({ x: 0.5, y: 64, z: 5.5 });
    player.isSneaking = true;
    handleWrenchOnBlock(player, from);
    player.isSneaking = false;
    handleWrenchOnBlock(player, to);
    return player.actionBars.at(-1)?.translate;
  };

  test("WR1: 検知センサーの半径・Mob・反転を写す", () => {
    const dim = setup();
    const a = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:player_sensor");
    const b = dim.place({ x: 3, y: 64, z: 0 }, "driveworks:player_sensor");
    patchSettings(dim.id, a.location, { radius: 9, mobs: true, invert: true });
    assertEqual(copyPaste(dim, a, b), "driveworks.msg.wrench.pasted");
    assertEqual(JSON.stringify(sensorSettings(b)), JSON.stringify(sensorSettings(a)));
  });

  test("WR2: ロープリールは設定した長さだけ写し、伸びている長さは写さない", () => {
    const dim = setup();
    const a = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:rope_reel");
    const b = dim.place({ x: 3, y: 64, z: 0 }, "driveworks:rope_reel");
    patchSettings(dim.id, a.location, { length: 20, len: 7 });
    copyPaste(dim, a, b);
    assertEqual(reelSettings(b).length, 20);
    assertEqual(reelSettings(b).len, 0, "伸びている長さは写さない");
  });

  test("WR3: 上がっている貨物エレベーターには床の大きさを入れず、知らせる", () => {
    const dim = setup();
    const a = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base");
    const b = dim.place({ x: 20, y: 64, z: 0 }, "driveworks:lift_base");
    patchSettings(dim.id, a.location, { w: 5, d: 4, height: 12, speed: 12 });
    patchSettings(dim.id, b.location, { offset: 3 });
    assertEqual(copyPaste(dim, a, b), "driveworks.msg.lift.lower_first");
    const cfg = liftSettings(b);
    assertEqual(`${cfg.w}x${cfg.d}`, "3x3", "大きさはそのまま");
    assertEqual(cfg.height, 12, "高さは入る");
  });

  test("WR4: レンチが効く種類", () => {
    for (const id of ["driveworks:timer", "driveworks:stock_sensor", "driveworks:lift_base", "driveworks:gate_frame"]) {
      assert(isWrenchTarget(id), id);
    }
    assert(!isWrenchTarget("driveworks:belt"), "ベルトは対象外");
  });
}
