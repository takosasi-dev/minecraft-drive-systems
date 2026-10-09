// 実機の API と食い違うと黙って効かないもの（スタブでは気づけない）を、表と突き合わせて止める。
// フック名・演出の識別子は @minecraft/server 2.0.0 の型定義と Mojang/bedrock-samples で確かめた値。

import fs from "node:fs";
import { KNOWN_PARTICLES, KNOWN_SOUNDS } from "@minecraft/server";
import { PARTICLES, SOUNDS } from "../../../DriveWorksBP/scripts/sfx.js";
import { isPassable } from "../../../DriveWorksBP/scripts/util.js";

/** BlockCustomComponent のフック（2.0.0）。onPlayerDestroy は無い（onPlayerBreak）。 */
const HOOKS = new Set([
  "beforeOnPlayerPlace", "onEntityFallOn", "onPlace", "onPlayerBreak", "onPlayerInteract",
  "onRandomTick", "onStepOff", "onStepOn", "onTick",
]);

const SCRIPTS = new URL("../../../DriveWorksBP/scripts/", import.meta.url);

export default function ({ test, setup, assert, assertEqual }) {
  test("API1: main.js が登録するカスタムコンポーネントのフック名は 2.0.0 にあるものだけ", async () => {
    const main = fs.readFileSync(new URL("main.js", SCRIPTS), "utf8");
    // import { a, b as c } from "./x.js" → 名前からファイル
    const from = new Map();
    for (const m of main.matchAll(/import\s*\{([^}]*)\}\s*from\s*"\.\/([\w.]+)"/g)) {
      for (const part of m[1].split(",")) {
        const [orig, alias] = part.trim().split(/\s+as\s+/);
        if (orig) from.set(alias ?? orig, [m[2], orig]);
      }
    }
    const registered = [...main.matchAll(/register\("([^"]+)",\s*(\w+)\)/g)];
    assert(registered.length > 10, "register の行が読めている");
    for (const [, id, name] of registered) {
      const [file, orig] = from.get(name) ?? [];
      assert(file, `${id}: ${name} の import が見つからない`);
      const component = (await import(new URL(file, SCRIPTS)))[orig];
      for (const key of Object.keys(component)) {
        if (typeof component[key] === "function") assert(HOOKS.has(key), `${id}: ${key} は 2.0.0 のフックに無い（呼ばれない）`);
      }
    }
  });

  test("API2: 演出の識別子はバニラに実在するもの", () => {
    for (const id of Object.values(PARTICLES)) assert(KNOWN_PARTICLES.has(id), `パーティクル ${id}`);
    for (const id of Object.values(SOUNDS)) assert(KNOWN_SOUNDS.has(id), `効果音 ${id}`);
  });

  test("API3: 通れるかは一覧だけで決める（2.0.0 に isSolid は無い）。花は通し、ボタンや石では止まる", () => {
    const dim = setup();
    const at = (x, id) => dim.place({ x, y: 64, z: 0 }, id);
    assertEqual(isPassable(at(0, "minecraft:poppy")), true, "花");
    assertEqual(isPassable(at(1, "minecraft:oak_sapling")), true, "苗木");
    assertEqual(isPassable(at(2, "minecraft:stone_button")), false, "ボタンは黙って壊さない");
    assertEqual(isPassable(at(3, "minecraft:stone")), false, "石");
    assertEqual(isPassable(at(4, "driveworks:end_stop")), false, "エンドストップ");
  });
}
