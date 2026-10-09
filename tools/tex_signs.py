"""標識の色違いと大判標識のテクスチャ（v2.6.0）。

generate_textures.py が textures() を読んで BLOCKS に足す。
generate_textures は循環 import になるので、使う関数の中でだけ import する。

- dw_sign_o_*        … 橙の角丸タイルに紫の記号（色違い 9 種）
- dw_sign_waste_*    … 感染性廃棄物マーク（白地に色付きのバイオハザード・細い色枠）
- dw_big{n}_<名>_<k> … 黄色の警告標識を n×n ブロックで 1 枚に描き、32 ずつ切り出したもの。
                        k = 行 * n + 列（行は下から、列は正面から見て左から。0 が左下）
"""

from functools import lru_cache
from pathlib import Path

from PIL import Image, ImageDraw, ImageOps

ORANGE = (245, 166, 35, 255)
PURPLE = (91, 42, 134, 255)
WASTE = {
    "red": (206, 32, 40, 255),
    "orange": (238, 128, 20, 255),
    "yellow": (234, 178, 0, 255),  # 白地で薄く見えないよう、やや濃いめ
}

# 名前 → 記号関数の名前（generate_textures の sym_*）。毒物だけ関数名が違う。
HAZARD = {
    "bio": "sym_bio",
    "rad": "sym_rad",
    "volt": "sym_volt",
    "poison": "sym_skull",
    "laser": "sym_laser",
    "harmful": "sym_harmful",
    "carcinogen": "sym_carcinogen",
    "explosive": "sym_explosive",
    "flammable": "sym_flammable",
}


def _tinted(fn, size, color):
    """記号を size に縮め、INK の部分を color に塗り替えたもの（透明度はそのまま）。"""
    import generate_textures as g

    sym = g._symbol(fn, size)
    fill = Image.new("RGBA", sym.size, color)
    fill.putalpha(sym.getchannel("A"))
    return fill


def orange_sign(sym_name):
    """橙の角丸タイルに紫の記号。角の外は透明。"""
    import generate_textures as g

    img = Image.new("RGBA", (g.SYM, g.SYM), g.CUT)
    ImageDraw.Draw(img).rounded_rectangle([0, 0, 127, 127], radius=22, fill=ORANGE)
    img.alpha_composite(_tinted(getattr(g, sym_name), 104, PURPLE), (12, 12))
    return g._solid_alpha(img.resize((g.OUT_S, g.OUT_S), Image.LANCZOS))


def waste_sign(color):
    """感染性廃棄物マーク。白地に色付きのバイオハザードと、細い色枠。"""
    import generate_textures as g

    img = Image.new("RGBA", (g.SYM, g.SYM), g.WOOL)
    img.alpha_composite(_tinted(g.sym_bio, 108, color), (10, 10))
    img = img.resize((g.OUT_S, g.OUT_S), Image.LANCZOS)
    ImageDraw.Draw(img).rectangle([0, 0, 31, 31], outline=color)
    return g._solid_alpha(img)


@lru_cache(maxsize=None)
def big_hazard(name, n):
    """黄色の警告標識を (32n)px で 1 枚描く。縁と鋲は大きさに合わせて太くする。"""
    import generate_textures as g

    size = g.OUT_S * n
    img = Image.new("RGBA", (size, size), g.GOLD)
    img.alpha_composite(g._symbol(getattr(g, HAZARD[name]), 26 * n), (3 * n, 3 * n))
    d = ImageDraw.Draw(img)
    border = n + 1
    for i in range(border):
        d.rectangle([i, i, size - 1 - i, size - 1 - i], outline=g.INK)
    r = n // 2
    for (x, y) in ((3 * n, 3 * n), (size - 1 - 3 * n, 3 * n), (3 * n, size - 1 - 3 * n), (size - 1 - 3 * n, size - 1 - 3 * n)):
        d.rectangle([x - r, y - r, x + r, y + r], fill=g.STEEL_D)
    return g._solid_alpha(img)


def big_part(name, n, k):
    """大判標識の k 番目（左下が 0、右へ、上へ）の 32x32。"""
    col, row = k % n, k // n
    x, y = col * 32, (n - 1 - row) * 32
    return big_hazard(name, n).crop((x, y, x + 32, y + 32))


# ---- 文字入りの看板（v2.6.1） -------------------------------------------------
# 出来上がりの 1px を U px として 4 倍で描き、最後に縮める。字は BIZ UDゴシック（Windows 付属）。

U = 4
FONT = "C:/Windows/Fonts/BIZ-UDGothicB.ttc"
WHITE = (250, 250, 250, 255)
RED = (212, 30, 38, 255)
RED_D = (150, 16, 24, 255)


def _font(px):
    from PIL import ImageFont

    return ImageFont.truetype(FONT, round(px * U))


def _line(d, cx, cy, s, px, fill, gap=0, bold=0, fit=None):
    """(cx, cy) を中心に 1 行横書き（座標・字の大きさ・字間・太らせ幅は出来上がりの px）。
    fit を渡すと、その幅に収まるまで字を縮める。"""
    f = _font(px)
    ws = [d.textlength(c, font=f) for c in s]
    total = sum(ws) + gap * U * (len(s) - 1)
    if fit and total > fit * U:
        return _line(d, cx, cy, s, px * fit * U / total * 0.98, fill, gap, bold)
    x = cx * U - total / 2
    for c, w in zip(s, ws):
        d.text((x + w / 2, cy * U), c, font=f, fill=fill, anchor="mm", stroke_width=round(bold * U), stroke_fill=fill)
        x += w + gap * U


def _rect(d, x0, y0, x1, y1, **kw):
    d.rectangle([x0 * U, y0 * U, x1 * U - 1, y1 * U - 1], **kw)


def _diamond(cx, cy, r):
    return [(cx * U, (cy - r) * U), ((cx + r) * U, cy * U), (cx * U, (cy + r) * U), ((cx - r) * U, cy * U)]


def text_kiken(d, w, h):
    """危（黒地に黄）。"""
    _rect(d, 0, 0, w, h, fill=g_ink())
    _line(d, 16, 16.5, "危", 26, (246, 206, 0, 255), bold=1)


def text_no_fire(d, w, h):
    """火気厳禁（赤地に白の縦書き・四隅の穴）。1x2。"""
    _rect(d, 0, 0, w, h, fill=RED)
    for i, c in enumerate("火気厳禁"):
        _line(d, w / 2, 10.5 + i * 14.5, c, 13.5, WHITE, bold=0.25)
    for (x, y) in ((2, 2), (w - 3, 2), (2, h - 3), (w - 3, h - 3)):
        _rect(d, x, y, x + 1, y + 1, fill=RED_D)


def text_hp_gas(d, w, h):
    """高圧ガス（黒地に橙）。2x1。"""
    _rect(d, 0, 0, w, h, fill=g_ink())
    _line(d, w / 2, 16.5, "高圧ガス", 13.5, (244, 132, 36, 255), gap=1, bold=0.25)


def text_radioactive(d, w, h):
    """放射性 7 の標札（ひし形。上半分が黄、下半分が白。外は透明）。1x1 なので字は 7 だけ。"""
    import generate_textures as g

    c = w / 2
    d.polygon(_diamond(c, c, c - 0.5), fill=WHITE)
    d.polygon([(c * U, 2 * U), ((w - 2) * U, c * U), (2 * U, c * U)], fill=(246, 206, 0, 255))
    d.polygon(_diamond(c, c, c - 2), outline=g.INK, width=U)
    sym = Image.new("RGBA", (g.SYM, g.SYM), g.CUT)
    g.sym_rad(ImageDraw.Draw(sym))
    d._image.alpha_composite(sym.resize((12 * U, 12 * U), Image.LANCZOS), (round((c - 6) * U), 6 * U))
    _line(d, c, 24.5, "7", 7, g.INK, bold=0.25)


def text_no_hazmat(d, w, h):
    """危険物品持込み厳禁（赤地に白・暗い赤の縁）。2x1 なので 2 行、英語は省く。"""
    _rect(d, 0, 0, w, h, fill=RED)
    d.rectangle([0, 0, w * U - 1, h * U - 1], outline=RED_D, width=U)
    _line(d, w / 2, 10, "危険物品", 11, WHITE, gap=1)
    _line(d, w / 2, 22.5, "持込み厳禁", 11, WHITE)


def text_substation(d, w, h):
    """変電設備（白地に赤縁の橙ひし形と黒い字）。2x1 で、ひし形が左・字が右に 2 行。"""
    _rect(d, 0, 0, w, h, fill=(236, 236, 232, 255))
    d.rectangle([0, 0, w * U - 1, h * U - 1], outline=(150, 150, 150, 255), width=U)
    d.polygon(_diamond(16, 16, 13), fill=(214, 36, 30, 255))
    d.polygon(_diamond(16, 16, 10), fill=(240, 96, 40, 255))
    _line(d, 46, 10, "変電", 12, g_ink(), gap=1)
    _line(d, 46, 23, "設備", 12, g_ink(), gap=1)


def g_ink():
    import generate_textures as g

    return g.INK


# ---- 文字だけの看板（v2.6.3）。色は JIS の安全色（禁止＝赤、注意＝黄、安全＝緑）に寄せる
INK = (20, 20, 22, 255)
YELLOW = (246, 206, 0, 255)
GREEN = (0, 132, 80, 255)
ORANGE = (244, 132, 36, 255)


def _plate(d, w, h, bg, fg, lines, px, border=None, bold=0):
    """単色の板に 1〜2 行。border は内側 1px の縁の色。"""
    _rect(d, 0, 0, w, h, fill=bg)
    if border:
        d.rectangle([0, 0, w * U - 1, h * U - 1], outline=border, width=U)
    for i, s in enumerate(lines):
        _line(d, w / 2, h / 2 + 0.5 + (i - (len(lines) - 1) / 2) * 12.5, s, px, fg, gap=1, bold=bold, fit=w - 5)


def _danger(d, w, h, word):
    """上に赤帯の「危険」、下の白地に黒で word。"""
    _rect(d, 0, 0, w, h, fill=WHITE)
    _rect(d, 0, 0, w, 13, fill=RED)
    d.rectangle([0, 0, w * U - 1, h * U - 1], outline=RED_D, width=U)
    _line(d, w / 2, 7, "危険", 10, WHITE, gap=2, bold=0.25)
    _line(d, w / 2, 23, word, 12, INK, gap=1)


def text_anzen(d, w, h):
    """安全第一（白地に緑十字、字は右に 2 行）。"""
    _rect(d, 0, 0, w, h, fill=WHITE)
    d.rectangle([0, 0, w * U - 1, h * U - 1], outline=GREEN, width=U)
    _rect(d, 12, 5, 20, 27, fill=GREEN)
    _rect(d, 5, 12, 27, 20, fill=GREEN)
    _line(d, 46, 10, "安全", 12, GREEN, gap=1)
    _line(d, 46, 23, "第一", 12, GREEN, gap=1)


def _p(bg, fg, lines, px=13.5, border=None, bold=0.25):
    return lambda d, w, h: _plate(d, w, h, bg, fg, lines, px, border, bold)


# ---- 駅・高速道路・研究所（v2.6.4）
NAVY = (26, 44, 84, 255)
ROAD_GREEN = (0, 110, 70, 255)
BLUE = (22, 78, 160, 255)
MAGENTA = (150, 30, 110, 255)


def _circle_sign(d, w, h, text=None, px=24, fill=WHITE, fg=BLUE, bar=False):
    """丸い規制標識（外は透明）。赤い輪に白地（または赤地に白い横棒）。"""
    c = w / 2
    d.ellipse([0.5 * U, 0.5 * U, (w - 0.5) * U, (h - 0.5) * U], fill=RED)
    if fill:
        d.ellipse([7 * U, 7 * U, (w - 7) * U, (h - 7) * U], fill=fill)
    if bar:
        _rect(d, 12, c - 5, w - 12, c + 5, fill=WHITE)
    if text:
        _line(d, c, c + 1, text, px, fg, bold=0.5)


def text_stop(d, w, h):
    """止まれ（赤の逆三角に白い縁と字。外は透明）。"""
    tri = lambda m: [((0.5 + m * 1.7) * U, (1 + m) * U), ((w - 0.5 - m * 1.7) * U, (1 + m) * U), (w / 2 * U, (h - 3 - m * 2) * U)]
    d.polygon(tri(0), fill=WHITE)
    d.polygon(tri(2.5), fill=RED)
    _line(d, w / 2, 15, "止まれ", 10, WHITE, gap=0.5, bold=0.5)


def text_controlled(d, w, h):
    """管理区域（黄地に赤紫の放射能マークと字）。"""
    _rect(d, 0, 0, w, h, fill=YELLOW)
    d.rectangle([0, 0, w * U - 1, h * U - 1], outline=MAGENTA, width=U)
    import generate_textures as g

    sym = _tinted(g.sym_rad, 26 * U, MAGENTA)
    d._image.alpha_composite(sym, (3 * U, 3 * U))
    _line(d, 46, 10, "管理", 12, MAGENTA, gap=1, bold=0.25)
    _line(d, 46, 23, "区域", 12, MAGENTA, gap=1, bold=0.25)


# 名前 → (横, 縦, 描く関数)。gen_signs.cjs の TEXT と揃える。
TEXT = {
    "kiken": (1, 1, text_kiken),
    "no_fire": (1, 2, text_no_fire),
    "hp_gas": (2, 1, text_hp_gas),
    "radioactive": (1, 1, text_radioactive),
    "no_hazmat": (2, 1, text_no_hazmat),
    "substation": (2, 1, text_substation),
    "no_entry": (2, 1, _p(RED, WHITE, ["立入禁止"], border=RED_D)),
    "staff_only": (2, 1, _p(RED, WHITE, ["関係者以外", "立入禁止"], 11, RED_D, 0)),
    "no_smoking": (1, 1, _p(RED, WHITE, ["禁煙"], 13, RED_D)),
    "fire_caution": (2, 1, _p(YELLOW, INK, ["火気注意"], border=INK)),
    "watch_step": (2, 1, _p(YELLOW, INK, ["足元注意"], border=INK)),
    "watch_head": (2, 1, _p(YELLOW, INK, ["頭上注意"], border=INK)),
    "shock": (2, 1, _p(YELLOW, INK, ["感電注意"], border=INK)),
    "caught": (2, 1, _p(YELLOW, INK, ["巻き込まれ", "注意"], 11, INK, 0)),
    "high_voltage": (2, 1, lambda d, w, h: _danger(d, w, h, "高電圧")),
    "oxygen": (2, 1, lambda d, w, h: _danger(d, w, h, "酸素欠乏")),
    "working": (2, 1, _p(ORANGE, INK, ["作業中"], border=INK)),
    "safety_first": (2, 1, text_anzen),
    "tidy": (2, 1, _p(GREEN, WHITE, ["整理整頓"])),
    "e_stop": (2, 1, _p(YELLOW, RED, ["非常停止"], border=RED)),
    # 駅（紺地に白、出口だけ黄）
    "ticket": (2, 1, _p(NAVY, WHITE, ["切符売場"])),
    "gate": (2, 1, _p(NAVY, WHITE, ["改札口"])),
    "platform": (2, 1, _p(NAVY, WHITE, ["のりば"])),
    "transfer": (2, 1, _p(NAVY, WHITE, ["乗換口"])),
    "track_1": (2, 1, _p(NAVY, WHITE, ["1番線"])),
    "track_2": (2, 1, _p(NAVY, WHITE, ["2番線"])),
    "track_3": (2, 1, _p(NAVY, WHITE, ["3番線"])),
    "track_4": (2, 1, _p(NAVY, WHITE, ["4番線"])),
    "toilet": (2, 1, _p(NAVY, WHITE, ["トイレ"])),
    "waiting_room": (2, 1, _p(NAVY, WHITE, ["待合室"])),
    "station_exit": (2, 1, _p(YELLOW, INK, ["出口", "EXIT"], 11, INK, 0)),
    "no_rushing": (2, 1, _p(RED, WHITE, ["駆け込み", "乗車禁止"], 11, RED_D, 0)),
    # 高速道路（緑地に白の案内、青地の指示、丸と三角の規制標識は 2x2）
    "hw_exit": (2, 1, _p(ROAD_GREEN, WHITE, ["出口", "EXIT"], 11, WHITE, 0)),
    "tollgate": (2, 1, _p(ROAD_GREEN, WHITE, ["料金所"], border=WHITE)),
    "service_area": (2, 1, _p(ROAD_GREEN, WHITE, ["サービス", "エリア"], 11, WHITE, 0)),
    "parking_area": (2, 1, _p(ROAD_GREEN, WHITE, ["パーキング", "エリア"], 11, WHITE, 0)),
    "jct": (2, 1, _p(ROAD_GREEN, WHITE, ["JCT"], 15, WHITE)),
    "ic": (2, 1, _p(ROAD_GREEN, WHITE, ["IC"], 15, WHITE)),
    "sos_phone": (2, 1, _p(ROAD_GREEN, WHITE, ["非常電話"], border=WHITE)),
    "emergency_bay": (2, 1, _p(BLUE, WHITE, ["非常", "駐車帯"], 11, WHITE, 0)),
    "road_work": (2, 1, _p(YELLOW, INK, ["工事中"], border=INK)),
    "speed_50": (2, 2, lambda d, w, h: _circle_sign(d, w, h, "50", 26)),
    "speed_80": (2, 2, lambda d, w, h: _circle_sign(d, w, h, "80", 26)),
    "speed_100": (2, 2, lambda d, w, h: _circle_sign(d, w, h, "100", 21)),
    "road_closed": (2, 2, lambda d, w, h: _circle_sign(d, w, h, "通行止", 14)),
    "do_not_enter": (2, 2, lambda d, w, h: _circle_sign(d, w, h, fill=None, bar=True)),
    "stop": (2, 2, text_stop),
    # 研究所（禁止は赤、指示は青）
    "controlled_area": (2, 1, text_controlled),
    "experiment": (2, 1, _p(RED, WHITE, ["実験中", "入室禁止"], 11, RED_D, 0)),
    "no_photo": (2, 1, _p(RED, WHITE, ["撮影禁止"], border=RED_D)),
    "no_food": (2, 1, _p(RED, WHITE, ["飲食禁止"], border=RED_D)),
    "wear_ppe": (2, 1, _p(BLUE, WHITE, ["保護具", "着用"], 11, WHITE, 0)),
    "wear_goggles": (2, 1, _p(BLUE, WHITE, ["保護メガネ", "着用"], 11, WHITE, 0)),
    "cleanroom": (2, 1, _p(WHITE, BLUE, ["クリーン", "ルーム"], 11, BLUE, 0)),
    "ln2": (2, 1, _p(YELLOW, INK, ["液体窒素", "取扱注意"], 11, INK, 0)),
    "lab_room": (2, 1, _p(NAVY, WHITE, ["実験室"])),
    "hazmat_store": (2, 1, _p(WHITE, INK, ["危険物", "貯蔵所"], 11, INK, 0)),
}

# ---- 距離の案内板（v2.6.5）。地名 2x1 ＋ 数字 1x1 ＋ km 1x1 を並べて「神奈川 24km」を組む。
# 継ぎ目が出ないよう縁は描かない。
PLACES = {
    "tokyo": ("東京", "Tokyo"),
    "kanagawa": ("神奈川", "Kanagawa"),
    "yokohama": ("横浜", "Yokohama"),
    "kawasaki": ("川崎", "Kawasaki"),
    "atsugi": ("厚木", "Atsugi"),
    "shizuoka": ("静岡", "Shizuoka"),
    "nagoya": ("名古屋", "Nagoya"),
    "osaka": ("大阪", "Osaka"),
    "chiba": ("千葉", "Chiba"),
    "saitama": ("埼玉", "Saitama"),
}


def _place(ja, en, bg=ROAD_GREEN, fg=WHITE, border=None):
    """上に大きく日本語、下に小さく英語。"""

    def draw(d, w, h):
        _rect(d, 0, 0, w, h, fill=bg)
        if border:
            d.rectangle([0, 0, w * U - 1, h * U - 1], outline=border, width=U)
        _line(d, w / 2, 12, ja, 14, fg, gap=2 if w > 1 else 0, bold=0.25, fit=w - 5)
        _line(d, w / 2, 26, en, 7, fg, fit=w - 4)

    return draw


RIGHT_PAD = 0.0


def _dist(s, px, right=None):
    """right を渡すと、右端からその px だけ空けて右に寄せる（2 桁の左に置いて 3 桁にする 1 桁）。"""

    def draw(d, w, h):
        _rect(d, 0, 0, w, h, fill=ROAD_GREEN)
        if s:
            cx = w - right - d.textlength(s, font=_font(px)) / U / 2 if right is not None else w / 2
            _line(d, cx, h / 2 + 1, s, px, WHITE, bold=0.25, fit=w - 3)

    return draw


for _k, (_ja, _en) in PLACES.items():
    TEXT[f"road_{_k}"] = (2, 1, _place(_ja, _en))
for _n in range(10):
    TEXT[f"road_n{_n}"] = (1, 1, _dist(str(_n), 22))
# 2 桁で 1 枚（v2.7.0）。字の高さは 1 桁と同じで、幅に収まらなければ縮む
for _n in range(100):
    TEXT[f"road_d{_n:02d}"] = (1, 1, _dist(f"{_n:02d}", 22))
# 右寄せの 1 桁（v2.7.1）。「1」+「05」の間が 2 桁の字間と同じくらいになる
for _n in range(10):
    TEXT[f"road_r{_n}"] = (1, 1, _dist(str(_n), 22, right=RIGHT_PAD))
TEXT["road_km"] = (1, 1, _dist("km", 14))
TEXT["road_blank"] = (1, 1, _dist("", 0))

# ---- 学校・駅・ビル（v2.6.6）
CREAM = (250, 246, 234, 255)
WOOD = (120, 80, 40, 255)
SILVER = (214, 217, 222, 255)
STEEL = (140, 146, 154, 255)
CHAR = (40, 44, 52, 255)
SKY = (0, 120, 190, 255)
PINK = (226, 80, 140, 255)
GRAY = (90, 94, 100, 255)

_school = lambda *lines, px=13.5: _p(CREAM, INK, list(lines), px if len(lines) == 1 else 11, WOOD, 0.25 if len(lines) == 1 else 0)
_office = lambda *lines: _p(SILVER, CHAR, list(lines), 13.5 if len(lines) == 1 else 11, STEEL, 0.25 if len(lines) == 1 else 0)

SCHOOL = {
    "staff_room": ["職員室"], "principal": ["校長室"], "nurse": ["保健室"], "library": ["図書室"],
    "music": ["音楽室"], "science": ["理科室"], "home_ec": ["家庭科室"], "art": ["美術室"],
    "gym": ["体育館"], "broadcast": ["放送室"], "entrance_hall": ["昇降口"], "student_council": ["生徒会室"],
    "computer": ["パソコン室"],
}
for _k, _v in SCHOOL.items():
    TEXT[f"sch_{_k}"] = (2, 1, _school(*_v))
for _g in (1, 2, 3):
    for _c in (1, 2, 3):
        TEXT[f"sch_class_{_g}_{_c}"] = (2, 1, _school(f"{_g}年{_c}組"))
TEXT["sch_no_running"] = (2, 1, _p(GREEN, WHITE, ["廊下は", "走らない"], 11, None, 0))

STATION = {
    "north": ("北口", "North Exit"), "south": ("南口", "South Exit"),
    "east": ("東口", "East Exit"), "west": ("西口", "West Exit"),
}
for _k, (_ja, _en) in STATION.items():
    TEXT[f"st_{_k}"] = (2, 1, _place(_ja, _en, YELLOW, INK))
TEXT["st_elevator"] = (2, 1, _place("エレベーター", "Elevator", NAVY))
TEXT["st_escalator"] = (2, 1, _p(NAVY, WHITE, ["エスカ", "レーター"], 11, None, 0))
TEXT["st_locker"] = (2, 1, _p(NAVY, WHITE, ["コイン", "ロッカー"], 11, None, 0))
TEXT["st_staff"] = (2, 1, _p(NAVY, WHITE, ["駅事務室"]))
TEXT["st_fare"] = (2, 1, _p(NAVY, WHITE, ["精算所"]))
TEXT["st_priority"] = (2, 1, _p(SKY, WHITE, ["優先席"]))
TEXT["st_women"] = (2, 1, _place("女性専用車", "Women Only", PINK))
for _k, _ja, _fg in (
    ("local", "各駅停車", WHITE),
    ("rapid", "快速", ORANGE),
    ("express", "急行", (255, 80, 70, 255)),
    ("limited", "特急", YELLOW),
):
    TEXT[f"st_{_k}"] = (2, 1, _p(INK, _fg, [_ja], 15 if len(_ja) == 2 else 13.5))

OFFICE = {
    "reception": ["受付"], "meeting": ["会議室"], "guest": ["応接室"], "office": ["事務所"],
    "president": ["社長室"], "locker_room": ["更衣室"], "break_room": ["休憩室"], "kitchen": ["給湯室"],
    "server": ["サーバー室"], "stairs": ["階段"], "warehouse": ["倉庫"],
}
for _k, _v in OFFICE.items():
    TEXT[f"bld_{_k}"] = (2, 1, _office(*_v))
TEXT["bld_smoking"] = (2, 1, _p(GREEN, WHITE, ["喫煙所"]))
TEXT["bld_fire_escape"] = (2, 1, _p(GREEN, WHITE, ["非常階段"]))
for _f in ("B1F", "1F", "2F", "3F", "4F", "5F"):
    TEXT[f"bld_floor_{_f.lower()}"] = (1, 1, _p(SILVER, CHAR, [_f], 15 if len(_f) == 2 else 11, STEEL))
TEXT["bld_push"] = (1, 1, _place("押", "PUSH", SILVER, CHAR, STEEL))
TEXT["bld_pull"] = (1, 1, _place("引", "PULL", SILVER, CHAR, STEEL))
TEXT["bld_men"] = (1, 1, _p(BLUE, WHITE, ["男"], 20))
TEXT["bld_women"] = (1, 1, _p(RED, WHITE, ["女"], 20))
TEXT["bld_open_now"] = (2, 1, _p(GREEN, WHITE, ["営業中"], border=WHITE))
TEXT["bld_preparing"] = (2, 1, _p(GRAY, WHITE, ["準備中"], border=WHITE))
TEXT["bld_open"] = (2, 1, _p(SKY, WHITE, ["OPEN"], 15, WHITE))
TEXT["bld_closed"] = (2, 1, _p(INK, WHITE, ["CLOSED"], 13, WHITE))


def _pic(file):
    """tools/images/<file> を縦横比のまま枠いっぱいに、真ん中へ貼る（余白は透明）。"""

    def fn(d, w, h):
        canvas = d._image
        src = Image.open(Path(__file__).parent / "images" / file).convert("RGBA")
        # 小さい画像も枠いっぱいまで広げる（thumbnail は縮めるだけ）
        src = ImageOps.contain(src, canvas.size, Image.LANCZOS)
        canvas.alpha_composite(src, ((canvas.width - src.width) // 2, (canvas.height - src.height) // 2))

    return fn


# 画像の看板（v2.6.7）。part が 16 を超えるので driveworks:part_hi も使う（bigsign.js）。
# 4 つ目は 1 ブロックの px（省略で 32）。画像は 64 で細かく出す（v2.7.0）
PIC_PX = 64
TEXT["face"] = (9, 9, _pic("face.png"), PIC_PX)


def _px(name):
    """看板の 1 ブロックあたりの px。"""
    return TEXT[name][3] if len(TEXT[name]) > 3 else 32


@lru_cache(maxsize=None)
def text_sign(name):
    """看板 1 枚を (px * w, px * h) で。"""
    import generate_textures as g

    bw, bh, fn = TEXT[name][:3]
    w, h = bw * _px(name), bh * _px(name)
    img = Image.new("RGBA", (w * U, h * U), g.CUT)
    fn(ImageDraw.Draw(img), w, h)
    return g._solid_alpha(img.resize((w, h), Image.LANCZOS))


def text_part(name, k):
    """看板の k 番目（左下が 0、右へ、上へ）の px 四方。"""
    bw, bh = TEXT[name][:2]
    p = _px(name)
    x, y = (k % bw) * p, (bh - 1 - k // bw) * p
    return text_sign(name).crop((x, y, x + p, y + p))


def text_icon(name):
    """手に持った絵。看板全体を縦横比のまま 32x32 に収める（余白は透明）。"""
    import generate_textures as g

    src = text_sign(name).copy()
    src.thumbnail((32, 32), Image.LANCZOS)
    img = Image.new("RGBA", (32, 32), g.CUT)
    img.alpha_composite(src, ((32 - src.width) // 2, (32 - src.height) // 2))
    return g._solid_alpha(img)


def textures():
    out = {}
    for name, (bw, bh, *_) in TEXT.items():
        for k in range(bw * bh):
            out[f"dw_text_{name}_{k}"] = (lambda a, b: lambda: text_part(a, b))(name, k)
        # 手に持った絵（gen_signs.cjs の bigBlock と揃える）
        if bw * bh > 1:
            out[f"dw_text_{name}_icon"] = (lambda a: lambda: text_icon(a))(name)
    for name, sym in HAZARD.items():
        out[f"dw_sign_o_{name}"] = (lambda s: lambda: orange_sign(s))(sym)
    for color, rgba in WASTE.items():
        out[f"dw_sign_waste_{color}"] = (lambda c: lambda: waste_sign(c))(rgba)
    for n in (2, 3):
        for name in HAZARD:
            for k in range(n * n):
                out[f"dw_big{n}_{name}_{k}"] = (lambda a, b, c: lambda: big_part(a, b, c))(name, n, k)
    return out
