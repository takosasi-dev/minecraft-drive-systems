/**
 * 6.6 大型扉（driveworks:swing_hinge + driveworks:door_panel）
 *
 * ---------------------------------------------------------------------------
 * 扉は最初から最後まで実ブロックでできている
 * ---------------------------------------------------------------------------
 * **Bedrock のエンティティの当たり判定はプレイヤーの通行を止められない**
 * （押し合うだけで通り抜けられる）。v1.0.3 では「閉じているあいだだけ実ブロック、
 * 開閉中は見た目のエンティティ」という二本立てにしていたが、
 * v1.3.0 でエンティティを廃止し、**門（gate.js）と同じ純ブロック方式**にした。
 *
 * 扉の板（door_panel）は、ヒンジのまわりを 90 度ぶん「引っ越す」。
 *
 *   閉        … ヒンジの通路側（leaf 方向）に 幅×高さ ぶん並んでいる
 *   開き始め  … ヒンジに近い列から順に、正面側（dir 方向）の列へ移す
 *   開        … 幅ぶんすべてが正面側に移り、通路が空く
 *   閉じ始め  … 遠い列から順に通路側へ戻す
 *
 * 1 列ぶんの引っ越しが 1 評価（4 tick）。幅 1 の扉ならバニラの扉と同じく即開閉、
 * 幅 8 の扉なら 32 tick かけて開く。門の「1 段ずつ」（FR-D3/D4）と同じ考え方で、
 * **移す先にプレイヤー・Mob がいる列は動かさず、次の評価でやり直す**（8 章）。
 *
 * どちら側へ開くかはヒンジの向き（cardinal_direction）で決まる。
 * 向きを変えたければヒンジを置き直す。
 *
 * 大きさは幅 1〜64・高さ 1〜64 を右クリックのフォームで設定できる（v2.6.0 で 16 → 64）。
 * ヒンジの左右は、扉が通路のどちら側の辺で軸を持つかを表す。
 *
 * 液体モード（liq）では、水・溶岩のマスにもパネルを置き、どいたら元の液体に戻す。
 * マスごとの元の液体は fill に 1 文字ずつ持つ。並びは「閉じ側 w×h → 開き側 w×h」で、
 * それぞれ doorCells / openCells の並び（列ごとに下から）と同じ番号。
 */

import { system } from "@minecraft/server";
import { ModalFormData } from "@minecraft/server-ui";
import {
  HORIZONTAL,
  OFFSET,
  OPPOSITE,
  RIGHT_OF,
  actionBar,
  blockAt,
  blockKey,
  entitiesAt,
  isCreature,
  redstonePowerAt,
} from "./util.js";
import {
  getBlockSettings,
  getSettings,
  patchSettings,
  patchProgress,
  clearSettings,
} from "./store.js";
import { showForm } from "./forms.js";
import { MODE_DEFAULT, MODE_ID, pickMaterial, shortName } from "./material.js";
import { canFill, memoCode, vacatedType, withFill } from "./liquid.js";

export const HINGE_ID = "driveworks:swing_hinge";
export const PANEL_ID = "driveworks:door_panel";

export const MIN_SIZE = 1;
/** 幅・高さの上限（v2.6.0 で 16 → 64。門と同じ）。 */
export const MAX_SIZE = 64;
export const DEFAULT_WIDTH = 1;
export const DEFAULT_HEIGHT = 2;

const LEFT_OF = { north: "west", west: "south", south: "east", east: "north" };

/** オートクローズの上限（秒）。0 は「閉じない」。 */
export const MAX_AUTO = 30;

/** 開き切ったことを外へ知らせるステート（リミットスイッチ）。 */
const STATE_DONE = "driveworks:done";

/** blockKey → { opened: 何列ぶん開いているか, synced: boolean, phase: string } */
const hinges = new Map();

function facingOf(block) {
  const state = block.permutation.getState("minecraft:cardinal_direction");
  return typeof state === "string" ? state : "north";
}

function clampSize(value, fallback) {
  const n = typeof value === "number" ? Math.round(value) : fallback;
  return Math.max(MIN_SIZE, Math.min(MAX_SIZE, n));
}

/**
 * 設定。向き（dir）も保存しておく。
 * ヒンジが壊されたあとにパネルを片付けるとき、ブロックはもう air なので
 * cardinal_direction を読めないため。
 */
export function hingeSettings(block) {
  const saved = getBlockSettings(block) ?? {};
  const w = clampSize(saved.w, DEFAULT_WIDTH);
  const h = clampSize(saved.h, DEFAULT_HEIGHT);
  return {
    hinge: saved.hinge === "right" ? "right" : "left",
    double: saved.double === true,
    partner: saved.partner === true,
    // 相方のヒンジの座標 [x, y, z]。幅を変えても見失わないよう実座標で持つ。
    pat: Array.isArray(saved.pat) && saved.pat.length === 3 ? saved.pat : undefined,
    // 開く向きを逆（正面の反対側）にするか。既定は今までどおり正面側。
    rev: saved.rev === true,
    // 手で開けたあと自動で閉じるまでの秒数。0 なら閉じない。
    auto: Math.max(0, Math.min(MAX_AUTO, Math.round(Number(saved.auto) || 0))),
    w,
    h,
    dir: typeof saved.dir === "string" ? saved.dir : facingOf(block),
    mat: typeof saved.mat === "string" ? saved.mat : undefined,
    // 液体モード。fill は閉じ側・開き側の順に 2×w×h 文字（元の液体）。
    liq: saved.liq === true,
    fill: fillOf(saved, w, h),
  };
}

/** 保存してある fill。大きさが合わなければ「全部戻さない」。 */
function fillOf(saved, w, h) {
  const n = 2 * w * h;
  return typeof saved.fill === "string" && saved.fill.length === n ? saved.fill : "0".repeat(n);
}

/** この扉が使うブロック。未指定なら専用の扉パネル（門・アームと同じ考え方）。 */
export function panelIdOf(cfg) {
  return cfg?.mat ?? PANEL_ID;
}

/** 閉じているときに扉が伸びる方向（＝通路がヒンジのどちら側にあるか）。 */
export function leafDirection(facing, hinge) {
  return hinge === "right" ? LEFT_OF[facing] : RIGHT_OF[facing];
}

/**
 * 開き切ったときに扉が伸びる方向。既定はヒンジの正面側へ 90 度回った先。
 * rev を立てると反対側へ開く（内開き／外開きの切り替え）。
 */
export function openDirection(facing, rev = false) {
  return rev ? OPPOSITE[facing] ?? facing : facing;
}

/** ヒンジから dirName 方向へ i+1 マス目の、高さ h ぶんの縦一列。 */
function columnAt(location, dirName, i, h) {
  const o = OFFSET[dirName] ?? OFFSET.east;
  const cells = [];
  for (let j = 0; j < h; j += 1) {
    cells.push({
      x: location.x + o.x * (i + 1),
      y: location.y + j,
      z: location.z + o.z * (i + 1),
    });
  }
  return cells;
}

function cellsAlong(location, dirName, w, h) {
  const cells = [];
  for (let i = 0; i < w; i += 1) cells.push(...columnAt(location, dirName, i, h));
  return cells;
}

/** 閉じているとき door_panel が並ぶマスの一覧。 */
export function doorCellsAt(location, facing, hinge, w, h) {
  return cellsAlong(location, leafDirection(facing, hinge) ?? "east", w, h);
}

export function doorCells(block, cfg) {
  return doorCellsAt(block.location, cfg.dir ?? facingOf(block), cfg.hinge, cfg.w, cfg.h);
}

/** 開き切ったとき door_panel が並ぶマスの一覧。 */
export function openCellsAt(location, facing, w, h, rev = false) {
  return cellsAlong(location, openDirection(facing, rev) ?? "north", w, h);
}

export function openCells(block, cfg) {
  return openCellsAt(block.location, cfg.dir ?? facingOf(block), cfg.w, cfg.h, cfg.rev);
}

// ---------------------------------------------------------------------------
// パネルの出し入れ
// ---------------------------------------------------------------------------

/** パネルをどかす。restore はあとに置くブロック（液体モードなら覚えた液体）。 */
function removePanel(dimension, loc, panelId, restore = "minecraft:air") {
  const target = blockAt(dimension, loc);
  if (!target || target.typeId !== panelId) return;
  try {
    target.setType(restore);
  } catch {
    /* 消せなければ次の評価に持ち越す */
  }
}

/**
 * そのマスがまだ塞げないか。
 * 別のブロックが建っているマスは管理外として飛ばすので false（触らない）、
 * プレイヤー・Mob が立っているマスだけが true になる（8 章のめり込み禁止）。
 */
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

function blockedByCreature(dimension, loc, panelId, liq) {
  const target = blockAt(dimension, loc);
  if (!target) return true; // 未ロード。次の評価でやり直す
  if (target.typeId === panelId) return false;
  if (!canFill(target, liq)) return false; // 誰かが建てた。触らない
  return entitiesAt(dimension, loc).some(isCreature);
}

/**
 * 空いている（液体モードなら液体の）マスにパネルを置く。
 * @returns 置けたら覚えておく液体の 1 文字、置かなかったら undefined
 */
function putPanel(dimension, loc, panelId, liq) {
  const target = blockAt(dimension, loc);
  if (!target || target.typeId === panelId || !canFill(target, liq)) return undefined;
  const code = memoCode(target);
  try {
    target.setType(panelId);
    return code;
  } catch {
    /* 置けなければ次の評価でやり直す */
    return undefined;
  }
}

/** fill の何文字目か。閉じ側が先に w×h、開き側がその後ろ（列ごとに下から）。 */
function fillIndex(cfg, open, i, j) {
  return (open ? cfg.w * cfg.h : 0) + i * cfg.h + j;
}

/** 覚えた液体は落ちたら戻せなくなるので、まとめ書きを待たずに即保存する（門と同じ）。 */
function saveFill(block, cfg, fill) {
  if (fill !== cfg.fill) patchSettings(block.dimension.id, block.location, { fill });
}

/** 1 マスにパネルを置き、覚えた液体を index 文字目に書き込んだ fill を返す。 */
function putMemo(block, cfg, loc, index, fill) {
  const code = putPanel(block.dimension, loc, panelIdOf(cfg), cfg.liq);
  return code === undefined ? fill : withFill(fill, index, code);
}

/** 自己修復用。閉じ側の縦一列だけを見て、欠けているパネルを戻す。 */
function repairColumn(block, cfg, i) {
  const panelId = panelIdOf(cfg);
  const dir = leafDirection(cfg.dir, cfg.hinge) ?? "east";
  let fill = cfg.fill;
  columnAt(block.location, dir, i, cfg.h).forEach((loc, j) => {
    if (blockedByCreature(block.dimension, loc, panelId, cfg.liq)) return;
    fill = putMemo(block, cfg, loc, fillIndex(cfg, false, i, j), fill);
  });
  saveFill(block, cfg, fill);
}

/**
 * 閉じた位置にパネルを戻す。
 * プレイヤー・Mob がいるマスは飛ばして false を返し、次の評価でやり直す。
 */
export function placePanels(block, cfg) {
  const panelId = panelIdOf(cfg);
  let complete = true;
  let fill = cfg.fill;
  // doorCells の k 番目 = fill の k 文字目
  doorCells(block, cfg).forEach((loc, k) => {
    if (blockedByCreature(block.dimension, loc, panelId, cfg.liq)) {
      complete = false;
      return;
    }
    fill = putMemo(block, cfg, loc, k, fill);
  });
  saveFill(block, cfg, fill);
  return complete;
}

// ---------------------------------------------------------------------------
// 状態機械（4 tick ごと）
// ---------------------------------------------------------------------------

function stateOf(block) {
  const key = blockKey(block.dimension.id, block.location);
  let entry = hinges.get(key);
  if (!entry) {
    entry = { opened: 0, scan: 0, synced: false, phase: "closed" };
    hinges.set(key, entry);
  }
  return entry;
}

/** 読み込み直後など、進行状態が分からないときに現物から数え直す。 */
function resync(block, cfg) {
  const st = stateOf(block);
  const panelId = panelIdOf(cfg);
  let opened = 0;
  for (let i = 0; i < cfg.w; i += 1) {
    const column = columnAt(block.location, openDirection(cfg.dir, cfg.rev), i, cfg.h);
    if (!column.every((loc) => blockAt(block.dimension, loc)?.typeId === panelId)) break;
    opened = i + 1;
  }
  st.opened = opened;
  st.synced = true;

  // v1.3.0 で扉のエンティティを廃止した名残。誰も読まないので消しておく
  // （resync は読み込み後 1 回だけ通るので、掃除もここで 1 回だけ走る）。
  if (getBlockSettings(block)?.eid !== undefined) {
    patchSettings(block.dimension.id, block.location, { eid: undefined });
  }
  return opened;
}

/**
 * 1 列ぶん引っ越す。移す先にプレイヤー・Mob がいたら **1 マスも動かさず** false。
 * 半分だけ動いた状態を作らないため、先に全部のマスを確かめてから動かす。
 */
function swingColumn(block, cfg, i, toOpen, st) {
  const dimension = block.dimension;
  const panelId = panelIdOf(cfg);
  const closed = columnAt(block.location, leafDirection(cfg.dir, cfg.hinge), i, cfg.h);
  const open = columnAt(block.location, openDirection(cfg.dir, cfg.rev), i, cfg.h);
  const from = toOpen ? closed : open;
  const to = toOpen ? open : closed;

  for (const loc of to) {
    if (!blockedByCreature(dimension, loc, panelId, cfg.liq)) continue;
    // 誰で止まっているかを控えておく（ゴーグルで読めるように）
    if (st) st.blocker = blockerNameAt(dimension, loc);
    return false;
  }
  // どいたマスには覚えた液体を戻し、移った先のマスの液体を覚える
  from.forEach((loc, j) =>
    removePanel(dimension, loc, panelId, vacatedType(cfg.liq, cfg.fill[fillIndex(cfg, !toOpen, i, j)]))
  );
  let fill = cfg.fill;
  to.forEach((loc, j) => {
    fill = putMemo(block, cfg, loc, fillIndex(cfg, toOpen, i, j), fill);
  });
  saveFill(block, cfg, fill);
  return true;
}

/** 相方のヒンジがあるはずの座標。 */
function partnerLocationOf(block, cfg) {
  if (cfg.pat) return { x: cfg.pat[0], y: cfg.pat[1], z: cfg.pat[2] };
  // v1.3.2 以前に作った扉には座標が入っていないので、置いたときの規則から割り出す。
  const offset = OFFSET[leafDirection(cfg.dir ?? facingOf(block), cfg.hinge)] ?? OFFSET.east;
  const n = cfg.w * 2 + 1;
  return {
    x: block.location.x + offset.x * n,
    y: block.location.y,
    z: block.location.z + offset.z * n,
  };
}

/** 相方のヒンジ。両開きでない・相方が壊れているなら undefined。 */
function partnerOf(block, cfg) {
  if (!cfg.double) return undefined;
  const other = blockAt(block.dimension, partnerLocationOf(block, cfg));
  return other && other.typeId === HINGE_ID ? other : undefined;
}

/**
 * 1 評価ぶん進める。電力の判定は呼ぶ側の仕事。
 * 両開きの相方にも同じ信号を渡せるよう、runHinge から切り出してある。
 */
function stepHinge(block, cfg, powered) {
  const st = stateOf(block);
  if (!st.synced) resync(block, cfg);

  st.phase = advanceHinge(block, cfg, st, powered);
  if (st.phase !== "retry") st.blocker = undefined;

  // 開き切ったあいだだけレッドストーンを出す（リミットスイッチ）。
  // 「扉が開いたらベルトを回す」のような連鎖がこれだけで組める。
  setLimit(block, st.phase === "open");
  return st.phase;
}

/** 1 評価ぶんの状態遷移。@returns 新しい phase */
function advanceHinge(block, cfg, st, powered) {
  if (powered) {
    if (st.opened >= cfg.w) return "open";
    if (!swingColumn(block, cfg, st.opened, true, st)) return "retry";
    st.opened += 1;
    return st.opened >= cfg.w ? "open" : "opening";
  }

  if (st.opened <= 0) {
    // 閉じているあいだは、誰かが壊したパネルを黙って戻す（自己修復）。
    // 幅ぶんを毎評価なめると幅 64 の扉で重いので、1 評価につき 1 列だけ見る。
    // 幅 w の扉なら、壊された穴は遅くとも w 評価のうちに塞がる。
    st.scan = (st.scan + 1) % cfg.w;
    repairColumn(block, cfg, st.scan);
    return "closed";
  }
  if (!swingColumn(block, cfg, st.opened - 1, false, st)) return "retry";
  st.opened -= 1;
  return st.opened <= 0 ? "closed" : "closing";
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

/** 保存してある手動フラグを状態に読み込む（読み込み直後の 1 回だけ）。 */
function manualFlag(block, st) {
  if (st.manual === undefined) st.manual = getBlockSettings(block)?.man === true;
  return st.manual;
}

function setManual(block, st, value) {
  st.manual = value;
  st.manualAt = value ? system.currentTick : undefined;
  // 進行状態と同じ扱い（まとめ書き）。読み込み直後も開いたままでいてほしいので保存はする。
  patchProgress(block.dimension.id, block.location, { man: value ? true : undefined });
}

/**
 * 手で開けた状態か。オートクローズの秒数を過ぎていれば下ろす。
 * レッドストーンが来ているあいだはそちらが優先なので、ここは見られない。
 */
function manualOpen(block, cfg, st) {
  if (!manualFlag(block, st)) return false;
  if (cfg.auto <= 0) return true;
  if (st.manualAt === undefined) st.manualAt = system.currentTick;
  if (system.currentTick - st.manualAt < cfg.auto * 20) return true;
  setManual(block, st, false);
  return false;
}

/**
 * パネルを右クリックしたときの開け閉め。
 * 両開きの相方を叩いたときは親のほうを切り替える（半分だけ開くのを防ぐ）。
 * @returns 開けたら true
 */
export function toggleDoor(block) {
  const target = drivingHinge(block);
  const st = stateOf(target);
  setManual(target, st, !manualFlag(target, st));
  return st.manual;
}

/** 実際に電力を見て動かしているヒンジ（両開きの相方なら親）。 */
function drivingHinge(block) {
  const cfg = hingeSettings(block);
  if (!cfg.partner) return block;
  const master = partnerOf(block, cfg);
  if (!master) return block;
  const mc = hingeSettings(master);
  return mc.double && !mc.partner ? master : block;
}

/**
 * パネルの右クリック 1 回ぶん。信号で開いているあいだは手では閉じられないので、
 * 手で開けた印だけ下ろして "powered" を返す（信号が切れたら閉じる）。門と同じ。
 * @returns "open" | "close" | "powered"
 */
export function handOperateDoor(block) {
  const target = drivingHinge(block);
  if (redstonePowerAt(target, { limits: false }) > 0) {
    const st = stateOf(target);
    if (manualFlag(target, st)) setManual(target, st, false);
    return "powered";
  }
  return toggleDoor(target) ? "open" : "close";
}

const HAND_MESSAGE = {
  open: "driveworks.msg.swing.hand_open",
  close: "driveworks.msg.swing.hand_close",
  powered: "driveworks.msg.hand_powered",
};

/**
 * そのマスのパネルを持っているヒンジを探す。
 * パネルはヒンジから水平 1〜w マス・上へ 0〜h-1 マスの範囲に並ぶので、その逆をたどる。
 * 右クリック 1 回ぶんの処理なので、近い順の総当たりで足りる。
 * ponytail: 持ち主のいないパネルだと最悪 64×4×64 回 getBlock する（門の frameOwning と同じ）。
 * 重ければパネル→ヒンジの逆引き表を持つ。
 */
export function hingeOwning(dimension, loc) {
  for (let n = 1; n <= MAX_SIZE; n += 1) {
    for (const dir of HORIZONTAL) {
      const o = OFFSET[dir];
      for (let j = 0; j < MAX_SIZE; j += 1) {
        const at = { x: loc.x - o.x * n, y: loc.y - j, z: loc.z - o.z * n };
        const candidate = blockAt(dimension, at);
        if (!candidate || candidate.typeId !== HINGE_ID) continue;
        const cfg = hingeSettings(candidate);
        if (n > cfg.w || j >= cfg.h) continue;
        const mine = (cells) =>
          cells.some((c) => c.x === loc.x && c.y === loc.y && c.z === loc.z);
        if (mine(doorCells(candidate, cfg)) || mine(openCells(candidate, cfg))) return candidate;
      }
    }
  }
  return undefined;
}

/**
 * 4 tick ごとの本体（FR-S3・FR-S4）。
 * 信号オンで 1 列ずつ正面側へ、オフで 1 列ずつ通路側へ戻す。
 *
 * 両開き（FR-S2）は「親のヒンジが自分の電力で相方も一緒に動かす」形にしている。
 * 相方に別途レッドストーンを引く必要がなく、片側だけ開いて半分塞がったままになる
 * 事故も起きない。親が壊された・片開きに戻されたときは、相方は自分の電力で動く。
 */
export function runHinge(block) {
  const cfg = hingeSettings(block);

  if (cfg.partner) {
    const master = partnerOf(block, cfg);
    if (master) {
      const mc = hingeSettings(master);
      // 親が生きているなら、この評価では何もしない（親がまとめて動かす）
      if (mc.double && !mc.partner) return stateOf(block).phase;
    }
  }

  const st = stateOf(block);
  const powered = redstonePowerAt(block, { limits: false }) > 0 || manualOpen(block, cfg, st);
  const phase = stepHinge(block, cfg, powered);

  if (cfg.double && !cfg.partner) {
    const other = partnerOf(block, cfg);
    if (other) stepHinge(other, hingeSettings(other), powered);
  }
  return phase;
}

// ---------------------------------------------------------------------------
// 設定
// ---------------------------------------------------------------------------

/**
 * 両開きの相方を作る（FR-S2）。
 * 幅 w の扉 2 枚ぶん（= 2w マス）の通路を挟んで、その先にヒンジを立てる。
 */
export function createPartner(block, cfg) {
  const dimension = block.dimension;
  const offset = OFFSET[leafDirection(cfg.dir ?? facingOf(block), cfg.hinge)] ?? OFFSET.east;
  const at = (n) => ({
    x: block.location.x + offset.x * n,
    y: block.location.y,
    z: block.location.z + offset.z * n,
  });
  const distance = cfg.w * 2 + 1;

  for (let n = 1; n <= distance; n += 1) {
    const b = blockAt(dimension, at(n));
    if (!b) return false;
    if (b.typeId === PANEL_ID) continue; // 自分の扉のぶんは邪魔にならない
    if (!canFill(b, cfg.liq)) return false;
  }

  const loc = at(distance);
  const target = blockAt(dimension, loc);
  try {
    target.setPermutation(block.permutation);
  } catch {
    return false;
  }
  patchSettings(dimension.id, loc, {
    hinge: cfg.hinge === "left" ? "right" : "left",
    double: true,
    partner: true,
    w: cfg.w,
    h: cfg.h,
    dir: cfg.dir,
    liq: cfg.liq,
    pat: [block.location.x, block.location.y, block.location.z],
  });
  // 親の側にも相方の座標を持たせる。幅を変えても互いを見失わない。
  patchSettings(dimension.id, block.location, { double: true, pat: [loc.x, loc.y, loc.z] });
  const placed = blockAt(dimension, loc);
  if (placed) placePanels(placed, hingeSettings(placed));
  return true;
}

/**
 * 大きさ・ヒンジ位置をまとめて適用する。
 * フォームからもレンチの貼り付けからも通る入口。
 * 位置や大きさが変わるので、いまのパネルは開いている側もまとめて片付ける。
 */
export function applySwingConfig(block, next = {}) {
  const cfg = hingeSettings(block);
  const w = clampSize(next.w, cfg.w);
  const h = clampSize(next.h, cfg.h);
  const hinge = next.hinge === "right" ? "right" : "left";
  const mat = typeof next.mat === "string" ? next.mat : undefined;
  const rev = next.rev === undefined ? cfg.rev : next.rev === true;
  const auto =
    next.auto === undefined
      ? cfg.auto
      : Math.max(0, Math.min(MAX_AUTO, Math.round(Number(next.auto) || 0)));

  // 液体モードはレンチの貼り付けで来たときだけ変える（フォームからは渡さない）
  const liq = next.liq === undefined ? cfg.liq : next.liq === true;

  // 古い材質・古い範囲のパネルを両側とも片付けてから並べ直す。
  // 並び順は fill と同じ（閉じ側 → 開き側）なので、k 文字目の液体を戻す。
  const oldPanel = panelIdOf(cfg);
  [...doorCells(block, cfg), ...openCells(block, cfg)].forEach((loc, k) =>
    removePanel(block.dimension, loc, oldPanel, vacatedType(cfg.liq, cfg.fill[k]))
  );
  patchSettings(block.dimension.id, block.location, {
    w,
    h,
    hinge,
    mat,
    rev,
    auto,
    liq,
    fill: undefined, // 並べ直すときに覚え直す
    dir: facingOf(block),
  });

  const st = stateOf(block);
  st.opened = 0;
  st.synced = true;
  st.phase = "closed";
  st.manual = false;
  st.manualAt = undefined;
  placePanels(block, hingeSettings(block));
  setLimit(block, false);
  return { w, h, hinge, mat, rev, auto, liq };
}

function openConfig(player, block) {
  const cfg = hingeSettings(block);
  const dimension = block.dimension;
  const location = { ...block.location };

  showForm(
    player,
    () =>
      new ModalFormData()
        .title({ translate: "driveworks.ui.swing.title" })
        .slider({ translate: "driveworks.ui.swing.width" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.w,
          valueStep: 1,
        })
        .slider({ translate: "driveworks.ui.swing.height" }, MIN_SIZE, MAX_SIZE, {
          defaultValue: cfg.h,
          valueStep: 1,
        })
        .dropdown(
          { translate: "driveworks.ui.swing.hinge" },
          [
            { translate: "driveworks.ui.swing.hinge_left" },
            { translate: "driveworks.ui.swing.hinge_right" },
          ],
          { defaultValueIndex: cfg.hinge === "right" ? 1 : 0 }
        )
        .toggle({ translate: "driveworks.ui.swing.double" }, { defaultValue: cfg.double })
        .dropdown(
          { translate: "driveworks.ui.swing.open_dir" },
          [
            { translate: "driveworks.ui.swing.open_front" },
            { translate: "driveworks.ui.swing.open_back" },
          ],
          { defaultValueIndex: cfg.rev ? 1 : 0 }
        )
        .slider({ translate: "driveworks.ui.swing.auto" }, 0, MAX_AUTO, {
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
        }),
    (response) => {
      const values = response.formValues ?? [];
      const w = clampSize(Number(values[0]), DEFAULT_WIDTH);
      const h = clampSize(Number(values[1]), DEFAULT_HEIGHT);
      const hinge = Number(values[2]) === 1 ? "right" : "left";
      const wantDouble = values[3] === true;
      const rev = Number(values[4]) === 1;
      const auto = Math.max(0, Math.min(MAX_AUTO, Math.round(Number(values[5]) || 0)));

      const picked = pickMaterial(player, Number(values[6]) || MODE_DEFAULT, values[7]);
      if (picked.error) {
        actionBar(player, `driveworks.msg.material.${picked.error}`);
        return;
      }

      const fresh = blockAt(dimension, location);
      if (!fresh || fresh.typeId !== HINGE_ID) return;

      applySwingConfig(fresh, { w, h, hinge, mat: picked.id, rev, auto });
      const next = hingeSettings(fresh);

      if (wantDouble && !cfg.double && !cfg.partner) {
        if (createPartner(fresh, next)) {
          patchSettings(dimension.id, location, { double: true });
          actionBar(player, "driveworks.msg.swing.double_on");
        } else {
          actionBar(player, "driveworks.msg.swing.no_space");
        }
      } else if (!wantDouble && cfg.double) {
        patchSettings(dimension.id, location, { double: false });
        actionBar(player, "driveworks.msg.swing.double_off");
      } else {
        actionBar(player, "driveworks.msg.swing.configured", w, h);
      }
    }
  );
}

/**
 * 扉パネルの右クリック（レッドストーンなしで開け閉めする）。
 * 材質を変えた扉のパネルはただのバニラブロックなのでこの口が無い。
 * その場合は今までどおりレッドストーンかヒンジのフォームから操作する。
 */
export const doorPanelComponent = {
  onPlayerInteract(e) {
    if (!e.player) return;
    const hinge = hingeOwning(e.block.dimension, e.block.location);
    if (!hinge) {
      actionBar(e.player, "driveworks.msg.panel.no_owner");
      return;
    }
    actionBar(e.player, HAND_MESSAGE[handOperateDoor(hinge)]);
  },
};

export const swingHingeComponent = {
  onPlace(e) {
    const block = e.block;
    // 向きは設置時に確定させて保存する（壊されたあとの後片付けで使う）。
    patchSettings(block.dimension.id, block.location, { dir: facingOf(block) });
    const st = stateOf(block);
    st.opened = 0;
    st.synced = true;
    placePanels(block, hingeSettings(block));
  },
  onTick(e) {
    runHinge(e.block);
  },
  /** スニークの有無にかかわらず開く（gate.js の同じ箇所と同じ理由）。 */
  onPlayerInteract(e) {
    const player = e.player;
    if (!player) return;
    openConfig(player, e.block);
  },
};

/**
 * 液体モードを切り替える（バルブ用）。両開きなら相方も同じにそろえる。
 * @returns 切り替えたあとの値
 */
export function toggleDoorLiquid(block) {
  const on = !hingeSettings(block).liq;
  patchSettings(block.dimension.id, block.location, { liq: on });
  const other = partnerOf(block, hingeSettings(block));
  if (other) patchSettings(other.dimension.id, other.location, { liq: on });
  return on;
}

/**
 * ヒンジが壊されたとき、扉のパネルを片付ける。
 * このときブロックはもう air なので、範囲は保存してある向きから組み立てる。
 * 開いている途中で壊されることもあるので、閉じ側と開き側の両方を見る。
 */
export function removeDoorFor(dimension, location) {
  const cfg = getSettings(dimension.id, location);
  if (cfg) {
    const dir = typeof cfg.dir === "string" ? cfg.dir : "north";
    const hinge = cfg.hinge === "right" ? "right" : "left";
    const w = clampSize(cfg.w, DEFAULT_WIDTH);
    const h = clampSize(cfg.h, DEFAULT_HEIGHT);
    const panelId = typeof cfg.mat === "string" ? cfg.mat : PANEL_ID;
    const rev = cfg.rev === true;
    const fill = fillOf(cfg, w, h);
    const cells = [...doorCellsAt(location, dir, hinge, w, h), ...openCellsAt(location, dir, w, h, rev)];
    cells.forEach((loc, k) => removePanel(dimension, loc, panelId, vacatedType(cfg.liq === true, fill[k])));
  }
  hinges.delete(blockKey(dimension.id, location));
  clearSettings(dimension.id, location);
}

/** テスト用。 */
export function resetDoors() {
  hinges.clear();
}

export function hingeState(dimensionId, location) {
  const entry = hinges.get(blockKey(dimensionId, location));
  return entry
    ? { phase: entry.phase, opened: entry.opened, blocker: entry.blocker }
    : undefined;
}
