/**
 * 6.4 伸縮アーム（driveworks:crane_base / crane_segment / crane_head）
 *
 * 4 tick ごとに 1 ブロックずつ伸ばし、信号が切れたら先端から 1 ブロックずつ畳む。
 * 「1 セグメントぶんの処理は中断せず完了させてから新しい指示を反映する」（FR-A7）は、
 * 1 回の onTick で必ず 1 段だけ進める作りにすることで自然に満たしている。
 *
 * 伸長途中かどうかの進行状態はワールドをまたいで保持しない（仕様書 7 章）。
 * ただし読み込み直後に「自分が置いたセグメントが前方に残っている」場合は
 * 数え直して続きから動かす（resync）。仕様書の「常に縮小完了状態として扱う」より
 * 実際の見た目に近く、詰まり判定を誤らせないため。
 *
 * 液体モード（liq）では、水・溶岩のマスへ伸ばすときに元の液体を覚え、
 * 畳むときにその液体を戻す。覚える先は fill（先端から数えて i 段目 = i-1 文字目、
 * 長さは常に MAX_SEGMENTS）。液体モードでなくても液体のマスには伸びる（今までどおり）が、
 * 畳んだあとは空気になる。
 */

import { ModalFormData } from "@minecraft/server-ui";
import {
  OFFSET,
  actionBar,
  blockAt,
  blockKey,
  entitiesAt,
  facingFromYaw,
  isCreature,
  isEndStop,
  canOverwrite,
  redstonePowerAt,
} from "./util.js";
import { getBlockSettings, patchSettings, patchProgress, clearSettings } from "./store.js";
import { showForm } from "./forms.js";
import { MODE_DEFAULT, MODE_ID, pickMaterial, shortName } from "./material.js";
import { memoCode, vacatedType, withFill } from "./liquid.js";

export const BASE_ID = "driveworks:crane_base";
export const SEGMENT_ID = "driveworks:crane_segment";
export const HEAD_ID = "driveworks:crane_head";

export const MIN_SEGMENTS = 1;
/** 段数の上限（v2.6.0 で 32 → 64）。 */
export const MAX_SEGMENTS = 64;
export const DEFAULT_SEGMENTS = 5;

/** エンティティが退くのを待つ上限（FR-A4。4 tick × 5 回 = 20 tick）。 */
const MAX_WAIT_TICKS = 20;

/** ドロップダウンの並び。 */
const DIRECTIONS = ["north", "south", "east", "west", "up", "down"];

/** blockKey → { len, jam, wait } */
const state = new Map();

function stateOf(block) {
  const key = blockKey(block.dimension.id, block.location);
  let entry = state.get(key);
  if (!entry) {
    entry = { len: 0, jam: false, wait: 0 };
    state.set(key, entry);
  }
  return entry;
}

/** 設定（未設定なら既定値）。 */
export function craneSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const dir = DIRECTIONS.includes(saved.dir) ? saved.dir : "north";
  const rawSeg = typeof saved.seg === "number" ? saved.seg : DEFAULT_SEGMENTS;
  const seg = Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.round(rawSeg)));
  const mat = typeof saved.mat === "string" ? saved.mat : undefined;
  const len = typeof saved.len === "number" ? Math.max(0, Math.round(saved.len)) : undefined;
  const fill =
    typeof saved.fill === "string" && saved.fill.length === MAX_SEGMENTS
      ? saved.fill
      : "0".repeat(MAX_SEGMENTS);
  // liq: 液体モード / fill: 段ごとの元の液体
  return { dir, seg, mat, len, liq: saved.liq === true, fill };
}

/** i 段目（1 始まり）をどかしたあとに置くブロック。 */
function vacatedAt(cfg, i) {
  return vacatedType(cfg.liq, cfg.fill[i - 1]);
}

/** このアームが使うブロック。未指定なら専用のセグメント / 先端。 */
export function segmentIdOf(cfg) {
  return cfg?.mat ?? SEGMENT_ID;
}

export function headIdOf(cfg) {
  return cfg?.mat ?? HEAD_ID;
}

/** 自分が置いた部材か。 */
function isOurPart(block, cfg) {
  if (!block) return false;
  return block.typeId === segmentIdOf(cfg) || block.typeId === headIdOf(cfg);
}

/** 伸びている長さを保存する。ワールドを読み込み直しても数え直さずに済む。 */
function saveLength(block, len) {
  patchProgress(block.dimension.id, block.location, { len });
}

/**
 * 設置時の既定値（FR-A1）。
 * onPlace はプレイヤーを持たないので、まず north・5 段で作っておき、
 * 直後に来る playerPlaceBlock で向きだけ入れ直す。
 * `auto` が立っている間だけ上書きするので、設定済みのアームは触らない。
 */
export function initCrane(block) {
  if (getBlockSettings(block)) return;
  patchSettings(block.dimension.id, block.location, {
    dir: "north",
    seg: DEFAULT_SEGMENTS,
    auto: true,
  });
}

/** 設置したプレイヤーの向きを既定の伸長方向にする。 */
export function applyPlacementFacing(block, player) {
  const saved = getBlockSettings(block);
  if (!saved || saved.auto !== true) return;
  try {
    patchSettings(block.dimension.id, block.location, {
      dir: facingFromYaw(player.getRotation().y),
    });
  } catch {
    /* 向きが取れなければ north のまま */
  }
}

function targetOf(block, dir, index) {
  const offset = OFFSET[dir];
  return {
    x: block.location.x + offset.x * index,
    y: block.location.y + offset.y * index,
    z: block.location.z + offset.z * index,
  };
}

function withinBuildLimit(dimension, loc) {
  try {
    const range = dimension.heightRange;
    if (!range) return true;
    return loc.y >= range.min && loc.y < range.max; // max は置けない側（オーバーワールドは -64〜320 で、置けるのは 319 まで）
  } catch {
    return true;
  }
}

/**
 * 前方に残っている自分のセグメントを数え直す。
 *
 * 材質を指定している場合は数え直さない。
 * 石などありふれたブロックを指定していると、たまたま前に積まれていた
 * プレイヤーの建築物をアームの一部と誤認して消してしまうため
 * （8 章の「無警告で破壊しない」に反する）。
 * 材質指定のときは保存してある長さ（`len`）だけを信じる。
 */
function resync(block, cfg, limit) {
  if (cfg.mat) return 0;
  let len = 0;
  for (let i = 1; i <= limit; i += 1) {
    const b = blockAt(block.dimension, targetOf(block, cfg.dir, i));
    if (!isOurPart(b, cfg)) break;
    len = i;
  }
  return len;
}

/** いまの長さ。保存値があればそれを、無ければ現物から数える。 */
function lengthOf(block, cfg, st, limit) {
  if (st.len > 0) return st.len;
  if (typeof cfg.len === "number" && cfg.len > 0) {
    st.len = Math.min(cfg.len, limit);
    return st.len;
  }
  st.len = resync(block, cfg, limit);
  return st.len;
}

/** 伸長を 1 段進める。戻り値はテスト用の状態文字列。 */
export function extendStep(block) {
  const cfg = craneSettings(block);
  const { dir, seg } = cfg;
  const st = stateOf(block);

  lengthOf(block, cfg, st, seg);
  if (st.len > seg) {
    // 設定が縮められた。余ったぶんを畳んでいく。
    return retractStep(block);
  }
  if (st.len >= seg) return "done";

  const index = st.len + 1;
  const loc = targetOf(block, dir, index);
  const dimension = block.dimension;

  if (!withinBuildLimit(dimension, loc)) {
    st.jam = true;
    return "jammed";
  }

  const target = blockAt(dimension, loc);
  if (!target) {
    st.jam = true;
    return "jammed"; // 未ロード。無理に置きに行かない
  }

  // すでに自分のセグメントが建っている（読み込み直後など）。数えるだけで進む。
  // 材質を指定しているときは誤認が怖いので、この近道は使わない。
  if (!cfg.mat && isOurPart(target, cfg)) {
    st.len = index;
    st.wait = 0;
    saveLength(block, st.len);
    return "resync";
  }

  // エンドストップは「ここで止まれ」の目印。詰まりとは区別して静かに止まる。
  if (isEndStop(target)) {
    st.jam = true;
    return "stopped";
  }

  // 既存の建築物は壊さない（8 章の禁止事項）。詰まりとして止まる。松明・レールなども壊さない（v2.7.2）
  if (!canOverwrite(target)) {
    st.jam = true;
    return "jammed";
  }

  // プレイヤー・Mob がいる間は最大 20 tick 待つ（FR-A4）。
  if (entitiesAt(dimension, loc).some(isCreature)) {
    st.wait += 4;
    if (st.wait >= MAX_WAIT_TICKS) {
      st.jam = true;
      return "jammed";
    }
    return "waiting";
  }

  // 液体モードのときだけ元の液体を覚える（オフで伸ばした水は戻さない）
  const code = cfg.liq ? memoCode(target) : "0";
  try {
    target.setType(index === seg ? headIdOf(cfg) : segmentIdOf(cfg));
  } catch (e) {
    console.error(`[driveworks] アームの伸長に失敗: ${e}`);
    st.jam = true;
    return "jammed";
  }
  // 覚えた液体は落ちたら戻せなくなるので、まとめ書きを待たずに即保存する（門と同じ）
  const fill = withFill(cfg.fill, index - 1, code);
  if (fill !== cfg.fill) patchSettings(block.dimension.id, block.location, { fill });
  st.len = index;
  st.wait = 0;
  st.jam = false;
  saveLength(block, st.len);
  return index === seg ? "done" : "extending";
}

/** 収縮を 1 段進める。 */
export function retractStep(block) {
  const cfg = craneSettings(block);
  const st = stateOf(block);

  lengthOf(block, cfg, st, MAX_SEGMENTS);
  if (st.len === 0) {
    st.jam = false;
    st.wait = 0;
    saveLength(block, 0);
    return "done";
  }

  const tip = blockAt(block.dimension, targetOf(block, cfg.dir, st.len));
  if (isOurPart(tip, cfg)) {
    try {
      tip.setType(vacatedAt(cfg, st.len));
    } catch (e) {
      console.error(`[driveworks] アームの収縮に失敗: ${e}`);
      return "blocked";
    }
  }
  st.len -= 1;
  st.jam = false;
  st.wait = 0;
  saveLength(block, st.len);
  return st.len === 0 ? "done" : "retracting";
}

/** 4 tick ごとの本体（FR-A2・FR-A6）。 */
export function runCrane(block) {
  return redstonePowerAt(block) > 0 ? extendStep(block) : retractStep(block);
}

/**
 * いま伸びているぶんを全部畳む。
 * 伸長方向や材質を変えたときに、古い部材が取り残されないようにするために使う。
 */
function dismantle(block, cfg) {
  const st = stateOf(block);
  const len = Math.max(st.len, typeof cfg.len === "number" ? cfg.len : 0);
  for (let i = len; i >= 1; i -= 1) {
    const part = blockAt(block.dimension, targetOf(block, cfg.dir, i));
    if (!isOurPart(part, cfg)) continue;
    try {
      part.setType(vacatedAt(cfg, i));
    } catch {
      /* 消せなければその場に残す */
    }
  }
  st.len = 0;
  st.jam = false;
  st.wait = 0;
}

/**
 * 設定をまとめて適用する。フォームからもレンチの貼り付けからも通る入口。
 * 向きか材質が変わるときは、古い部材を取り残さないよう先に畳む。
 */
export function applyCraneConfig(block, next = {}) {
  const cfg = craneSettings(block);
  const dir = DIRECTIONS.includes(next.dir) ? next.dir : cfg.dir;
  const seg = Math.max(
    MIN_SEGMENTS,
    Math.min(MAX_SEGMENTS, Math.round(typeof next.seg === "number" ? next.seg : cfg.seg))
  );
  const mat = typeof next.mat === "string" ? next.mat : undefined;
  // 液体モードはレンチの貼り付けで来たときだけ変える（フォームからは渡さない）
  const liq = next.liq === undefined ? cfg.liq : next.liq === true;

  if (dir !== cfg.dir || mat !== cfg.mat) dismantle(block, cfg);

  patchSettings(block.dimension.id, block.location, {
    dir,
    seg,
    mat,
    liq,
    len: stateOf(block).len,
    auto: false,
  });
  return { dir, seg, mat, liq };
}

/**
 * そのマスのセグメント・先端を持っているベースを探す。
 * アームはベースから一直線に伸びるので、6 方向 × MAX_SEGMENTS マスを逆にたどる。
 */
export function baseOwning(dimension, loc) {
  for (let n = 1; n <= MAX_SEGMENTS; n += 1) {
    for (const dir of DIRECTIONS) {
      const o = OFFSET[dir];
      const candidate = blockAt(dimension, { x: loc.x - o.x * n, y: loc.y - o.y * n, z: loc.z - o.z * n });
      if (!candidate || candidate.typeId !== BASE_ID) continue;
      const cfg = craneSettings(candidate);
      if (cfg.dir !== dir) continue;
      if (n > lengthOf(candidate, cfg, stateOf(candidate), MAX_SEGMENTS)) continue;
      if (isOurPart(blockAt(dimension, loc), cfg)) return candidate;
    }
  }
  return undefined;
}

/**
 * 液体モードを切り替える（バルブ用）。
 * @returns 切り替えたあとの値
 */
export function toggleCraneLiquid(block) {
  const on = !craneSettings(block).liq;
  patchSettings(block.dimension.id, block.location, { liq: on });
  return on;
}

/** 右クリックの設定フォーム（FR-A1）。 */
function openConfig(player, block) {
  const dimensionId = block.dimension.id;
  const location = { ...block.location };
  const cfg = craneSettings(block);
  const { dir, seg } = cfg;

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.crane.title" })
        .dropdown(
          { translate: "driveworks.ui.crane.direction" },
          DIRECTIONS.map((d) => ({ translate: `driveworks.dir.${d}` })),
          { defaultValueIndex: Math.max(0, DIRECTIONS.indexOf(dir)) }
        )
        .slider({ translate: "driveworks.ui.crane.segments" }, MIN_SEGMENTS, MAX_SEGMENTS, {
          defaultValue: seg,
          valueStep: 1,
        })
        .dropdown(
          { translate: "driveworks.ui.material.mode" },
          [
            { translate: "driveworks.ui.material.default" },
            { translate: "driveworks.ui.material.hand" },
            { translate: "driveworks.ui.material.id" },
          ],
          { defaultValueIndex: cfg.mat ? MODE_ID : MODE_DEFAULT }
        )
        .textField({ translate: "driveworks.ui.material.id_label" }, "minecraft:stone", {
          defaultValue: cfg.mat ?? "",
        }),
    (response) => {
      const values = response.formValues ?? [];
      const nextDir = DIRECTIONS[Number(values[0]) || 0] ?? "north";
      const nextSeg = Math.max(MIN_SEGMENTS, Math.min(MAX_SEGMENTS, Math.round(Number(values[1]))));

      const picked = pickMaterial(player, Number(values[2]) || MODE_DEFAULT, values[3]);
      if (picked.error) {
        // 材質が決まらないときは何も変更しない（半端な状態にしないため）
        actionBar(player, `driveworks.msg.material.${picked.error}`);
        return;
      }

      const fresh = blockAt(block.dimension, location);
      if (!fresh || fresh.typeId !== BASE_ID) return;

      applyCraneConfig(fresh, { dir: nextDir, seg: nextSeg, mat: picked.id });

      if (picked.id) actionBar(player, "driveworks.msg.material.set", shortName(picked.id));
      else actionBar(player, "driveworks.msg.crane.configured", nextSeg);
    }
  );
}

export const craneBaseComponent = {
  onPlace(e) {
    initCrane(e.block);
  },
  onTick(e) {
    runCrane(e.block);
  },
  /** スニークの有無にかかわらず開く（gate.js の同じ箇所と同じ理由）。 */
  onPlayerInteract(e) {
    const player = e.player;
    if (!player) return;
    openConfig(player, e.block);
  },
};

/** ベースが壊されたとき。置いたセグメントはその場に残す。 */
export function forgetCrane(dimensionId, location) {
  state.delete(blockKey(dimensionId, location));
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetCranes() {
  state.clear();
}

export function craneState(block) {
  return { ...stateOf(block) };
}
