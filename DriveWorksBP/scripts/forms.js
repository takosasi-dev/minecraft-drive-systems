/**
 * フォーム表示の共通処理。
 *
 * 実機で分かった重要な制約が 2 つある。
 *
 * 1. **カスタムコンポーネントのイベントハンドラの中から show() を直接呼べない。**
 *    ハンドラの中は読み取り専用コンテキストなので、`system.run()` で次 tick に
 *    回さないとフォームが開かない（門の設定が一切できなかった原因）。
 *
 * 2. 右クリックの処理中に開こうとすると `UserBusy` で即座に閉じられる。
 *    無条件に開き直すと押しっぱなしで開閉を繰り返すので、
 *    プレイヤーごとに 1 枚だけ・再試行は数回まで・閉じた後はクールダウン、
 *    という鍵をかけている（レッドストーン拡張アドオンの block_ui.js と同じ作り）。
 */

import { system } from "@minecraft/server";
import { FormCancelationReason } from "@minecraft/server-ui";

const BUSY_RETRY_TICKS = 5;
const BUSY_RETRY_LIMIT = 4;
/** 閉じた直後に開き直さないための間隔（tick）。 */
const REOPEN_COOLDOWN = 10;

/** いまフォームを開いている（or 開こうと待っている）プレイヤー。 */
const opening = new Set();
/** player.id → 次に開けるようになる tick */
const cooldownUntil = new Map();

function release(playerId) {
  opening.delete(playerId);
  cooldownUntil.set(playerId, system.currentTick + REOPEN_COOLDOWN);
}

function attempt(player, build, onDone, tryCount) {
  let form;
  try {
    form = build();
  } catch (e) {
    release(player.id);
    console.error(`[driveworks] フォームの組み立てに失敗: ${e}`);
    return;
  }

  form
    .show(player)
    .then((response) => {
      if (
        response.canceled &&
        response.cancelationReason === FormCancelationReason.UserBusy &&
        tryCount < BUSY_RETRY_LIMIT
      ) {
        system.runTimeout(() => attempt(player, build, onDone, tryCount + 1), BUSY_RETRY_TICKS);
        return;
      }
      release(player.id);
      if (response.canceled) return;
      try {
        onDone(response);
      } catch (e) {
        console.error(`[driveworks] フォームの処理に失敗: ${e}`);
      }
    })
    .catch((e) => {
      release(player.id);
      console.error(`[driveworks] フォームの表示に失敗: ${e}`);
    });
}

/**
 * @param player   表示先
 * @param build    () => ActionFormData | ModalFormData（再試行のたびに作り直す）
 * @param onDone   (response) => void  キャンセルされなかったときだけ呼ばれる
 */
export function showForm(player, build, onDone) {
  if (opening.has(player.id)) return;
  if ((cooldownUntil.get(player.id) ?? 0) > system.currentTick) return;
  opening.add(player.id);

  // イベントハンドラの中（読み取り専用コンテキスト）からは開けないので次 tick に回す。
  system.run(() => attempt(player, build, onDone, 0));
}

/** テスト用: 開いている状態をリセットする。 */
export function resetFormState() {
  opening.clear();
  cooldownUntil.clear();
}
