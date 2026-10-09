/**
 * 貨物エレベーター（driveworks:lift_base）
 *
 * ウィンチの荷台がエンティティなのに対して、こちらは**本物のブロックの床が
 * そのまま上下する**。床の上に建てたものも、乗っているプレイヤー・Mob も一緒に動く。
 *
 * 動かし方はメガピストンと同じ「調べてから動かす」の 2 段階。
 *   1. 1 段ぶんの行き先が全部空いているか、床に動かせないものが混ざっていないかを見る
 *   2. 問題なければ 1 マスぶん写して、元のマスを air にする
 *
 * 床の範囲は基部を起点にした w×d の長方形で、高さは基部の 1 つ上から。
 * 上げ下げの量（height）まで上がったら止まり、信号が切れると元の高さへ戻る。
 *
 * 中身を持つブロック（チェスト等）は**床に載せられない**（中身を失わせないため、
 * 見つけたらその場で止まる）。メガピストンと同じ禁止事項に従っている。
 */

import { ModalFormData } from "@minecraft/server-ui";
import {
  actionBar,
  blockAt,
  blockKey,
  entitiesAt,
  isAir,
  isCoordinateBound,
  isEndStop,
  redstonePowerAt,
} from "./util.js";
import { getBlockSettings, patchSettings, patchProgress, clearSettings } from "./store.js";
import { showForm } from "./forms.js";

export const LIFT_ID = "driveworks:lift_base";

export const MIN_SIZE = 1;
/**
 * 床の幅・奥行きの上限（v2.6.0 で 8 → 16）。
 * ponytail: 16×16 = 256 マスを 1 段ごとに写して消す（setPermutation + setType で 512 回）。
 * 門・扉の 64×64 に合わせると 1 段 8192 回になり、動くたびにゲームが固まるのでここで止めている。
 * もっと広げたいなら、1 評価で動かすマス数を区切って何 tick かに分けて写す作りにする。
 */
export const MAX_SIZE = 16;
export const MIN_HEIGHT = 1;
export const MAX_HEIGHT = 32;
export const DEFAULT_WIDTH = 3;
export const DEFAULT_DEPTH = 3;
export const DEFAULT_HEIGHT = 8;

/** 床に載せられないブロック（メガピストンと同じ考え方）。 */
const IMMOVABLE_IDS = new Set([
  "minecraft:bedrock",
  "minecraft:barrier",
  "minecraft:command_block",
  "minecraft:chain_command_block",
  "minecraft:repeating_command_block",
  "minecraft:structure_block",
  "minecraft:jigsaw",
  "minecraft:moving_block",
  "driveworks:end_stop",
]);

function clamp(value, min, max, fallback) {
  const n = typeof value === "number" ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

/**
 * 1 マス動くのにかける tick。
 * 実ブロックは 1 マス単位でしか動けないので、速いほど段差が続けて来て
 * 乗り心地が悪くなる。既定は 8 tick（4 tick ごとの評価 2 回に 1 回）。
 */
export const MIN_SPEED = 4;
export const MAX_SPEED = 16;
export const DEFAULT_SPEED = 8;

/** blockKey → 何回ぶん待ったか */
const cadence = new Map();

export function liftSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const rawSpeed = clamp(saved.speed, MIN_SPEED, MAX_SPEED, DEFAULT_SPEED);
  return {
    w: clamp(saved.w, MIN_SIZE, MAX_SIZE, DEFAULT_WIDTH),
    d: clamp(saved.d, MIN_SIZE, MAX_SIZE, DEFAULT_DEPTH),
    height: clamp(saved.height, MIN_HEIGHT, MAX_HEIGHT, DEFAULT_HEIGHT),
    offset: clamp(saved.offset, 0, MAX_HEIGHT, 0),
    speed: Math.round(rawSpeed / 4) * 4,
  };
}

/** いまの床のマス一覧。 */
export function floorCells(block, cfg) {
  const cells = [];
  const y = block.location.y + 1 + cfg.offset;
  for (let i = 0; i < cfg.w; i += 1) {
    for (let j = 0; j < cfg.d; j += 1) {
      cells.push({ x: block.location.x + i, y, z: block.location.z + j });
    }
  }
  return cells;
}

function movable(target) {
  if (!target) return false;
  if (IMMOVABLE_IDS.has(target.typeId)) return false;
  // driveworks の機構は座標をキーに設定・進行状態を持っている（store.js）。
  // 床に載せて動かすと管理データと現物がずれるので、載っていたらその場で止まる。
  // ベルトのように座標に紐づく持ち物が無いものだけは運べる（util.js の許可リスト）。
  if (isCoordinateBound(target)) return false;
  try {
    if (target.getComponent("minecraft:inventory")) return false;
  } catch {
    /* 中身を持たない普通のブロック */
  }
  return true;
}

/**
 * 床を 1 マスだけ動かす。
 * @param dy +1 で上、-1 で下
 * @returns "moved" | "blocked" | "empty"
 */
export function shiftFloor(block, cfg, dy) {
  const dimension = block.dimension;
  const cells = floorCells(block, cfg);

  // --- 1. 調べる
  const moving = [];
  for (const loc of cells) {
    const source = blockAt(dimension, loc);
    if (!source) return "blocked";
    if (isAir(source)) continue; // 穴は穴のまま運ぶ
    if (!movable(source)) return "blocked";

    const dest = blockAt(dimension, { x: loc.x, y: loc.y + dy, z: loc.z });
    if (!dest) return "blocked";
    if (!isAir(dest) && !isEndStop(dest)) return "blocked";
    if (isEndStop(dest)) return "blocked"; // 目印は「ここまで」の合図
    moving.push({ from: source, to: dest, loc });
  }
  if (moving.length === 0) return "empty";

  /**
   * 床に関わっているものを拾う（動かす前の位置で見る）。
   *
   * 見るのは 3 層。
   *   床の 1 つ上   … 普通に立っている
   *   床のマス自体  … 下降に落下が追いつかず、床にめり込みかけている
   *   行き先のマス  … 落ちすぎて床の下に潜っている
   * 上 1 層だけだと、落下が遅れた人を拾えずそのまま埋まる（実機で発生）。
   */
  const riders = [];
  const seen = new Set();
  for (const loc of cells) {
    for (const y of [loc.y + 1, loc.y, loc.y + dy]) {
      for (const entity of entitiesAt(dimension, { x: loc.x, y, z: loc.z })) {
        if (entity.typeId.startsWith("driveworks:")) continue;
        if (seen.has(entity.id)) continue;
        seen.add(entity.id);
        riders.push(entity);
      }
    }
  }
  /** 動かしたあとの床の上面（＝乗っているものの足元）。 */
  const newTopY = cells[0].y + dy + 1;

  // --- 3. 動かす。
  // 床は 1 層しかないので、行き先の層（y±1）は元の層と重ならない。
  // そのため「全部写す → 全部 air にする」の 2 パスで安全に入れ替えられる
  // （1 マスずつ写して消すと、多層の床では自分を潰すことになる作り）。
  for (const entry of moving) {
    try {
      entry.to.setPermutation(entry.from.permutation);
    } catch (e) {
      console.error(`[driveworks] 床の移動に失敗: ${e}`);
      return "blocked";
    }
  }
  for (const entry of moving) {
    try {
      entry.from.setType("minecraft:air");
    } catch {
      /* 消せなくても行き先には写っている */
    }
  }

  /**
   * 乗っているものの扱い。
   *
   * **上げるときだけ持ち上げる。下げるときは重力に任せる。**
   * 下げるときに一緒に 1 マス下げると、そのあいだの自然落下と二重になって
   * 床にめり込み、埋まってしまう（実機で発生）。
   * 落下速度のほうが下降より速いので、放っておいても必ず新しい床に着地する。
   *
   * 位置は「相対で ±1」ではなく**新しい床の上面を直接指定**する。
   * 相対だとズレが積み上がって、何往復かするうちに床から外れる。
   */
  for (const entity of riders) {
    try {
      const at = entity.location;
      if (dy > 0) {
        entity.teleport({ x: at.x, y: newTopY, z: at.z });
      } else if (at.y < newTopY - 0.05) {
        // 落ちすぎて床に埋まりかけている場合だけ引き上げる（保険）
        entity.teleport({ x: at.x, y: newTopY, z: at.z });
      }
    } catch {
      /* 直後に消えたエンティティは無視 */
    }
  }
  return "moved";
}

/** 4 tick ごとの本体。 */
export function runLift(block) {
  const cfg = liftSettings(block);
  const powered = redstonePowerAt(block) > 0;
  const key = blockKey(block.dimension.id, block.location);

  if (powered && cfg.offset >= cfg.height) {
    cadence.delete(key);
    return "top";
  }
  if (!powered && cfg.offset <= 0) {
    cadence.delete(key);
    return "bottom";
  }

  // この関数は 4 tick ごとに呼ばれる。設定した間隔になるまでは何もしない。
  const every = Math.max(1, Math.round(cfg.speed / 4));
  const waited = (cadence.get(key) ?? 0) + 1;
  if (waited < every) {
    cadence.set(key, waited);
    return "waiting";
  }
  cadence.set(key, 0);

  const dy = powered ? 1 : -1;
  const result = shiftFloor(block, cfg, dy);
  if (result === "blocked") return "blocked";

  // 床が空でも位置だけは進める（また物を置けば続きから動く）
  patchProgress(block.dimension.id, block.location, { offset: cfg.offset + dy });
  return dy > 0 ? "rising" : "lowering";
}

/**
 * 設定をまとめて適用する（門・アーム・扉と同じ入口の形）。
 *
 * 床が上がっている最中に w・d を変えると、範囲から外れたマスが「床」として
 * 扱われなくなり、そのブロックが空中に取り残される。
 * 門やアームは設定変更時に旧範囲を畳めるが、こちらの床はプレイヤーが載せた
 * 本物のブロックなので勝手に消すわけにもいかない。
 * そこで**下がっているときだけ大きさを変えられる**ようにしている。
 *
 * @returns { applied: true } / { applied: false, reason: "lower_first" }
 *          いずれの場合も、床の位置に影響しない height・speed は保存する。
 */
export function applyLiftConfig(block, next = {}) {
  const cfg = liftSettings(block);
  const w = clamp(next.w, MIN_SIZE, MAX_SIZE, cfg.w);
  const d = clamp(next.d, MIN_SIZE, MAX_SIZE, cfg.d);
  const height = clamp(next.height, MIN_HEIGHT, MAX_HEIGHT, cfg.height);
  const speed = clamp(next.speed, MIN_SPEED, MAX_SPEED, cfg.speed);

  const resizing = w !== cfg.w || d !== cfg.d;
  if (resizing && cfg.offset !== 0) {
    patchSettings(block.dimension.id, block.location, { height, speed });
    return { applied: false, reason: "lower_first", w: cfg.w, d: cfg.d, height, speed };
  }

  patchSettings(block.dimension.id, block.location, { w, d, height, speed });
  return { applied: true, w, d, height, speed };
}

function openConfig(player, block) {
  const cfg = liftSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.lift.title" })
        .slider({ translate: "driveworks.ui.lift.width" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.w,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.lift.depth" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.d,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.lift.height" }, MIN_HEIGHT, MAX_HEIGHT, {
          defaultValue: cfg.height,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.lift.speed" }, MIN_SPEED, MAX_SPEED, {
          defaultValue: cfg.speed,
          valueStep: 4,
        }),
    (response) => {
      const values = response.formValues ?? [];
      const w = clamp(Number(values[0]), MIN_SIZE, MAX_SIZE, DEFAULT_WIDTH);
      const d = clamp(Number(values[1]), MIN_SIZE, MAX_SIZE, DEFAULT_DEPTH);
      const height = clamp(Number(values[2]), MIN_HEIGHT, MAX_HEIGHT, DEFAULT_HEIGHT);
      const speed = clamp(Number(values[3]), MIN_SPEED, MAX_SPEED, DEFAULT_SPEED);

      const fresh = blockAt(dimension, location);
      if (!fresh || fresh.typeId !== LIFT_ID) return;

      const result = applyLiftConfig(fresh, { w, d, height, speed });
      if (!result.applied) {
        // 静的なキーで書いておく（validate.cjs が翻訳の有無を検査できるように）
        actionBar(player, "driveworks.msg.lift.lower_first");
        return;
      }
      actionBar(player, "driveworks.msg.lift.configured", result.w, result.d, result.height);
    }
  );
}

export const liftBaseComponent = {
  onPlace(e) {
    if (!getBlockSettings(e.block)) {
      patchSettings(e.block.dimension.id, e.block.location, {
        w: DEFAULT_WIDTH,
        d: DEFAULT_DEPTH,
        height: DEFAULT_HEIGHT,
        offset: 0,
      });
    }
  },
  onTick(e) {
    runLift(e.block);
  },
  onPlayerInteract(e) {
    if (!e.player) return;
    openConfig(e.player, e.block);
  },
};

export function forgetLift(dimensionId, location) {
  cadence.delete(blockKey(dimensionId, location));
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetLifts() {
  cadence.clear();
}

export function liftKey(dimensionId, location) {
  return blockKey(dimensionId, location);
}
