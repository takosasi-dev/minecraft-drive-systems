// v2.6.0 の門: 開き方・速さ・連動チャンネル・逆引き・レンチのコピー
import {
  cellLocation,
  configureGate,
  frameOwning,
  gateFrameComponent,
  gateSettings,
  runGate,
} from "../../../DriveWorksBP/scripts/gate.js";
import { handleWrenchOnBlock } from "../../../DriveWorksBP/scripts/wrench.js";

export default function ({ test, setup, assertEqual, advanceTicks }) {
  const PANEL = "driveworks:gate_panel";

  function gate(dim, x, power, w, h, extra) {
    const block = dim.place({ x, y: 64, z: 0 }, "driveworks:gate_frame", {}, power);
    configureGate(block, w, h, "north", undefined, undefined, extra);
    return block;
  }
  const at = (dim, block, i, j) => dim.getBlock(cellLocation(block, "north", i, j)).typeId;

  test("門: 左から消える開き方は列ごとに開く", () => {
    const dim = setup();
    const block = gate(dim, 0, 15, 3, 2, { pat: "left" });
    assertEqual(runGate(block, true), "opening");
    assertEqual(at(dim, block, 0, 0), "minecraft:air", "左の列の下が消える");
    assertEqual(at(dim, block, 0, 1), "minecraft:air", "左の列の上も消える");
    assertEqual(at(dim, block, 1, 0), PANEL, "隣の列は残る");
    runGate(block, true);
    assertEqual(runGate(block, true), "open", "幅ぶんで開き切る");
    runGate(block, false);
    assertEqual(at(dim, block, 2, 0), PANEL, "閉じるときは最後に開けた列から");
    assertEqual(at(dim, block, 0, 0), "minecraft:air", "左の列はまだ開いている");
  });

  test("門: 上から消える開き方", () => {
    const dim = setup();
    const block = gate(dim, 0, 15, 2, 3, { pat: "down" });
    runGate(block, true);
    assertEqual(at(dim, block, 0, 2), "minecraft:air", "いちばん上が先");
    assertEqual(at(dim, block, 0, 0), PANEL, "下は残る");
  });

  test("門: 真ん中から割れる開き方（奇数幅・偶数幅）", () => {
    const dim = setup();
    const odd = gate(dim, 0, 15, 5, 1, { pat: "split" });
    runGate(odd, true);
    assertEqual(at(dim, odd, 2, 0), "minecraft:air", "奇数幅は真ん中 1 列から");
    assertEqual(at(dim, odd, 1, 0), PANEL);
    runGate(odd, true);
    assertEqual(at(dim, odd, 1, 0), "minecraft:air", "次は両隣");
    assertEqual(at(dim, odd, 3, 0), "minecraft:air");
    assertEqual(runGate(odd, true), "open", "3 回で開き切る");

    const even = gate(dim, 20, 15, 4, 1, { pat: "split" });
    runGate(even, true);
    assertEqual(at(dim, even, 1, 0), "minecraft:air", "偶数幅は真ん中 2 列から");
    assertEqual(at(dim, even, 2, 0), "minecraft:air");
    assertEqual(at(dim, even, 0, 0), PANEL);
  });

  test("門: 速さ 3 なら 1 回で 3 段動く", () => {
    const dim = setup();
    const block = gate(dim, 0, 15, 1, 4, { spd: 3 });
    assertEqual(runGate(block, true), "opening");
    assertEqual(at(dim, block, 0, 2), "minecraft:air", "3 段目まで消える");
    assertEqual(at(dim, block, 0, 3), PANEL, "4 段目は残る");
    assertEqual(runGate(block, true), "open");
    runGate(block, false);
    assertEqual(at(dim, block, 0, 1), PANEL, "閉じるときも 3 段");
    assertEqual(at(dim, block, 0, 0), "minecraft:air");
  });

  test("門: 同じチャンネルの門は一緒に開く", () => {
    const dim = setup();
    const a = gate(dim, 0, 15, 1, 1, { ch: 7 });
    const b = gate(dim, 10, 0, 1, 1, { ch: 7 });
    const c = gate(dim, 20, 0, 1, 1, { ch: 8 });
    gateFrameComponent.onTick({ block: a });
    gateFrameComponent.onTick({ block: b });
    gateFrameComponent.onTick({ block: c });
    assertEqual(at(dim, b, 0, 0), "minecraft:air", "電気の来ていない門も開く");
    assertEqual(at(dim, c, 0, 0), PANEL, "別チャンネルは開かない");

    dim.getBlock(a.location).setRedstonePower(0);
    advanceTicks(20);
    gateFrameComponent.onTick({ block: a });
    gateFrameComponent.onTick({ block: b });
    assertEqual(at(dim, b, 0, 0), PANEL, "電気が切れたら一緒に閉じる");
  });

  test("門: パネルからフレームを逆引きし、フレームを壊したら引けなくなる", () => {
    const dim = setup();
    const block = gate(dim, 0, 0, 2, 2);
    const cell = cellLocation(block, "north", 1, 1);
    assertEqual(frameOwning(dim, cell)?.location.x, 0, "逆引きできる");
    configureGate(block, 1, 1, "north");
    assertEqual(frameOwning(dim, cell), undefined, "範囲外になったマスは外れる");
    dim.getBlock(block.location).setType("minecraft:air");
    assertEqual(frameOwning(dim, cellLocation(block, "north", 0, 0)), undefined, "フレームが無ければ無し");
  });

  test("門: レンチで開き方・速さ・チャンネル・液体モード・自動で閉じる秒数も写る", () => {
    const dim = setup();
    const src = gate(dim, 0, 0, 2, 2, { pat: "split", spd: 4, ch: 12, liq: true });
    configureGate(src, 2, 2, "north", undefined, 9);
    const dst = gate(dim, 20, 0, 1, 1);
    const player = dim.addPlayer({ x: 0, y: 64, z: 3 });
    player.setHeldItem("driveworks:gear_wrench");
    player.isSneaking = true;
    handleWrenchOnBlock(player, src);
    player.isSneaking = false;
    handleWrenchOnBlock(player, dst);
    const cfg = gateSettings(dst);
    assertEqual(cfg.pat, "split");
    assertEqual(cfg.spd, 4);
    assertEqual(cfg.ch, 12);
    assertEqual(cfg.liq, true);
    assertEqual(cfg.auto, 9);
  });
}
