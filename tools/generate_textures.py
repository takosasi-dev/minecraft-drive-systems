# -*- coding: utf-8 -*-
"""
統合駆動系アドオン — テクスチャ生成スクリプト

外部素材を一切使わずに、ブロック 32x32・アイテム 32x32・エンティティ 64x64・
pack_icon 128x128 をプログラム的に生成する。バニラのテクスチャはコピーしていない。

解像度について（v2.0.0）
------------------------
書き出しは 32x32 だが、**図形は今までどおり 16 の座標系で描く**。
出力サイズだけ上げてもニアレストで拡大したのと同じで 1 ピクセルも良くならないので、

  1. 16 で描いた絵を 2 倍にしてから、grain() で 1 ピクセルの粒を乗せる
     （平らな金属・コンクリートはこれだけで肌理が出る）
  2. 情報量が要るもの（計器・画面・棚・縞）は HD の辞書に
     **32 座標系で描き直した関数**を入れて差し替える

どちらに入れるかの基準は「16 では潰れて何か分からなくなるか」。
平らな面は 1 で足り、描き直しても差が出ない。

使い方:
    python tools/generate_textures.py

依存: Pillow
"""

import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BP = os.path.join(ROOT, "DriveWorksBP")
RP = os.path.join(ROOT, "DriveWorksRP")
BLOCK_DIR = os.path.join(RP, "textures", "blocks")
ITEM_DIR = os.path.join(RP, "textures", "items")
ENTITY_DIR = os.path.join(RP, "textures", "entity")

S = 16
"""図形を描くときの座標系。ここは 16 のまま触らない。"""

OUT_S = 32
"""実際に書き出すサイズ。ブロック・アイテム共通。"""

# ---- パレット ---------------------------------------------------------------

STEEL = (126, 133, 141, 255)
STEEL_L = (168, 176, 184, 255)
STEEL_D = (86, 92, 99, 255)
IRON = (196, 200, 206, 255)
COPPER = (196, 118, 62, 255)
GOLD = (222, 176, 74, 255)
RED = (196, 54, 48, 255)
RED_D = (128, 30, 28, 255)
RUBBER = (56, 56, 62, 255)
RUBBER_L = (86, 86, 94, 255)
WOOD = (140, 104, 62, 255)
WOOD_D = (104, 76, 44, 255)
WOOL = (232, 232, 232, 255)
CYAN = (86, 168, 186, 255)
DARK = (44, 46, 50, 255)
CLEAR = (0, 0, 0, 0)


def to_output(img):
    """16 座標系で描いた絵を出力解像度へ。16 以外（32 や画像の看板の 64）はそのまま。"""
    if img.size != (S, S):
        return img
    return img.resize((OUT_S, OUT_S), Image.NEAREST)


def grain(img):
    """
    拡大しただけでは 2x2 のベタ塗りが並ぶので、1 ピクセルの粒を乗せて
    32 らしい肌理を作る。乱数は使わず座標から決まるので毎回同じ絵になる。
    """
    px = img.load()
    for y in range(img.size[1]):
        for x in range(img.size[0]):
            r, g, b, a = px[x, y]
            if a == 0:
                continue
            k = (x * 7 + y * 11) % 23
            if k == 0:
                px[x, y] = (min(255, r + 14), min(255, g + 14), min(255, b + 14), a)
            elif k == 11:
                px[x, y] = (max(0, r - 12), max(0, g - 12), max(0, b - 12), a)
    return img


NO_GRAIN = set()
"""粒を乗せないもの。ガラス・発光面・クリーンルーム系は、ざらつくと逆に汚くなる。"""


def new(size=S, fill=CLEAR):
    return Image.new("RGBA", (size, size), fill)


def noise(d, size, color, step=5, offset=0):
    """規則的な点を散らして金属のざらつきを出す（乱数を使わず再現性を保つ）。"""
    for y in range(size):
        for x in range(size):
            if (x * 7 + y * 3 + offset) % step == 0:
                d.point((x, y), fill=color)


def plate(base=STEEL, edge=STEEL_L, shade=STEEL_D, size=S, rivets=True):
    img = new(size, base)
    d = ImageDraw.Draw(img)
    noise(d, size, shade, 7)
    noise(d, size, edge, 11, 3)
    d.rectangle([0, 0, size - 1, size - 1], outline=shade)
    d.rectangle([1, 1, size - 2, size - 2], outline=edge)
    if rivets:
        for (x, y) in ((3, 3), (size - 4, 3), (3, size - 4), (size - 4, size - 4)):
            d.point((x, y), fill=edge)
    return img, d


def arrow(d, color, up=True):
    """上向き（= 北向き）の矢印。ベルトの進行方向表示に使う。"""
    rows = [(8, 3, 8, 3), (7, 4, 9, 4), (6, 5, 10, 5), (5, 6, 11, 6)]
    for (x0, y0, x1, y1) in rows:
        d.line([x0, y0, x1, y1], fill=color)
    d.rectangle([7, 6, 8, 12], fill=color)
    if not up:
        return


# ---- ブロック ---------------------------------------------------------------


def elevator_panel_front():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 3, 12, 12], fill=DARK)
    d.rectangle([4, 4, 11, 7], fill=CYAN)
    d.rectangle([5, 9, 10, 11], fill=STEEL_L)
    d.point((5, 5), fill=(220, 245, 250, 255))
    return img


def elevator_panel_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.line([0, 8, 15, 8], fill=STEEL_D)
    return img


def belt_side():
    img, d = plate(RUBBER, RUBBER_L, DARK, rivets=False)
    for y in range(2, 15, 3):
        d.line([1, y, 14, y], fill=RUBBER_L)
    return img


def belt_top():
    img, d = plate(RUBBER, RUBBER_L, DARK, rivets=False)
    for y in range(3, 14, 4):
        d.line([1, y, 14, y], fill=DARK)
    arrow(d, GOLD)
    return img


def belt_incline(up=True):
    img, d = plate(RUBBER, RUBBER_L, DARK, rivets=False)
    for i in range(1, 15, 3):
        if up:
            d.line([i, 14, min(14, i + 2), 11], fill=GOLD)
        else:
            d.line([i, 11, min(14, i + 2), 14], fill=GOLD)
    arrow(d, GOLD if up else COPPER)
    return img


def gear_controller_top():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([3, 3, 12, 12], outline=GOLD)
    d.ellipse([6, 6, 9, 9], fill=COPPER)
    for (x, y) in ((7, 1), (7, 14), (1, 7), (14, 7)):
        d.point((x, y), fill=GOLD)
    return img


def gear_controller_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([4, 6, 11, 9], fill=RED_D)
    d.rectangle([5, 7, 10, 8], fill=RED)
    return img


def crane_base():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([4, 1, 11, 14], fill=STEEL)
    for y in range(2, 14, 3):
        d.line([4, y, 11, y], fill=STEEL_D)
    return img


def crane_base_top():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([4, 4, 11, 11], fill=GOLD)
    d.rectangle([6, 6, 9, 9], fill=STEEL)
    return img


def crane_segment():
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([2, 2, 13, 13], outline=STEEL_D)
    d.line([2, 2, 13, 13], fill=STEEL_L)
    d.line([2, 13, 13, 2], fill=STEEL_L)
    return img


def crane_head():
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([2, 2, 13, 13], outline=GOLD)
    d.rectangle([5, 5, 10, 10], fill=COPPER)
    return img


def gate_frame():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([2, 2, 13, 13], outline=GOLD)
    d.rectangle([6, 6, 9, 9], fill=RED)
    return img


def gate_panel():
    img, d = plate(IRON, (232, 236, 240, 255), STEEL, rivets=False)
    for x in range(2, 15, 4):
        d.line([x, 1, x, 14], fill=STEEL_D)
    for y in range(2, 15, 4):
        d.line([1, y, 14, y], fill=STEEL_D)
    return img


def door_panel():
    """回転扉の板。閉じているあいだ通路を塞ぐ実ブロック。"""
    img, d = plate(STEEL_D, STEEL_L, DARK, rivets=False)
    d.rectangle([2, 1, 13, 14], fill=WOOD_D)
    d.rectangle([3, 2, 12, 13], fill=WOOD)
    for y in range(3, 13, 3):
        d.line([3, y, 12, y], fill=WOOD_D)
    d.rectangle([10, 7, 11, 9], fill=GOLD)  # 取っ手
    return img


def swing_hinge():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([6, 1, 9, 14], fill=STEEL_D)
    for y in (3, 7, 11):
        d.rectangle([5, y, 10, y + 1], fill=GOLD)
    return img


def swing_hinge_top():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([5, 5, 10, 10], fill=GOLD)
    d.ellipse([7, 7, 8, 8], fill=DARK)
    return img


def winch_base():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([2, 5, 13, 10], fill=STEEL_D)
    for x in range(3, 13, 3):
        d.rectangle([x, 4, x + 1, 11], fill=IRON)
    return img


def winch_base_top():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([4, 4, 11, 11], outline=IRON)
    d.rectangle([7, 2, 8, 13], fill=IRON)
    return img


def carousel_controller_top():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([2, 2, 13, 13], outline=WOOL)
    d.ellipse([5, 5, 10, 10], fill=RED)
    d.line([8, 2, 8, 13], fill=WOOL)
    d.line([2, 8, 13, 8], fill=WOOL)
    return img


def carousel_controller_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    for x in range(2, 14, 4):
        d.rectangle([x, 4, x + 1, 11], fill=RED)
    return img


def mega_piston_front():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([1, 1, 14, 14], fill=WOOD)
    d.rectangle([1, 1, 14, 4], fill=WOOD_D)
    for x in range(2, 14, 3):
        d.line([x, 5, x, 14], fill=WOOD_D)
    return img


def mega_piston_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([1, 1, 14, 4], fill=WOOD_D)
    d.rectangle([4, 6, 11, 13], fill=RED_D)
    d.rectangle([5, 7, 10, 12], fill=RED)
    return img


def end_stop():
    """エンドストップ（薄板）。黄と黒の警告帯。"""
    img = new(S, (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 15], fill=DARK)
    for i in range(-16, 16, 6):
        d.polygon([(i, 15), (i + 3, 15), (i + 9, 0), (i + 6, 0)], fill=GOLD)
    d.rectangle([0, 0, 15, 15], outline=STEEL_L)
    return img


def maintenance_switch():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    for i in range(-16, 16, 8):
        d.polygon([(i, 14), (i + 4, 14), (i + 10, 2), (i + 6, 2)], fill=GOLD)
    d.rectangle([0, 0, 15, 15], outline=STEEL_D)
    return img


def maintenance_switch_top(on=False):
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.ellipse([3, 3, 12, 12], fill=RED_D if not on else RED)
    d.ellipse([5, 5, 10, 10], fill=RED if not on else (255, 138, 130, 255))
    if on:
        d.point((6, 6), fill=(255, 240, 220, 255))
    return img


def guide_book():
    img = new()
    d = ImageDraw.Draw(img)
    d.rectangle([2, 1, 13, 14], fill=WOOD_D)
    d.rectangle([3, 2, 12, 13], fill=(226, 220, 200, 255))
    d.rectangle([7, 1, 8, 14], fill=WOOD)
    for y in range(4, 12, 2):
        d.line([4, y, 6, y], fill=STEEL)
        d.line([9, y, 11, y], fill=STEEL)
    d.rectangle([2, 1, 13, 14], outline=DARK)
    return img


def planner():
    img = new()
    d = ImageDraw.Draw(img)
    d.line([3, 13, 10, 6], fill=WOOD_D, width=2)
    d.line([3, 13, 10, 6], fill=WOOD)
    d.rectangle([9, 2, 13, 6], fill=GOLD)
    d.rectangle([10, 3, 12, 5], fill=(255, 240, 190, 255))
    d.point((14, 1), fill=CYAN)
    d.point((8, 7), fill=CYAN)
    return img


def goggles():
    img = new()
    d = ImageDraw.Draw(img)
    d.rectangle([1, 6, 14, 11], fill=STEEL_D)
    d.rectangle([2, 7, 6, 10], fill=CYAN)
    d.rectangle([9, 7, 13, 10], fill=CYAN)
    d.point((3, 8), fill=(230, 250, 255, 255))
    d.point((10, 8), fill=(230, 250, 255, 255))
    d.rectangle([7, 7, 8, 10], fill=GOLD)
    d.rectangle([0, 7, 0, 10], fill=WOOD_D)
    d.rectangle([15, 7, 15, 10], fill=WOOD_D)
    return img


def player_sensor(on=False):
    """プレイヤー検知センサー。上面のレンズが光る。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([3, 3, 12, 12], fill=DARK)
    d.ellipse([5, 5, 10, 10], fill=CYAN if not on else (150, 255, 210, 255))
    if on:
        d.ellipse([6, 6, 9, 9], fill=(240, 255, 250, 255))
    d.point((6, 6), fill=(230, 250, 255, 255))
    return img


def sensor_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([2, 6, 13, 9], fill=DARK)
    d.rectangle([3, 7, 12, 8], fill=CYAN)
    return img


def shaft(tier=0):
    """回転軸。tier で帯の色が変わる。"""
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 15], fill=STEEL)
    for y in range(0, 16, 4):
        d.line([0, y, 15, y], fill=STEEL_D)
    accent = STEEL_L if tier == 0 else (GOLD if tier == 1 else COPPER)
    d.rectangle([0, 6, 15, 9], fill=accent)
    d.rectangle([0, 0, 15, 15], outline=STEEL_D)
    return img


def lift_base():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([2, 2, 13, 13], outline=GOLD)
    for y in range(4, 13, 4):
        d.line([3, y, 12, y], fill=STEEL)
    return img


def lift_base_top():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.polygon([(8, 2), (12, 7), (4, 7)], fill=GOLD)
    d.polygon([(8, 14), (12, 9), (4, 9)], fill=COPPER)
    return img


def machine_side():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 3, 12, 12], outline=STEEL_D)
    d.rectangle([6, 6, 9, 9], fill=STEEL_D)
    return img


def placer_front():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([3, 3, 12, 12], fill=STEEL)
    d.rectangle([6, 1, 9, 6], fill=GOLD)
    d.polygon([(4, 6), (11, 6), (8, 11)], fill=GOLD)
    return img


def breaker_front():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([3, 3, 12, 12], fill=STEEL)
    d.polygon([(8, 2), (11, 8), (5, 8)], fill=IRON)
    d.rectangle([7, 8, 8, 13], fill=IRON)
    d.line([4, 4, 11, 11], fill=RED)
    return img


def rope_reel():
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([2, 4, 13, 11], fill=STEEL_D)
    for x in range(4, 13, 3):
        d.line([x, 4, x, 11], fill=IRON)
    return img


def rope_reel_bottom():
    img, d = plate(STEEL_D, STEEL_L, DARK)
    d.rectangle([6, 6, 9, 9], fill=IRON)
    d.rectangle([7, 7, 8, 8], fill=DARK)
    return img


def rope_tex():
    """鎖。中央の細い縦線だけを描き、周りは透明。"""
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([6, 0, 9, 15], fill=IRON)
    for y in range(0, 16, 4):
        d.line([6, y, 9, y], fill=STEEL_D)
        d.point((7, y + 2), fill=STEEL_L)
    return img


def hook_tex():
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 15, 15], fill=STEEL)
    d.rectangle([0, 0, 15, 15], outline=STEEL_D)
    d.rectangle([2, 2, 13, 13], outline=GOLD)
    d.line([4, 4, 11, 11], fill=STEEL_L)
    return img


def belt_splitter_top():
    img, d = plate(RUBBER, RUBBER_L, DARK, rivets=False)
    for y in range(3, 14, 4):
        d.line([1, y, 14, y], fill=DARK)
    # 左右へ振り分ける矢印
    d.line([8, 12, 8, 7], fill=GOLD)
    d.line([8, 7, 3, 7], fill=GOLD)
    d.line([8, 7, 12, 7], fill=GOLD)
    d.polygon([(1, 7), (4, 5), (4, 9)], fill=GOLD)
    d.polygon([(14, 7), (11, 5), (11, 9)], fill=GOLD)
    return img


def gear_wrench():
    img = new()
    d = ImageDraw.Draw(img)
    d.line([4, 12, 11, 5], fill=STEEL, width=2)
    d.line([4, 12, 11, 5], fill=STEEL_L)
    d.rectangle([9, 2, 13, 6], fill=STEEL)
    d.rectangle([10, 3, 12, 5], fill=CLEAR)
    d.rectangle([2, 11, 5, 14], fill=COPPER)
    return img


# ---- 建築用ブロック ---------------------------------------------------------
#
# 機構と同じパレットで描く。外部素材は使わない（このファイルの方針）。


LAMP_ON = (255, 240, 196, 255)


def tread_plate():
    """縞鋼板。滑り止めの刻みを斜めに並べる。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for y in range(1, 14, 4):
        for x in range(1, 14, 4):
            d.line([x, y + 2, x + 2, y], fill=STEEL_L)
            d.point((x, y + 2), fill=STEEL_D)
    return img


def riveted_panel():
    """リベット鋼板。縁に沿ってリベットを並べ、中央に合わせ目を通す。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for i in range(3, 14, 5):
        for (x, y) in ((i, 2), (i, 13), (2, i), (13, i)):
            d.point((x, y), fill=STEEL_L)
    d.line([0, 7, 15, 7], fill=STEEL_D)
    d.line([0, 8, 15, 8], fill=STEEL_L)
    return img


def hazard_block():
    """警告帯。黄と黒の斜めストライプ。"""
    img = new(S, GOLD)
    d = ImageDraw.Draw(img)
    for y in range(S):
        for x in range(S):
            if ((x + y) // 4) % 2 == 0:
                d.point((x, y), fill=DARK)
    noise(d, S, STEEL_D, 17)
    d.rectangle([0, 0, S - 1, S - 1], outline=STEEL_D)
    return img


def duct_side():
    """ダクトの側面。波板のリブ。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for x in range(2, 15, 3):
        d.line([x, 0, x, 15], fill=STEEL_L)
        d.line([x + 1, 0, x + 1, 15], fill=STEEL_D)
    return img


def duct_end():
    """ダクトの端。フランジと四隅のボルト。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([2, 2, 13, 13], outline=STEEL_D)
    d.rectangle([4, 4, 11, 11], fill=DARK)
    for (x, y) in ((3, 3), (12, 3), (3, 12), (12, 12)):
        d.point((x, y), fill=GOLD)
    return img


def work_lamp():
    """工業ランプ。暗い筐体に明るいレンズと保護格子。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([2, 2, 13, 13], fill=DARK)
    d.rectangle([3, 3, 12, 12], fill=LAMP_ON)
    for i in range(4, 13, 3):
        d.line([3, i, 12, i], fill=GOLD)
    d.rectangle([3, 3, 12, 12], outline=STEEL)
    return img


def grating():
    """グレーチング床。隙間から下が見える（alpha_test）。"""
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    for x in range(0, S, 4):
        d.rectangle([x, 0, x + 1, 15], fill=STEEL)
        d.line([x, 0, x, 15], fill=STEEL_L)
    for y in range(0, S, 8):
        d.rectangle([0, y, 15, y + 1], fill=STEEL_D)
    return img


def railing():
    """工業手すり。支柱と横桟だけを残して抜く（alpha_test）。"""
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    for x in (1, 13):
        d.rectangle([x, 0, x + 1, 15], fill=STEEL)
    d.rectangle([0, 1, 15, 2], fill=STEEL_L)
    d.rectangle([0, 7, 15, 8], fill=STEEL)
    d.rectangle([0, 14, 15, 15], fill=STEEL_D)
    return img


def steel_beam():
    """鉄骨の面。上下にフランジ、中央にウェブの陰。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([0, 0, 15, 2], fill=STEEL_L)
    d.rectangle([0, 13, 15, 15], fill=STEEL_D)
    d.line([0, 3, 15, 3], fill=STEEL_D)
    d.line([0, 12, 15, 12], fill=STEEL_L)
    for y in range(5, 12, 3):
        d.point((3, y), fill=STEEL_D)
        d.point((12, y), fill=STEEL_D)
    return img


def pipe_tex():
    """配管の面。円筒に見えるよう縦に陰影を付け、継ぎ手の帯を通す。"""
    img = new(S, STEEL)
    d = ImageDraw.Draw(img)
    for x in range(S):
        if x < 3 or x > 12:
            d.line([x, 0, x, 15], fill=STEEL_D)
        elif 5 <= x <= 7:
            d.line([x, 0, x, 15], fill=STEEL_L)
    noise(d, S, STEEL_D, 11)
    for y in (2, 13):
        d.line([0, y, 15, y], fill=COPPER)
    return img


def loader_front():
    """投入口。中身が正面へ出ていく矢印。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 2, 12, 6], fill=DARK)
    d.rectangle([5, 3, 10, 5], fill=COPPER)
    d.polygon([(8, 14), (4, 9), (11, 9)], fill=GOLD)
    d.rectangle([7, 7, 8, 10], fill=GOLD)
    return img


def unloader_front():
    """回収口。正面から中へ吸い込む矢印。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 9, 12, 13], fill=DARK)
    d.rectangle([5, 10, 10, 12], fill=CYAN)
    d.polygon([(8, 2), (4, 7), (11, 7)], fill=CYAN)
    d.rectangle([7, 6, 8, 9], fill=CYAN)
    return img


def timer_top(on=False):
    """反復タイマー。時計の文字盤。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.ellipse([2, 2, 13, 13], fill=DARK)
    d.ellipse([2, 2, 13, 13], outline=STEEL_L)
    face = GOLD if on else STEEL
    for (x, y) in ((7, 3), (7, 12), (3, 7), (12, 7)):
        d.point((x, y), fill=face)
    d.line([8, 8, 8, 4], fill=face)
    d.line([8, 8, 11, 8], fill=face)
    return img


def stock_sensor_top(on=False):
    """在庫センサー。積み上がった段。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 3, 12, 12], fill=DARK)
    levels = [(10, 11), (7, 8), (4, 5)]
    for i, (y0, y1) in enumerate(levels):
        lit = on or i == 0
        d.rectangle([4, y0, 11, y1], fill=GOLD if lit else STEEL_D)
    return img


# ---- 研究所・追加の建築資材 -------------------------------------------------

WHITE = (226, 229, 232, 255)
WHITE_D = (188, 193, 199, 255)
GREEN = (108, 198, 122, 255)
GREEN_D = (52, 118, 68, 255)
RUST = (142, 86, 52, 255)
RUST_D = (98, 58, 36, 255)
CONCRETE = (150, 150, 146, 255)
CONCRETE_D = (118, 118, 114, 255)
GLASS = (186, 214, 226, 140)


def lab_panel():
    """クリーンルームの壁。継ぎ目の細い白パネル。"""
    img, d = plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.line([0, 7, 15, 7], fill=WHITE_D)
    d.line([7, 0, 7, 15], fill=WHITE_D)
    for (x, y) in ((3, 3), (11, 3), (3, 11), (11, 11)):
        d.point((x, y), fill=WHITE_D)
    return img


def lab_tile():
    """検査室の床。目地の入った白タイル。"""
    img = new(S, WHITE)
    d = ImageDraw.Draw(img)
    for i in range(0, S, 4):
        d.line([i, 0, i, 15], fill=WHITE_D)
        d.line([0, i, 15, i], fill=WHITE_D)
    noise(d, S, (244, 246, 248, 255), 9)
    return img


def lab_glass():
    """強化ガラス。枠と補強線だけを残して抜く。"""
    img = new(S, GLASS)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, S - 1, S - 1], outline=CYAN)
    d.rectangle([1, 1, S - 2, S - 2], outline=(210, 232, 240, 200))
    d.line([0, 7, 15, 7], fill=CYAN)
    d.line([7, 0, 7, 15], fill=CYAN)
    for (x, y) in ((1, 1), (14, 1), (1, 14), (14, 14)):
        d.point((x, y), fill=STEEL_L)
    return img


def server_rack_front():
    """サーバーラック。並んだドライブと稼働ランプ。"""
    img, d = plate(DARK, STEEL_D, (24, 26, 30, 255), rivets=False)
    for y in range(2, 14, 3):
        d.rectangle([2, y, 13, y + 1], fill=STEEL_D)
        d.point((3, y), fill=GREEN)
        d.point((5, y), fill=GOLD if y % 2 == 0 else GREEN_D)
        d.point((12, y + 1), fill=CYAN)
    return img


def server_rack_side():
    """サーバーラックの側面。通気の細いスリット。"""
    img, d = plate(DARK, STEEL_D, (24, 26, 30, 255), rivets=False)
    for x in range(3, 13, 2):
        d.line([x, 2, x, 13], fill=(24, 26, 30, 255))
    return img


def console_panel_front():
    """制御卓。画面とキー列。"""
    img, d = plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.rectangle([2, 2, 13, 8], fill=DARK)
    d.rectangle([3, 3, 12, 7], fill=(40, 96, 110, 255))
    for y in (4, 6):
        d.line([4, y, 9, y], fill=CYAN)
    for x in range(3, 13, 3):
        d.rectangle([x, 10, x + 1, 11], fill=STEEL_D)
    d.point((12, 13), fill=GREEN)
    return img


def culture_tank():
    """培養槽。ガラス越しに中身が見える。"""
    img = new(S, GLASS)
    d = ImageDraw.Draw(img)
    d.rectangle([3, 2, 12, 14], fill=(96, 176, 132, 190))
    for y in range(4, 14, 3):
        d.line([4, y, 11, y], fill=GREEN)
    d.rectangle([0, 0, S - 1, S - 1], outline=STEEL)
    d.rectangle([0, 0, 15, 1], fill=STEEL_D)
    d.rectangle([0, 14, 15, 15], fill=STEEL_D)
    return img


def panel_light():
    """天井のパネルライト。面で光る。"""
    img, d = plate(WHITE_D, WHITE, (168, 172, 178, 255), rivets=False)
    d.rectangle([1, 1, 14, 14], fill=(252, 250, 238, 255))
    for x in range(3, 13, 4):
        d.line([x, 2, x, 13], fill=(232, 228, 206, 255))
    return img


def vent_grille():
    """通気グリル。斜めのルーバー。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for y in range(2, 14, 3):
        d.line([2, y, 13, y], fill=DARK)
        d.line([2, y + 1, 13, y + 1], fill=STEEL_L)
    d.rectangle([1, 1, 14, 14], outline=STEEL_D)
    return img


def concrete_panel():
    """打ちっぱなしのコンクリート。型枠の跡とピンホール。"""
    img, d = plate(CONCRETE, (170, 170, 166, 255), CONCRETE_D, rivets=False)
    for (x, y) in ((4, 4), (11, 4), (4, 11), (11, 11)):
        d.point((x, y), fill=CONCRETE_D)
    d.line([0, 8, 15, 8], fill=CONCRETE_D)
    noise(d, S, (170, 170, 166, 255), 6, 2)
    return img


def rusted_plate():
    """錆びた鋼板。"""
    img, d = plate(RUST, (168, 108, 68, 255), RUST_D)
    noise(d, S, RUST_D, 4, 1)
    noise(d, S, (168, 108, 68, 255), 6, 3)
    for (x, y) in ((5, 9), (10, 4), (2, 12)):
        d.rectangle([x, y, x + 2, y + 1], fill=RUST_D)
    return img


def wire_mesh():
    """金網。菱形に抜ける。"""
    img = new(S, CLEAR)
    d = ImageDraw.Draw(img)
    for i in range(-16, 32, 4):
        d.line([i, 0, i + 16, 16], fill=STEEL)
        d.line([i, 16, i + 16, 0], fill=STEEL_D)
    d.rectangle([0, 0, S - 1, S - 1], outline=STEEL_L)
    return img


def cable_tray():
    """ケーブルトレイ。束ねた配線。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    for (y, color) in ((3, RED), (6, GOLD), (9, CYAN), (12, GREEN)):
        d.line([0, y, 15, y], fill=color)
        d.line([0, y + 1, 15, y + 1], fill=DARK)
    d.rectangle([0, 0, 15, 1], fill=STEEL)
    return img


def floor_line():
    """通路の誘導ライン。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([6, 0, 9, 15], fill=GOLD)
    d.line([6, 0, 6, 15], fill=(160, 126, 48, 255))
    d.line([9, 0, 9, 15], fill=(160, 126, 48, 255))
    return img


def emergency_light():
    """非常灯。赤く光る。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([2, 4, 13, 11], fill=(40, 12, 12, 255))
    d.rectangle([3, 5, 12, 10], fill=RED)
    for x in range(4, 12, 3):
        d.line([x, 5, x, 10], fill=RED_D)
    d.point((8, 7), fill=(255, 190, 180, 255))
    return img


# ---- 色違いシリーズ ---------------------------------------------------------
#
# 1 つの関数を色で回す。手で 8 枚描くより、色の取り違えが起きない。

PAINT = {
    "white": (222, 226, 228),
    "gray": (120, 124, 128),
    "black": (46, 48, 52),
    "red": (178, 58, 52),
    "blue": (58, 102, 168),
    "yellow": (214, 176, 58),
    "green": (78, 148, 84),
    "orange": (198, 112, 48),
}

TILE_COLORS = {
    "black": (54, 56, 60),
    "gray": (138, 140, 144),
    "blue": (86, 122, 158),
    "green": (96, 146, 108),
}

LAMP_COLORS = {
    "blue": (150, 204, 240),
    "green": (158, 232, 168),
    "amber": (250, 208, 128),
}


def shade(color, amount):
    return tuple(max(0, min(255, c + amount)) for c in color[:3]) + (255,)


def painted_plate(color):
    """塗装鋼板。色ごとに明暗を作るので 1 関数で全色ぶん出る。"""
    base = shade(color, 0)
    img, d = plate(base, shade(color, 30), shade(color, -34))
    return img


def color_tile(color):
    """目地の入ったタイル。"""
    base = shade(color, 0)
    img = new(S, base)
    d = ImageDraw.Draw(img)
    grout = shade(color, -30)
    for i in range(0, S, 4):
        d.line([i, 0, i, 15], fill=grout)
        d.line([0, i, 15, i], fill=grout)
    noise(d, S, shade(color, 18), 9)
    return img


def lamp_face(color):
    """色つきのパネルライト。"""
    img, d = plate(shade(color, -70), shade(color, -40), shade(color, -90), rivets=False)
    d.rectangle([1, 1, 14, 14], fill=shade(color, 0))
    for x in range(3, 13, 4):
        d.line([x, 2, x, 13], fill=shade(color, -24))
    return img


def striped(a, b, step=4):
    """斜めストライプ。警告帯の色違い用。"""
    img = new(S, a)
    d = ImageDraw.Draw(img)
    for y in range(S):
        for x in range(S):
            if ((x + y) // step) % 2 == 0:
                d.point((x, y), fill=b)
    d.rectangle([0, 0, S - 1, S - 1], outline=shade(b, -20))
    return img


def checkered(a, b, step=4):
    """市松。"""
    img = new(S, a)
    d = ImageDraw.Draw(img)
    for y in range(0, S, step):
        for x in range(0, S, step):
            if ((x // step) + (y // step)) % 2 == 0:
                d.rectangle([x, y, x + step - 1, y + step - 1], fill=b)
    return img


# ---- 壁・床（個別） ---------------------------------------------------------


def corrugated():
    """波板。縦の深い溝。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for x in range(0, S, 4):
        d.line([x, 0, x, 15], fill=STEEL_D)
        d.line([x + 1, 0, x + 1, 15], fill=STEEL_L)
    return img


def perforated():
    """パンチングメタル。丸穴が並ぶ。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for y in range(2, 14, 3):
        for x in range(2 + (y % 2), 14, 3):
            d.point((x, y), fill=DARK)
    return img


def insulated():
    """断熱パネル。継ぎ目のかみ合わせ。"""
    img, d = plate((198, 200, 196, 255), (222, 224, 220, 255), (162, 164, 160, 255), rivets=False)
    for y in (3, 8, 13):
        d.line([0, y, 15, y], fill=(162, 164, 160, 255))
        d.line([0, y - 1, 15, y - 1], fill=(222, 224, 220, 255))
    return img


def modular_panel():
    """モジュラーパネル。田の字の割り付け。"""
    img, d = plate(STEEL_L, (198, 204, 210, 255), STEEL, rivets=False)
    d.rectangle([0, 0, 15, 15], outline=STEEL_D)
    d.line([7, 0, 7, 15], fill=STEEL_D)
    d.line([0, 7, 15, 7], fill=STEEL_D)
    for (x, y) in ((2, 2), (12, 2), (2, 12), (12, 12)):
        d.rectangle([x, y, x + 1, y + 1], fill=STEEL)
    return img


def wall_tile():
    """タイル壁。横長の目地。"""
    img = new(S, (206, 208, 204, 255))
    d = ImageDraw.Draw(img)
    grout = (166, 168, 164, 255)
    for y in range(0, S, 4):
        d.line([0, y, 15, y], fill=grout)
        offset = 0 if (y // 4) % 2 == 0 else 4
        for x in range(offset, S, 8):
            d.line([x, y, x, y + 3], fill=grout)
    return img


def pegboard():
    """有孔ボード。工具掛け用の穴。"""
    img, d = plate((160, 124, 82, 255), (188, 150, 104, 255), (120, 92, 60, 255), rivets=False)
    for y in range(2, 14, 4):
        for x in range(2, 14, 4):
            d.point((x, y), fill=DARK)
            d.point((x + 1, y), fill=(120, 92, 60, 255))
    return img


def hatch():
    """点検ハッチ。丸い蓋とボルト。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.ellipse([2, 2, 13, 13], fill=STEEL_D, outline=STEEL_L)
    d.ellipse([5, 5, 10, 10], outline=STEEL_L)
    for (x, y) in ((7, 1), (7, 14), (1, 7), (14, 7)):
        d.point((x, y), fill=GOLD)
    return img


def drain():
    """排水溝。細長いスリット。"""
    img, d = plate(CONCRETE, (170, 170, 166, 255), CONCRETE_D, rivets=False)
    d.rectangle([3, 1, 12, 14], fill=STEEL_D)
    for y in range(2, 14, 2):
        d.line([4, y, 11, y], fill=DARK)
    return img


def anchor_floor():
    """アンカーボルトの床。機械の据え付け面。"""
    img, d = plate(CONCRETE, (170, 170, 166, 255), CONCRETE_D, rivets=False)
    for (x, y) in ((3, 3), (12, 3), (3, 12), (12, 12)):
        d.rectangle([x - 1, y - 1, x + 1, y + 1], fill=STEEL_D)
        d.point((x, y), fill=STEEL_L)
    return img


def nonslip():
    """滑り止め帯。黄色のざらつき。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([0, 4, 15, 11], fill=GOLD)
    for y in range(5, 11, 2):
        for x in range(1, 15, 2):
            d.point((x, y), fill=(160, 126, 48, 255))
    return img


def hex_floor():
    """六角の床。細かい割り付け。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    for y in range(0, S, 4):
        offset = 0 if (y // 4) % 2 == 0 else 2
        for x in range(offset, S, 4):
            d.point((x, y), fill=STEEL_D)
            d.line([x, y + 1, x, y + 2], fill=STEEL_D)
            d.line([x + 1, y, x + 2, y], fill=STEEL_L)
    return img


# ---- 研究所（個別） ---------------------------------------------------------


def reagent_shelf():
    """試薬棚。色とりどりの瓶。"""
    img, d = plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.rectangle([1, 1, 14, 14], fill=(206, 210, 214, 255))
    for y in (3, 9):
        d.line([1, y + 4, 14, y + 4], fill=WHITE_D)
        for i, color in enumerate((RED, CYAN, GREEN, GOLD)):
            x = 2 + i * 3
            d.rectangle([x, y, x + 1, y + 3], fill=color)
    return img


def freezer():
    """冷凍庫。霜のついた扉。"""
    img, d = plate((186, 208, 220, 255), (218, 234, 242, 255), (146, 168, 182, 255), rivets=False)
    d.rectangle([2, 2, 13, 13], fill=(206, 226, 236, 255))
    for i in range(0, S, 3):
        d.point((i, (i * 5) % 16), fill=(240, 250, 255, 255))
    d.rectangle([11, 6, 12, 10], fill=STEEL_D)
    d.point((12, 3), fill=CYAN)
    return img


def centrifuge():
    """遠心分離機。丸い蓋と窓。"""
    img, d = plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.ellipse([2, 2, 13, 13], fill=STEEL_L, outline=STEEL_D)
    d.ellipse([5, 5, 10, 10], fill=DARK)
    d.line([8, 8, 8, 5], fill=CYAN)
    d.line([8, 8, 11, 8], fill=CYAN)
    d.point((3, 13), fill=GREEN)
    return img


def monitor_wall():
    """モニター壁。4 面の画面。"""
    img, d = plate(DARK, STEEL_D, (24, 26, 30, 255), rivets=False)
    for (x, y, color) in ((1, 1, (40, 96, 110, 255)), (9, 1, (40, 80, 120, 255)),
                          (1, 9, (44, 100, 84, 255)), (9, 9, (60, 60, 96, 255))):
        d.rectangle([x, y, x + 5, y + 5], fill=color)
        d.line([x + 1, y + 1, x + 4, y + 1], fill=CYAN)
        d.line([x + 1, y + 3, x + 3, y + 3], fill=CYAN)
    return img


def surgical_lamp():
    """無影灯。丸い発光面が並ぶ。"""
    img, d = plate(STEEL_L, (216, 222, 228, 255), STEEL, rivets=False)
    d.ellipse([1, 1, 14, 14], fill=(252, 250, 240, 255), outline=STEEL)
    for (x, y) in ((4, 4), (10, 4), (4, 10), (10, 10), (7, 7)):
        d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=(255, 255, 230, 255), outline=(232, 230, 206, 255))
    return img


def decon_shower():
    """除染シャワー。天井のノズル。"""
    img, d = plate((186, 198, 206, 255), (216, 226, 232, 255), (148, 160, 168, 255), rivets=False)
    d.ellipse([3, 3, 12, 12], fill=STEEL_L, outline=STEEL_D)
    for y in range(5, 12, 2):
        for x in range(5, 12, 2):
            d.point((x, y), fill=CYAN)
    return img


def specimen_rack():
    """検体棚。並んだ試験管。"""
    img, d = plate((206, 210, 214, 255), WHITE, WHITE_D, rivets=False)
    d.rectangle([1, 1, 14, 14], fill=(188, 194, 200, 255))
    for i in range(4):
        x = 2 + i * 3
        d.rectangle([x, 2, x + 1, 13], fill=(222, 236, 240, 255))
        d.rectangle([x, 9, x + 1, 13], fill=GREEN if i % 2 == 0 else CYAN)
        d.point((x, 2), fill=STEEL_D)
    return img


def air_shower():
    """エアシャワー壁。横向きの吹き出し口。"""
    img, d = plate(STEEL_L, (216, 222, 228, 255), STEEL, rivets=False)
    for y in range(2, 14, 3):
        d.rectangle([2, y, 13, y + 1], fill=STEEL_D)
        d.line([3, y, 12, y], fill=CYAN)
    d.rectangle([1, 1, 14, 14], outline=STEEL)
    return img


# ---- 配管・その他（個別） ---------------------------------------------------


def valve():
    """バルブ。ハンドル付きの継手。"""
    img, d = plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([0, 5, 15, 10], fill=STEEL_D)
    d.rectangle([0, 6, 15, 9], fill=STEEL)
    d.ellipse([4, 3, 11, 12], outline=RED)
    d.ellipse([6, 6, 9, 9], fill=RED_D)
    d.line([8, 1, 8, 5], fill=RED)
    return img


def pipe_large():
    """太管。継ぎ手の帯が太い。"""
    img = new(S, STEEL)
    d = ImageDraw.Draw(img)
    for x in range(S):
        if x < 2 or x > 13:
            d.line([x, 0, x, 15], fill=STEEL_D)
        elif 4 <= x <= 7:
            d.line([x, 0, x, 15], fill=STEEL_L)
    d.rectangle([0, 1, 15, 3], fill=COPPER)
    d.rectangle([0, 12, 15, 14], fill=COPPER)
    noise(d, S, STEEL_D, 13)
    return img


def steam_pipe():
    """蒸気管。断熱材を巻いた管。"""
    img = new(S, (208, 202, 186, 255))
    d = ImageDraw.Draw(img)
    for y in range(0, S, 5):
        d.rectangle([0, y, 15, y + 1], fill=(174, 168, 152, 255))
    for x in range(S):
        if x < 3 or x > 12:
            d.line([x, 0, x, 15], fill=(174, 168, 152, 255))
    d.rectangle([0, 7, 15, 8], fill=RED_D)
    return img


def rivet_column():
    """鋼柱。太いリベット列。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([3, 0, 12, 15], fill=STEEL)
    for y in range(2, 15, 3):
        d.point((5, y), fill=STEEL_L)
        d.point((10, y), fill=STEEL_L)
        d.point((5, y + 1), fill=STEEL_D)
        d.point((10, y + 1), fill=STEEL_D)
    return img


def blast_door_panel():
    """隔壁パネル。厚い扉の面。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([1, 1, 14, 14], outline=STEEL)
    d.rectangle([3, 3, 12, 12], fill=STEEL)
    for y in range(4, 12, 3):
        d.line([4, y, 11, y], fill=STEEL_D)
    d.rectangle([6, 6, 9, 9], fill=GOLD)
    d.rectangle([7, 7, 8, 8], fill=DARK)
    return img


def keypad():
    """テンキー。入退室の認証パネル。"""
    img, d = plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([3, 2, 12, 13], fill=DARK)
    d.rectangle([4, 3, 11, 5], fill=(40, 96, 110, 255))
    for y in range(7, 13, 2):
        for x in range(4, 12, 3):
            d.point((x, y), fill=STEEL_L)
    d.point((11, 12), fill=GREEN)
    return img


# ---- 32 座標系で描き直したもの ----------------------------------------------
#
# 16 では潰れて何か分からなくなるものだけをここに置く。
# 平らな面は上の関数＋grain() で足りるので、ここには入れない。


def hd_plate(base=STEEL, edge=STEEL_L, shade=STEEL_D, rivets=True):
    img = Image.new("RGBA", (OUT_S, OUT_S), base)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, shade, 7)
    noise(d, OUT_S, edge, 11, 3)
    d.rectangle([0, 0, OUT_S - 1, OUT_S - 1], outline=shade)
    d.rectangle([1, 1, OUT_S - 2, OUT_S - 2], outline=edge)
    if rivets:
        for (x, y) in ((4, 4), (27, 4), (4, 27), (27, 27)):
            d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=edge, outline=shade)
    return img, d


def hd_screen(d, x0, y0, x1, y1, tint=(40, 96, 110, 255), lines=3):
    """画面。32 なら行が 3 本入る。"""
    d.rectangle([x0 - 1, y0 - 1, x1 + 1, y1 + 1], fill=DARK)
    d.rectangle([x0, y0, x1, y1], fill=tint)
    for i in range(lines):
        y = y0 + 2 + i * 3
        if y >= y1:
            break
        d.line([x0 + 2, y, x1 - 2 - (i % 3) * 3, y], fill=CYAN)


def hd_keypad():
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([4, 3, 27, 28], fill=DARK)
    hd_screen(d, 6, 5, 25, 11, lines=2)
    for row in range(4):
        for col in range(3):
            x, y = 7 + col * 6, 14 + row * 4
            d.rectangle([x, y, x + 3, y + 2], fill=STEEL_L)
            d.line([x, y + 2, x + 3, y + 2], fill=STEEL)
    d.rectangle([24, 25, 26, 27], fill=GREEN)
    return img


def hd_centrifuge():
    img, d = hd_plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.ellipse([3, 3, 28, 28], fill=STEEL_L, outline=STEEL_D)
    d.ellipse([7, 7, 24, 24], fill=DARK)
    for (dx, dy) in ((0, -7), (7, 0), (0, 7), (-7, 0), (5, -5), (5, 5), (-5, 5), (-5, -5)):
        d.line([16, 16, 16 + dx, 16 + dy], fill=CYAN)
    d.ellipse([14, 14, 17, 17], fill=STEEL_L)
    for i in range(0, 32, 8):
        d.point((i + 3, 2), fill=STEEL_D)
    d.rectangle([4, 27, 8, 29], fill=GREEN)
    return img


def hd_monitor_wall():
    img, d = hd_plate(DARK, STEEL_D, (24, 26, 30, 255), rivets=False)
    tints = ((40, 96, 110, 255), (40, 80, 120, 255), (44, 100, 84, 255), (60, 60, 96, 255))
    for i, (x, y) in enumerate(((2, 2), (17, 2), (2, 17), (17, 17))):
        hd_screen(d, x, y, x + 12, y + 12, tint=tints[i], lines=4)
    d.point((15, 30), fill=GREEN)
    return img


def hd_console_panel_front():
    img, d = hd_plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    hd_screen(d, 4, 4, 27, 16, lines=4)
    for row in range(2):
        for col in range(6):
            x, y = 4 + col * 4, 20 + row * 5
            d.rectangle([x, y, x + 2, y + 2], fill=STEEL_D)
            d.point((x, y), fill=STEEL_L)
    d.rectangle([26, 25, 28, 27], fill=GREEN)
    return img


def hd_reagent_shelf():
    img, d = hd_plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.rectangle([2, 2, 29, 29], fill=(206, 210, 214, 255))
    for shelf in (3, 17):
        d.rectangle([2, shelf + 11, 29, shelf + 12], fill=WHITE_D)
        for i, color in enumerate((RED, CYAN, GREEN, GOLD, COPPER)):
            x = 3 + i * 6
            d.rectangle([x, shelf, x + 3, shelf + 10], fill=(232, 238, 242, 255))
            d.rectangle([x, shelf + 4, x + 3, shelf + 10], fill=color)
            d.line([x, shelf, x + 3, shelf], fill=STEEL_D)
    return img


def hd_specimen_rack():
    img, d = hd_plate((206, 210, 214, 255), WHITE, WHITE_D, rivets=False)
    d.rectangle([2, 2, 29, 29], fill=(188, 194, 200, 255))
    for i in range(7):
        x = 3 + i * 4
        d.rectangle([x, 3, x + 2, 28], fill=(226, 238, 242, 255))
        d.rectangle([x, 18, x + 2, 27], fill=GREEN if i % 2 == 0 else CYAN)
        d.ellipse([x, 26, x + 2, 28], fill=GREEN if i % 2 == 0 else CYAN)
        d.line([x, 3, x + 2, 3], fill=STEEL_D)
    return img


def hd_timer_top(on=False):
    img, d = hd_plate()
    d.ellipse([3, 3, 28, 28], fill=DARK, outline=STEEL_L)
    face = GOLD if on else STEEL
    for i in range(12):
        import math

        a = math.radians(i * 30 - 90)
        r0, r1 = (10, 12) if i % 3 == 0 else (11, 12)
        d.line(
            [
                16 + int(r0 * math.cos(a)),
                16 + int(r0 * math.sin(a)),
                16 + int(r1 * math.cos(a)),
                16 + int(r1 * math.sin(a)),
            ],
            fill=face,
        )
    d.line([16, 16, 16, 8], fill=face)
    d.line([16, 16, 22, 16], fill=face)
    d.ellipse([15, 15, 17, 17], fill=face)
    return img


def hd_stock_sensor_top(on=False):
    img, d = hd_plate()
    d.rectangle([4, 4, 27, 27], fill=DARK)
    for i, y in enumerate((22, 16, 10)):
        lit = on or i == 0
        d.rectangle([6, y, 25, y + 4], fill=GOLD if lit else STEEL_D)
        d.line([6, y, 25, y], fill=shade(GOLD, 40) if lit else STEEL)
    d.rectangle([4, 4, 27, 27], outline=STEEL_L)
    return img


def hd_elevator_panel_front():
    img, d = hd_plate()
    d.rectangle([5, 5, 26, 26], fill=DARK)
    hd_screen(d, 7, 7, 24, 15, lines=3)
    for row in range(2):
        for col in range(3):
            x, y = 8 + col * 6, 18 + row * 5
            d.rectangle([x, y, x + 3, y + 3], fill=STEEL_L)
            d.point((x + 1, y + 1), fill=WHITE)
    return img


def hd_gear_controller_top():
    img, d = hd_plate()
    import math

    d.ellipse([4, 4, 27, 27], outline=GOLD)
    d.ellipse([7, 7, 24, 24], outline=GOLD)
    for i in range(12):
        a = math.radians(i * 30)
        x0, y0 = 16 + int(11 * math.cos(a)), 16 + int(11 * math.sin(a))
        x1, y1 = 16 + int(14 * math.cos(a)), 16 + int(14 * math.sin(a))
        d.line([x0, y0, x1, y1], fill=GOLD)
    d.ellipse([12, 12, 19, 19], fill=COPPER, outline=(160, 92, 48, 255))
    d.ellipse([14, 14, 17, 17], fill=DARK)
    return img


def hd_loader_front():
    img, d = hd_plate()
    d.rectangle([5, 3, 26, 12], fill=DARK)
    d.rectangle([7, 5, 24, 10], fill=COPPER)
    for x in range(8, 24, 4):
        d.line([x, 5, x, 10], fill=(160, 92, 48, 255))
    d.polygon([(16, 29), (8, 18), (23, 18)], fill=GOLD)
    d.rectangle([13, 13, 18, 20], fill=GOLD)
    return img


def hd_unloader_front():
    img, d = hd_plate()
    d.rectangle([5, 19, 26, 28], fill=DARK)
    d.rectangle([7, 21, 24, 26], fill=CYAN)
    for x in range(8, 24, 4):
        d.line([x, 21, x, 26], fill=(56, 120, 136, 255))
    d.polygon([(16, 3), (8, 14), (23, 14)], fill=CYAN)
    d.rectangle([13, 12, 18, 19], fill=CYAN)
    return img


def hd_hazard(a, b, run=5):
    """32 なら縞を 2:1 の寝た角度にできる（16 では 45 度しか作れない）。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), a)
    d = ImageDraw.Draw(img)
    for y in range(OUT_S):
        for x in range(OUT_S):
            if ((x + y // 2) // run) % 2 == 0:
                d.point((x, y), fill=b)
    noise(d, OUT_S, shade(b, 30), 19)
    d.rectangle([0, 0, OUT_S - 1, OUT_S - 1], outline=shade(b, -20))
    return img


def hd_hazard_check():
    img = Image.new("RGBA", (OUT_S, OUT_S), GOLD)
    d = ImageDraw.Draw(img)
    for y in range(0, OUT_S, 8):
        for x in range(0, OUT_S, 8):
            if ((x // 8) + (y // 8)) % 2 == 0:
                d.rectangle([x, y, x + 7, y + 7], fill=DARK)
    noise(d, OUT_S, STEEL_D, 21)
    return img


def hd_freezer():
    img, d = hd_plate((186, 208, 220, 255), (218, 234, 242, 255), (146, 168, 182, 255), rivets=False)
    d.rectangle([3, 3, 28, 28], fill=(206, 226, 236, 255))
    d.rectangle([3, 15, 28, 16], fill=(146, 168, 182, 255))
    for i in range(0, 32, 3):
        d.point((i, (i * 5) % 32), fill=(240, 250, 255, 255))
        d.point(((i * 7) % 32, i), fill=(240, 250, 255, 255))
    d.rectangle([24, 10, 26, 22], fill=STEEL_D)
    d.rectangle([5, 5, 12, 8], fill=DARK)
    d.line([6, 6, 10, 6], fill=CYAN)
    return img


def hd_surgical_lamp():
    img, d = hd_plate(STEEL_L, (216, 222, 228, 255), STEEL, rivets=False)
    d.ellipse([1, 1, 30, 30], fill=(252, 250, 240, 255), outline=STEEL)
    for (x, y) in ((10, 10), (21, 10), (10, 21), (21, 21), (16, 16), (16, 6), (16, 25), (6, 16), (25, 16)):
        d.ellipse([x - 2, y - 2, x + 2, y + 2], fill=(255, 255, 234, 255), outline=(228, 226, 200, 255))
    return img


# ---- アイテム（手に持つので効きが大きい） ----------------------------------


def hd_gear_wrench():
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.line([8, 26, 22, 10], fill=STEEL, width=4)
    d.line([8, 26, 22, 10], fill=STEEL_L, width=2)
    d.ellipse([18, 4, 29, 15], outline=STEEL_L, width=3)
    d.ellipse([21, 7, 26, 12], fill=CLEAR)
    d.polygon([(26, 3), (30, 7), (26, 8)], fill=CLEAR)
    d.ellipse([4, 22, 12, 30], fill=GOLD, outline=(160, 126, 48, 255))
    d.ellipse([7, 25, 9, 27], fill=STEEL_D)
    return img


def hd_guide_book():
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([5, 3, 27, 29], fill=(150, 62, 52, 255), outline=(104, 42, 36, 255))
    d.rectangle([8, 3, 27, 29], fill=WOOL)
    d.rectangle([5, 3, 8, 29], fill=(150, 62, 52, 255))
    for y in range(8, 27, 3):
        d.line([11, y, 24 - (y % 6), y], fill=STEEL)
    d.rectangle([10, 5, 25, 6], fill=GOLD)
    return img


def hd_planner():
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.line([8, 28, 21, 11], fill=WOOD, width=4)
    d.line([8, 28, 21, 11], fill=WOOD_D, width=2)
    d.ellipse([16, 3, 29, 16], outline=CYAN, width=2)
    d.ellipse([19, 6, 26, 13], fill=(140, 220, 240, 180))
    for (x, y) in ((22, 2), (29, 9), (22, 17), (15, 9)):
        d.point((x, y), fill=WOOL)
    return img


def hd_goggles():
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([2, 12, 29, 20], fill=RUBBER, outline=DARK)
    for (x0, x1) in ((4, 14), (17, 27)):
        d.rectangle([x0, 13, x1, 19], fill=STEEL_D, outline=STEEL_L)
        d.rectangle([x0 + 1, 14, x1 - 1, 18], fill=(120, 200, 220, 230))
        d.line([x0 + 2, 15, x0 + 5, 15], fill=WOOL)
    d.rectangle([14, 15, 17, 17], fill=GOLD)
    return img





# ---- v2.3.0 装飾系 ----------------------------------------------------------

OAK = (168, 132, 84, 255)
OAK_L = (198, 162, 112, 255)
OAK_D = (126, 98, 62, 255)
FABRIC = (92, 104, 138, 255)
LEAF = (86, 142, 74, 255)
LEAF_D = (56, 104, 50, 255)


def hd_desk():
    """事務机。木口と引き出しの取っ手。"""
    img, d = hd_plate(OAK, OAK_L, OAK_D, rivets=False)
    for y in range(0, 32, 7):
        d.line([0, y, 31, y], fill=OAK_D)
    d.rectangle([4, 6, 27, 14], fill=(146, 112, 70, 255), outline=OAK_D)
    d.rectangle([11, 9, 20, 11], fill=STEEL_L)
    d.rectangle([4, 18, 27, 26], fill=(146, 112, 70, 255), outline=OAK_D)
    d.rectangle([11, 21, 20, 23], fill=STEEL_L)
    return img


def hd_chair():
    """椅子。布地の座面。"""
    img, d = hd_plate(FABRIC, shade(FABRIC, 30), shade(FABRIC, -32), rivets=False)
    for y in range(2, 30, 3):
        for x in range(2 + (y % 2), 30, 3):
            d.point((x, y), fill=shade(FABRIC, -22))
    d.rectangle([0, 0, 31, 2], fill=OAK_D)
    d.rectangle([0, 29, 31, 31], fill=OAK_D)
    return img


def hd_shelf():
    """棚。木口と、載っている物の影。"""
    img, d = hd_plate(OAK, OAK_L, OAK_D, rivets=False)
    d.rectangle([0, 0, 31, 3], fill=OAK_D)
    d.rectangle([0, 28, 31, 31], fill=OAK_D)
    for x in range(3, 29, 4):
        d.line([x, 4, x, 27], fill=OAK_D)
    return img


def hd_lamp_shade():
    """ランプの笠。内側が光る。"""
    img, d = hd_plate((214, 206, 186, 255), (240, 234, 218, 255), (170, 162, 142, 255), rivets=False)
    d.rectangle([2, 20, 29, 31], fill=(252, 246, 214, 255))
    for x in range(4, 29, 5):
        d.line([x, 2, x, 19], fill=(190, 182, 162, 255))
    d.rectangle([0, 18, 31, 19], fill=(170, 162, 142, 255))
    return img


def hd_fluorescent():
    """蛍光灯。乳白のカバーと両端の金具。"""
    img, d = hd_plate(STEEL_L, (214, 220, 226, 255), STEEL, rivets=False)
    d.rectangle([3, 0, 28, 31], fill=(250, 250, 240, 255))
    for y in range(0, 32, 6):
        d.line([3, y, 28, y], fill=(226, 228, 216, 255))
    d.rectangle([0, 0, 2, 31], fill=STEEL_D)
    d.rectangle([29, 0, 31, 31], fill=STEEL_D)
    return img


def hd_trash():
    """ゴミ箱。縦のリブとラベル。"""
    img, d = hd_plate((74, 96, 82, 255), (104, 128, 112, 255), (52, 70, 60, 255), rivets=False)
    for x in range(2, 30, 4):
        d.line([x, 3, x, 28], fill=(52, 70, 60, 255))
        d.line([x + 1, 3, x + 1, 28], fill=(104, 128, 112, 255))
    d.rectangle([9, 12, 22, 21], fill=WOOL)
    d.rectangle([13, 14, 18, 19], fill=(52, 70, 60, 255))
    return img


def hd_plant():
    """観葉植物の葉。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), LEAF)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, LEAF_D, 5)
    noise(d, OUT_S, (116, 176, 100, 255), 7, 3)
    for (x, y) in ((6, 4), (20, 9), (11, 22), (25, 25)):
        d.line([x, y, x + 5, y + 7], fill=LEAF_D)
        d.line([x, y, x - 3, y + 6], fill=LEAF_D)
    return img


def hd_pot():
    """素焼きの鉢。"""
    img, d = hd_plate((168, 104, 78, 255), (196, 132, 102, 255), (128, 76, 56, 255), rivets=False)
    d.rectangle([0, 0, 31, 4], fill=(196, 132, 102, 255))
    d.rectangle([0, 5, 31, 6], fill=(128, 76, 56, 255))
    return img


def hd_cabinet():
    """キャビネット。観音扉と取っ手。"""
    img, d = hd_plate(OAK, OAK_L, OAK_D, rivets=False)
    d.rectangle([15, 0, 16, 31], fill=OAK_D)
    for x0 in (2, 18):
        d.rectangle([x0, 2, x0 + 11, 29], outline=OAK_D)
        d.rectangle([x0 + 2, 4, x0 + 9, 27], fill=(150, 116, 72, 255))
        d.rectangle([x0 + 9, 15, x0 + 10, 18], fill=GOLD)
    return img


def hd_bookshelf():
    """書棚。背表紙の並び。"""
    img, d = hd_plate(OAK_D, OAK, (104, 80, 50, 255), rivets=False)
    colors = (RED, (58, 102, 168, 255), GREEN, GOLD, (140, 92, 150, 255), COPPER, CYAN)
    for row, y in enumerate((2, 17)):
        x = 2
        i = 0
        while x < 29:
            w = 2 + ((x + row) % 3)
            d.rectangle([x, y, min(28, x + w), y + 12], fill=colors[i % len(colors)])
            d.line([x, y, x, y + 12], fill=DARK)
            x += w + 1
            i += 1
        d.rectangle([0, y + 13, 31, y + 14], fill=(104, 80, 50, 255))
    return img


def hd_vending():
    """自販機。商品の窓と取り出し口。"""
    img, d = hd_plate((178, 48, 44, 255), (212, 80, 74, 255), (126, 32, 30, 255), rivets=False)
    d.rectangle([2, 2, 21, 24], fill=DARK)
    for row in range(3):
        for col in range(3):
            x, y = 4 + col * 6, 4 + row * 7
            d.rectangle([x, y, x + 4, y + 5], fill=(CYAN, GOLD, GREEN)[(row + col) % 3])
    d.rectangle([23, 4, 29, 16], fill=STEEL_D)
    for y in range(6, 16, 3):
        d.rectangle([24, y, 28, y + 1], fill=STEEL_L)
    d.rectangle([2, 26, 21, 30], fill=DARK)
    return img


def hd_coffee():
    """コーヒーメーカー。"""
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([4, 2, 27, 13], fill=(58, 60, 66, 255))
    d.rectangle([7, 4, 16, 10], fill=(40, 96, 110, 255))
    d.point((24, 5), fill=RED)
    d.rectangle([8, 16, 23, 26], fill=(216, 220, 226, 140), outline=STEEL_L)
    d.rectangle([9, 21, 22, 25], fill=(96, 56, 32, 255))
    d.rectangle([22, 18, 26, 24], outline=STEEL_L)
    d.rectangle([4, 28, 27, 30], fill=STEEL)
    return img


def hd_filing():
    """書類キャビネット。3 段の引き出し。"""
    img, d = hd_plate((132, 136, 140, 255), (166, 170, 174, 255), (100, 104, 108, 255), rivets=False)
    for row in range(3):
        y = 2 + row * 10
        d.rectangle([2, y, 29, y + 8], fill=(148, 152, 156, 255), outline=(100, 104, 108, 255))
        d.rectangle([12, y + 3, 19, y + 5], fill=STEEL_D)
        d.rectangle([4, y + 2, 9, y + 4], fill=WOOL)
    return img


def hd_lattice():
    """格子。組子の抜け。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    for i in range(0, 32, 6):
        d.rectangle([i, 0, i + 1, 31], fill=OAK)
        d.rectangle([0, i, 31, i + 1], fill=OAK_D)
    d.rectangle([0, 0, 31, 1], fill=OAK_D)
    d.rectangle([0, 30, 31, 31], fill=OAK_D)
    d.rectangle([0, 0, 1, 31], fill=OAK_D)
    d.rectangle([30, 0, 31, 31], fill=OAK_D)
    return img


def hd_moss():
    """苔パネル。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (72, 104, 58, 255))
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, (98, 136, 76, 255), 4)
    noise(d, OUT_S, (50, 78, 42, 255), 5, 2)
    noise(d, OUT_S, (124, 162, 96, 255), 11, 7)
    for (x, y) in ((5, 7), (18, 3), (11, 19), (26, 22)):
        d.ellipse([x, y, x + 3, y + 2], fill=(140, 174, 110, 255))
    return img


def hd_carpet():
    """カーペットタイル。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (122, 108, 100, 255))
    d = ImageDraw.Draw(img)
    for y in range(OUT_S):
        for x in range(OUT_S):
            if (x * 3 + y * 5) % 7 == 0:
                d.point((x, y), fill=(142, 128, 118, 255))
            elif (x * 5 + y * 3) % 11 == 0:
                d.point((x, y), fill=(100, 88, 82, 255))
    d.rectangle([0, 0, 31, 31], outline=(100, 88, 82, 255))
    return img


def hd_wood_dark():
    """濃色の木パネル。"""
    img, d = hd_plate((92, 64, 44, 255), (122, 88, 62, 255), (66, 46, 32, 255), rivets=False)
    for x in range(0, 32, 8):
        d.line([x, 0, x, 31], fill=(66, 46, 32, 255))
        d.line([x + 1, 0, x + 1, 31], fill=(122, 88, 62, 255))
    for (x, y) in ((4, 11), (20, 6), (12, 25)):
        d.ellipse([x, y, x + 2, y + 3], fill=(66, 46, 32, 255))
    return img


# ---- 薄板（床・壁に貼るもの） ----


def hd_rug():
    """ラグ。縁飾りと模様。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (142, 72, 66, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], outline=(96, 46, 42, 255))
    d.rectangle([3, 3, 28, 28], outline=(214, 190, 150, 255))
    d.rectangle([7, 7, 24, 24], outline=(96, 46, 42, 255))
    for (x, y) in ((11, 11), (11, 19), (19, 11), (19, 19)):
        d.rectangle([x, y, x + 2, y + 2], fill=(214, 190, 150, 255))
    for i in range(0, 32, 4):
        d.point((i, 0), fill=(214, 190, 150, 255))
        d.point((i, 31), fill=(214, 190, 150, 255))
    return img


def hd_curtain():
    """カーテン。ひだ。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), FABRIC)
    d = ImageDraw.Draw(img)
    for x in range(0, 32, 5):
        d.line([x, 3, x, 31], fill=shade(FABRIC, -30))
        d.line([x + 2, 3, x + 2, 31], fill=shade(FABRIC, 26))
    d.rectangle([0, 0, 31, 2], fill=STEEL)
    for x in range(2, 30, 5):
        d.point((x, 3), fill=STEEL_L)
    return img


def hd_banner():
    """幕。中央に紋。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (150, 62, 58, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 2], fill=GOLD)
    d.rectangle([0, 29, 31, 31], fill=GOLD)
    d.ellipse([10, 10, 21, 21], outline=GOLD, width=2)
    d.rectangle([14, 13, 17, 18], fill=GOLD)
    for x in range(1, 31, 6):
        d.polygon([(x, 29), (x + 3, 29), (x + 1, 31)], fill=(110, 44, 42, 255))
    return img


def hd_picture():
    """額縁。中は風景。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (142, 104, 56, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], outline=(96, 70, 38, 255))
    d.rectangle([3, 3, 28, 28], fill=(148, 190, 214, 255), outline=(96, 70, 38, 255))
    d.rectangle([3, 20, 28, 28], fill=(104, 146, 92, 255))
    d.polygon([(8, 20), (14, 9), (20, 20)], fill=(120, 126, 132, 255))
    d.polygon([(17, 20), (23, 12), (28, 20)], fill=(148, 154, 160, 255))
    d.ellipse([20, 6, 25, 11], fill=(250, 232, 170, 255))
    return img


def hd_mirror():
    """鏡。映り込みの斜線。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (190, 206, 214, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], fill=STEEL_D)
    d.rectangle([2, 2, 29, 29], fill=(198, 214, 222, 255))
    for i in range(-10, 32, 9):
        d.line([i, 29, i + 16, 2], fill=(226, 238, 244, 255), width=2)
    d.rectangle([2, 2, 29, 29], outline=STEEL_L)
    return img


def hd_exit_sign():
    """非常口サイン。緑地に人と矢印。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (38, 138, 76, 255))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], outline=(24, 98, 54, 255))
    d.ellipse([6, 5, 10, 9], fill=WOOL)
    d.polygon([(5, 11), (11, 11), (13, 24), (9, 24), (8, 17), (6, 24), (3, 24)], fill=WOOL)
    d.polygon([(18, 16), (25, 16), (25, 12), (30, 18), (25, 24), (25, 20), (18, 20)], fill=WOOL)
    return img


def hd_arrow_sign():
    """矢印標識。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), GOLD)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], outline=DARK)
    d.rectangle([2, 2, 29, 29], outline=DARK)
    d.polygon([(6, 13), (20, 13), (20, 7), (28, 16), (20, 25), (20, 19), (6, 19)], fill=DARK)
    return img


def hd_number_plate():
    """番号プレート。区画表示。"""
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=True)
    d.rectangle([3, 8, 28, 24], fill=WOOL, outline=DARK)
    d.rectangle([6, 11, 9, 21], fill=DARK)
    d.rectangle([12, 11, 19, 21], outline=DARK, width=2)
    d.rectangle([22, 11, 25, 21], fill=DARK)
    d.rectangle([22, 11, 25, 13], fill=WOOL)
    return img


def hd_vent_cover():
    """換気カバー。斜めのルーバー。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], fill=STEEL)
    d.rectangle([2, 2, 29, 29], fill=DARK)
    for y in range(4, 29, 4):
        d.rectangle([3, y, 28, y + 1], fill=STEEL_L)
        d.line([3, y + 2, 28, y + 2], fill=STEEL_D)
    for (x, y) in ((1, 1), (30, 1), (1, 30), (30, 30)):
        d.point((x, y), fill=STEEL_L)
    return img


def hd_shoji():
    """障子。桟と紙。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (238, 234, 222, 230))
    d = ImageDraw.Draw(img)
    for i in range(0, 32, 8):
        d.rectangle([i, 0, i + 1, 31], fill=OAK)
        d.rectangle([0, i, 31, i + 1], fill=OAK)
    d.rectangle([0, 0, 31, 2], fill=OAK_D)
    d.rectangle([0, 29, 31, 31], fill=OAK_D)
    d.rectangle([0, 0, 2, 31], fill=OAK_D)
    d.rectangle([29, 0, 31, 31], fill=OAK_D)
    return img


# ---- v2.2.0 の新素材（建築の幅を広げるためのもの） --------------------------


def hd_plank_wall():
    """板張り壁。縦板と目地、節。"""
    img, d = hd_plate((156, 118, 74, 255), (186, 146, 98, 255), (116, 86, 52, 255), rivets=False)
    for x in range(0, 32, 5):
        d.line([x, 0, x, 31], fill=(116, 86, 52, 255))
        d.line([x + 1, 0, x + 1, 31], fill=(186, 146, 98, 255))
    for (x, y) in ((3, 8), (13, 21), (23, 5), (28, 26)):
        d.ellipse([x, y, x + 1, y + 2], fill=(116, 86, 52, 255))
    return img


def hd_shiplap():
    """羽目板。横板の重ね。"""
    img, d = hd_plate((178, 156, 120, 255), (206, 186, 150, 255), (138, 118, 88, 255), rivets=False)
    for y in range(0, 32, 6):
        d.rectangle([0, y, 31, y + 1], fill=(138, 118, 88, 255))
        d.rectangle([0, y + 2, 31, y + 2], fill=(206, 186, 150, 255))
    for (x, y) in ((6, 9), (19, 15), (27, 27)):
        d.point((x, y), fill=(138, 118, 88, 255))
    return img


def hd_polished_stone():
    """研磨石。磨いた面の映り込み。"""
    img, d = hd_plate((154, 154, 158, 255), (186, 186, 190, 255), (120, 120, 124, 255), rivets=False)
    for i in range(0, 32, 7):
        d.line([i, 31, i + 10, 21], fill=(178, 178, 182, 255))
    d.rectangle([0, 0, 31, 31], outline=(120, 120, 124, 255))
    return img


def hd_brick_industrial():
    """工業煉瓦。目地の深い積み方。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (138, 78, 62, 255))
    d = ImageDraw.Draw(img)
    grout = (98, 94, 90, 255)
    for row, y in enumerate(range(0, 32, 8)):
        d.rectangle([0, y, 31, y + 1], fill=grout)
        offset = 0 if row % 2 == 0 else 8
        for x in range(offset, 32, 16):
            d.rectangle([x, y, x + 1, y + 7], fill=grout)
    noise(d, OUT_S, (166, 100, 80, 255), 9)
    noise(d, OUT_S, (108, 58, 46, 255), 13, 4)
    return img


def hd_asphalt():
    """アスファルト。粗い骨材。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (62, 62, 66, 255))
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, (88, 88, 92, 255), 4)
    noise(d, OUT_S, (44, 44, 48, 255), 5, 2)
    noise(d, OUT_S, (108, 108, 110, 255), 11, 6)
    return img


def hd_roof_metal():
    """金属屋根。折板のリブ。"""
    img, d = hd_plate((76, 96, 112, 255), (104, 128, 146, 255), (54, 70, 84, 255), rivets=False)
    for x in range(0, 32, 8):
        d.rectangle([x, 0, x + 2, 31], fill=(104, 128, 146, 255))
        d.line([x + 3, 0, x + 3, 31], fill=(54, 70, 84, 255))
    for y in range(4, 32, 12):
        d.point((6, y), fill=STEEL_L)
        d.point((22, y), fill=STEEL_L)
    return img


def tinted_glass(color):
    """色ガラス。枠は残して中を透かす。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), color)
    d = ImageDraw.Draw(img)
    edge = shade(color, -40)[:3] + (220,)
    d.rectangle([0, 0, 31, 31], outline=edge)
    d.rectangle([1, 1, 30, 30], outline=shade(color, 40)[:3] + (190,))
    d.line([0, 15, 31, 15], fill=edge)
    d.line([15, 0, 15, 31], fill=edge)
    for (x, y) in ((2, 2), (29, 2), (2, 29), (29, 29)):
        d.point((x, y), fill=STEEL_L)
    return img


def hd_mesh_dark():
    """黒金網。細かい菱形。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    for i in range(-32, 64, 5):
        d.line([i, 0, i + 32, 32], fill=(52, 54, 58, 255))
        d.line([i, 32, i + 32, 0], fill=(78, 80, 84, 255))
    d.rectangle([0, 0, 31, 31], outline=(96, 98, 102, 255))
    return img


def hd_terrazzo():
    """テラゾー。骨材の粒が散った研ぎ出し。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (226, 224, 216, 255))
    d = ImageDraw.Draw(img)
    chips = ((STEEL_D, 5, 0), ((168, 120, 92, 255), 7, 3), ((120, 148, 128, 255), 11, 5),
             ((92, 94, 98, 255), 13, 9))
    for (color, step, offset) in chips:
        for y in range(OUT_S):
            for x in range(OUT_S):
                if (x * 5 + y * 3 + offset) % step == 0:
                    d.point((x, y), fill=color)
    d.rectangle([0, 0, 31, 31], outline=(196, 194, 188, 255))
    return img


# ---- v2.1.0 で足したぶん（すべて 32 座標系） --------------------------------


def hd_barrel_drum():
    """ドラム缶。天面のリブと、側面のラベル。"""
    img, d = hd_plate((72, 108, 78, 255), (98, 138, 104, 255), (48, 76, 54, 255), rivets=False)
    for y in (6, 25):
        d.rectangle([0, y, 31, y + 1], fill=(48, 76, 54, 255))
        d.rectangle([0, y - 1, 31, y - 1], fill=(120, 160, 126, 255))
    d.rectangle([9, 11, 22, 21], fill=WOOL)
    d.rectangle([9, 11, 22, 21], outline=(48, 76, 54, 255))
    for y in range(13, 21, 3):
        d.line([11, y, 20 - (y % 5), y], fill=STEEL_D)
    d.rectangle([10, 12, 21, 13], fill=GOLD)
    return img


def hd_pallet():
    """パレット。木目と釘。"""
    img, d = hd_plate((168, 130, 84, 255), (196, 158, 110, 255), (126, 96, 60, 255), rivets=False)
    for y in range(0, 32, 6):
        d.line([0, y, 31, y], fill=(126, 96, 60, 255))
        d.line([0, y + 1, 31, y + 1], fill=(196, 158, 110, 255))
    for y in range(3, 32, 6):
        for x in (4, 27):
            d.point((x, y), fill=STEEL_D)
    return img


def hd_crate():
    """木箱。枠と斜めの筋交い。"""
    img, d = hd_plate((156, 120, 76, 255), (188, 150, 102, 255), (114, 86, 54, 255), rivets=False)
    d.rectangle([0, 0, 31, 3], fill=(114, 86, 54, 255))
    d.rectangle([0, 28, 31, 31], fill=(114, 86, 54, 255))
    d.rectangle([0, 0, 3, 31], fill=(114, 86, 54, 255))
    d.rectangle([28, 0, 31, 31], fill=(114, 86, 54, 255))
    d.line([4, 27, 27, 4], fill=(114, 86, 54, 255), width=2)
    d.line([4, 4, 27, 27], fill=(114, 86, 54, 255), width=2)
    for (x, y) in ((5, 5), (26, 5), (5, 26), (26, 26)):
        d.point((x, y), fill=STEEL_D)
    return img


def hd_barred_window():
    """鉄格子窓。格子の隙間は抜ける。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 2], fill=STEEL_D)
    d.rectangle([0, 29, 31, 31], fill=STEEL_D)
    d.rectangle([0, 0, 2, 31], fill=STEEL_D)
    d.rectangle([29, 0, 31, 31], fill=STEEL_D)
    for x in range(6, 28, 6):
        d.rectangle([x, 3, x + 1, 28], fill=STEEL)
        d.line([x, 3, x, 28], fill=STEEL_L)
    d.rectangle([3, 15, 28, 16], fill=STEEL)
    return img


def hd_tool_rack():
    """工具棚。掛かっている工具。"""
    img, d = hd_plate((160, 124, 82, 255), (188, 150, 104, 255), (120, 92, 60, 255), rivets=False)
    for y in range(3, 30, 4):
        for x in range(3, 30, 4):
            d.point((x, y), fill=DARK)
    d.rectangle([4, 4, 5, 18], fill=STEEL)
    d.rectangle([3, 3, 6, 6], fill=STEEL_L)
    d.rectangle([10, 4, 11, 16], fill=STEEL_D)
    d.ellipse([8, 15, 13, 20], outline=STEEL_L, width=2)
    d.line([17, 4, 22, 14], fill=GOLD, width=2)
    d.rectangle([21, 13, 24, 20], fill=STEEL)
    d.rectangle([26, 5, 28, 22], fill=RED)
    return img


def hd_notice_board():
    """掲示ボード。画鋲で留めた紙。"""
    img, d = hd_plate((92, 70, 48, 255), (124, 96, 66, 255), (66, 50, 34, 255), rivets=False)
    for (x, y, w, h) in ((3, 3, 12, 15), (17, 5, 11, 12), (5, 20, 10, 9), (18, 19, 10, 10)):
        d.rectangle([x, y, x + w, y + h], fill=WOOL, outline=(200, 200, 194, 255))
        for ly in range(y + 2, y + h - 1, 3):
            d.line([x + 2, ly, x + w - 2 - (ly % 4), ly], fill=STEEL)
        d.point((x + w // 2, y), fill=RED)
    return img


def hd_beacon_light():
    """回転警告灯。レンズと反射。"""
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([4, 24, 27, 29], fill=STEEL)
    d.ellipse([6, 4, 25, 25], fill=(232, 76, 60, 255), outline=(150, 36, 30, 255))
    d.pieslice([6, 4, 25, 25], 200, 280, fill=(255, 160, 140, 255))
    for y in range(7, 24, 4):
        d.line([7, y, 24, y], fill=(190, 52, 44, 255))
    d.rectangle([13, 1, 18, 5], fill=STEEL_L)
    return img


def hd_control_board():
    """制御盤（大）。画面 1 つとスイッチ列、つまみ。"""
    import math

    img, d = hd_plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([2, 2, 29, 29], fill=(66, 68, 74, 255), outline=STEEL_D)
    hd_screen(d, 4, 4, 18, 14, lines=3)
    for i, (cx, cy) in enumerate(((23, 7), (23, 13))):
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=STEEL_L, outline=STEEL_D)
        a = math.radians(-120 + i * 80)
        d.line([cx, cy, cx + int(3 * math.cos(a)), cy + int(3 * math.sin(a))], fill=RED)
    for row in range(3):
        y = 18 + row * 4
        for col in range(5):
            x = 4 + col * 5
            d.rectangle([x, y, x + 3, y + 2], fill=STEEL_D)
            on = (row * 5 + col) % 4 != 0
            d.point((x + (3 if on else 0), y + 1), fill=GREEN if on else RED)
    return img


def hd_terminal():
    """端末。行の詰まった画面とキーボード。"""
    img, d = hd_plate(WHITE_D, WHITE, (168, 172, 178, 255), rivets=False)
    d.rectangle([2, 2, 29, 21], fill=DARK)
    d.rectangle([4, 4, 27, 19], fill=(22, 40, 32, 255))
    for i, y in enumerate(range(6, 19, 3)):
        d.line([6, y, 10 + (i * 5) % 15, y], fill=GREEN)
    d.rectangle([6, 17, 8, 18], fill=GREEN)
    d.rectangle([3, 24, 28, 29], fill=STEEL_D)
    for row in range(2):
        for col in range(9):
            d.point((5 + col * 3, 25 + row * 2), fill=STEEL_L)
    return img


def hd_locker():
    """ロッカー。2 枚扉と通気スリット。"""
    img, d = hd_plate((110, 128, 140, 255), (148, 166, 178, 255), (80, 96, 106, 255), rivets=False)
    d.rectangle([15, 0, 16, 31], fill=(80, 96, 106, 255))
    for x0 in (2, 18):
        d.rectangle([x0, 2, x0 + 11, 29], outline=(80, 96, 106, 255))
        for y in range(5, 12, 2):
            d.line([x0 + 2, y, x0 + 9, y], fill=(80, 96, 106, 255))
        d.rectangle([x0 + 9, 16, x0 + 10, 19], fill=GOLD)
    return img


def hd_pipe_bundle():
    """配管束。太さの違う管が並ぶ面。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), STEEL_D)
    d = ImageDraw.Draw(img)
    x = 0
    for (w, color) in ((7, STEEL), (5, COPPER), (9, STEEL_L), (6, (168, 108, 68, 255)), (5, STEEL)):
        if x >= OUT_S:
            break
        d.rectangle([x, 0, min(31, x + w - 1), 31], fill=color)
        d.line([x, 0, x, 31], fill=shade(color, -40))
        d.line([x + w // 3, 0, x + w // 3, 31], fill=shade(color, 34))
        x += w
    for y in (5, 26):
        d.rectangle([0, y, 31, y + 1], fill=STEEL_D)
    return img


def hd_first_aid():
    """救急箱。白地に赤十字。"""
    img, d = hd_plate(WOOL, (250, 250, 248, 255), (198, 198, 194, 255), rivets=False)
    d.rectangle([2, 2, 29, 29], fill=(242, 242, 238, 255), outline=(198, 198, 194, 255))
    d.rectangle([12, 6, 19, 25], fill=(214, 60, 54, 255))
    d.rectangle([6, 12, 25, 19], fill=(214, 60, 54, 255))
    d.rectangle([2, 15, 29, 16], fill=(198, 198, 194, 255))
    d.rectangle([14, 14, 17, 17], fill=STEEL_D)
    return img


# ---- 32 だからできる新規ブロック --------------------------------------------
#
# 針・目盛り・記号・文字列は 16 では 1 ピクセルに潰れて描けなかったもの。


def hd_gauge_panel():
    """計器盤。丸メーター 4 つ、それぞれ針と目盛りつき。"""
    import math

    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([1, 1, 30, 30], fill=(58, 60, 66, 255))
    for i, (cx, cy) in enumerate(((9, 9), (23, 9), (9, 23), (23, 23))):
        d.ellipse([cx - 6, cy - 6, cx + 6, cy + 6], fill=WOOL, outline=STEEL_D)
        for t in range(8):
            a = math.radians(t * 45 - 90)
            d.point((cx + int(5 * math.cos(a)), cy + int(5 * math.sin(a))), fill=STEEL_D)
        a = math.radians(-120 + i * 55)
        d.line([cx, cy, cx + int(4 * math.cos(a)), cy + int(4 * math.sin(a))], fill=RED)
        d.point((cx, cy), fill=DARK)
    return img


def hd_breaker_panel():
    """配電盤。並んだブレーカーと、入切の色。"""
    img, d = hd_plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.rectangle([3, 2, 28, 29], fill=(198, 200, 196, 255), outline=STEEL_D)
    for row in range(6):
        y = 4 + row * 4
        for col in range(2):
            x = 5 + col * 12
            d.rectangle([x, y, x + 9, y + 2], fill=STEEL_D)
            on = (row + col) % 3 != 0
            d.rectangle([x + (6 if on else 1), y, x + (8 if on else 3), y + 2],
                        fill=GREEN if on else RED)
        d.line([15, y, 15, y + 2], fill=STEEL_L)
    return img


def hd_patch_panel():
    """配線盤。ポートとパッチケーブル。"""
    img, d = hd_plate(DARK, STEEL_D, (24, 26, 30, 255), rivets=False)
    colors = (CYAN, GOLD, GREEN, RED, COPPER, CYAN, GREEN, GOLD)
    for row in range(2):
        for col in range(8):
            x, y = 2 + col * 4, 4 + row * 14
            d.rectangle([x, y, x + 2, y + 3], fill=STEEL_D)
            d.rectangle([x, y, x + 2, y + 1], fill=DARK)
            if (col + row) % 2 == 0:
                c = colors[(col + row * 3) % len(colors)]
                d.line([x + 1, y + 4, x + 1, y + 9], fill=c)
                d.point((x + 1, y + 3), fill=c)
    return img


def hd_analyzer():
    """分析装置。波形の出ている画面。"""
    img, d = hd_plate(WHITE, (244, 246, 248, 255), WHITE_D, rivets=False)
    d.rectangle([2, 2, 29, 20], fill=DARK)
    d.rectangle([4, 4, 27, 18], fill=(24, 48, 40, 255))
    for x in range(4, 28, 4):
        d.line([x, 4, x, 18], fill=(36, 70, 58, 255))
    wave = (14, 11, 8, 12, 15, 9, 6, 13, 16, 10, 7, 12)
    for i in range(len(wave) - 1):
        d.line([4 + i * 2, wave[i], 6 + i * 2, wave[i + 1]], fill=GREEN)
    for col in range(5):
        x = 4 + col * 5
        d.rectangle([x, 23, x + 3, 26], fill=STEEL_L)
        d.point((x + 1, 24), fill=STEEL_D)
    d.rectangle([26, 23, 28, 26], fill=GREEN)
    return img


def hd_microscope_bench():
    """顕微鏡台。鏡筒とステージ。"""
    img, d = hd_plate((206, 210, 214, 255), WHITE, WHITE_D, rivets=False)
    d.rectangle([2, 24, 29, 29], fill=STEEL_D)
    d.rectangle([12, 6, 16, 22], fill=DARK)
    d.rectangle([11, 4, 17, 7], fill=STEEL_D)
    d.rectangle([13, 3, 15, 5], fill=CYAN)
    d.rectangle([8, 18, 21, 20], fill=STEEL_L)
    d.rectangle([13, 19, 16, 20], fill=(140, 220, 240, 220))
    d.rectangle([16, 8, 20, 10], fill=STEEL)
    d.rectangle([22, 12, 28, 22], fill=(232, 238, 242, 255))
    for y in range(14, 21, 2):
        d.line([23, y, 27, y], fill=WHITE_D)
    return img


def hd_still():
    """蒸留装置。フラスコと冷却管。"""
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.rectangle([1, 1, 30, 30], fill=(60, 62, 68, 255))
    d.ellipse([4, 16, 16, 28], fill=(150, 210, 190, 170), outline=(220, 238, 236, 255))
    d.ellipse([6, 22, 14, 27], fill=GREEN)
    d.rectangle([9, 8, 11, 17], fill=(220, 238, 236, 255))
    d.line([10, 8, 22, 8], fill=(220, 238, 236, 255))
    for y in range(9, 20, 3):
        d.line([21, y, 25, y], fill=CYAN)
    d.rectangle([20, 8, 26, 20], outline=(220, 238, 236, 255))
    d.rectangle([21, 22, 25, 28], fill=(140, 200, 220, 190))
    d.rectangle([2, 4, 8, 8], fill=GOLD)
    for x in range(3, 8, 2):
        d.line([x, 8, x, 12], fill=RED)
    return img


def hd_wall_clock():
    """掛け時計。32 なら文字盤の目盛りと 2 本の針が出せる。"""
    import math

    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=False)
    d.ellipse([2, 2, 29, 29], fill=WOOL, outline=STEEL_D)
    d.ellipse([3, 3, 28, 28], outline=STEEL_L)
    for t in range(12):
        a = math.radians(t * 30 - 90)
        r0 = 10 if t % 3 == 0 else 11
        d.line(
            [16 + int(r0 * math.cos(a)), 16 + int(r0 * math.sin(a)),
             16 + int(12 * math.cos(a)), 16 + int(12 * math.sin(a))],
            fill=DARK,
        )
    d.line([16, 16, 16 + int(6 * math.cos(math.radians(-60))), 16 + int(6 * math.sin(math.radians(-60)))], fill=DARK)
    d.line([16, 16, 16, 7], fill=DARK)
    d.line([16, 16, 16 + int(9 * math.cos(math.radians(40))), 16 + int(9 * math.sin(math.radians(40)))], fill=RED)
    d.ellipse([15, 15, 17, 17], fill=DARK)
    return img


def hd_fire_cabinet():
    """消火設備。扉のガラスと消火器。"""
    img, d = hd_plate((178, 48, 44, 255), (214, 82, 76, 255), (126, 32, 30, 255), rivets=False)
    d.rectangle([3, 3, 28, 28], fill=(150, 40, 36, 255), outline=(126, 32, 30, 255))
    d.rectangle([6, 6, 25, 25], fill=(196, 214, 222, 150), outline=WOOL)
    d.rectangle([12, 10, 19, 24], fill=RED_D)
    d.rectangle([13, 11, 18, 23], fill=(210, 70, 62, 255))
    d.rectangle([14, 6, 17, 10], fill=DARK)
    d.line([17, 8, 22, 12], fill=DARK)
    d.rectangle([13, 15, 18, 19], fill=WOOL)
    d.rectangle([26, 14, 28, 18], fill=STEEL_L)
    return img



# ---- 標識の記号（v2.5.0） ---------------------------------------------------
#
# 記号は 32 に直接描くと形が崩れるので、128 の座標系で描いて縮める。
# 記号関数は d（128x128・透明）に INK で描き、切り欠きは CUT（透明）で上書きする。

SYM = 128
INK = (20, 20, 22, 255)
CUT = (0, 0, 0, 0)
GHS_RED = (214, 34, 38, 255)


def _symbol(fn, size):
    """記号を 128 で描いて size に縮めた RGBA。"""
    img = Image.new("RGBA", (SYM, SYM), CUT)
    fn(ImageDraw.Draw(img))
    return img.resize((size, size), Image.LANCZOS)


def _solid_alpha(img):
    """alpha_test 用に半透明を 0/255 に振り分ける。"""
    px = img.load()
    for y in range(img.size[1]):
        for x in range(img.size[0]):
            r, g, b, a = px[x, y]
            px[x, y] = (r, g, b, 255 if a >= 128 else 0)
    return img


def hazard_sign(fn):
    """黄地に黒の警告標識（縁取りと角の鋲は 32 で描いてくっきりさせる）。"""
    img = Image.new("RGBA", (SYM, SYM), GOLD)
    sym = _symbol(fn, 104)
    img.alpha_composite(sym, (12, 12))
    img = img.resize((OUT_S, OUT_S), Image.LANCZOS)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, 31, 31], outline=INK)
    d.rectangle([1, 1, 30, 30], outline=INK)
    for (x, y) in ((3, 3), (28, 3), (3, 28), (28, 28)):
        d.point((x, y), fill=STEEL_D)
    return _solid_alpha(img)


def ghs_sign(fn):
    """GHS の絵表示。白地に赤枠のひし形で、ひし形の外は透明。"""
    img = Image.new("RGBA", (SYM, SYM), CUT)
    d = ImageDraw.Draw(img)
    diamond = [(64, 2), (126, 64), (64, 126), (2, 64)]
    d.polygon(diamond, fill=GHS_RED)
    d.polygon([(64, 16), (112, 64), (64, 112), (16, 64)], fill=WOOL)
    img.alpha_composite(_symbol(fn, 70), (29, 29))
    return _solid_alpha(img.resize((OUT_S, OUT_S), Image.LANCZOS))


def _ring_points(cx, cy, r, deg):
    import math

    a = math.radians(deg)
    return cx + r * math.cos(a), cy + r * math.sin(a)


def sym_bio(d):
    """バイオハザード。3 つの三日月と、中央の輪。"""
    for k in range(3):
        x, y = _ring_points(64, 66, 24, k * 120 - 90)
        d.ellipse([x - 32, y - 32, x + 32, y + 32], fill=INK)
    for k in range(3):
        x, y = _ring_points(64, 66, 38, k * 120 - 90)
        d.ellipse([x - 17, y - 17, x + 17, y + 17], fill=CUT)
    d.ellipse([44, 46, 84, 86], outline=INK, width=10)
    d.ellipse([56, 58, 72, 74], fill=CUT)
    for k in range(3):
        x, y = _ring_points(64, 66, 22, k * 120 + 30)
        d.line([64, 66, x, y], fill=CUT, width=5)


def sym_rad(d):
    """放射線。中心の円と、隙間を空けた 3 枚の扇。"""
    for c in (90, 210, 330):
        d.pieslice([6, 6, 122, 122], c - 30, c + 30, fill=INK)
    d.ellipse([42, 42, 86, 86], fill=CUT)
    d.ellipse([50, 50, 78, 78], fill=INK)


def sym_volt(d):
    """高電圧。先が矢じりになった稲妻。"""
    d.polygon([(76, 6), (36, 66), (62, 66), (44, 110), (92, 50), (66, 50), (86, 6)], fill=INK)
    d.polygon([(44, 122), (30, 96), (58, 102)], fill=INK)


def sym_skull(d):
    """どくろと骨の交差。"""
    for (a, b) in (((22, 74), (106, 114)), ((106, 74), (22, 114))):
        d.line([a, b], fill=INK, width=12)
        for (x, y) in (a, b):
            d.ellipse([x - 9, y - 11, x + 9, y + 1], fill=INK)
            d.ellipse([x - 9, y - 1, x + 9, y + 11], fill=INK)
    d.ellipse([34, 8, 94, 70], fill=INK)
    d.rectangle([46, 56, 82, 86], fill=INK)
    d.ellipse([44, 32, 60, 50], fill=CUT)
    d.ellipse([68, 32, 84, 50], fill=CUT)
    d.polygon([(64, 52), (58, 64), (70, 64)], fill=CUT)
    for x in (54, 64, 74):
        d.line([x, 72, x, 86], fill=CUT, width=3)


def sym_laser(d):
    """レーザー。放射状の光と、左から来るビーム。"""
    for k in range(16):
        x, y = _ring_points(72, 64, 54 if k % 2 == 0 else 38, k * 22.5)
        d.line([72, 64, x, y], fill=INK, width=4)
    d.ellipse([60, 52, 84, 76], fill=INK)
    d.line([4, 64, 72, 64], fill=INK, width=8)


def sym_harmful(d):
    """有害。太い X。"""
    d.line([22, 22, 106, 106], fill=INK, width=24)
    d.line([106, 22, 22, 106], fill=INK, width=24)


def _person(d, star):
    """胸に星のある人の上半身（発がん性・健康有害性）。"""
    d.ellipse([44, 6, 84, 48], fill=INK)
    d.pieslice([12, 54, 116, 168], 180, 360, fill=INK)
    d.rectangle([12, 110, 116, 122], fill=INK)
    if star:
        pts = []
        for k in range(16):
            pts.append(_ring_points(64, 92, 24 if k % 2 == 0 else 8, k * 22.5 - 90))
        d.polygon(pts, fill=CUT)


def sym_carcinogen(d):
    _person(d, True)


def sym_explosive(d):
    """爆発物。左下の玉から扇状に飛ぶ破片。"""
    for k in range(7):
        a = -80 + k * 13
        x0, y0 = _ring_points(30, 100, 20, a)
        x1, y1 = _ring_points(30, 100, 60 + (k % 2) * 30, a)
        d.line([x0, y0, x1, y1], fill=INK, width=5 + k)
    d.ellipse([16, 86, 44, 114], fill=INK)


def _flame(d, box=(24, 6, 104, 122)):
    """炎。box の中に収める。"""
    x0, y0, x1, y1 = box
    w, h = x1 - x0, y1 - y0

    def p(u, v):
        return x0 + w * u, y0 + h * v

    d.polygon([p(0.50, 0.00), p(0.70, 0.30), p(0.80, 0.18), p(0.98, 0.55), p(0.90, 0.85),
               p(0.50, 1.00), p(0.10, 0.85), p(0.02, 0.58), p(0.20, 0.30), p(0.32, 0.46)], fill=INK)
    d.polygon([p(0.50, 0.45), p(0.66, 0.72), p(0.60, 0.92), p(0.40, 0.92), p(0.34, 0.72)], fill=CUT)


def sym_flammable(d):
    _flame(d)


def sym_ghs_explosive(d):
    """爆弾の爆発。下の玉から上へ飛ぶ破片。"""
    for k in range(9):
        a = -170 + k * 20
        x0, y0 = _ring_points(64, 92, 22, a)
        x1, y1 = _ring_points(64, 92, 72 if k % 2 == 0 else 52, a)
        d.line([x0, y0, x1, y1], fill=INK, width=7)
    d.ellipse([46, 76, 82, 112], fill=INK)
    d.rectangle([10, 118, 118, 124], fill=INK)


def sym_ghs_flame(d):
    _flame(d, (26, 4, 102, 106))
    d.rectangle([14, 112, 114, 122], fill=INK)


def sym_ghs_oxidizer(d):
    """円上の炎。"""
    _flame(d, (36, 2, 92, 74))
    d.ellipse([30, 58, 98, 112], outline=INK, width=12)
    d.rectangle([14, 116, 114, 124], fill=INK)


def sym_ghs_gas(d):
    """ガスボンベ（斜めに寝かせた円筒と口金）。"""
    d.line([30, 92, 94, 44], fill=INK, width=34)
    d.ellipse([13, 75, 47, 109], fill=INK)
    d.ellipse([77, 27, 111, 61], fill=INK)
    d.line([100, 36, 116, 24], fill=INK, width=12)


def sym_ghs_corrosive(d):
    """腐食性。上の 2 本の試験管から垂れた滴が、左の板と右の手を溶かす。"""
    for (x, y) in ((34, 30), (84, 30)):
        d.line([x - 14, y - 22, x + 10, y + 6], fill=INK, width=12)
        d.ellipse([x + 4, y + 20, x + 14, y + 34], fill=INK)
    d.rectangle([8, 92, 58, 118], fill=INK)
    d.polygon([(26, 92), (34, 104), (42, 92)], fill=CUT)
    d.rounded_rectangle([70, 84, 120, 118], radius=8, fill=INK)
    d.polygon([(84, 84), (94, 100), (104, 84)], fill=CUT)


def sym_ghs_toxic(d):
    sym_skull(d)


def sym_ghs_exclamation(d):
    """感嘆符。"""
    d.polygon([(52, 6), (76, 6), (70, 84), (58, 84)], fill=INK)
    d.ellipse([52, 96, 76, 120], fill=INK)


def sym_ghs_health(d):
    _person(d, True)


def sym_ghs_environment(d):
    """環境。枯れ木と、腹を見せた魚。"""
    d.line([36, 104, 36, 20], fill=INK, width=8)
    for (y, dx) in ((34, -20), (48, 22), (62, -18), (76, 18)):
        d.line([36, y + 12, 36 + dx, y], fill=INK, width=5)
    d.ellipse([56, 84, 108, 108], fill=INK)
    d.polygon([(104, 96), (124, 82), (124, 110)], fill=INK)
    d.ellipse([64, 90, 72, 98], fill=CUT)
    d.line([62, 94, 70, 102], fill=WOOL, width=3)
    d.rectangle([6, 114, 122, 120], fill=INK)


def hd_sign_bio():
    return hazard_sign(sym_bio)


def hd_sign_rad():
    return hazard_sign(sym_rad)


def hd_sign_volt():
    return hazard_sign(sym_volt)


SIGNS = {
    "dw_sign_poison": lambda: hazard_sign(sym_skull),
    "dw_sign_laser": lambda: hazard_sign(sym_laser),
    "dw_sign_harmful": lambda: hazard_sign(sym_harmful),
    "dw_sign_carcinogen": lambda: hazard_sign(sym_carcinogen),
    "dw_sign_explosive": lambda: hazard_sign(sym_explosive),
    "dw_sign_flammable": lambda: hazard_sign(sym_flammable),
    "dw_sign_ghs_explosive": lambda: ghs_sign(sym_ghs_explosive),
    "dw_sign_ghs_flame": lambda: ghs_sign(sym_ghs_flame),
    "dw_sign_ghs_oxidizer": lambda: ghs_sign(sym_ghs_oxidizer),
    "dw_sign_ghs_gas": lambda: ghs_sign(sym_ghs_gas),
    "dw_sign_ghs_corrosive": lambda: ghs_sign(sym_ghs_corrosive),
    "dw_sign_ghs_toxic": lambda: ghs_sign(sym_ghs_toxic),
    "dw_sign_ghs_exclamation": lambda: ghs_sign(sym_ghs_exclamation),
    "dw_sign_ghs_health": lambda: ghs_sign(sym_ghs_health),
    "dw_sign_ghs_environment": lambda: ghs_sign(sym_ghs_environment),
}
"""v2.5.0 で足した標識。BLOCKS に足すと 32 のまま書き出される。"""


def hd_gate_valve():
    """門の液体バルブ。赤いハンドル車と、水色のしずく。"""
    img = Image.new("RGBA", (SYM, SYM), CUT)
    d = ImageDraw.Draw(img)
    d.rectangle([54, 56, 74, 124], fill=STEEL_D)
    d.ellipse([10, 4, 118, 76], outline=RED, width=14)
    for k in range(3):
        x, y = _ring_points(64, 40, 44, k * 120 - 90)
        d.line([64, 40, x, y * 0.66 + 40 * 0.34], fill=RED_D, width=10)
    d.ellipse([52, 30, 76, 50], fill=STEEL_L)
    d.polygon([(104, 72), (88, 100), (120, 100)], fill=CYAN)
    d.ellipse([88, 88, 120, 120], fill=CYAN)
    return _solid_alpha(img.resize((OUT_S, OUT_S), Image.LANCZOS))


def hd_label_plate():
    """銘板。刻んだ文字の列（読ませるのではなく、文字があるように見せる）。"""
    img, d = hd_plate(STEEL, STEEL_L, STEEL_D)
    d.rectangle([3, 6, 28, 25], fill=STEEL_D, outline=DARK)
    runs = ((5, 9, 3), (11, 7, 2), (16, 11, 4), (21, 6, 2))
    for (y, width, gaps) in runs:
        x = 5
        for g in range(gaps):
            w = width - g
            d.line([x, y, x + w, y], fill=STEEL_L)
            d.line([x, y + 1, x + w, y + 1], fill=DARK)
            x += w + 2
    return img


# ---- v2.4.0 外構・文字・屋根・窓 --------------------------------------------

ASPHALT_C = (58, 58, 60, 255)
ASPHALT_L = (82, 82, 84, 255)
PAVE = (162, 158, 150, 255)
PAVE_D = (128, 124, 118, 255)
PAVE_J = (104, 100, 96, 255)
SOIL = (86, 62, 44, 255)
GLASS_T = (178, 206, 212, 90)
TILE_R = (126, 72, 58, 255)
TILE_R_D = (78, 44, 38, 255)
TILE_R_L = (150, 92, 74, 255)


def hd_paving_stone():
    """敷石舗装。段ごとにずらした目地。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), PAVE)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, PAVE_D, 6)
    noise(d, OUT_S, (182, 178, 170, 255), 9, 2)
    for i, y in enumerate(range(0, OUT_S, 8)):
        d.line([0, y, 31, y], fill=PAVE_J)
        for x in range(0 if i % 2 == 0 else 8, OUT_S, 16):
            d.line([x, y, x, y + 7], fill=PAVE_J)
    return img


def hd_gravel_pave():
    """砂利舗装。粒を敷き詰めた面。"""
    shades = (
        (158, 154, 148, 255),
        (112, 108, 104, 255),
        (140, 134, 128, 255),
        (96, 94, 90, 255),
        (170, 166, 158, 255),
        (124, 120, 116, 255),
        (148, 144, 138, 255),
    )
    img = Image.new("RGBA", (OUT_S, OUT_S), (132, 128, 122, 255))
    d = ImageDraw.Draw(img)
    for y in range(0, OUT_S, 2):
        for x in range(0, OUT_S, 2):
            d.rectangle([x, y, x + 1, y + 1], fill=shades[((x * 31) ^ (y * 17)) % 7])
    return img


def hd_asphalt_patch():
    """アスファルト補修。継ぎ目と色違いの当て。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), ASPHALT_C)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, ASPHALT_L, 5)
    noise(d, OUT_S, (40, 40, 42, 255), 8, 2)
    patch = [(4, 3), (27, 6), (24, 28), (6, 25)]
    d.polygon(patch, fill=(94, 92, 90, 255))
    noise(d, OUT_S, (116, 114, 112, 255), 9, 1)
    d.line(patch + [patch[0]], fill=(30, 30, 32, 255), width=2)
    return img


def hd_concrete_kerb():
    """縁石。上端に面取りの線。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CONCRETE)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, CONCRETE_D, 6)
    noise(d, OUT_S, (174, 174, 170, 255), 9, 3)
    d.rectangle([0, 0, 31, 3], fill=(178, 178, 174, 255))
    d.line([0, 4, 31, 4], fill=CONCRETE_D)
    for x in (10, 21):
        d.line([x, 5, x, 31], fill=CONCRETE_D)
    return img


def hd_speed_bump():
    """減速帯。黄色の帯。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), ASPHALT_C)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, ASPHALT_L, 5)
    for x in range(0, OUT_S, 8):
        d.rectangle([x, 0, x + 3, 31], fill=GOLD)
        d.line([x, 0, x, 31], fill=(180, 140, 54, 255))
    return img


def hd_bollard():
    """車止め。反射帯つきの鋼管。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), STEEL)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, STEEL_D, 7)
    d.rectangle([0, 0, 31, 2], fill=STEEL_L)
    for y in (8, 20):
        d.rectangle([0, y, 31, y + 3], fill=RED)
        d.rectangle([0, y + 4, 31, y + 5], fill=WOOL)
    d.rectangle([0, 28, 31, 31], fill=STEEL_D)
    return img


def hd_manhole():
    """マンホール。丸い蓋。周りは抜く。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.ellipse([1, 1, 30, 30], fill=(72, 70, 68, 255), outline=(46, 44, 42, 255))
    d.ellipse([4, 4, 27, 27], outline=(98, 96, 92, 255))
    for i, y in enumerate(range(7, 26, 5)):
        for x in range(7 + (i % 2) * 3, 26, 6):
            d.rectangle([x, y, x + 2, y + 2], fill=(106, 102, 98, 255))
    d.ellipse([13, 13, 18, 18], fill=(46, 44, 42, 255))
    return img


def hd_gutter_grate():
    """側溝グレーチング。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (40, 40, 42, 255))
    d = ImageDraw.Draw(img)
    for x in range(3, 30, 4):
        d.rectangle([x, 2, x + 1, 29], fill=STEEL)
        d.line([x, 2, x, 29], fill=STEEL_L)
    d.rectangle([0, 0, 31, 1], fill=STEEL_D)
    d.rectangle([0, 30, 31, 31], fill=STEEL_D)
    d.rectangle([0, 0, 31, 31], outline=STEEL_D)
    return img


def hd_crosswalk():
    """横断歩道。白い縞。地の色は残さない。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    for x in range(2, 30, 10):
        d.rectangle([x, 0, x + 5, 31], fill=(236, 236, 232, 255))
    return img


def hd_road_center_line():
    """センターライン。破線。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    for y in range(0, OUT_S, 12):
        d.rectangle([14, y, 17, min(y + 7, 31)], fill=GOLD)
    return img


def hd_parking_line():
    """駐車枠線。コの字。"""
    w = (236, 236, 232, 255)
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([2, 2, 4, 31], fill=w)
    d.rectangle([27, 2, 29, 31], fill=w)
    d.rectangle([2, 2, 29, 4], fill=w)
    return img


def hd_guard_pipe():
    """ガードパイプ。横 2 本の鋼管と支柱。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CLEAR)
    d = ImageDraw.Draw(img)
    d.rectangle([2, 0, 6, 31], fill=STEEL_D)
    d.rectangle([25, 0, 29, 31], fill=STEEL_D)
    for y in (8, 19):
        d.rectangle([0, y, 31, y + 4], fill=STEEL)
        d.line([0, y, 31, y], fill=STEEL_L)
        d.line([0, y + 4, 31, y + 4], fill=STEEL_D)
    return img


def hd_planter_box():
    """プランター。側面。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CONCRETE)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, CONCRETE_D, 6)
    d.rectangle([0, 0, 31, 3], fill=(178, 178, 174, 255))
    d.line([0, 4, 31, 4], fill=CONCRETE_D)
    d.rectangle([0, 28, 31, 31], fill=CONCRETE_D)
    for x in range(4, 30, 9):
        d.rectangle([x, 8, x + 4, 24], fill=(138, 138, 134, 255))
    return img


def hd_planter_box_top():
    """プランター。上面は土と草。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), CONCRETE)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, CONCRETE_D, 6)
    d.rectangle([3, 3, 28, 28], fill=SOIL)
    for y in range(4, 28):
        for x in range(4, 28):
            if (x * 7 + y * 3) % 5 == 0:
                d.point((x, y), fill=(104, 76, 54, 255))
    for (x, y) in ((9, 10), (18, 8), (13, 17), (22, 19), (10, 23), (20, 25)):
        d.ellipse([x - 3, y - 3, x + 3, y + 3], fill=LEAF)
        d.ellipse([x - 1, y - 2, x + 1, y], fill=LEAF_D)
    return img


# ---- 文字ブロック（5x7 のドットを 4 倍にして焼く） --------------------------

FONT5X7 = {
    "a": ("01110", "10001", "10001", "11111", "10001", "10001", "10001"),
    "b": ("11110", "10001", "10001", "11110", "10001", "10001", "11110"),
    "c": ("01111", "10000", "10000", "10000", "10000", "10000", "01111"),
    "d": ("11110", "10001", "10001", "10001", "10001", "10001", "11110"),
    "e": ("11111", "10000", "10000", "11110", "10000", "10000", "11111"),
    "f": ("11111", "10000", "10000", "11110", "10000", "10000", "10000"),
    "g": ("01111", "10000", "10000", "10011", "10001", "10001", "01111"),
    "h": ("10001", "10001", "10001", "11111", "10001", "10001", "10001"),
    "i": ("11111", "00100", "00100", "00100", "00100", "00100", "11111"),
    "j": ("00111", "00010", "00010", "00010", "00010", "10010", "01100"),
    "k": ("10001", "10010", "10100", "11000", "10100", "10010", "10001"),
    "l": ("10000", "10000", "10000", "10000", "10000", "10000", "11111"),
    "m": ("10001", "11011", "10101", "10001", "10001", "10001", "10001"),
    "n": ("10001", "11001", "10101", "10011", "10001", "10001", "10001"),
    "o": ("01110", "10001", "10001", "10001", "10001", "10001", "01110"),
    "p": ("11110", "10001", "10001", "11110", "10000", "10000", "10000"),
    "q": ("01110", "10001", "10001", "10001", "10101", "10010", "01101"),
    "r": ("11110", "10001", "10001", "11110", "10100", "10010", "10001"),
    "s": ("01111", "10000", "10000", "01110", "00001", "00001", "11110"),
    "t": ("11111", "00100", "00100", "00100", "00100", "00100", "00100"),
    "u": ("10001", "10001", "10001", "10001", "10001", "10001", "01110"),
    "v": ("10001", "10001", "10001", "10001", "10001", "01010", "00100"),
    "w": ("10001", "10001", "10001", "10001", "10101", "11011", "10001"),
    "x": ("10001", "10001", "01010", "00100", "01010", "10001", "10001"),
    "y": ("10001", "10001", "01010", "00100", "00100", "00100", "00100"),
    "z": ("11111", "00001", "00010", "00100", "01000", "10000", "11111"),
    "0": ("01110", "10001", "10011", "10101", "11001", "10001", "01110"),
    "1": ("00100", "01100", "00100", "00100", "00100", "00100", "01110"),
    "2": ("01110", "10001", "00001", "00010", "00100", "01000", "11111"),
    "3": ("11111", "00010", "00100", "00010", "00001", "10001", "01110"),
    "4": ("00010", "00110", "01010", "10010", "11111", "00010", "00010"),
    "5": ("11111", "10000", "11110", "00001", "00001", "10001", "01110"),
    "6": ("00110", "01000", "10000", "11110", "10001", "10001", "01110"),
    "7": ("11111", "00001", "00010", "00100", "01000", "01000", "01000"),
    "8": ("01110", "10001", "10001", "01110", "10001", "10001", "01110"),
    "9": ("01110", "10001", "10001", "01111", "00001", "00010", "01100"),
}


def hd_glyph(ch):
    """文字プレート。5x7 のドットを 4 倍（20x28）にして中央に置く。"""
    img, d = hd_plate(STEEL_D, STEEL, DARK, rivets=True)
    for gy, row in enumerate(FONT5X7[ch]):
        for gx, bit in enumerate(row):
            if bit == "1":
                x, y = 6 + gx * 4, 2 + gy * 4
                d.rectangle([x, y, x + 3, y + 3], fill=WOOL)
    return img


# ---- 屋根 -------------------------------------------------------------------


def hd_roof_tile():
    """瓦屋根。段になった瓦。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (108, 62, 52, 255))
    d = ImageDraw.Draw(img)
    for y in range(0, OUT_S, 8):
        d.rectangle([0, y, 31, y + 6], fill=TILE_R)
        d.line([0, y, 31, y], fill=TILE_R_D)
        d.line([0, y + 6, 31, y + 6], fill=TILE_R_L)
        for x in range(0, OUT_S, 8):
            d.line([x, y, x, y + 6], fill=(88, 50, 42, 255))
            d.line([x + 1, y + 1, x + 1, y + 5], fill=(146, 88, 70, 255))
    return img


def hd_roof_ridge():
    """棟板金。頂部に被せる金物。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), STEEL_D)
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, DARK, 7)
    d.rectangle([0, 0, 31, 5], fill=STEEL_L)
    d.rectangle([0, 6, 31, 8], fill=STEEL)
    d.rectangle([0, 26, 31, 31], fill=DARK)
    for x in range(3, 31, 7):
        d.rectangle([x, 10, x + 1, 24], fill=STEEL)
    return img


def hd_eaves():
    """軒天。換気の穴が開いた軒裏。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), (206, 202, 192, 255))
    d = ImageDraw.Draw(img)
    noise(d, OUT_S, (184, 180, 172, 255), 7)
    d.rectangle([0, 0, 31, 1], fill=(160, 156, 148, 255))
    d.rectangle([0, 30, 31, 31], fill=(160, 156, 148, 255))
    for y in range(6, 27, 7):
        for x in range(5, 28, 5):
            d.rectangle([x, y, x + 1, y + 2], fill=(120, 118, 112, 255))
    return img


# ---- 窓 ---------------------------------------------------------------------


def hd_window(frame, frame_d, panes=2, tint=GLASS_T):
    """枠つき窓。panes は片側の分割数。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), frame)
    d = ImageDraw.Draw(img)
    d.rectangle([3, 3, 28, 28], fill=tint)
    for i in range(1, panes):
        p = 3 + (26 // panes) * i
        d.rectangle([p - 1, 3, p + 1, 28], fill=frame)
        d.rectangle([3, p - 1, 28, p + 1], fill=frame)
    d.rectangle([0, 0, 31, 31], outline=frame_d)
    d.rectangle([3, 3, 28, 28], outline=frame_d)
    d.line([(7, 25), (15, 6)], fill=(238, 248, 250, 120), width=2)
    return img


def hd_window_industrial():
    return hd_window(STEEL, STEEL_D, 2)


def hd_window_lab():
    return hd_window(WHITE, WHITE_D, 1, (196, 220, 226, 78))


def hd_window_wood():
    return hd_window(OAK, OAK_D, 3, (186, 210, 214, 86))


def hd_window_louver():
    """ガラリ窓。ガラスの羽根。"""
    img = Image.new("RGBA", (OUT_S, OUT_S), STEEL)
    d = ImageDraw.Draw(img)
    d.rectangle([3, 3, 28, 28], fill=GLASS_T)
    for y in range(4, 28, 5):
        d.rectangle([3, y, 28, y + 1], fill=STEEL_L)
        d.line([3, y + 2, 28, y + 2], fill=(212, 234, 238, 130))
    d.rectangle([0, 0, 31, 31], outline=STEEL_D)
    d.rectangle([3, 3, 28, 28], outline=STEEL_D)
    return img


def hd_window_round():
    """丸窓。船窓。四隅は板のまま残す。"""
    img, d = hd_plate(STEEL, STEEL_L, STEEL_D, rivets=False)
    d.ellipse([2, 2, 29, 29], fill=STEEL_D, outline=DARK)
    d.ellipse([5, 5, 26, 26], fill=GLASS_T, outline=STEEL_D)
    for (x, y) in ((28, 16), (25, 25), (16, 28), (7, 25), (3, 16), (7, 7), (16, 4), (25, 7)):
        d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=STEEL_L, outline=STEEL_D)
    d.line([(10, 22), (19, 9)], fill=(238, 248, 250, 120), width=2)
    return img


BLOCKS = {
    "dw_paving_stone": hd_paving_stone,
    "dw_gravel_pave": hd_gravel_pave,
    "dw_asphalt_patch": hd_asphalt_patch,
    "dw_concrete_kerb": hd_concrete_kerb,
    "dw_speed_bump": hd_speed_bump,
    "dw_bollard": hd_bollard,
    "dw_manhole": hd_manhole,
    "dw_gutter_grate": hd_gutter_grate,
    "dw_crosswalk": hd_crosswalk,
    "dw_road_center_line": hd_road_center_line,
    "dw_parking_line": hd_parking_line,
    "dw_guard_pipe": hd_guard_pipe,
    "dw_planter_box": hd_planter_box,
    "dw_planter_box_top": hd_planter_box_top,
    "dw_roof_tile": hd_roof_tile,
    "dw_roof_ridge": hd_roof_ridge,
    "dw_eaves": hd_eaves,
    "dw_window_industrial": hd_window_industrial,
    "dw_window_lab": hd_window_lab,
    "dw_window_wood": hd_window_wood,
    "dw_window_louver": hd_window_louver,
    "dw_window_round": hd_window_round,
    "dw_elevator_panel_front": elevator_panel_front,
    "dw_elevator_panel_side": elevator_panel_side,
    "dw_belt_side": belt_side,
    "dw_belt_top": belt_top,
    "dw_belt_incline_up": lambda: belt_incline(True),
    "dw_belt_incline_down": lambda: belt_incline(False),
    "dw_gear_controller_side": gear_controller_side,
    "dw_gear_controller_top": gear_controller_top,
    "dw_crane_base": crane_base,
    "dw_crane_base_top": crane_base_top,
    "dw_crane_segment": crane_segment,
    "dw_crane_head": crane_head,
    "dw_gate_frame": gate_frame,
    "dw_gate_panel": gate_panel,
    "dw_door_panel": door_panel,
    "dw_swing_hinge": swing_hinge,
    "dw_swing_hinge_top": swing_hinge_top,
    "dw_winch_base": winch_base,
    "dw_winch_base_top": winch_base_top,
    "dw_carousel_controller_side": carousel_controller_side,
    "dw_carousel_controller_top": carousel_controller_top,
    "dw_mega_piston_front": mega_piston_front,
    "dw_mega_piston_side": mega_piston_side,
    "dw_end_stop": end_stop,
    "dw_maintenance_switch": maintenance_switch,
    "dw_maintenance_switch_top": lambda: maintenance_switch_top(False),
    "dw_maintenance_switch_top_on": lambda: maintenance_switch_top(True),
    "dw_player_sensor": sensor_side,
    "dw_player_sensor_top": lambda: player_sensor(False),
    "dw_player_sensor_top_on": lambda: player_sensor(True),
    "dw_shaft": lambda: shaft(0),
    "dw_shaft_slow": lambda: shaft(1),
    "dw_shaft_fast": lambda: shaft(2),
    "dw_lift_base": lift_base,
    "dw_lift_base_top": lift_base_top,
    "dw_machine_side": machine_side,
    "dw_block_placer_front": placer_front,
    "dw_block_breaker_front": breaker_front,
    "dw_rope_reel": rope_reel,
    "dw_rope_reel_bottom": rope_reel_bottom,
    "dw_rope": rope_tex,
    "dw_hook": hook_tex,
    "dw_belt_splitter_top": belt_splitter_top,
    # 機構（追加ぶん）
    "dw_loader_front": loader_front,
    "dw_unloader_front": unloader_front,
    "dw_timer_top": lambda: timer_top(False),
    "dw_timer_top_on": lambda: timer_top(True),
    "dw_stock_sensor_top": lambda: stock_sensor_top(False),
    "dw_stock_sensor_top_on": lambda: stock_sensor_top(True),
    # v2.3.0 装飾系
    "dw_desk": hd_desk,
    "dw_chair": hd_chair,
    "dw_shelf": hd_shelf,
    "dw_lamp_shade": hd_lamp_shade,
    "dw_fluorescent": hd_fluorescent,
    "dw_trash": hd_trash,
    "dw_plant": hd_plant,
    "dw_pot": hd_pot,
    "dw_cabinet": hd_cabinet,
    "dw_bookshelf": hd_bookshelf,
    "dw_vending": hd_vending,
    "dw_coffee": hd_coffee,
    "dw_filing": hd_filing,
    "dw_lattice": hd_lattice,
    "dw_moss": hd_moss,
    "dw_carpet": hd_carpet,
    "dw_wood_dark": hd_wood_dark,
    "dw_rug": hd_rug,
    "dw_curtain": hd_curtain,
    "dw_banner": hd_banner,
    "dw_picture": hd_picture,
    "dw_mirror": hd_mirror,
    "dw_exit_sign": hd_exit_sign,
    "dw_arrow_sign": hd_arrow_sign,
    "dw_number_plate": hd_number_plate,
    "dw_vent_cover": hd_vent_cover,
    "dw_shoji": hd_shoji,
    # v2.2.0 の新素材
    "dw_plank_wall": hd_plank_wall,
    "dw_shiplap": hd_shiplap,
    "dw_polished_stone": hd_polished_stone,
    "dw_brick_industrial": hd_brick_industrial,
    "dw_asphalt": hd_asphalt,
    "dw_roof_metal": hd_roof_metal,
    "dw_glass_blue": lambda: tinted_glass((96, 150, 200, 130)),
    "dw_glass_green": lambda: tinted_glass((104, 178, 132, 130)),
    "dw_mesh_dark": hd_mesh_dark,
    "dw_terrazzo": hd_terrazzo,
    # v2.1.0（形のバリエーション中心）
    "dw_barrel_drum": hd_barrel_drum,
    "dw_pallet": hd_pallet,
    "dw_crate": hd_crate,
    "dw_barred_window": hd_barred_window,
    "dw_tool_rack": hd_tool_rack,
    "dw_notice_board": hd_notice_board,
    "dw_beacon_light": hd_beacon_light,
    "dw_control_board": hd_control_board,
    "dw_terminal": hd_terminal,
    "dw_locker": hd_locker,
    "dw_pipe_bundle": hd_pipe_bundle,
    "dw_first_aid": hd_first_aid,
    # 32 だからできる新規ブロック（v2.0.0）
    "dw_gauge_panel": hd_gauge_panel,
    "dw_breaker_panel": hd_breaker_panel,
    "dw_patch_panel": hd_patch_panel,
    "dw_analyzer": hd_analyzer,
    "dw_microscope_bench": hd_microscope_bench,
    "dw_still": hd_still,
    "dw_wall_clock": hd_wall_clock,
    "dw_fire_cabinet": hd_fire_cabinet,
    "dw_sign_bio": hd_sign_bio,
    "dw_sign_rad": hd_sign_rad,
    "dw_sign_volt": hd_sign_volt,
    "dw_label_plate": hd_label_plate,
    # 大量追加ぶん（色違いシリーズ＋個別）
    "dw_painted_white": lambda c=PAINT["white"]: painted_plate(c),
    "dw_painted_gray": lambda c=PAINT["gray"]: painted_plate(c),
    "dw_painted_black": lambda c=PAINT["black"]: painted_plate(c),
    "dw_painted_red": lambda c=PAINT["red"]: painted_plate(c),
    "dw_painted_blue": lambda c=PAINT["blue"]: painted_plate(c),
    "dw_painted_yellow": lambda c=PAINT["yellow"]: painted_plate(c),
    "dw_painted_green": lambda c=PAINT["green"]: painted_plate(c),
    "dw_painted_orange": lambda c=PAINT["orange"]: painted_plate(c),
    "dw_tile_black": lambda c=TILE_COLORS["black"]: color_tile(c),
    "dw_tile_gray": lambda c=TILE_COLORS["gray"]: color_tile(c),
    "dw_tile_blue": lambda c=TILE_COLORS["blue"]: color_tile(c),
    "dw_tile_green": lambda c=TILE_COLORS["green"]: color_tile(c),
    "dw_lamp_blue": lambda c=LAMP_COLORS["blue"]: lamp_face(c),
    "dw_lamp_green": lambda c=LAMP_COLORS["green"]: lamp_face(c),
    "dw_lamp_amber": lambda c=LAMP_COLORS["amber"]: lamp_face(c),
    "dw_hazard_red": lambda: striped((214, 60, 54, 255), WOOL),
    "dw_hazard_check": lambda: checkered(GOLD, DARK),
    "dw_corrugated": corrugated,
    "dw_perforated": perforated,
    "dw_insulated": insulated,
    "dw_modular_panel": modular_panel,
    "dw_wall_tile": wall_tile,
    "dw_pegboard": pegboard,
    "dw_hatch": hatch,
    "dw_drain": drain,
    "dw_anchor_floor": anchor_floor,
    "dw_nonslip": nonslip,
    "dw_hex_floor": hex_floor,
    "dw_reagent_shelf": reagent_shelf,
    "dw_freezer": freezer,
    "dw_centrifuge": centrifuge,
    "dw_monitor_wall": monitor_wall,
    "dw_surgical_lamp": surgical_lamp,
    "dw_decon_shower": decon_shower,
    "dw_specimen_rack": specimen_rack,
    "dw_air_shower": air_shower,
    "dw_valve": valve,
    "dw_pipe_large": pipe_large,
    "dw_steam_pipe": steam_pipe,
    "dw_rivet_column": rivet_column,
    "dw_blast_door_panel": blast_door_panel,
    "dw_keypad": keypad,
    # 研究所・追加の建築資材
    "dw_lab_panel": lab_panel,
    "dw_lab_tile": lab_tile,
    "dw_lab_glass": lab_glass,
    "dw_server_rack_front": server_rack_front,
    "dw_server_rack_side": server_rack_side,
    "dw_console_panel_front": console_panel_front,
    "dw_culture_tank": culture_tank,
    "dw_panel_light": panel_light,
    "dw_vent_grille": vent_grille,
    "dw_concrete_panel": concrete_panel,
    "dw_rusted_plate": rusted_plate,
    "dw_wire_mesh": wire_mesh,
    "dw_cable_tray": cable_tray,
    "dw_floor_line": floor_line,
    "dw_emergency_light": emergency_light,
    # 建築用
    "dw_tread_plate": tread_plate,
    "dw_riveted_panel": riveted_panel,
    "dw_hazard_block": hazard_block,
    "dw_duct_side": duct_side,
    "dw_duct_end": duct_end,
    "dw_work_lamp": work_lamp,
    "dw_grating": grating,
    "dw_railing": railing,
    "dw_steel_beam": steel_beam,
    "dw_pipe": pipe_tex,
}

ITEMS = {
    "dw_gear_wrench": gear_wrench,
    "dw_guide_book": guide_book,
    "dw_planner": planner,
    "dw_goggles": goggles,
    "dw_gate_valve": hd_gate_valve,
}

BLOCKS.update(SIGNS)

# 別モジュールに分けた絵（tex_signs.py / tex_glyphs.py）。各モジュールの textures() が
# {テクスチャ名: 32x32 の RGBA を返す関数} を返す。無ければ飛ばす。
for _mod in ("tex_signs", "tex_glyphs"):
    try:
        _m = __import__(_mod)
    except ModuleNotFoundError as _e:
        if _e.name != _mod:
            raise
        continue
    BLOCKS.update(_m.textures())

# 文字ブロックは 1 枚ずつ書かずに回す。lambda の遅延束縛だけ潰しておく。
BLOCKS.update({f"dw_letter_{c}": (lambda ch: lambda: hd_glyph(ch))(c) for c in "abcdefghijklmnopqrstuvwxyz"})
BLOCKS.update({f"dw_digit_{n}": (lambda ch: lambda: hd_glyph(ch))(n) for n in "0123456789"})

# ---- エンティティ -----------------------------------------------------------
#
# モデルの UV は 64x64 の左上まわりを参照する。細かい貼り分けはせず、
# どこを参照しても素材らしく見えるように全面を埋めておく。


def entity_sheet(base, accent, edge, stripes=0):
    img = new(64, base)
    d = ImageDraw.Draw(img)
    noise(d, 64, edge, 7)
    noise(d, 64, accent, 13, 4)
    for i in range(0, 64, 8):
        d.line([0, i, 63, i], fill=edge)
    if stripes:
        for i in range(0, 64, stripes):
            d.line([i, 0, i, 63], fill=accent)
    d.rectangle([0, 0, 63, 63], outline=edge)
    return img


ENTITIES = {
    "dw_gear": lambda: entity_sheet(STEEL, GOLD, STEEL_D, 16),
    "dw_waterwheel": lambda: entity_sheet(WOOD, CYAN, WOOD_D, 16),
    "dw_windmill": lambda: entity_sheet(WOOL, STEEL, STEEL_D, 16),
    "dw_cargo_platform": lambda: entity_sheet(WOOD, STEEL, WOOD_D, 8),
    "dw_carousel_platform": lambda: entity_sheet(RED, WOOL, RED_D, 8),
}


# ---- pack_icon --------------------------------------------------------------


def pack_icon():
    img = new(128, (38, 42, 48, 255))
    d = ImageDraw.Draw(img)
    d.ellipse([18, 18, 86, 86], outline=GOLD, width=6)
    d.ellipse([40, 40, 64, 64], fill=COPPER)
    for (x, y) in ((48, 8), (48, 92), (8, 48), (92, 48)):
        d.rectangle([x, y, x + 8, y + 8], fill=GOLD)
    d.rectangle([70, 70, 118, 82], fill=STEEL)
    d.rectangle([70, 88, 118, 100], fill=STEEL_D)
    d.rectangle([70, 106, 118, 118], fill=RED)
    return img




HD = {
    "dw_keypad": hd_keypad,
    "dw_centrifuge": hd_centrifuge,
    "dw_monitor_wall": hd_monitor_wall,
    "dw_console_panel_front": hd_console_panel_front,
    "dw_reagent_shelf": hd_reagent_shelf,
    "dw_specimen_rack": hd_specimen_rack,
    "dw_timer_top": lambda: hd_timer_top(False),
    "dw_timer_top_on": lambda: hd_timer_top(True),
    "dw_stock_sensor_top": lambda: hd_stock_sensor_top(False),
    "dw_stock_sensor_top_on": lambda: hd_stock_sensor_top(True),
    "dw_elevator_panel_front": hd_elevator_panel_front,
    "dw_gear_controller_top": hd_gear_controller_top,
    "dw_loader_front": hd_loader_front,
    "dw_unloader_front": hd_unloader_front,
    "dw_hazard_block": lambda: hd_hazard(GOLD, DARK),
    "dw_hazard_red": lambda: hd_hazard((214, 60, 54, 255), WOOL),
    "dw_hazard_check": hd_hazard_check,
    "dw_freezer": hd_freezer,
    "dw_surgical_lamp": hd_surgical_lamp,
    "dw_gear_wrench": hd_gear_wrench,
    "dw_guide_book": hd_guide_book,
    "dw_planner": hd_planner,
    "dw_goggles": hd_goggles,
}

# ガラス・発光面・クリーンルーム系はざらつかせない（汚れて見える）
NO_GRAIN.update(
    {
        "dw_lab_glass",
        "dw_culture_tank",
        "dw_lab_panel",
        "dw_lab_tile",
        "dw_panel_light",
        "dw_lamp_blue",
        "dw_lamp_green",
        "dw_lamp_amber",
        "dw_wire_mesh",
        "dw_insulated",
        "dw_wall_tile",
        "dw_emergency_light",
    }
)


def casing(front):
    """
    正面の絵から、同じ筐体の側面・天面を作る。筐体の色は正面の外周 1〜2px 目で
    いちばん多い色（中央 1 点だと画面の黒や部品の色を拾ってしまう）。
    """
    px = front.load()
    ring = [px[x, y][:3] for y in range(OUT_S) for x in range(OUT_S)
            if 1 <= min(x, y, OUT_S - 1 - x, OUT_S - 1 - y) < 3]
    fill = max(set(ring), key=ring.count)

    def tone(k):
        return tuple(max(0, min(255, c + k)) for c in fill) + (255,)

    img = new(OUT_S, tone(0))
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, OUT_S - 1, OUT_S - 1], outline=tone(-40))
    d.rectangle([1, 1, OUT_S - 2, OUT_S - 2], outline=tone(24))
    d.rectangle([3, 3, OUT_S - 4, OUT_S - 4], outline=tone(-18))
    return grain(img)


CASED = {
    # 正面だけに絵があり、置いた向きを向くもの
    "dw_reagent_shelf", "dw_freezer", "dw_centrifuge", "dw_monitor_wall",
    "dw_specimen_rack", "dw_air_shower", "dw_decon_shower", "dw_valve",
    "dw_keypad", "dw_gauge_panel", "dw_breaker_panel", "dw_patch_panel",
    "dw_analyzer", "dw_microscope_bench", "dw_still", "dw_wall_clock",
    "dw_fire_cabinet", "dw_tool_rack", "dw_notice_board", "dw_control_board",
    "dw_terminal", "dw_locker", "dw_first_aid", "dw_cabinet",
    "dw_vending", "dw_coffee", "dw_filing", "dw_emergency_light",
    # 側面 4 つは絵のまま、上下だけ筐体
    "dw_bookshelf", "dw_culture_tank", "dw_pipe_bundle", "dw_barred_window",
    "dw_window_industrial", "dw_window_lab", "dw_window_wood", "dw_window_louver",
    "dw_window_round",
    # 天面だけ絵
    "dw_hatch", "dw_drain",
}
"""全面同じ絵だとおかしいもの。<name>_side を casing() で作る。"""


def main():
    for path in (BLOCK_DIR, ITEM_DIR, ENTITY_DIR):
        os.makedirs(path, exist_ok=True)

    count = 0
    for name, fn in BLOCKS.items():
        raw = HD.get(name, fn)()
        upscaled = raw.size == (S, S)
        img = to_output(raw)
        # 粒は「16 で描いたものを拡大した」ときだけ。32 で描いたものには要らない。
        if upscaled and name not in NO_GRAIN:
            grain(img)
        img.save(os.path.join(BLOCK_DIR, name + ".png"))
        count += 1
        if name in CASED:
            casing(img).save(os.path.join(BLOCK_DIR, name + "_side.png"))
            count += 1
    for name, fn in ITEMS.items():
        img = to_output(HD.get(name, fn)())
        img.save(os.path.join(ITEM_DIR, name + ".png"))
        count += 1
    for name, fn in ENTITIES.items():
        fn().save(os.path.join(ENTITY_DIR, name + ".png"))
        count += 1

    icon = pack_icon()
    icon.save(os.path.join(BP, "pack_icon.png"))
    icon.save(os.path.join(RP, "pack_icon.png"))
    count += 2

    print(
        "generated %d textures (blocks/items %dx%d, %d redrawn at %d)"
        % (count, OUT_S, OUT_S, len(HD), OUT_S)
    )


if __name__ == "__main__":
    main()
