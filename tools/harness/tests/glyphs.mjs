/**
 * 文字ブロック（glyphs 担当）。スニーク右クリックで回る・ただの右クリックで色が巡る。
 */

import { signComponent } from "../../../DriveWorksBP/scripts/sign.js";

export default function ({ test, setup, settle, assertEqual }) {
  test("G1: 文字ブロックはスニーク右クリックで北 → 東に回る（色はそのまま）", async () => {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:kana_a", {
      "minecraft:cardinal_direction": "north",
      "driveworks:color": 2,
    });
    const player = dim.addPlayer({ x: 0, y: 65, z: 0 });
    player.isSneaking = true;
    signComponent.onPlayerInteract({ block, player });
    assertEqual(block.permutation.getState("minecraft:cardinal_direction"), "north", "ハンドラの中では書き換えない");
    await settle();
    assertEqual(block.permutation.getState("minecraft:cardinal_direction"), "east", "北 → 東");
    assertEqual(block.permutation.getState("driveworks:color"), 2, "色は変わらない");
  });

  test("G2: ただの右クリックで色が 0 → 1 → … → 4 → 0 と巡る（向きはそのまま）", async () => {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:letter_a", {
      "minecraft:cardinal_direction": "west",
      "driveworks:color": 0,
    });
    const player = dim.addPlayer({ x: 0, y: 65, z: 0 });
    for (const want of [1, 2, 3, 4, 0]) {
      signComponent.onPlayerInteract({ block, player });
      await settle();
      assertEqual(block.permutation.getState("driveworks:color"), want, "色");
    }
    assertEqual(block.permutation.getState("minecraft:cardinal_direction"), "west", "向きは変わらない");
  });

  test("G3: 色ステートの無い危険標識は、ただの右クリックでは何も変わらない", async () => {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:sign_bio", {
      "minecraft:cardinal_direction": "north",
    });
    signComponent.onPlayerInteract({ block, player: dim.addPlayer({ x: 0, y: 65, z: 0 }) });
    await settle();
    assertEqual(block.permutation.getState("minecraft:cardinal_direction"), "north", "回らない");
    assertEqual(block.permutation.getState("driveworks:color"), undefined, "色ステートは生えない");
  });
}
