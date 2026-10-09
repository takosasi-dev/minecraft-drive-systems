/**
 * ガイドブック（driveworks:guide_book）
 *
 * 右クリックで目次を開き、章を選ぶと本文が出る。
 * 本文は翻訳キーで持っているので、日本語 / 英語のクライアントで
 * それぞれの言語で読める（FR-L2 と同じ仕組み）。
 *
 * 全機構ぶんの使い方と、建築資材の一覧をゲーム内で読めるようにするのが目的。
 * README を読まなくても、置いて右クリックすれば分かる状態にしておく。
 */

import { ActionFormData } from "@minecraft/server-ui";
import { showForm } from "./forms.js";

export const GUIDE_BOOK_ID = "driveworks:guide_book";

/** 章の並び。翻訳キーは driveworks.book.<key>.title / .body */
export const CHAPTERS = [
  "intro",
  "elevator",
  "belt",
  "gear",
  "crane",
  "gate",
  "swing",
  "winch",
  "carousel",
  "mega",
  "power",
  "lift",
  "auto",
  "logic",
  "building",
  "signs",
  "tools",
  "marker",
  "material",
  "trouble",
];

function openChapter(player, key) {
  showForm(
    player,
    () =>
      new ActionFormData()
        .title({ translate: `driveworks.book.${key}.title` })
        .body({ translate: `driveworks.book.${key}.body` })
        .button({ translate: "driveworks.book.back" }),
    () => openIndex(player)
  );
}

export function openIndex(player) {
  showForm(
    player,
    () => {
      const form = new ActionFormData()
        .title({ translate: "driveworks.book.title" })
        .body({ translate: "driveworks.book.index" });
      for (const key of CHAPTERS) form.button({ translate: `driveworks.book.${key}.title` });
      return form;
    },
    (response) => {
      const key = CHAPTERS[response.selection];
      if (key) openChapter(player, key);
    }
  );
}
