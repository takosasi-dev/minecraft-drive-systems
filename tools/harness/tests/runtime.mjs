// 実機でだけ起きる流れ（読み込み直後に ID でエンティティが引けない など）。

import { initWinch, runWinch, removePlatformFor } from "../../../DriveWorksBP/scripts/winch.js";
import { initCarousel, runCarousel } from "../../../DriveWorksBP/scripts/carousel.js";
import { getSettings, patchSettings } from "../../../DriveWorksBP/scripts/store.js";
import { extendRope } from "../../../DriveWorksBP/scripts/rope.js";

export default function ({ test, setup, assert, assertEqual }) {
  const count = (dim, type) => dim.getEntities({ type }).length;

  test("RT1: 荷台が ID で引けなくても、真下の列にいれば作り直さず引き継ぐ", () => {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:winch_base");
    dim.place({ x: 0, y: 53, z: 0 }, "minecraft:stone");
    const { entity } = initWinch(block);
    patchSettings(dim.id, block.location, { eid: "読み込み直後で引けない" });
    runWinch(block);
    assertEqual(count(dim, "driveworks:cargo_platform"), 1, "二重にならない");
    assertEqual(getSettings(dim.id, block.location).eid, entity.id, "ID を拾い直す");
    // 隣の列の荷台は拾わない
    const other = dim.place({ x: 1, y: 64, z: 0 }, "driveworks:winch_base");
    dim.place({ x: 1, y: 53, z: 0 }, "minecraft:stone");
    initWinch(other);
    assertEqual(count(dim, "driveworks:cargo_platform"), 2, "隣にも 1 体");
    patchSettings(dim.id, block.location, { eid: "引けない" });
    removePlatformFor(dim, block.location);
    assertEqual(count(dim, "driveworks:cargo_platform"), 1, "ベースを壊すと自分の列の荷台だけ消える");
  });

  test("RT1b: 縦に重ねたウィンチは、下のウィンチの荷台を拾わない", () => {
    const dim = setup();
    // 下のウィンチ B の本体が、上のウィンチ A の縦穴の床になる
    const lower = dim.place({ x: 0, y: 60, z: 0 }, "driveworks:winch_base");
    dim.place({ x: 0, y: 55, z: 0 }, "minecraft:stone");
    const { entity: lowerPlatform } = initWinch(lower);
    const upper = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:winch_base");
    const { entity: upperPlatform } = initWinch(upper);
    assert(upperPlatform && upperPlatform.id !== lowerPlatform.id, "上は自分の荷台を作る");
    assertEqual(count(dim, "driveworks:cargo_platform"), 2);
    removePlatformFor(dim, upper.location);
    assertEqual(lowerPlatform.isValid ?? true, true, "下の荷台は消えない");
    assertEqual(count(dim, "driveworks:cargo_platform"), 1);
  });

  test("RT2: 回転台も、真上にいれば作り直さず引き継ぐ", () => {
    const dim = setup();
    const block = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:carousel_controller");
    const entity = initCarousel(block);
    patchSettings(dim.id, block.location, { eid: "引けない" });
    runCarousel(block);
    assertEqual(count(dim, "driveworks:carousel_platform"), 1, "二重にならない");
    assertEqual(getSettings(dim.id, block.location).eid, entity.id);
  });

  test("RT4: ロープは草は上書きして伸び、松明の手前で止まる（壊さない）", () => {
    const dim = setup();
    const reel = dim.place({ x: 0, y: 64, z: 0 }, "driveworks:rope_reel");
    patchSettings(dim.id, reel.location, { length: 5 });
    dim.place({ x: 0, y: 63, z: 0 }, "minecraft:short_grass");
    dim.place({ x: 0, y: 62, z: 0 }, "minecraft:torch");
    assertEqual(extendRope(reel) === "blocked", false, "草の上には伸びる");
    assertEqual(extendRope(reel), "blocked", "松明で止まる");
    assertEqual(dim.getBlock({ x: 0, y: 62, z: 0 }).typeId, "minecraft:torch", "松明は残る");
  });
}
