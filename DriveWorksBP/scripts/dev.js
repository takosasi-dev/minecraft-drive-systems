/**
 * 動作確認用のコマンド。
 *
 *   /scriptevent driveworks:status   スクリプトが生きているか・保持件数の確認
 *   /scriptevent driveworks:probe    足元まわりの driveworks ブロックの状態を出す
 *   /scriptevent driveworks:effects  エレベーター演出に使える識別子を探して報告する
 *
 * `probe` が要になる。「ブロックは置けるのに動かない」とき、
 *   - onTick が回っていない（= カスタムコンポーネントが効いていない）
 *   - onTick は回っているがレッドストーンが 0 に見えている（= 受電の問題）
 * のどちらなのかを実機で切り分けられる。
 */

import { system, world } from "@minecraft/server";
import { settingsCount } from "./store.js";
import { trackedGearCount } from "./gears.js";
import { blockAt, lastTickAt, redstonePowerAt, tickLogSize } from "./util.js";
import { PARTICLES, spawnFx } from "./sfx.js";

/** probe が見る範囲（プレイヤーを中心に ±この値）。 */
const PROBE_RADIUS = 3;
/** 一度に報告する最大件数。 */
const PROBE_LIMIT = 8;

function say(message) {
  try {
    world.sendMessage(message);
  } catch {
    console.warn(message);
  }
}

function probe(player) {
  const dimension = player.dimension;
  const origin = player.location;
  const found = [];

  for (let dy = PROBE_RADIUS; dy >= -PROBE_RADIUS && found.length < PROBE_LIMIT; dy -= 1) {
    for (let dx = -PROBE_RADIUS; dx <= PROBE_RADIUS && found.length < PROBE_LIMIT; dx += 1) {
      for (let dz = -PROBE_RADIUS; dz <= PROBE_RADIUS && found.length < PROBE_LIMIT; dz += 1) {
        const loc = {
          x: Math.floor(origin.x) + dx,
          y: Math.floor(origin.y) + dy,
          z: Math.floor(origin.z) + dz,
        };
        const block = blockAt(dimension, loc);
        if (!block || !block.typeId.startsWith("driveworks:")) continue;

        let own = "n/a";
        try {
          const v = block.getRedstonePower();
          own = v === undefined ? "undefined" : String(v);
        } catch {
          own = "error";
        }

        const seen = lastTickAt(dimension.id, loc);
        const age = seen ? `${system.currentTick - seen.tick}t前` : "§c無し§r";

        found.push(
          `§7${loc.x},${loc.y},${loc.z}§r ${block.typeId.slice(11)} ` +
            `自身=${own} 実効=${redstonePowerAt(block)} onTick=${age}`
        );
      }
    }
  }

  if (found.length === 0) {
    say(`§e[driveworks]§r 半径 ${PROBE_RADIUS} に driveworks のブロックが見つかりません`);
    return;
  }
  say(`§a[driveworks]§r 近くのブロック(tick 記録 ${tickLogSize()} 件):`);
  for (const line of found) say("  " + line);
}

export function registerDevCommands() {
  system.afterEvents.scriptEventReceive?.subscribe((e) => {
    if (!e.id.startsWith("driveworks:")) return;

    switch (e.id) {
      case "driveworks:status":
        say(
          `§a[driveworks]§r 稼働中 / 保存済み設定 ${settingsCount()} 件 / ` +
            `回転中の歯車 ${trackedGearCount()} 体 / tick 記録 ${tickLogSize()} 件`
        );
        break;

      case "driveworks:probe": {
        const source = e.sourceEntity;
        const targets = source ? [source] : world.getAllPlayers();
        for (const player of targets) {
          try {
            probe(player);
          } catch (err) {
            say(`§c[driveworks]§r probe に失敗: ${err}`);
          }
        }
        break;
      }

      // 使っているパーティクルを、実行した人の前に横 1 列で出す。
      // 実機は知らない識別子でも例外を出さないので、出たかどうかは目で見るしかない
      case "driveworks:effects": {
        const source = e.sourceEntity;
        if (!source) break;
        const names = Object.keys(PARTICLES);
        names.forEach((name, i) => {
          const { x, y, z } = source.location;
          spawnFx(source.dimension, { x: x + i - (names.length - 1) / 2, y: y + 1.5, z: z + 2 }, name);
        });
        say(`§a[driveworks]§r 南に 2 マス、左から ${names.join(" / ")} を出しました`);
        break;
      }

      default:
        break;
    }
  });
}
