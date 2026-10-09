/**
 * 標識まわりのブロック JSON と石切台レシピを書き出す（v2.6.0）。
 *
 *   node tools/gen_signs.cjs
 *
 * - 色違い（sign_o_*）と感染性廃棄物マーク（sign_waste_*）のブロック
 * - 大判標識 big2_sign_* / big3_sign_*（driveworks:part で絵の切れ端を出し分ける）
 * - 石切台: 小さい標識どうしは総当たりで相互変換、大判は同じ記号の小さい標識から
 *
 * 石切台レシピ（recipes/sign_*.json と big*_sign_*.json の stonecutter）は毎回消して作り直す。
 * 作業台レシピ（sign_bio / sign_rad / sign_volt）は触らない。
 * 既存 18 種の小さい標識のブロック JSON は手書きのまま（ここでは書かない）。
 */

const fs = require("fs");
const path = require("path");

const BP = path.join(__dirname, "..", "DriveWorksBP");
const BLOCKS = path.join(BP, "blocks");
const RECIPES = path.join(BP, "recipes");

const HAZARD = ["bio", "rad", "volt", "poison", "laser", "harmful", "carcinogen", "explosive", "flammable"];
const GHS = ["explosive", "flame", "oxidizer", "gas", "corrosive", "toxic", "exclamation", "health", "environment"];
const WASTE = ["red", "orange", "yellow"];
/** 文字入りの看板 [名前, 横, 縦]。1x1 は sign_<名>、それ以外は big{横}x{縦}_sign_<名>。石切台で銘板から作る。 */
const TEXT = [
  ["kiken", 1, 1],
  ["no_fire", 1, 2],
  ["hp_gas", 2, 1],
  ["radioactive", 1, 1],
  ["no_hazmat", 2, 1],
  ["substation", 2, 1],
  ["no_entry", 2, 1],
  ["staff_only", 2, 1],
  ["no_smoking", 1, 1],
  ["fire_caution", 2, 1],
  ["watch_step", 2, 1],
  ["watch_head", 2, 1],
  ["shock", 2, 1],
  ["caught", 2, 1],
  ["high_voltage", 2, 1],
  ["oxygen", 2, 1],
  ["working", 2, 1],
  ["safety_first", 2, 1],
  ["tidy", 2, 1],
  ["e_stop", 2, 1],
  ...["ticket", "gate", "platform", "transfer", "track_1", "track_2", "track_3", "track_4", "toilet", "waiting_room", "station_exit", "no_rushing"].map((n) => [n, 2, 1]),
  ...["hw_exit", "tollgate", "service_area", "parking_area", "jct", "ic", "sos_phone", "emergency_bay", "road_work"].map((n) => [n, 2, 1]),
  ...["speed_50", "speed_80", "speed_100", "road_closed", "do_not_enter", "stop"].map((n) => [n, 2, 2]),
  ...["controlled_area", "experiment", "no_photo", "no_food", "wear_ppe", "wear_goggles", "cleanroom", "ln2", "lab_room", "hazmat_store"].map((n) => [n, 2, 1]),
  // 距離の案内板の部品（tex_signs.py の PLACES と揃える）
  ...["tokyo", "kanagawa", "yokohama", "kawasaki", "atsugi", "shizuoka", "nagoya", "osaka", "chiba", "saitama"].map((n) => [`road_${n}`, 2, 1]),
  ...[..."0123456789"].map((n) => [`road_n${n}`, 1, 1]),
  // 2 桁で 1 枚（v2.7.0）。00〜09 は 3 桁を「1」+「05」で組むため
  ...Array.from({ length: 100 }, (_, i) => [`road_d${String(i).padStart(2, "0")}`, 1, 1]),
  // 右寄せの 1 桁（v2.7.1）。2 桁の左に置いて 3 桁にする
  ...[..."0123456789"].map((n) => [`road_r${n}`, 1, 1]),
  ["road_km", 1, 1],
  ["road_blank", 1, 1],
  // 学校・駅・ビル（v2.6.6）
  ...["staff_room", "principal", "nurse", "library", "music", "science", "home_ec", "art", "gym", "broadcast", "entrance_hall", "student_council", "computer"].map((n) => [`sch_${n}`, 2, 1]),
  ...[1, 2, 3].flatMap((g) => [1, 2, 3].map((c) => [`sch_class_${g}_${c}`, 2, 1])),
  ["sch_no_running", 2, 1],
  ...["north", "south", "east", "west", "elevator", "escalator", "locker", "staff", "fare", "priority", "women", "local", "rapid", "express", "limited"].map((n) => [`st_${n}`, 2, 1]),
  ...["reception", "meeting", "guest", "office", "president", "locker_room", "break_room", "kitchen", "server", "stairs", "warehouse", "smoking", "fire_escape", "open_now", "preparing", "open", "closed"].map((n) => [`bld_${n}`, 2, 1]),
  ...["floor_b1f", "floor_1f", "floor_2f", "floor_3f", "floor_4f", "floor_5f", "push", "pull", "men", "women"].map((n) => [`bld_${n}`, 1, 1]),
  // 画像の看板（v2.6.7、tools/images/）
  ["face", 9, 9],
];
const textId = ([n, w, h]) => (w * h === 1 ? `sign_${n}` : `big${w}x${h}_sign_${n}`);

/** 看板のクリエイティブ欄のグループ（v2.7.0 で「標識」から分けた）。どれにも当たらなければ driveworks:signs。 */
const GROUPS = [
  ["driveworks:signs_road", /^(road_|hw_exit$|tollgate$|service_area$|parking_area$|jct$|ic$|sos_phone$|emergency_bay$|road_work$|speed_\d+$|road_closed$|do_not_enter$|stop$)/],
  ["driveworks:signs_station", /^(st_|ticket$|gate$|platform$|transfer$|track_\d$|toilet$|waiting_room$|station_exit$|no_rushing$)/],
  ["driveworks:signs_school", /^sch_/],
  ["driveworks:signs_building", /^bld_/],
];
const groupOf = (name) => GROUPS.find(([, re]) => re.test(name))?.[0] ?? "driveworks:signs";

/** 石切台で互いに作り替えられる小さい標識（sign_ を除いた名前）。 */
const SMALL = [
  ...HAZARD,
  ...GHS.map((n) => `ghs_${n}`),
  ...HAZARD.map((n) => `o_${n}`),
  ...WASTE.map((c) => `waste_${c}`),
];

const ROTATIONS = [
  ["south", 180],
  ["east", -90],
  ["west", 90],
];

const BOX = { origin: [-8, 0, -8], size: [16, 16, 1] };

function material(texture) {
  return { "*": { texture, render_method: "alpha_test" } };
}

function block(id, texture, extra = {}) {
  const { states, components = {}, permutations = [] } = extra;
  const description = {
    identifier: `driveworks:${id}`,
    menu_category: { category: "items" },
    traits: {
      "minecraft:placement_direction": {
        enabled_states: ["minecraft:cardinal_direction"],
        y_rotation_offset: 0,
      },
    },
  };
  if (states) description.states = states;
  return {
    format_version: "1.26.20",
    "minecraft:block": {
      description,
      components: {
        "minecraft:display_name": `tile.driveworks:${id}.name`,
        "minecraft:geometry": "geometry.dw_wall_sign",
        "minecraft:material_instances": material(texture),
        "minecraft:destructible_by_mining": { seconds_to_destroy: 0.6 },
        "minecraft:destructible_by_explosion": { explosion_resistance: 6 },
        "minecraft:collision_box": BOX,
        "minecraft:selection_box": BOX,
        ...components,
      },
      permutations: [
        ...ROTATIONS.map(([dir, deg]) => ({
          condition: `q.block_state('minecraft:cardinal_direction') == '${dir}'`,
          components: { "minecraft:transformation": { rotation: [0, deg, 0] } },
        })),
        ...permutations,
      ],
    },
  };
}

function write(dir, file, json) {
  fs.writeFileSync(path.join(dir, file), JSON.stringify(json, null, 2) + "\n");
}

function stonecutter(name, from, to) {
  return {
    format_version: "1.26.20",
    "minecraft:recipe_shapeless": {
      description: { identifier: `driveworks:recipe_${name}` },
      tags: ["stonecutter"],
      unlock: [{ item: `driveworks:${from}` }],
      ingredients: [{ item: `driveworks:${from}` }],
      result: { item: `driveworks:${to}`, count: 1 },
    },
  };
}

// ---- ブロック ---------------------------------------------------------------

let blocks = 0;
for (const n of [...HAZARD.map((h) => `o_${h}`), ...WASTE.map((c) => `waste_${c}`)]) {
  write(BLOCKS, `sign_${n}.json`, block(`sign_${n}`, `dw_sign_${n}`, { components: { "driveworks:sign": {} } }));
  blocks += 1;
}
/**
 * 大判（n 部品）のブロック。part 0..n-1 が置いた切れ端、ステートの初期値は「手に持った絵」専用の値（part n、
 * 16 部品以上は part_hi）。手に持った絵は初期値の permutation で描かれるので、置いた part 0 の絵（透明もありうる）
 * とは分ける。初期値は値の並びの先頭なので、手持ち専用の値を先頭に置く（既存ワールドの part 0..n-1 は意味が変わらない）。
 * 値は 1 ステート 16 個までなので、n > 15 は part + 16 * part_hi に分ける（bigsign.js の partStates と揃える）。
 */
function bigBlock(id, n, tex, icon) {
  const parts = Array.from({ length: n }, (_, k) => k);
  const hi = n > 15;
  const his = Math.ceil(n / 16);
  const states = hi
    ? { "driveworks:part": parts.slice(0, 16), "driveworks:part_hi": [his, ...parts.slice(0, his)] }
    : { "driveworks:part": [n, ...parts] };
  const cond = (k) =>
    hi
      ? `q.block_state('driveworks:part') == ${k % 16} && q.block_state('driveworks:part_hi') == ${Math.floor(k / 16)}`
      : `q.block_state('driveworks:part') == ${k}`;
  return block(id, icon, {
    states,
    // 大判はスニーク右クリックで回さない（driveworks:sign は付けない）。ピストンで 1 枚だけずれないよう動かさない
    components: { "driveworks:big_sign": {}, "minecraft:movable": { movement_type: "immovable" } },
    permutations: parts.map((k) => ({
      condition: cond(k),
      components: { "minecraft:material_instances": material(tex(k)) },
    })),
  });
}

for (const size of [2, 3]) {
  for (const h of HAZARD) {
    const id = `big${size}_sign_${h}`;
    // 手に持った絵は同じ記号の小さい標識
    write(BLOCKS, `${id}.json`, bigBlock(id, size * size, (k) => `dw_big${size}_${h}_${k}`, `dw_sign_${h}`));
    blocks += 1;
  }
}
for (const t of TEXT) {
  const [n, w, h] = t;
  const id = textId(t);
  write(
    BLOCKS,
    `${id}.json`,
    w * h === 1
      ? block(id, `dw_text_${n}_0`, { components: { "driveworks:sign": {} } })
      : bigBlock(id, w * h, (k) => `dw_text_${n}_${k}`, `dw_text_${n}_icon`)
  );
  blocks += 1;
}

// ---- 看板の断片（_merge/textsign/）: テクスチャ名とカタログは TEXT から作る。名前（lang）だけ手で書く ----

const FRAG = path.join(__dirname, "..", "_merge", "textsign");
const fragJson = (f) => JSON.parse(fs.readFileSync(path.join(FRAG, f), "utf8"));
const terrain = Object.fromEntries(
  Object.entries(fragJson("terrain_texture.json")).filter(([k]) => !k.startsWith("dw_text_"))
);
for (const [n, w, h] of TEXT) {
  const names = Array.from({ length: w * h }, (_, k) => `dw_text_${n}_${k}`);
  if (w * h > 1) names.push(`dw_text_${n}_icon`);
  for (const t of names) terrain[t] = { textures: `textures/blocks/${t}` };
}
write(FRAG, "terrain_texture.json", terrain);

// 「標識」グループは手で並べた標識（文字なし）を残し、看板は GROUPS で振り分けて後ろに足す
const textIds = new Set(TEXT.map((t) => `driveworks:${textId(t)}`));
const catalog = { "driveworks:signs": fragJson("catalog.json")["driveworks:signs"].filter((i) => !textIds.has(i)) };
for (const [g] of GROUPS) catalog[g] = [];
for (const t of TEXT) catalog[groupOf(t[0])].push(`driveworks:${textId(t)}`);
write(FRAG, "catalog.json", catalog);

for (const l of ["ja_JP", "en_US"]) {
  const lang = fs.readFileSync(path.join(FRAG, `${l}.lang`), "utf8");
  const missing = [
    ...TEXT.map(textId).filter((id) => !lang.includes(`tile.driveworks:${id}.name=`)),
    ...GROUPS.map(([g]) => g).filter((g) => !lang.includes(`${g}=`)),
  ];
  if (missing.length) throw new Error(`_merge/textsign/${l}.lang に名前が無い: ${missing.join(", ")}`);
}

// ---- 石切台レシピ -----------------------------------------------------------

let removed = 0;
for (const file of fs.readdirSync(RECIPES)) {
  if (!/^(sign_|big\d(x\d)?_sign_).*\.json$/.test(file)) continue;
  const json = JSON.parse(fs.readFileSync(path.join(RECIPES, file), "utf8"));
  if (json["minecraft:recipe_shapeless"]?.tags?.includes("stonecutter")) {
    fs.unlinkSync(path.join(RECIPES, file));
    removed += 1;
  }
}

let recipes = 0;
for (const from of SMALL) {
  for (const to of SMALL) {
    if (from === to) continue;
    const name = `sign_${from}__to__${to}`;
    write(RECIPES, `${name}.json`, stonecutter(name, `sign_${from}`, `sign_${to}`));
    recipes += 1;
  }
}
for (const size of [2, 3]) {
  for (const h of HAZARD) {
    const name = `big${size}_sign_${h}`;
    write(RECIPES, `${name}.json`, stonecutter(name, `sign_${h}`, name));
    recipes += 1;
  }
}
for (const t of TEXT) {
  const id = textId(t);
  write(RECIPES, `${id}.json`, stonecutter(id, "label_plate", id));
  recipes += 1;
}

console.log(`blocks ${blocks}, stonecutter recipes ${recipes} (removed ${removed} old)`);
