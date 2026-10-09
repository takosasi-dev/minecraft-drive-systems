/**
 * 6.5 大型門（driveworks:gate_frame / driveworks:gate_panel）
 *
 * frame を起点に「右手側へ幅ぶん・真上へ高さぶん」の長方形にパネルを並べる。
 * frame 自身のマスにはパネルを置かない（frame は門の土台）。
 *
 *   信号オン  … 下段の横一列から上段へ向けて 1 段ずつ消す（FR-D3）
 *   信号オフ  … 上段の横一列から下段へ向けて 1 段ずつ戻す（FR-D4）
 *
 * どのマスを自分の管理下と見なすかは設定に mask（"1"/"0" の文字列）として持つ。
 * 最初から別のブロックが建っていたマスは管理外になり、以後の開閉で触らない（FR-D2）。
 * 幅・高さを縮めたときは、範囲から外れたマスがそのまま mask から消えるので、
 * すでに置いたパネルは残ったまま管理外になる（FR-D2a）。
 */

import { system } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import {
  OFFSET,
  RIGHT_OF,
  actionBar,
  blockAt,
  blockKey,
  parseBlockKey,
  entitiesAt,
  isAir,
  isCreature,
  redstonePowerAt,
} from "./util.js";
import { getBlockSettings, getSettings, patchSettings, patchProgress, clearSettings } from "./store.js";
import { showForm } from "./forms.js";
import { canFill as canFillLiquid, memoCode, vacatedType, withFill } from "./liquid.js";

/** パネルを置いてよい（＝開いている）マスか。 */
function canFill(b, cfg) {
  return canFillLiquid(b, cfg.liq);
}
import { MODE_DEFAULT, MODE_ID, pickMaterial, shortName } from "./material.js";

export const FRAME_ID = "driveworks:gate_frame";
export const PANEL_ID = "driveworks:gate_panel";

export const MIN_SIZE = 1;
/** 幅・高さの上限（v2.4.2 で 16 → 64）。 */
export const MAX_SIZE = 64;
export const DEFAULT_WIDTH = 4;
export const DEFAULT_HEIGHT = 3;

const DIRECTIONS = ["north", "south", "east", "west"];

/** オートクローズの上限（秒）。0 は「閉じない」。 */
export const MAX_AUTO = 30;

/** 開き方。どの列（段）から順に消すか。 */
export const PATTERNS = ["up", "down", "left", "right", "split"];

/** 1 評価（4 tick）で何列ぶん動かすか。 */
export const MAX_SPEED = 8;

/** 連動チャンネルの上限。0 は「連動しない」。 */
export const MAX_CHANNEL = 99;

/** 開き切ったことを外へ知らせるステート（リミットスイッチ）。 */
const STATE_DONE = "driveworks:done";

/** blockKey → { cleared: 何列ぶん開いているか, synced: boolean } */
const state = new Map();

/** パネルのマスの blockKey → 持ち主のフレームの blockKey（右クリックでフレームを探す逆引き）。 */
const owners = new Map();

/** "次元|チャンネル" → (フレームの blockKey → そのフレームが最後に電気を受けた tick)。 */
const channels = new Map();

function stateOf(block) {
  const key = blockKey(block.dimension.id, block.location);
  let entry = state.get(key);
  if (!entry) {
    entry = { cleared: 0, synced: false };
    state.set(key, entry);
  }
  return entry;
}

/** 設定（未設定なら既定値。mask は全マス管理対象として扱う）。 */
export function gateSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const w = clampSize(saved.w, DEFAULT_WIDTH);
  const h = clampSize(saved.h, DEFAULT_HEIGHT);
  const dir = DIRECTIONS.includes(saved.dir) ? saved.dir : "north";
  const mask = typeof saved.mask === "string" && saved.mask.length === w * h ? saved.mask : "1".repeat(w * h);
  const mat = typeof saved.mat === "string" ? saved.mat : undefined;
  const fill = typeof saved.fill === "string" && saved.fill.length === w * h ? saved.fill : "0".repeat(w * h);
  return {
    w,
    h,
    dir,
    mask,
    mat,
    // 液体モード: 液体の中にもパネルを置き、開けたら元の液体に戻す。fill はマスごとの元の液体。
    liq: saved.liq === true,
    fill,
    // 手で開けたあと自動で閉じるまでの秒数。0 なら閉じない。
    auto: Math.max(0, Math.min(MAX_AUTO, Math.round(Number(saved.auto) || 0))),
    pat: PATTERNS.includes(saved.pat) ? saved.pat : "up",
    spd: clampInt(saved.spd, 1, MAX_SPEED, 1),
    ch: clampInt(saved.ch, 0, MAX_CHANNEL, 0),
    configured: typeof saved.w === "number",
  };
}

function clampInt(value, min, max, fallback) {
  const n = typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;
  return Math.max(min, Math.min(max, n));
}

/** 開き方ごとの列の数。 */
export function lineCount({ pat, w, h }) {
  if (pat === "left" || pat === "right") return w;
  if (pat === "split") return Math.ceil(w / 2);
  return h;
}

/** 開ける順で k 番目の列に入るマス [i, j] の一覧。 */
function lineCells({ pat, w, h }, k) {
  const out = [];
  const column = (i) => {
    for (let j = 0; j < h; j += 1) out.push([i, j]);
  };
  const row = (j) => {
    for (let i = 0; i < w; i += 1) out.push([i, j]);
  };
  if (pat === "down") row(h - 1 - k);
  else if (pat === "left") column(k);
  else if (pat === "right") column(w - 1 - k);
  else if (pat === "split") {
    // 真ん中から外へ。幅が偶数なら真ん中の 2 列から
    const a = Math.floor((w - 1) / 2) - k;
    const b = Math.ceil((w - 1) / 2) + k;
    column(a);
    if (b !== a) column(b);
  } else row(k);
  return out;
}

/** この門が使うブロック。未指定なら専用の門パネル。 */
export function panelIdOf(cfg) {
  return cfg?.mat ?? PANEL_ID;
}

function clampSize(value, fallback) {
  const n = typeof value === "number" ? Math.round(value) : fallback;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, n));
}

/** 幅 i 番目・高さ j 段目のマスの座標。frame の 1 つ上から積む。 */
export function cellLocation(block, dir, i, j) {
  const right = OFFSET[RIGHT_OF[dir]] ?? OFFSET.east;
  return {
    x: block.location.x + right.x * i,
    y: block.location.y + 1 + j,
    z: block.location.z + right.z * i,
  };
}

function managed(mask, w, i, j) {
  return mask[j * w + i] === "1";
}

function isPanel(b, cfg) {
  return !!b && b.typeId === panelIdOf(cfg);
}

/**
 * 設定を確定してパネルを並べる（FR-D2・FR-D2a）。
 * 既に別のブロックがあるマスは管理外（mask=0）にして触らない。
 * extra … 開き方・速度・チャンネル・液体モード（{ pat, spd, ch, liq }。省略した項目は今の値のまま）
 */
export function configureGate(block, w, h, dir, mat, auto, extra = {}) {
  const dimension = block.dimension;
  const previous = gateSettings(block);
  const next = { ...previous, ...extra, w, h, dir, mat };
  if (previous.configured) unindexOwner(dimension.id, block.location, previous);
  const panelId = panelIdOf(next);

  // 材質を変えたときだけ、旧材質のパネルを先に片付ける。
  // （範囲を縮めただけのときは FR-D2a どおりその場に残す）
  if (previous.configured && panelIdOf(previous) !== panelId) {
    for (let j = 0; j < previous.h; j += 1) {
      for (let i = 0; i < previous.w; i += 1) {
        if (!managed(previous.mask, previous.w, i, j)) continue;
        const old = blockAt(dimension, cellLocation(block, previous.dir, i, j));
        if (!isPanel(old, previous)) continue;
        try {
          old.setType("minecraft:air");
        } catch {
          /* 消せなければそのまま（次の判定で管理外になる） */
        }
      }
    }
  }

  const flags = [];
  const fills = [];
  for (let j = 0; j < h; j += 1) {
    for (let i = 0; i < w; i += 1) {
      const loc = cellLocation(block, dir, i, j);
      const target = blockAt(dimension, loc);
      // 置いたままのパネルは、前回覚えた液体を引き継ぐ
      const sameCell = previous.dir === dir && i < previous.w && j < previous.h;
      fills[j * w + i] = sameCell ? previous.fill[j * previous.w + i] : "0";
      if (isPanel(target, next)) {
        flags[j * w + i] = "1";
        continue;
      }
      if (canFill(target, next)) {
        const code = memoCode(target);
        try {
          target.setType(panelId);
          flags[j * w + i] = "1";
          fills[j * w + i] = code;
          continue;
        } catch {
          /* 置けなければ管理外にする */
        }
      }
      flags[j * w + i] = "0";
    }
  }

  const mask = flags.join("");
  patchSettings(dimension.id, block.location, {
    ...extra,
    w,
    h,
    dir,
    mask,
    fill: fills.join(""),
    mat,
    auto: auto === undefined ? previous.auto : Math.max(0, Math.min(MAX_AUTO, Math.round(auto))),
  });
  indexOwner(block, gateSettings(block));
  const st = stateOf(block);
  st.cleared = 0;
  st.synced = true;
  st.manual = false;
  st.manualAt = undefined;
  setLimit(block, false);
  return mask;
}

/** 読み込み直後など、進行状態が分からないときに現物から数え直す。逆引きもここで作り直す。 */
function resync(block, cfg) {
  const { w, dir, mask } = cfg;
  const st = stateOf(block);
  indexOwner(block, cfg);
  const lines = lineCount(cfg);
  let cleared = 0;
  for (let k = 0; k < lines; k += 1) {
    let allOpen = true;
    for (const [i, j] of lineCells(cfg, k)) {
      if (!managed(mask, w, i, j)) continue;
      const b = blockAt(block.dimension, cellLocation(block, dir, i, j));
      if (!canFill(b, cfg)) {
        allOpen = false;
        break;
      }
    }
    if (!allOpen) break;
    cleared = k + 1;
  }
  st.cleared = cleared;
  st.synced = true;
  return cleared;
}

/** この門のパネルのマスを逆引きに登録する。 */
function indexOwner(block, cfg) {
  const frameKey = blockKey(block.dimension.id, block.location);
  for (let j = 0; j < cfg.h; j += 1) {
    for (let i = 0; i < cfg.w; i += 1) {
      if (!managed(cfg.mask, cfg.w, i, j)) continue;
      owners.set(blockKey(block.dimension.id, cellLocation(block, cfg.dir, i, j)), frameKey);
    }
  }
}

/** 逆引きからこの門のぶんを外す。 */
function unindexOwner(dimensionId, location, cfg) {
  const frameKey = blockKey(dimensionId, location);
  const fake = { location };
  for (let j = 0; j < cfg.h; j += 1) {
    for (let i = 0; i < cfg.w; i += 1) {
      const key = blockKey(dimensionId, cellLocation(fake, cfg.dir, i, j));
      if (owners.get(key) === frameKey) owners.delete(key);
    }
  }
}

/** k 番目の列を開ける。 */
function openLine(block, cfg, k) {
  const { w, dir, mask } = cfg;
  for (const [i, j] of lineCells(cfg, k)) {
    if (!managed(mask, w, i, j)) continue;
    const target = blockAt(block.dimension, cellLocation(block, dir, i, j));
    if (isPanel(target, cfg)) {
      try {
        target.setType(vacatedType(cfg.liq, cfg.fill[j * w + i]));
      } catch {
        /* 消せなければ次の tick に持ち越す */
      }
    }
  }
}

/** そのマスで通せんぼしているものの表示名。 */
function blockerNameAt(dimension, loc) {
  const who = entitiesAt(dimension, loc).find(isCreature);
  if (!who) return undefined;
  try {
    if (who.typeId === "minecraft:player") return who.name ?? who.nameTag ?? "player";
  } catch {
    /* 名前が読めなければ種類名で出す */
  }
  return shortName(who.typeId);
}

/**
 * k 番目の列を閉じる。1 マスでも置けなかったらこの列は未完了として false を返し、
 * 4 tick 後に同じ列をやり直す（FR-D4・8 章のめり込み禁止）。
 */
function closeLine(block, cfg, k, st) {
  const { w, dir, mask } = cfg;
  let complete = true;
  let fill = cfg.fill;
  for (const [i, j] of lineCells(cfg, k)) {
    if (!managed(mask, w, i, j)) continue;
    const loc = cellLocation(block, dir, i, j);
    const target = blockAt(block.dimension, loc);
    if (isPanel(target, cfg)) continue;
    if (!canFill(target, cfg)) {
      complete = false; // 何か建っている
      continue;
    }
    if (entitiesAt(block.dimension, loc).some(isCreature)) {
      complete = false; // プレイヤー・Mob がいる。押し込まない
      if (st) st.blocker = blockerNameAt(block.dimension, loc);
      continue;
    }
    const code = memoCode(target);
    try {
      target.setType(panelIdOf(cfg));
      fill = withFill(fill, j * w + i, code);
    } catch {
      complete = false;
    }
  }
  // 覚えた液体は落ちたら戻せなくなるので、まとめ書きを待たずに即保存する
  if (fill !== cfg.fill) {
    patchSettings(block.dimension.id, block.location, { fill });
    cfg.fill = fill; // 同じ評価で続けて閉じる列が古い fill で上書きしないように
  }
  return complete;
}

/** 4 tick ごとの本体（FR-D3・FR-D4・FR-D5）。 */
export function runGate(block, powered) {
  const cfg = gateSettings(block);
  if (!cfg.configured) return "unconfigured";

  const st = stateOf(block);
  if (!st.synced) resync(block, cfg);

  st.phase = advanceGate(block, cfg, st, powered);
  if (st.phase !== "retry") st.blocker = undefined;

  // 開き切ったあいだだけレッドストーンを出す（リミットスイッチ）。
  setLimit(block, st.phase === "open");
  return st.phase;
}

/** 1 評価ぶんの状態遷移。@returns 新しい phase */
function advanceGate(block, cfg, st, powered) {
  const lines = lineCount(cfg);
  if (powered) {
    if (st.cleared >= lines) return "open";
    for (let n = 0; n < cfg.spd && st.cleared < lines; n += 1) {
      openLine(block, cfg, st.cleared);
      st.cleared += 1;
    }
    return st.cleared >= lines ? "open" : "opening";
  }

  if (st.cleared <= 0) return "closed";
  for (let n = 0; n < cfg.spd && st.cleared > 0; n += 1) {
    if (!closeLine(block, cfg, st.cleared - 1, st)) return "retry";
    st.cleared -= 1;
  }
  return st.cleared <= 0 ? "closed" : "closing";
}

/**
 * 連動チャンネル込みの「電気が来ているか」。同じチャンネルの門のどれかに電気が来ていれば、
 * 全部が開く。門はそれぞれ 4 tick ごとに評価されるので、8 tick 以内の記録を「来ている」とみなす。
 */
export function channelPowered(block, cfg, own) {
  if (cfg.ch <= 0) return own;
  const key = `${block.dimension.id}|${cfg.ch}`;
  let seen = channels.get(key);
  if (!seen) channels.set(key, (seen = new Map()));
  if (own) seen.set(blockKey(block.dimension.id, block.location), system.currentTick);
  return own || channelHeld(block, cfg, true);
}

/** 同じチャンネルの門に 8 tick 以内に電気が来たか。withSelf=false なら自分のぶんは数えない。 */
function channelHeld(block, cfg, withSelf) {
  if (cfg.ch <= 0) return false;
  const seen = channels.get(`${block.dimension.id}|${cfg.ch}`);
  if (!seen) return false;
  const self = blockKey(block.dimension.id, block.location);
  const now = system.currentTick;
  for (const [frameKey, tick] of seen) {
    if ((withSelf || frameKey !== self) && now - tick <= 8) return true;
  }
  return false;
}

/** 開き切ったことを知らせるステートを立てる／下ろす。 */
function setLimit(block, on) {
  try {
    if (block.permutation.getState(STATE_DONE) === on) return;
    block.setPermutation(block.permutation.withState(STATE_DONE, on));
  } catch {
    /* このステートを持たない古いブロックなら、何もしないだけ */
  }
}

// ---------------------------------------------------------------------------
// 手で開ける（パネルを右クリック）
// ---------------------------------------------------------------------------

function manualFlag(block, st) {
  if (st.manual === undefined) st.manual = getBlockSettings(block)?.man === true;
  return st.manual;
}

function setManual(block, st, value) {
  st.manual = value;
  st.manualAt = value ? system.currentTick : undefined;
  patchProgress(block.dimension.id, block.location, { man: value ? true : undefined });
}

/** 手で開けた状態か。オートクローズの秒数を過ぎていれば下ろす。 */
function manualOpen(block, cfg, st) {
  if (!manualFlag(block, st)) return false;
  if (cfg.auto <= 0) return true;
  if (st.manualAt === undefined) st.manualAt = system.currentTick;
  if (system.currentTick - st.manualAt < cfg.auto * 20) return true;
  setManual(block, st, false);
  return false;
}

/** パネルを右クリックしたときの開け閉め。@returns 開けたら true */
export function toggleGate(block) {
  const st = stateOf(block);
  setManual(block, st, !manualFlag(block, st));
  return st.manual;
}

/**
 * パネルの右クリック 1 回ぶん。信号（同じチャンネルの別の門のぶんも）で開いているあいだは
 * 手では閉じられないので、手で開けた印だけ下ろして "powered" を返す（信号が切れたら閉じる）。
 * @returns "open" | "close" | "powered"
 */
export function handOperateGate(frame) {
  if (redstonePowerAt(frame, { limits: false }) > 0 || channelHeld(frame, gateSettings(frame), false)) {
    const st = stateOf(frame);
    if (manualFlag(frame, st)) setManual(frame, st, false);
    return "powered";
  }
  return toggleGate(frame) ? "open" : "close";
}

const HAND_MESSAGE = {
  open: "driveworks.msg.gate.hand_open",
  close: "driveworks.msg.gate.hand_close",
  powered: "driveworks.msg.hand_powered",
};

/**
 * そのマスのパネルを持っている門フレームを探す。
 * 逆引き表は configureGate と、読み込み後の最初の評価（resync）で作る。
 * フレームは 4 tick ごとに評価されるので、読み込み直後の数 tick を除けば表に載っている。
 */
export function frameOwning(dimension, loc) {
  const frameKey = owners.get(blockKey(dimension.id, loc));
  if (!frameKey) return undefined;
  const frame = blockAt(dimension, parseBlockKey(frameKey).location);
  if (!frame || frame.typeId !== FRAME_ID) {
    owners.delete(blockKey(dimension.id, loc));
    return undefined;
  }
  return frame;
}

/** スニーク + 右クリックの設定フォーム（FR-D1）。 */
function openConfig(player, block) {
  const cfg = gateSettings(block);

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.gate.title" })
        .slider({ translate: "driveworks.ui.gate.width" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.w,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.gate.height" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.h,
          valueStep: 1,
        })
        .dropdown(
          { translate: "driveworks.ui.gate.direction" },
          DIRECTIONS.map((d) => ({ translate: `driveworks.dir.${d}` })),
          { defaultValueIndex: Math.max(0, DIRECTIONS.indexOf(cfg.dir)) }
        )
        .slider({ translate: "driveworks.ui.gate.auto" }, 0, MAX_AUTO, {
          defaultValue: cfg.auto,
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
        })
        .dropdown(
          { translate: "driveworks.ui.gate.pattern" },
          PATTERNS.map((p) => ({ translate: `driveworks.ui.gate.pattern.${p}` })),
          { defaultValueIndex: Math.max(0, PATTERNS.indexOf(cfg.pat)) }
        )
        .slider({ translate: "driveworks.ui.gate.speed" }, 1, MAX_SPEED, {
          defaultValue: cfg.spd,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.gate.channel" }, 0, MAX_CHANNEL, {
          defaultValue: cfg.ch,
          valueStep: 1,
        }),
    (response) => {
      // フォームを開いているあいだに壊されていたら書かない（設定のキーだけ残る）
      const fresh = blockAt(block.dimension, block.location);
      if (fresh?.typeId !== FRAME_ID) return;
      const values = response.formValues ?? [];
      const w = clampSize(Number(values[0]), DEFAULT_WIDTH);
      const h = clampSize(Number(values[1]), DEFAULT_HEIGHT);
      const dir = DIRECTIONS[Number(values[2]) || 0] ?? "north";
      const auto = Math.max(0, Math.min(MAX_AUTO, Math.round(Number(values[3]) || 0)));
      const extra = {
        pat: PATTERNS[Number(values[6]) || 0] ?? "up",
        spd: clampInt(Number(values[7]), 1, MAX_SPEED, 1),
        ch: clampInt(Number(values[8]), 0, MAX_CHANNEL, 0),
      };

      const picked = pickMaterial(player, Number(values[4]) || MODE_DEFAULT, values[5]);
      if (picked.error) {
        // 材質が決まらないときは何も変更しない（半端な状態にしないため）
        actionBar(player, `driveworks.msg.material.${picked.error}`);
        return;
      }

      configureGate(fresh, w, h, dir, picked.id, auto, extra);
      if (picked.id) actionBar(player, "driveworks.msg.material.set", shortName(picked.id));
      else actionBar(player, "driveworks.msg.gate.configured", w, h);
    }
  );
}

/**
 * 門パネルの右クリック（レッドストーンなしで開け閉めする）。
 * 材質を変えた門のパネルはただのバニラブロックなのでこの口が無い。
 */
export const gatePanelComponent = {
  onPlayerInteract(e) {
    if (!e.player) return;
    const frame = frameOwning(e.block.dimension, e.block.location);
    if (!frame) {
      actionBar(e.player, "driveworks.msg.panel.no_owner");
      return;
    }
    actionBar(e.player, HAND_MESSAGE[handOperateGate(frame)]);
  },
};

export const gateFrameComponent = {
  onTick(e) {
    // 設定の有無は Map 参照 1 回。redstonePowerAt() は 6 面ぶんのブロック参照を
    // 伴うので、一度も右クリックされていないフレームでは先に打ち切る。
    const cfg = gateSettings(e.block);
    if (!cfg.configured) return;
    const own =
      redstonePowerAt(e.block, { limits: false }) > 0 ||
      manualOpen(e.block, cfg, stateOf(e.block));
    runGate(e.block, channelPowered(e.block, cfg, own));
  },
  /**
   * スニークの有無にかかわらず設定フォームを開く。
   * Bedrock ではスニーク中の右クリックがブロック側に渡らないことがあり、
   * 「設定できない = パネルが 1 枚も置かれない」で門ごと使えなくなるため
   * （仕様書 FR-D1 はスニーク + 右クリックだが、開けないほうが困る）。
   */
  onPlayerInteract(e) {
    const player = e.player;
    if (!player) return;
    openConfig(player, e.block);
  },
};

/**
 * 液体モードを切り替える。target は門フレームでも、その門のパネルでもよい
 * （フレームが水に沈んでいても、水面から出ているパネルで切り替えられるように）。
 * @returns 切り替えたら true
 */
export function toggleLiquidMode(player, target) {
  const frame = target.typeId === FRAME_ID ? target : frameOwning(target.dimension, target.location);
  if (!frame) return false;
  const on = !gateSettings(frame).liq;
  patchSettings(frame.dimension.id, frame.location, { liq: on });
  actionBar(player, on ? "driveworks.msg.gate.liquid_on" : "driveworks.msg.gate.liquid_off");
  return true;
}

/** frame が壊されたとき。パネルはその場に残す。 */
export function forgetGate(dimensionId, location) {
  const saved = getSettings(dimensionId, location);
  if (saved) unindexOwner(dimensionId, location, gateSettings({ dimension: { id: dimensionId }, location }));
  const key = blockKey(dimensionId, location);
  state.delete(key);
  for (const seen of channels.values()) seen.delete(key); // 壊した門の「信号を受けた」記録も消す
  clearSettings(dimensionId, location);
}

/** テスト用。 */
export function resetGates() {
  state.clear();
  owners.clear();
  channels.clear();
}

export function gateState(block) {
  return { ...stateOf(block) };
}
