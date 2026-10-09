/**
 * mech 担当（扉・アーム・メガピストン・貨物エレベーター）の v2.6.0 ぶんのテスト。
 * 液体モードと大きさの上限。
 */

import {
  swingHingeComponent,
  applySwingConfig,
  hingeSettings,
  hingeOwning,
  toggleDoor,
  runHinge,
  removeDoorFor,
} from "../../../DriveWorksBP/scripts/swing.js";
import {
  initCrane,
  extendStep,
  retractStep,
  craneSettings,
} from "../../../DriveWorksBP/scripts/crane.js";
import { push, megaSettings } from "../../../DriveWorksBP/scripts/mega_piston.js";
import { applyLiftConfig, liftSettings } from "../../../DriveWorksBP/scripts/lift.js";
import { toggleMechanismLiquid } from "../../../DriveWorksBP/scripts/valve_mech.js";
import { patchSettings } from "../../../DriveWorksBP/scripts/store.js";

export default function ({ test, setup, assert, assertEqual }) {
  /** 北向きのヒンジ。閉じた扉は東（x=1..w）、開くと北（z=-1..-w）に並ぶ。 */
  function hinge() {
    const dim = setup();
    const block = dim.place(
      { x: 0, y: 64, z: 0 },
      "driveworks:swing_hinge",
      { "minecraft:cardinal_direction": "north" },
      0
    );
    swingHingeComponent.onPlace({ block });
    return { dim, block };
  }

  function crane(seg = 3) {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:crane_base", {}, 15);
    initCrane(block);
    patchSettings(dim.id, block.location, { dir: "east", seg });
    return { dim, block };
  }

  function piston(length) {
    const dim = setup();
    const block = dim.place(
      { x: 0, y: 64, z: 0 },
      "driveworks:mega_piston",
      { "minecraft:cardinal_direction": "east" },
      15
    );
    for (let i = 1; i <= length; i += 1) dim.place({ x: i, y: 64, z: 0 }, "minecraft:stone");
    return { dim, block };
  }

  const type = (dim, x, y, z) => dim.getBlock({ x, y, z }).typeId;

  // ---- 液体モード: 扉 ----------------------------------------------------------

  test("扉: 液体モードは水の中にも閉じ、開け閉めのたびに水を戻す", () => {
    const { dim, block } = hinge();
    const player = dim.addPlayer({ x: 0, y: 64, z: 3 });
    dim.place({ x: 1, y: 64, z: 0 }, "minecraft:water"); // 閉じ側の下段
    dim.place({ x: 0, y: 65, z: -1 }, "minecraft:water"); // 開き側の上段

    applySwingConfig(block, { w: 1, h: 2 });
    assertEqual(type(dim, 1, 64, 0), "minecraft:water", "オフなら水のマスは触らない");

    assertEqual(toggleMechanismLiquid(player, block), true, "ヒンジに向けて切り替え");
    assertEqual(hingeSettings(block).liq, true, "オン");
    assertEqual(player.actionBars.at(-1)?.translate, "driveworks.msg.liquid_on");
    applySwingConfig(block, { w: 1, h: 2 });
    assertEqual(type(dim, 1, 64, 0), "driveworks:door_panel", "水の中にも置く");

    toggleDoor(block);
    runHinge(block);
    assertEqual(type(dim, 1, 64, 0), "minecraft:water", "開けると閉じ側に水が戻る");
    assert(dim.getBlock({ x: 1, y: 65, z: 0 }).isAir, "元が空気なら空気");
    assertEqual(type(dim, 0, 65, -1), "driveworks:door_panel", "開き側の水の中にも移る");

    toggleDoor(block);
    runHinge(block);
    assertEqual(type(dim, 0, 65, -1), "minecraft:water", "閉じると開き側に水が戻る");
    assertEqual(type(dim, 1, 64, 0), "driveworks:door_panel", "閉じ側はまた塞ぐ");
  });

  test("扉: パネルに向けても液体モードが切り替わり、機構でなければ false", () => {
    const { dim, block } = hinge();
    const player = dim.addPlayer({ x: 0, y: 64, z: 3 });
    assertEqual(toggleMechanismLiquid(player, dim.getBlock({ x: 1, y: 65, z: 0 })), true, "パネル");
    assertEqual(hingeSettings(block).liq, true, "ヒンジの設定が変わる");
    toggleMechanismLiquid(player, dim.getBlock({ x: 1, y: 64, z: 0 }));
    assertEqual(hingeSettings(block).liq, false, "もう一度でオフ");
    assertEqual(player.actionBars.at(-1)?.translate, "driveworks.msg.liquid_off");

    const stone = dim.place({ x: 5, y: 64, z: 5 }, "minecraft:stone");
    assertEqual(toggleMechanismLiquid(player, stone), false, "関係ないブロック");
  });

  test("扉: ヒンジを壊すと液体モードで覚えた水を戻す", () => {
    const { dim, block } = hinge();
    dim.place({ x: 1, y: 64, z: 0 }, "minecraft:water");
    patchSettings(dim.id, block.location, { liq: true });
    applySwingConfig(block, { w: 1, h: 2 });
    removeDoorFor(dim, block.location);
    assertEqual(type(dim, 1, 64, 0), "minecraft:water", "水が戻る");
    assert(dim.getBlock({ x: 1, y: 65, z: 0 }).isAir, "空気のマスは空気");
  });

  // ---- 液体モード: アーム --------------------------------------------------------

  test("アーム: 液体モードは伸ばした先の水を覚え、畳むと戻す", () => {
    const { dim, block } = crane(3);
    dim.place({ x: 2, y: 64, z: 0 }, "minecraft:water");
    patchSettings(dim.id, block.location, { liq: true });
    for (let i = 0; i < 3; i += 1) extendStep(block);
    assertEqual(type(dim, 2, 64, 0), "driveworks:crane_segment", "水の中にも伸びる");
    for (let i = 0; i < 3; i += 1) retractStep(block);
    assertEqual(type(dim, 2, 64, 0), "minecraft:water", "畳むと水が戻る");
    assert(dim.getBlock({ x: 3, y: 64, z: 0 }).isAir, "元が空気なら空気");
  });

  test("アーム: 液体モードでなければ畳んだあとは空気", () => {
    const { dim, block } = crane(3);
    dim.place({ x: 2, y: 64, z: 0 }, "minecraft:water");
    for (let i = 0; i < 3; i += 1) extendStep(block);
    for (let i = 0; i < 3; i += 1) retractStep(block);
    assert(dim.getBlock({ x: 2, y: 64, z: 0 }).isAir, "水は戻さない");
  });

  test("アーム: セグメント・先端に向けても液体モードが切り替わる", () => {
    const { dim, block } = crane(3);
    const player = dim.addPlayer({ x: 0, y: 64, z: 3 });
    for (let i = 0; i < 3; i += 1) extendStep(block);
    assertEqual(toggleMechanismLiquid(player, dim.getBlock({ x: 2, y: 64, z: 0 })), true, "セグメント");
    assertEqual(craneSettings(block).liq, true, "ベースの設定が変わる");
    toggleMechanismLiquid(player, dim.getBlock({ x: 3, y: 64, z: 0 }));
    assertEqual(craneSettings(block).liq, false, "先端でも切り替わる");
    toggleMechanismLiquid(player, block);
    assertEqual(craneSettings(block).liq, true, "ベース本体でも切り替わる");
  });

  // ---- 液体モード: メガピストン ----------------------------------------------------

  test("メガピストン: 液体モードなら水のマスへ押し込む", () => {
    const { dim, block } = piston(3);
    dim.place({ x: 4, y: 64, z: 0 }, "minecraft:water");
    const player = dim.addPlayer({ x: 0, y: 64, z: 3 });
    assertEqual(toggleMechanismLiquid(player, block), true, "本体に向けて切り替え");
    assertEqual(megaSettings(block).liq, true, "オン");
    assertEqual(push(block), 3, "水の手前の 3 ブロックだけ押す");
    assertEqual(type(dim, 4, 64, 0), "minecraft:stone", "水のマスに入る");
    assert(dim.getBlock({ x: 5, y: 64, z: 0 }).isAir, "水はその先へ動かない");
  });

  test("メガピストン: 液体モードでなければ水も 1 ブロックとして押す（今までどおり）", () => {
    const { dim, block } = piston(3);
    dim.place({ x: 4, y: 64, z: 0 }, "minecraft:water");
    assertEqual(push(block), 4, "水も数える");
    assertEqual(type(dim, 5, 64, 0), "minecraft:water", "水ごと 1 マス進む");
  });

  // ---- 大きさの上限 -------------------------------------------------------------

  test("扉は 64×64 まで広げられ、いちばん奥のパネルからヒンジをたどれる", () => {
    const { dim, block } = hinge();
    assertEqual(applySwingConfig(block, { w: 64, h: 64 }).w, 64, "幅 64 が通る");
    assertEqual(type(dim, 64, 127, 0), "driveworks:door_panel", "いちばん奥の最上段まで並ぶ");
    assertEqual(hingeOwning(dim, { x: 64, y: 127, z: 0 })?.location.x, 0, "奥のパネルから持ち主が分かる");
    assertEqual(applySwingConfig(block, { w: 99, h: 99 }).h, 64, "それ以上は頭打ち");
  });

  test("アームは 64 段まで伸ばせる", () => {
    const { dim, block } = crane(64);
    for (let i = 0; i < 64; i += 1) extendStep(block);
    assertEqual(extendStep(block), "done", "64 段で伸びきる");
    assertEqual(type(dim, 64, 64, 0), "driveworks:crane_head", "先端は 64 マス先");
    patchSettings(dim.id, block.location, { seg: 99 });
    assertEqual(craneSettings(block).seg, 64, "それ以上は頭打ち");
  });

  test("貨物エレベーターの床は 16×16 まで", () => {
    const dim = setup();
    const base = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:lift_base", {}, 0);
    const result = applyLiftConfig(base, { w: 16, d: 99 });
    assertEqual(result.w, 16, "幅 16 が通る");
    assertEqual(liftSettings(base).d, 16, "奥行きは 16 で頭打ち");
  });
}
