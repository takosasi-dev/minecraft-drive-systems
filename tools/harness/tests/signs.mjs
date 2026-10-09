// 大判標識（bigsign.js）。カスタムコンポーネントのイベントはスタブに無いので、
// コンポーネントのメソッドを直接呼び、system.run の 1 tick を settle で進める。

import fs from "node:fs";
import { BlockPermutation } from "@minecraft/server";
import { bigDims, bigSignComponent, bigSize, heldPreview } from "../../../DriveWorksBP/scripts/bigsign.js";

const DIR = "minecraft:cardinal_direction";
const PART = "driveworks:part";
const PART_HI = "driveworks:part_hi";

export default function ({ test, setup, settle, assert, assertEqual }) {
  // プレイヤーが置いた 1 個はステートの初期値（手持ち用の part n、16 部品以上は part_hi）
  const place = (dim, loc, typeId, dir) => {
    const [w, h] = bigDims(typeId);
    const n = w * h;
    const block = dim.place(loc, typeId, { [DIR]: dir, ...(n > 15 ? { [PART]: 0, [PART_HI]: Math.ceil(n / 16) } : { [PART]: n }) });
    bigSignComponent.onPlace({ block, dimension: dim });
    return block;
  };
  const partAt = (dim, loc) => dim.getBlock(loc).permutation.getState(PART);

  test("BS1: 大判の一辺は typeId から", () => {
    assertEqual(bigSize("driveworks:big2_sign_bio"), 2);
    assertEqual(bigSize("driveworks:big3_sign_volt"), 3);
    assertEqual(bigSize("driveworks:sign_bio"), 0);
  });

  test("BS2: 北向きの 2x2 は東（正面から見て右）と上へ並ぶ", async () => {
    const dim = setup();
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big2_sign_bio", "north");
    await settle();
    assertEqual(partAt(dim, { x: 0, y: 64, z: 0 }), 0, "置いた 1 個は左下に直る");
    assertEqual(partAt(dim, { x: 1, y: 64, z: 0 }), 1, "右下");
    assertEqual(partAt(dim, { x: 0, y: 65, z: 0 }), 2, "左上");
    assertEqual(partAt(dim, { x: 1, y: 65, z: 0 }), 3, "右上");
    assertEqual(dim.getBlock({ x: 1, y: 65, z: 0 }).permutation.getState(DIR), "north");
  });

  test("BS3: 南向きの 3x3 は西へ並ぶ", async () => {
    const dim = setup();
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big3_sign_rad", "south");
    await settle();
    assertEqual(partAt(dim, { x: -2, y: 64, z: 0 }), 2);
    assertEqual(partAt(dim, { x: -2, y: 66, z: 0 }), 8);
    assertEqual(dim.getBlock({ x: 2, y: 64, z: 0 }).typeId, "minecraft:air", "東には置かない");
  });

  test("BS4: 空いていなければ置かず、アイテムを返す", async () => {
    const dim = setup();
    dim.place({ x: 0, y: 65, z: 1 }, "minecraft:stone");
    // 東向きの右手は南（+Z）なので (0,65,1) が part 3 に当たる
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big2_sign_volt", "east");
    await settle();
    assertEqual(dim.getBlock({ x: 0, y: 64, z: 0 }).typeId, "minecraft:air", "置いた分は消える");
    assertEqual(dim.getBlock({ x: 0, y: 64, z: 1 }).typeId, "minecraft:air", "他も置かない");
    assertEqual(dim.spawnedItems.length, 1);
    assertEqual(dim.spawnedItems[0].itemStack.typeId, "driveworks:big2_sign_volt");
  });

  test("BS5: 置く前の確認で場所が足りなければ取り消す", async () => {
    const dim = setup();
    dim.place({ x: 1, y: 64, z: 0 }, "minecraft:stone");
    const player = dim.addPlayer({ x: 0.5, y: 64, z: 3.5 });
    const e = {
      block: dim.getBlock({ x: 0, y: 64, z: 0 }),
      // 実機の BlockPermutation と同じく typeId は無い（type.id だけ）
      permutationToPlace: BlockPermutation.resolve("driveworks:big2_sign_bio", { [DIR]: "north" }),
      cancel: false,
      player,
    };
    bigSignComponent.beforeOnPlayerPlace(e);
    assert(e.cancel, "取り消される");
    await settle();
    assertEqual(player.actionBars.at(-1)?.with.join(","), "2,2,1,64,0", "ふさいでいるマスを伝える");
  });

  test("BS6: どれか 1 枚を壊すと残りも消える（隣の別の標識は残す）", async () => {
    const dim = setup();
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big3_sign_poison", "west");
    place(dim, { x: 0, y: 64, z: 3 }, "driveworks:big2_sign_poison", "north");
    await settle();
    // 西向きの右手は北（-Z）。中央（part 4）は (0,65,-1)
    const mid = dim.getBlock({ x: 0, y: 65, z: -1 });
    assertEqual(mid.permutation.getState(PART), 4);
    const perm = mid.permutation;
    mid.setType("minecraft:air");
    bigSignComponent.onPlayerBreak({ block: mid, dimension: dim, brokenBlockPermutation: perm });
    await settle();
    for (let k = 0; k < 9; k += 1) {
      const loc = { x: 0, y: 64 + Math.floor(k / 3), z: -(k % 3) };
      assertEqual(dim.getBlock(loc).typeId, "minecraft:air", `part ${k}`);
    }
    assertEqual(partAt(dim, { x: 1, y: 65, z: 3 }), 3, "別の標識は残る");
  });

  test("BS7: 横長 2x1 は右にだけ、縦長 1x2 は上にだけ並ぶ。上を壊すと下も消える", async () => {
    const dim = setup();
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big2x1_sign_no_hazmat", "north");
    place(dim, { x: 0, y: 64, z: 3 }, "driveworks:big1x2_sign_no_fire", "north");
    await settle();
    assertEqual(partAt(dim, { x: 1, y: 64, z: 0 }), 1, "2x1 の右");
    assertEqual(dim.getBlock({ x: 0, y: 65, z: 0 }).typeId, "minecraft:air", "2x1 に 2 段目は無い");
    assertEqual(dim.getBlock({ x: 1, y: 64, z: 3 }).typeId, "minecraft:air", "1x2 に右は無い");
    const top = dim.getBlock({ x: 0, y: 65, z: 3 });
    assertEqual(top.permutation.getState(PART), 1);
    const perm = top.permutation;
    top.setType("minecraft:air");
    bigSignComponent.onPlayerBreak({ block: top, dimension: dim, brokenBlockPermutation: perm });
    await settle();
    assertEqual(dim.getBlock({ x: 0, y: 64, z: 3 }).typeId, "minecraft:air", "下も消える");
    assertEqual(partAt(dim, { x: 1, y: 64, z: 0 }), 1, "隣の 2x1 は残る");
  });

  test("BS8: 9x9 は part + 16 * part_hi で 81 部品。右上を壊すと左下まで消える", async () => {
    const dim = setup();
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big9x9_sign_face", "north");
    await settle();
    const top = dim.getBlock({ x: 8, y: 72, z: 0 });
    assertEqual(top.permutation.getState(PART), 0, "80 % 16");
    assertEqual(top.permutation.getState("driveworks:part_hi"), 5, "80 / 16");
    assertEqual(dim.getBlock({ x: 9, y: 64, z: 0 }).typeId, "minecraft:air", "10 列目は無い");
    const perm = top.permutation;
    top.setType("minecraft:air");
    bigSignComponent.onPlayerBreak({ block: top, dimension: dim, brokenBlockPermutation: perm });
    await settle();
    assertEqual(dim.getBlock({ x: 0, y: 64, z: 0 }).typeId, "minecraft:air", "左下も消える");
    assertEqual(dim.getBlock({ x: 4, y: 68, z: 0 }).typeId, "minecraft:air", "真ん中も消える");
  });

  test("BS10: 草花と薄い雪は上書きして並べる（石は BS4 のとおり止まる）", async () => {
    const dim = setup();
    dim.place({ x: 1, y: 64, z: 0 }, "minecraft:short_grass");
    dim.place({ x: 0, y: 65, z: 0 }, "minecraft:poppy");
    dim.place({ x: 1, y: 65, z: 0 }, "minecraft:snow_layer");
    place(dim, { x: 0, y: 64, z: 0 }, "driveworks:big2_sign_bio", "north");
    await settle();
    assertEqual(partAt(dim, { x: 1, y: 64, z: 0 }), 1, "草の上");
    assertEqual(partAt(dim, { x: 0, y: 65, z: 0 }), 2, "花の上");
    assertEqual(partAt(dim, { x: 1, y: 65, z: 0 }), 3, "雪の上");
  });

  test("BS11: 大判標識を持つと、置いたら並ぶ範囲の外周とふさがったマスを返す", () => {
    const dim = setup();
    const player = dim.addPlayer({ x: 0.5, y: 64, z: 3.5 });
    player.setRotation({ x: 0, y: 180 }); // 北を向く
    player.lookAt(dim.place({ x: 0, y: 63, z: 0 }, "minecraft:stone")); // 床の上面を見る
    dim.place({ x: 1, y: 65, z: 0 }, "minecraft:stone"); // 3x3 の真ん中
    assertEqual(heldPreview(player), undefined, "持っていなければ出さない");
    player.setHeldItem("driveworks:big3_sign_rad");
    const cells = heldPreview(player);
    assertEqual(cells.length, 9, "外周 8 + ふさがった真ん中 1");
    assertEqual(cells.filter((c) => c.blocked).map((c) => `${c.x},${c.y},${c.z}`).join(), "1,65,0");
    assertEqual(cells.map((c) => c.x).sort().join(), "0,0,0,1,1,1,2,2,2", "北向きは東へ並ぶ");
  });

  test("BS9: 大判のブロック JSON はステートの初期値が手持ち用で、その絵は全体（左下の切れ端ではない）", () => {
    const blocks = new URL("../../../DriveWorksBP/blocks/", import.meta.url);
    for (const [file, n] of [["big2_sign_bio.json", 4], ["big2x1_sign_no_entry.json", 2], ["big9x9_sign_face.json", 81]]) {
      const b = JSON.parse(fs.readFileSync(new URL(file, blocks), "utf8"))["minecraft:block"];
      const st = b.description.states;
      const first = st[PART][0] + 16 * (st[PART_HI]?.[0] ?? 0);
      assert(first >= n, `${file}: 初期値 ${first} が置いた部品と重なる`);
      const tex = b.components["minecraft:material_instances"]["*"].texture;
      assert(/_icon$|^dw_sign_/.test(tex), `${file}: 手持ちの絵が ${tex}`);
      const conds = b.permutations.filter((p) => p.components["minecraft:material_instances"]).length;
      assertEqual(conds, n, `${file}: 部品ごとの絵`);
      for (const v of Object.values(st)) assert(v.length <= 16, `${file}: ステートの値が 16 個を超える`);
    }
  });
}
