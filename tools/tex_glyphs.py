"""
文字ブロック（英字・数字・カタカナ・記号）の絵と、ブロック JSON・石切台レシピ・断片の生成。

  python tools/generate_textures.py   … textures() を読んで PNG を焼く（ここは絵だけ）
  python tools/tex_glyphs.py          … ブロック JSON / レシピ / _merge/glyphs/ の断片 / 見本シートを書き直す

文字の一覧はこのファイルの GLYPHS だけが持つ（絵と JSON で二重に持たない）。
カタカナの字形は HD44780 の文字 ROM を下敷きにした 5x7。濁点・半濁点は右上の余白に描く。
"""

import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BP = os.path.join(ROOT, "DriveWorksBP")
MERGE = os.path.join(ROOT, "_merge", "glyphs")

# ---- 字形 -------------------------------------------------------------------
#
# 1 文字 7 行 x 5 桁。"1" がドット。

KANA5X7 = {
    "a": ("11111", "00001", "00101", "00110", "00100", "00100", "01000"),
    "i": ("00001", "00010", "00100", "01100", "10100", "00100", "00100"),
    "u": ("00100", "11111", "10001", "10001", "00001", "00010", "00100"),
    "e": ("00000", "11111", "00100", "00100", "00100", "00100", "11111"),
    "o": ("00010", "11111", "00010", "00110", "01010", "10010", "00110"),
    "ka": ("01000", "11111", "01001", "01001", "01001", "10001", "10110"),
    "ki": ("00100", "11111", "00100", "11111", "00100", "00100", "00100"),
    "ku": ("01000", "01111", "10001", "00001", "00010", "00100", "11000"),
    "ke": ("01000", "01111", "10010", "00010", "00010", "00010", "00100"),
    "ko": ("00000", "11111", "00001", "00001", "00001", "00001", "11111"),
    "sa": ("01010", "11111", "01010", "01010", "00010", "00100", "01000"),
    "shi": ("11000", "00000", "11001", "00001", "00001", "00010", "11100"),
    "su": ("00000", "11111", "00001", "00010", "00100", "01010", "10001"),
    "se": ("01000", "11111", "01001", "01010", "01000", "01000", "00111"),
    "so": ("00000", "10001", "10001", "01001", "00001", "00010", "01100"),
    "ta": ("01000", "01111", "10001", "11101", "00011", "00010", "01100"),
    "chi": ("00010", "11100", "00100", "11111", "00100", "00100", "01000"),
    "tsu": ("00000", "10101", "10101", "10101", "00001", "00010", "00100"),
    "te": ("01110", "00000", "11111", "00100", "00100", "00100", "01000"),
    "to": ("01000", "01000", "01000", "01100", "01010", "01000", "01000"),
    "na": ("00100", "00100", "11111", "00100", "00100", "01000", "10000"),
    "ni": ("00000", "01110", "00000", "00000", "00000", "00000", "11111"),
    "nu": ("00000", "11111", "00001", "01010", "00100", "01010", "10000"),
    "ne": ("00100", "11111", "00010", "00100", "01110", "10101", "00100"),
    "no": ("00010", "00010", "00010", "00010", "00010", "00100", "01000"),
    "ha": ("00000", "00100", "00010", "10001", "10001", "10001", "10001"),
    "hi": ("10000", "10000", "11111", "10000", "10000", "10000", "01111"),
    "fu": ("00000", "11111", "00001", "00001", "00001", "00010", "01100"),
    "he": ("00000", "01000", "10100", "00010", "00001", "00001", "00000"),
    "ho": ("00100", "11111", "00100", "00100", "10101", "10101", "00100"),
    "ma": ("00000", "11111", "00001", "00001", "01010", "00100", "00010"),
    "mi": ("01110", "00000", "01110", "00000", "01110", "00000", "11111"),
    "mu": ("00000", "00100", "01000", "10000", "10001", "11111", "00001"),
    "me": ("00000", "00001", "00001", "01010", "00100", "01010", "10000"),
    "mo": ("00000", "11111", "00100", "11111", "00100", "00100", "00111"),
    "ya": ("01000", "01000", "11111", "01001", "01010", "01000", "01000"),
    "yu": ("00000", "01110", "00010", "00010", "00010", "00010", "11111"),
    "yo": ("00000", "11111", "00001", "11111", "00001", "00001", "11111"),
    "ra": ("01110", "00000", "11111", "00001", "00001", "00010", "00100"),
    "ri": ("10010", "10010", "10010", "10010", "00010", "00100", "01000"),
    "ru": ("00000", "00100", "10100", "10100", "10101", "10101", "10110"),
    "re": ("00000", "10000", "10000", "10001", "10010", "10100", "11000"),
    "ro": ("00000", "11111", "10001", "10001", "10001", "10001", "11111"),
    "wa": ("00000", "11111", "10001", "10001", "00001", "00010", "00100"),
    "wo": ("00000", "11111", "00001", "11111", "00001", "00010", "00100"),
    "n": ("00000", "11000", "00000", "00001", "00001", "00010", "11100"),
    # 小書き（下 5 行に寄せた縮小形）
    "small_a": ("00000", "00000", "11111", "00001", "00110", "00100", "01000"),
    "small_i": ("00000", "00000", "00010", "00100", "01100", "10100", "00100"),
    "small_u": ("00000", "00000", "00100", "11111", "10001", "00001", "00110"),
    "small_e": ("00000", "00000", "00000", "11111", "00100", "00100", "11111"),
    "small_o": ("00000", "00000", "00010", "11111", "00110", "01010", "10010"),
    "small_ya": ("00000", "00000", "01000", "11111", "01001", "01010", "01000"),
    "small_yu": ("00000", "00000", "00000", "01110", "00010", "00010", "11111"),
    "small_yo": ("00000", "00000", "11110", "00010", "11110", "00010", "11110"),
    "small_tsu": ("00000", "00000", "00000", "10101", "10101", "00001", "00110"),
    "chouon": ("00000", "00000", "00000", "11111", "00000", "00000", "00000"),
}

MARK5X7 = {
    "exclaim": ("00100", "00100", "00100", "00100", "00100", "00000", "00100"),
    "question": ("01110", "10001", "00001", "00010", "00100", "00000", "00100"),
    "period": ("00000", "00000", "00000", "00000", "00000", "01100", "01100"),
    "comma": ("00000", "00000", "00000", "00000", "01100", "00100", "01000"),
    "hyphen": ("00000", "00000", "00000", "01110", "00000", "00000", "00000"),
    "plus": ("00000", "00100", "00100", "11111", "00100", "00100", "00000"),
    "slash": ("00000", "00001", "00010", "00100", "01000", "10000", "00000"),
    "colon": ("00000", "01100", "01100", "00000", "01100", "01100", "00000"),
    "up": ("00100", "01110", "10101", "00100", "00100", "00100", "00100"),
    "down": ("00100", "00100", "00100", "00100", "10101", "01110", "00100"),
    "left": ("00000", "00100", "01000", "11111", "01000", "00100", "00000"),
    "right": ("00000", "00100", "00010", "11111", "00010", "00100", "00000"),
    "amp": ("01100", "10010", "10100", "01000", "10101", "10010", "01101"),
    "hash": ("01010", "01010", "11111", "01010", "11111", "01010", "01010"),
    "heart": ("00000", "01010", "11111", "11111", "01110", "00100", "00000"),
}

# 濁点・半濁点付きは (元の字, 印)。印 "d" = 濁点、"h" = 半濁点
VOICED = {
    "ga": ("ka", "d"), "gi": ("ki", "d"), "gu": ("ku", "d"), "ge": ("ke", "d"), "go": ("ko", "d"),
    "za": ("sa", "d"), "ji": ("shi", "d"), "zu": ("su", "d"), "ze": ("se", "d"), "zo": ("so", "d"),
    "da": ("ta", "d"), "di": ("chi", "d"), "du": ("tsu", "d"), "de": ("te", "d"), "do": ("to", "d"),
    "ba": ("ha", "d"), "bi": ("hi", "d"), "bu": ("fu", "d"), "be": ("he", "d"), "bo": ("ho", "d"),
    "pa": ("ha", "h"), "pi": ("hi", "h"), "pu": ("fu", "h"), "pe": ("he", "h"), "po": ("ho", "h"),
}

# カタログに並べる順。(ブロック id, 日本語名, 英語名)
_KANA_ORDER = (
    "ア a A|イ i I|ウ u U|エ e E|オ o O|カ ka KA|キ ki KI|ク ku KU|ケ ke KE|コ ko KO|"
    "サ sa SA|シ shi SHI|ス su SU|セ se SE|ソ so SO|タ ta TA|チ chi CHI|ツ tsu TSU|テ te TE|ト to TO|"
    "ナ na NA|ニ ni NI|ヌ nu NU|ネ ne NE|ノ no NO|ハ ha HA|ヒ hi HI|フ fu FU|ヘ he HE|ホ ho HO|"
    "マ ma MA|ミ mi MI|ム mu MU|メ me ME|モ mo MO|ヤ ya YA|ユ yu YU|ヨ yo YO|"
    "ラ ra RA|リ ri RI|ル ru RU|レ re RE|ロ ro RO|ワ wa WA|ヲ wo WO|ン n N|"
    "ガ ga GA|ギ gi GI|グ gu GU|ゲ ge GE|ゴ go GO|ザ za ZA|ジ ji JI|ズ zu ZU|ゼ ze ZE|ゾ zo ZO|"
    "ダ da DA|ヂ di DI|ヅ du DU|デ de DE|ド do DO|バ ba BA|ビ bi BI|ブ bu BU|ベ be BE|ボ bo BO|"
    "パ pa PA|ピ pi PI|プ pu PU|ペ pe PE|ポ po PO|"
    "ァ small_a Small_A|ィ small_i Small_I|ゥ small_u Small_U|ェ small_e Small_E|ォ small_o Small_O|"
    "ャ small_ya Small_YA|ュ small_yu Small_YU|ョ small_yo Small_YO|ッ small_tsu Small_TSU|ー chouon Long_Vowel"
)

# 記号の名前はゲーム内で「□」にならないよう日本語とASCIIだけで書く
_MARK_ORDER = (
    ("exclaim", "記号 !", "Mark !"),
    ("question", "記号 ?", "Mark ?"),
    ("period", "記号 .", "Mark ."),
    ("comma", "記号 ,", "Mark ,"),
    ("hyphen", "記号 -", "Mark -"),
    ("plus", "記号 +", "Mark +"),
    ("slash", "記号 /", "Mark /"),
    ("colon", "記号 :", "Mark :"),
    ("up", "記号 上矢印", "Mark Up Arrow"),
    ("down", "記号 下矢印", "Mark Down Arrow"),
    ("left", "記号 左矢印", "Mark Left Arrow"),
    ("right", "記号 右矢印", "Mark Right Arrow"),
    ("amp", "記号 &", "Mark &"),
    ("hash", "記号 #", "Mark #"),
    ("heart", "記号 ハート", "Mark Heart"),
)


def _glyphs():
    """(ブロック id, テクスチャ名, 字形キー, 印, 日本語名, 英語名) をカタログ順に。"""
    out = []
    for c in "abcdefghijklmnopqrstuvwxyz":
        out.append(("letter_" + c, "dw_letter_" + c, ("latin", c), None, None, None))
    for n in "0123456789":
        out.append(("digit_" + n, "dw_digit_" + n, ("latin", n), None, None, None))
    for item in _KANA_ORDER.split("|"):
        ch, rid, en = item.split(" ")
        base, mark = VOICED.get(rid, (rid, None))
        out.append(("kana_" + rid, "dw_kana_" + rid, ("kana", base), mark,
                    "カタカナ " + ch, "Katakana " + en.replace("_", " ")))
    for rid, ja, en in _MARK_ORDER:
        out.append(("mark_" + rid, "dw_mark_" + rid, ("mark", rid), None, ja, en))
    return out


GLYPHS = _glyphs()

# ---- 色 ---------------------------------------------------------------------
#
# (板の地, 縁の明るい色, 縁の暗い色, ドット)。0 は従来の見た目（generate_textures.hd_glyph と同じ）

INK = (30, 30, 34, 255)
SCHEMES = (
    None,  # 0: 鋼板に白（関数の中で g の色を使う）
    ((224, 224, 218, 255), (244, 244, 240, 255), (168, 168, 162, 255), INK),  # 1: 白地に黒
    ((186, 44, 40, 255), (218, 74, 66, 255), (118, 26, 24, 255), (240, 240, 240, 255)),  # 2: 赤地に白
    ((232, 190, 44, 255), (248, 216, 96, 255), (168, 128, 22, 255), INK),  # 3: 黄地に黒
    ((16, 16, 18, 255), (40, 40, 44, 255), (6, 6, 8, 255), (255, 238, 170, 255)),  # 4: 黒地に光る字
)
COLORS = len(SCHEMES)
LIGHT = 10  # 色 4 の明るさ


def _rows(key):
    import generate_textures as g

    kind, k = key
    if kind == "latin":
        return g.FONT5X7[k]
    return (KANA5X7 if kind == "kana" else MARK5X7)[k]


def draw(key, mark=None, color=0):
    """32x32 の文字プレート。印があるときは字を左に 3 寄せ、右上に濁点・半濁点を描く。"""
    import generate_textures as g

    if color == 0:
        base, edge, shade, fg = g.STEEL_D, g.STEEL, g.DARK, g.WOOL
    else:
        base, edge, shade, fg = SCHEMES[color]
    img, d = g.hd_plate(base, edge, shade, rivets=mark is None)
    if mark:  # 右上の鋲は印とかぶるので打たない
        for (x, y) in ((4, 4), (4, 27), (27, 27)):
            d.ellipse([x - 1, y - 1, x + 1, y + 1], fill=edge, outline=shade)
    x0 = 3 if mark else 6
    for gy, row in enumerate(_rows(key)):
        for gx, bit in enumerate(row):
            if bit == "1":
                x, y = x0 + gx * 4, 2 + gy * 4
                d.rectangle([x, y, x + 3, y + 3], fill=fg)
    if mark == "d":
        # 右上がりに少し傾けた 2 本
        for x in (24, 27):
            d.rectangle([x + 1, 2, x + 2, 3], fill=fg)
            d.rectangle([x, 4, x + 1, 6], fill=fg)
    elif mark == "h":
        d.ellipse([23, 2, 29, 8], outline=fg, width=2)
    return img


def textures():
    """generate_textures.py が読む。{テクスチャ名: 関数}。色 0 は従来の名前のまま。"""
    out = {}
    for _bid, tex, key, mark, _ja, _en in GLYPHS:
        for c in range(COLORS):
            name = tex if c == 0 else "%s_c%d" % (tex, c)
            out[name] = (lambda k, m, cc: lambda: draw(k, m, cc))(key, mark, c)
    return out


# ---- ブロック JSON・レシピ・断片 ---------------------------------------------

_ROT = (("south", 180), ("east", -90), ("west", 90))


def block_json(bid, tex):
    def material(t):
        return {"*": {"texture": t, "render_method": "alpha_test"}}

    box = {"origin": [-8, 0, -8], "size": [16, 16, 1]}
    perms = [
        {
            "condition": "q.block_state('minecraft:cardinal_direction') == '%s'" % side,
            "components": {"minecraft:transformation": {"rotation": [0, deg, 0]}},
        }
        for side, deg in _ROT
    ]
    for c in range(1, COLORS):
        comps = {"minecraft:material_instances": material("%s_c%d" % (tex, c))}
        if c == COLORS - 1:
            comps["minecraft:light_emission"] = LIGHT
        perms.append({"condition": "q.block_state('driveworks:color') == %d" % c, "components": comps})
    return {
        "format_version": "1.26.20",
        "minecraft:block": {
            "description": {
                "identifier": "driveworks:" + bid,
                "menu_category": {"category": "items"},
                "states": {"driveworks:color": list(range(COLORS))},
                "traits": {
                    "minecraft:placement_direction": {
                        "enabled_states": ["minecraft:cardinal_direction"],
                        "y_rotation_offset": 0,
                    }
                },
            },
            "components": {
                "minecraft:display_name": "tile.driveworks:%s.name" % bid,
                "minecraft:geometry": "geometry.dw_wall_sign",
                "minecraft:material_instances": material(tex),
                "minecraft:destructible_by_mining": {"seconds_to_destroy": 0.6},
                "minecraft:destructible_by_explosion": {"explosion_resistance": 6},
                "minecraft:collision_box": box,
                "minecraft:selection_box": box,
                "driveworks:sign": {},
            },
            "permutations": perms,
        },
    }


def recipe_json(bid):
    return {
        "format_version": "1.26.20",
        "minecraft:recipe_shapeless": {
            "description": {"identifier": "driveworks:recipe_" + bid},
            "tags": ["stonecutter"],
            "unlock": [{"item": "driveworks:label_plate"}],
            "ingredients": [{"item": "driveworks:label_plate"}],
            "result": {"item": "driveworks:" + bid, "count": 1},
        },
    }


def _write_json(path, data):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")


def _write_text(path, lines):
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write("\n".join(lines) + "\n")


def write_all():
    os.makedirs(MERGE, exist_ok=True)
    for bid, tex, *_ in GLYPHS:
        _write_json(os.path.join(BP, "blocks", bid + ".json"), block_json(bid, tex))
        _write_json(os.path.join(BP, "recipes", bid + ".json"), recipe_json(bid))

    # 断片（lead が入れる）。既存の英字・数字の名前は lang に入っているので新しいものだけ
    new = [x for x in GLYPHS if x[4]]
    _write_text(os.path.join(MERGE, "ja_JP.lang"), ["tile.driveworks:%s.name=%s" % (x[0], x[4]) for x in new])
    _write_text(os.path.join(MERGE, "en_US.lang"), ["tile.driveworks:%s.name=%s" % (x[0], x[5]) for x in new])
    terrain = {}
    for bid, tex, key, mark, ja, _en in GLYPHS:
        for c in range(COLORS):
            name = tex if c == 0 else "%s_c%d" % (tex, c)
            if c == 0 and not ja:
                continue  # 英字・数字の色 0 は terrain_texture に入っている
            terrain[name] = {"textures": "textures/blocks/" + name}
    _write_json(os.path.join(MERGE, "terrain_texture.json"), terrain)
    _write_json(os.path.join(MERGE, "catalog.json"), {"driveworks:letters": ["driveworks:" + x[0] for x in GLYPHS]})


def write_sheet():
    """全文字 x 全色の見本。1 行 = 1 色、文字は 26 列で折り返す。"""
    from PIL import Image

    cols, cell = 26, 34
    rows_per = -(-len(GLYPHS) // cols)
    sheet = Image.new("RGBA", (cols * cell, rows_per * COLORS * cell + (COLORS - 1) * 8), (90, 90, 90, 255))
    for c in range(COLORS):
        for i, (_bid, _tex, key, mark, *_rest) in enumerate(GLYPHS):
            x = (i % cols) * cell
            y = (c * rows_per + i // cols) * cell + c * 8
            sheet.paste(draw(key, mark, c), (x + 1, y + 1))
    sheet = sheet.resize((sheet.width * 2, sheet.height * 2), Image.NEAREST)
    sheet.save(os.path.join(MERGE, "sheet.png"))


if __name__ == "__main__":
    import sys

    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    write_all()
    write_sheet()
    print("glyph blocks: %d (textures %d)" % (len(GLYPHS), len(GLYPHS) * COLORS))
