/**
 * ブロックごとの設定値の永続化。
 *
 * 仕様書 10 章はブロックの `minecraft:dynamic_properties` に持たせる設計だが、
 * Bedrock にブロックの動的プロパティは無い（アイテム輸送パイプアドオンで確認済み）。
 * 代わりにワールド動的プロパティを「1 ブロック 1 キー」で使う。
 *
 *   キー   `driveworks:s|<dimension>|<x>|<y>|<z>`
 *   値     設定の JSON 文字列（数値・文字列・真偽値のみ。1 件 200 文字程度）
 *
 * 1 つのキーに全ブロックぶんを詰め込むと文字列長の上限に当たるので、
 * レッドストーン拡張アドオンの channels.js と同じくキーを分ける。
 * 実際の参照はメモリ上の Map（下の `cache`）で行い、
 * 動的プロパティは永続層としてだけ使う。
 *
 * 保存するのは「プレイヤーが設定した値」と「生成したエンティティの id」だけ。
 * アームの伸長途中・門の開閉途中といった進行状態は保存しない（仕様書 7 章 / 13 章）。
 */

import { system, world } from "@minecraft/server";
import { blockKey, parseBlockKey } from "./util.js";

const PREFIX = "driveworks:s|";

/** blockKey → 設定オブジェクト */
const cache = new Map();

/** blockKey → 直近に動的プロパティへ書き出した JSON 文字列。 */
const written = new Map();

/** まだ書き出していない blockKey。 */
const dirty = new Set();

/** まとめ書きの間隔（tick）。 */
const FLUSH_INTERVAL = 20;

/** 起動時に一度だけ動的プロパティを舐めてキャッシュを作る。ワールドがまだ読めなければ null。 */
export function loadAll() {
  cache.clear();
  written.clear();
  dirty.clear();
  let ids;
  try {
    ids = world.getDynamicPropertyIds();
  } catch {
    return null; // 起動が早すぎた（0 件と区別しないと、全機構が未設定のまま動き出す）
  }
  for (const id of ids) {
    if (!id.startsWith(PREFIX)) continue;
    const raw = world.getDynamicProperty(id);
    if (typeof raw !== "string") continue;
    const key = id.slice(PREFIX.length);
    if (!parseBlockKey(key)) {
      world.setDynamicProperty(id, undefined); // 壊れたキーは捨てる
      continue;
    }
    try {
      cache.set(key, JSON.parse(raw));
      written.set(key, raw);
    } catch {
      world.setDynamicProperty(id, undefined);
    }
  }
  return cache.size;
}

/** 設定を読む。未設定なら undefined。 */
export function getSettings(dimensionId, location) {
  return cache.get(blockKey(dimensionId, location));
}

/** ブロックから直接読む短縮形。 */
export function getBlockSettings(block) {
  return getSettings(block.dimension.id, block.location);
}

/** 実際に動的プロパティへ書き出す。json が undefined ならキーごと消す。 */
function writeThrough(key, json) {
  try {
    world.setDynamicProperty(PREFIX + key, json);
    if (json === undefined) written.delete(key);
    else written.set(key, json);
  } catch (e) {
    console.error(`[driveworks] 設定の保存に失敗: ${key} — ${e}`);
  }
}

/** 設定を書く（既存とマージせず、渡したオブジェクトで置き換える）。 */
export function setSettings(dimensionId, location, value) {
  const key = blockKey(dimensionId, location);
  cache.set(key, value);

  // 中身が前回と同じなら書かない。動的プロパティへの書き込みは
  // スクリプト API のなかでも高いほうなので、無駄打ちを先に落とす。
  const json = JSON.stringify(value);
  dirty.delete(key);
  if (written.get(key) !== json) writeThrough(key, json);
  return value;
}

/**
 * 進行状態（アームの段数・ロープの長さ・貨物エレベーターの高さ）を保存する。
 *
 * これらは動いているあいだ 4 tick ごとに書き換わるので、そのつど動的プロパティを
 * 触ると「機構が動いているあいだじゅう一番高い API を叩き続ける」ことになる。
 * メモリ上のキャッシュだけ先に更新し、書き出しは FLUSH_INTERVAL ごとにまとめる。
 *
 * 進行状態はもともと永続前提ではない（仕様書 7 章）ので、落ちて最後の 1 秒ぶんを
 * 失っても読み込み直後の resync が現物から数え直す。プレイヤーが設定した値は
 * setSettings 側で即書きなので、こちらの遅延に巻き込まれない。
 */
export function patchProgress(dimensionId, location, patch) {
  const key = blockKey(dimensionId, location);
  cache.set(key, { ...(cache.get(key) ?? {}), ...patch });
  dirty.add(key);
}

/** 溜まっている進行状態を書き出す。@returns 書いた件数 */
export function flushSettings() {
  if (dirty.size === 0) return 0;
  let count = 0;
  for (const key of dirty) {
    const value = cache.get(key);
    const json = value === undefined ? undefined : JSON.stringify(value);
    if (written.get(key) === json) continue;
    writeThrough(key, json);
    count += 1;
  }
  dirty.clear();
  return count;
}

/** まとめ書きを開始する（main.js の起動時に 1 回だけ）。 */
export function startStoreFlush() {
  system.runInterval(flushSettings, FLUSH_INTERVAL);
  try {
    system.beforeEvents?.shutdown?.subscribe(() => flushSettings());
  } catch {
    /* この環境に shutdown が無いだけ。間隔ぶんの取りこぼしは許容範囲 */
  }
}

/** 一部のキーだけ更新する。 */
export function patchSettings(dimensionId, location, patch) {
  const current = getSettings(dimensionId, location) ?? {};
  return setSettings(dimensionId, location, { ...current, ...patch });
}

/** 設定を消す（ブロックが壊れたとき）。 */
export function clearSettings(dimensionId, location) {
  const key = blockKey(dimensionId, location);
  cache.delete(key);
  dirty.delete(key);
  written.delete(key);
  try {
    world.setDynamicProperty(PREFIX + key, undefined);
  } catch {
    /* 消せなくても実害は無い */
  }
}

/** 保持している件数（/scriptevent driveworks:status 用）。 */
export function settingsCount() {
  return cache.size;
}

/** テスト用。 */
export function resetStore() {
  cache.clear();
  written.clear();
  dirty.clear();
}
