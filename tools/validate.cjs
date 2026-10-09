/**
 * パックの静的チェック（ビルド前・デプロイ前に必ず流す）。
 *
 *   node tools/validate.cjs
 *
 * （package.json が "type": "module" なので、CommonJS のこのファイルは .cjs にしてある）
 *
 * 確認すること:
 *   1.  すべての JSON がパースできる
 *   2.  ブロック/アイテムが参照するテクスチャ名が terrain_texture / item_texture にある
 *   3.  テクスチャ定義が指す PNG が実在する
 *   4.  表示名の翻訳キーが ja_JP.lang と en_US.lang の両方にある
 *   5.  スクリプトに登録したカスタムコンポーネント名とブロック JSON の宣言が一致する
 *       （旧配列形式・ambient_occlusion の bool・geometry 欠落もここで弾く）
 *   6.  BP のエンティティに対応する RP のクライアントエンティティがある
 *       （ジオメトリ・テクスチャ・アニメーション・レンダーコントローラーの実在も見る）
 *   7.  レシピの結果・材料の識別子が実在する
 *   8.  スクリプトが使っている翻訳キーが両方の .lang にある
 *   9.  transformation の rotation が -180〜180 に収まっている
 *   10. manifest のバージョンが揃っている
 *   11. 画面に出る文字（lang とスクリプト）が日本語と ASCII だけ
 */

const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const BP = path.join(ROOT, "DriveWorksBP");
const RP = path.join(ROOT, "DriveWorksRP");

const problems = [];
const warnings = [];
const fail = (msg) => problems.push(msg);

function warn(message) {
  warnings.push(message);
}

function readJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    fail(`JSON parse error: ${path.relative(ROOT, file)} — ${e.message}`);
    return undefined;
  }
}

function walk(dir, onFile) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      walk(full, onFile);
    } else {
      onFile(full);
    }
  }
}

function listJson(dir) {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir).filter((f) => f.endsWith(".json"));
}

// ---- 1. 全 JSON のパース ----------------------------------------------------

let jsonCount = 0;
for (const base of [BP, RP]) {
  walk(base, (file) => {
    if (!file.endsWith(".json")) return;
    jsonCount += 1;
    readJson(file);
  });
}

// ---- 2/3. テクスチャ参照 ----------------------------------------------------

const terrain = readJson(path.join(RP, "textures", "terrain_texture.json"))?.texture_data ?? {};
const itemTex = readJson(path.join(RP, "textures", "item_texture.json"))?.texture_data ?? {};

function collectTextureRefs(node, out) {
  if (!node || typeof node !== "object") return;
  if (Array.isArray(node)) {
    for (const v of node) collectTextureRefs(v, out);
    return;
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "texture" && typeof value === "string") out.add(value);
    else collectTextureRefs(value, out);
  }
}

for (const file of listJson(path.join(BP, "blocks"))) {
  const json = readJson(path.join(BP, "blocks", file));
  if (!json) continue;
  const refs = new Set();
  collectTextureRefs(json, refs);
  for (const ref of refs) {
    if (!terrain[ref]) fail(`blocks/${file}: terrain_texture に "${ref}" が無い`);
  }
}

for (const file of listJson(path.join(BP, "items"))) {
  const json = readJson(path.join(BP, "items", file));
  const icon = json?.["minecraft:item"]?.components?.["minecraft:icon"];
  if (typeof icon === "string" && !itemTex[icon]) {
    fail(`items/${file}: item_texture に "${icon}" が無い`);
  }
}

for (const [name, def] of Object.entries({ ...terrain, ...itemTex })) {
  const rel = typeof def.textures === "string" ? def.textures : undefined;
  if (!rel) continue;
  if (!fs.existsSync(path.join(RP, rel + ".png"))) {
    fail(`テクスチャ定義 "${name}" が指す ${rel}.png が無い`);
  }
}

// ---- 4. 翻訳キー ------------------------------------------------------------

function langKeys(file) {
  const keys = new Set();
  if (!fs.existsSync(file)) {
    fail(`${path.relative(ROOT, file)} が無い`);
    return keys;
  }
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    const at = line.indexOf("=");
    if (at > 0 && !line.trim().startsWith("#")) keys.add(line.slice(0, at).trim());
  }
  return keys;
}

const ja = langKeys(path.join(RP, "texts", "ja_JP.lang"));
const en = langKeys(path.join(RP, "texts", "en_US.lang"));

function needKey(key, where) {
  if (!ja.has(key)) fail(`${where}: ja_JP.lang に ${key} が無い`);
  if (!en.has(key)) fail(`${where}: en_US.lang に ${key} が無い`);
}

for (const file of listJson(path.join(BP, "blocks"))) {
  const json = readJson(path.join(BP, "blocks", file));
  const key = json?.["minecraft:block"]?.components?.["minecraft:display_name"];
  if (typeof key === "string") needKey(key, `blocks/${file}`);
}

for (const file of listJson(path.join(BP, "items"))) {
  const json = readJson(path.join(BP, "items", file));
  const key = json?.["minecraft:item"]?.components?.["minecraft:display_name"]?.value;
  if (typeof key === "string") needKey(key, `items/${file}`);
}

// ---- 5. ブロック定義の必須事項 ----------------------------------------------

const mainJs = fs.readFileSync(path.join(BP, "scripts", "main.js"), "utf8");
// registerCustomComponent("id", ...) と、main.js のラッパー register("id", ...) の両方を拾う
const registered = new Set(
  [...mainJs.matchAll(/\bregister(?:CustomComponent)?\(\s*"([^"]+)"/g)].map((m) => m[1])
);

/** スクリプトを持たない飾りブロック（カスタムコンポーネント不要）。 */
// 建材はカスタムコンポーネントを持たないのが正しい。ここへ 1 個ずつ書き足す運用は
// 建材を増やすたびに必ず抜けるので、「機構グループ以外のクリエイティブ欄にいる」ことで
// 判定する（カタログの所属は下で別に検証している）。下の一覧は、機構グループにいるのに
// コンポーネントを持たないもの — 機構が自分で置く部品 — だけが意味を持つ。
const BUILDING_IDS = (() => {
  const p = path.join(BP, "item_catalog", "crafting_item_catalog.json");
  const out = new Set();
  if (!fs.existsSync(p)) return out;
  let json;
  try {
    json = JSON.parse(fs.readFileSync(p, "utf8"));
  } catch {
    return out;
  }
  for (const c of json?.["minecraft:crafting_items_catalog"]?.categories ?? []) {
    for (const g of c.groups ?? []) {
      if (g.group_identifier?.name === "driveworks:machines") continue;
      for (const i of g.items ?? []) out.add(String(i).replace("driveworks:", "") + ".json");
    }
  }
  return out;
})();

const STATIC_BLOCKS = new Set([
  "crane_segment.json",
  "crane_head.json",
  "gate_panel.json",
  "door_panel.json",
  "end_stop.json",
  "rope.json",
  "hook.json",
  // 建築用。スクリプトから触らない純粋な装飾ブロック
  "desk.json",
  "counter.json",
  "chair.json",
  "stool.json",
  "bench.json",
  "shelf_unit.json",
  "potted_plant.json",
  "trash_bin.json",
  "hanging_lamp.json",
  "wall_lamp.json",
  "fluorescent.json",
  "cabinet.json",
  "bookshelf_full.json",
  "vending_machine.json",
  "coffee_maker.json",
  "filing_cabinet.json",
  "lattice.json",
  "moss_panel.json",
  "carpet_tile.json",
  "wood_panel_dark.json",
  "plant_pot.json",
  "rug.json",
  "curtain.json",
  "banner_cloth.json",
  "picture_frame.json",
  "mirror.json",
  "exit_sign.json",
  "arrow_sign.json",
  "number_plate.json",
  "vent_cover.json",
  "shoji.json",
  "concrete_panel_stairs.json",
  "concrete_panel_slab.json",
  "riveted_panel_stairs.json",
  "riveted_panel_slab.json",
  "rusted_plate_stairs.json",
  "rusted_plate_slab.json",
  "lab_panel_stairs.json",
  "lab_panel_slab.json",
  "lab_tile_stairs.json",
  "lab_tile_slab.json",
  "wall_tile_stairs.json",
  "wall_tile_slab.json",
  "corrugated_stairs.json",
  "corrugated_slab.json",
  "hex_floor_stairs.json",
  "hex_floor_slab.json",
  "painted_white_stairs.json",
  "painted_white_slab.json",
  "painted_gray_stairs.json",
  "painted_gray_slab.json",
  "brick_industrial_stairs.json",
  "brick_industrial_slab.json",
  "polished_stone_stairs.json",
  "polished_stone_slab.json",
  "wall_post.json",
  "corner_trim.json",
  "baseboard.json",
  "cornice.json",
  "window_frame.json",
  "ramp.json",
  "plank_wall.json",
  "shiplap.json",
  "polished_stone.json",
  "brick_industrial.json",
  "asphalt.json",
  "roof_metal.json",
  "glass_blue.json",
  "glass_green.json",
  "mesh_dark.json",
  "terrazzo.json",
  "steel_stairs.json",
  "steel_slab.json",
  "brace.json",
  "beam_joint.json",
  "pipe_elbow.json",
  "pipe_tee.json",
  "catwalk.json",
  "column_base.json",
  "barrel_drum.json",
  "pallet.json",
  "crate.json",
  "barred_window.json",
  "tool_rack.json",
  "notice_board.json",
  "beacon_light.json",
  "control_board.json",
  "terminal.json",
  "locker.json",
  "pipe_bundle.json",
  "first_aid.json",
  "gauge_panel.json",
  "breaker_panel.json",
  "patch_panel.json",
  "analyzer.json",
  "microscope_bench.json",
  "still.json",
  "wall_clock.json",
  "fire_cabinet.json",
  "sign_bio.json",
  "sign_rad.json",
  "sign_volt.json",
  "label_plate.json",
  "painted_white.json",
  "painted_gray.json",
  "painted_black.json",
  "painted_red.json",
  "painted_blue.json",
  "painted_yellow.json",
  "painted_green.json",
  "painted_orange.json",
  "tile_black.json",
  "tile_gray.json",
  "tile_blue.json",
  "tile_green.json",
  "lamp_blue.json",
  "lamp_green.json",
  "lamp_amber.json",
  "hazard_red.json",
  "hazard_check.json",
  "corrugated.json",
  "perforated.json",
  "insulated.json",
  "modular_panel.json",
  "wall_tile.json",
  "pegboard.json",
  "hatch.json",
  "drain.json",
  "anchor_floor.json",
  "nonslip.json",
  "hex_floor.json",
  "reagent_shelf.json",
  "freezer.json",
  "centrifuge.json",
  "monitor_wall.json",
  "surgical_lamp.json",
  "decon_shower.json",
  "specimen_rack.json",
  "air_shower.json",
  "valve.json",
  "pipe_large.json",
  "steam_pipe.json",
  "rivet_column.json",
  "blast_door_panel.json",
  "keypad.json",
  "lab_panel.json",
  "lab_tile.json",
  "lab_glass.json",
  "server_rack.json",
  "console_panel.json",
  "culture_tank.json",
  "panel_light.json",
  "vent_grille.json",
  "concrete_panel.json",
  "rusted_plate.json",
  "wire_mesh.json",
  "cable_tray.json",
  "floor_line.json",
  "emergency_light.json",
  "tread_plate.json",
  "riveted_panel.json",
  "hazard_block.json",
  "work_lamp.json",
  "duct.json",
  "grating.json",
  "railing.json",
  "steel_beam.json",
  "pipe.json",
]);

/** RP の models/blocks にある geometry.〜 の一覧。 */
const blockGeometries = new Set();
{
  const dir = path.join(RP, "models", "blocks");
  if (fs.existsSync(dir)) {
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith(".json")) continue;
      const list = readJson(path.join(dir, file))?.["minecraft:geometry"] ?? [];
      for (const entry of list) {
        const id = entry?.description?.identifier;
        if (id) blockGeometries.add(id);
      }
    }
  }
}

for (const file of listJson(path.join(BP, "blocks"))) {
  const full = path.join(BP, "blocks", file);
  const json = readJson(full);
  const block = json?.["minecraft:block"];
  if (!block) continue;
  const components = block.components ?? {};
  const permutations = block.permutations ?? [];
  const text = fs.readFileSync(full, "utf8");

  // 旧形式の配列宣言は 1.21.90 以降のスキーマから削除されている。
  // 残っているとブロックごと読み込みに失敗し、クリエイティブにも出てこない。
  if (components["minecraft:custom_components"]) {
    fail(`blocks/${file}: 旧形式の minecraft:custom_components が残っている`);
  }
  if (/"ambient_occlusion"\s*:\s*(true|false)/.test(text)) {
    fail(`blocks/${file}: ambient_occlusion が bool になっている（数値で指定する）`);
  }
  if (!components["minecraft:geometry"]) {
    fail(`blocks/${file}: minecraft:geometry が base components に無い`);
  }
  if (!components["minecraft:material_instances"]) {
    fail(`blocks/${file}: minecraft:material_instances が base components に無い`);
  }

  // 自前のジオメトリは名前を間違えても読み込みは通り、実機で真っ黒になるだけ。
  // ここで潰しておく（minecraft: 始まりはバニラ提供なので対象外）。
  const geometry = components["minecraft:geometry"];
  const geometryId = typeof geometry === "string" ? geometry : geometry?.identifier;
  if (
    typeof geometryId === "string" &&
    !geometryId.startsWith("minecraft:") &&
    !blockGeometries.has(geometryId)
  ) {
    fail(`blocks/${file}: ジオメトリ "${geometryId}" が RP の models/blocks に無い`);
  }

  let declared = 0;
  for (const name of Object.keys(components)) {
    if (!name.startsWith("driveworks:")) continue;
    declared += 1;
    if (!registered.has(name)) fail(`blocks/${file}: "${name}" が main.js で登録されていない`);
  }
  if (declared === 0 && !STATIC_BLOCKS.has(file) && !BUILDING_IDS.has(file)) {
    fail(`blocks/${file}: カスタムコンポーネントが 1 つも宣言されていない`);
  }

  // 9. rotation は -180〜180 で書く（270 は無視される）
  for (const source of [components, ...permutations.map((p) => p.components ?? {})]) {
    const rot = source["minecraft:transformation"]?.rotation;
    if (!Array.isArray(rot)) continue;
    for (const v of rot) {
      if (typeof v === "number" && (v > 180 || v < -180)) {
        fail(`blocks/${file}: transformation.rotation に ${v} がある（-180〜180 で書く）`);
      }
    }
  }
}

for (const file of listJson(path.join(BP, "items"))) {
  const json = readJson(path.join(BP, "items", file));
  const components = json?.["minecraft:item"]?.components ?? {};
  for (const name of Object.keys(components)) {
    if (!name.startsWith("driveworks:")) continue;
    if (!registered.has(name)) fail(`items/${file}: "${name}" が main.js で登録されていない`);
  }
}

// ---- 6. エンティティ --------------------------------------------------------

/** RP に入っているジオメトリ識別子。 */
const knownGeometries = new Set();
walk(path.join(RP, "models"), (file) => {
  if (!file.endsWith(".json")) return;
  const json = readJson(file);
  for (const geo of json?.["minecraft:geometry"] ?? []) {
    const id = geo?.description?.identifier;
    if (id) knownGeometries.add(id);
  }
});

/** RP に入っているアニメーション識別子。 */
const knownAnimations = new Set();
walk(path.join(RP, "animations"), (file) => {
  if (!file.endsWith(".json")) return;
  const json = readJson(file);
  for (const id of Object.keys(json?.animations ?? {})) knownAnimations.add(id);
});

/** RP に入っているレンダーコントローラー識別子。 */
const knownControllers = new Set();
walk(path.join(RP, "render_controllers"), (file) => {
  if (!file.endsWith(".json")) return;
  const json = readJson(file);
  for (const id of Object.keys(json?.render_controllers ?? {})) knownControllers.add(id);
});

/** RP のクライアントエンティティ。identifier → 定義 */
const clientEntities = new Map();
walk(path.join(RP, "entity"), (file) => {
  if (!file.endsWith(".json")) return;
  const json = readJson(file);
  const desc = json?.["minecraft:client_entity"]?.description;
  if (!desc?.identifier) return;
  clientEntities.set(desc.identifier, { desc, file });
});

for (const file of listJson(path.join(BP, "entities"))) {
  const json = readJson(path.join(BP, "entities", file));
  const desc = json?.["minecraft:entity"]?.description;
  if (!desc?.identifier) {
    fail(`entities/${file}: identifier が無い`);
    continue;
  }
  const id = desc.identifier;
  const client = clientEntities.get(id);
  if (!client) {
    fail(`entities/${file}: RP に ${id} のクライアントエンティティが無い`);
    continue;
  }
  needKey(`entity.${id}.name`, `entities/${file}`);
  if (desc.is_spawnable) needKey(`item.spawn_egg.entity.${id}.name`, `entities/${file}`);

  for (const geo of Object.values(client.desc.geometry ?? {})) {
    if (!knownGeometries.has(geo)) fail(`entity/${client.file}: ジオメトリ "${geo}" が無い`);
  }
  for (const tex of Object.values(client.desc.textures ?? {})) {
    if (!fs.existsSync(path.join(RP, tex + ".png"))) {
      fail(`entity/${path.basename(client.file)}: テクスチャ ${tex}.png が無い`);
    }
  }
  for (const anim of Object.values(client.desc.animations ?? {})) {
    if (!knownAnimations.has(anim)) {
      fail(`entity/${path.basename(client.file)}: アニメーション "${anim}" が無い`);
    }
  }
  for (const controller of client.desc.render_controllers ?? []) {
    const name = typeof controller === "string" ? controller : Object.keys(controller)[0];
    if (!knownControllers.has(name)) {
      fail(`entity/${path.basename(client.file)}: レンダーコントローラー "${name}" が無い`);
    }
  }

  // client_sync が無いエンティティプロパティは RP の Molang から読めない
  for (const [name, prop] of Object.entries(desc.properties ?? {})) {
    if (prop.client_sync !== true) {
      fail(`entities/${file}: プロパティ ${name} に client_sync が無い（Molang から読めない）`);
    }
  }
}

// アニメーションが参照するエンティティプロパティが宣言されているか
{
  const declaredProps = new Set();
  for (const file of listJson(path.join(BP, "entities"))) {
    const desc = readJson(path.join(BP, "entities", file))?.["minecraft:entity"]?.description;
    for (const name of Object.keys(desc?.properties ?? {})) declaredProps.add(name);
  }
  walk(path.join(RP, "animations"), (file) => {
    if (!file.endsWith(".json")) return;
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/property\('([^']+)'\)/g)) {
      if (!declaredProps.has(m[1])) {
        fail(`animations/${path.basename(file)}: プロパティ "${m[1]}" がどのエンティティにも無い`);
      }
    }
  });
}

// ---- 7. レシピ --------------------------------------------------------------

const ourItems = new Set();
for (const file of listJson(path.join(BP, "blocks"))) {
  const id = readJson(path.join(BP, "blocks", file))?.["minecraft:block"]?.description?.identifier;
  if (id) ourItems.add(id);
}
for (const file of listJson(path.join(BP, "items"))) {
  const id = readJson(path.join(BP, "items", file))?.["minecraft:item"]?.description?.identifier;
  if (id) ourItems.add(id);
}
for (const file of listJson(path.join(BP, "entities"))) {
  const desc = readJson(path.join(BP, "entities", file))?.["minecraft:entity"]?.description;
  if (desc?.identifier && desc.is_spawnable) ourItems.add(`${desc.identifier}_spawn_egg`);
}

// 材料の組み合わせがまったく同じ shapeless レシピは、作業台でどちらか一方しか出せない。
// 既存ぶんに積み残しがあるので、落とさず警告にとどめる。
const byIngredients = new Map();

for (const file of listJson(path.join(BP, "recipes"))) {
  const json = readJson(path.join(BP, "recipes", file));
  const recipe = json?.["minecraft:recipe_shapeless"] ?? json?.["minecraft:recipe_shaped"];
  if (!recipe) {
    fail(`recipes/${file}: recipe_shapeless / recipe_shaped のどちらでもない`);
    continue;
  }
  const result = recipe.result?.item;
  if (typeof result === "string" && result.startsWith("driveworks:") && !ourItems.has(result)) {
    fail(`recipes/${file}: 結果 "${result}" に対応するブロック/アイテムが無い`);
  }
  const ingredients = recipe.ingredients ?? Object.values(recipe.key ?? {});
  if (Array.isArray(ingredients)) {
    if (ingredients.length > 9) {
      fail(`recipes/${file}: 材料が ${ingredients.length} 個ある（作業台は 9 マスまで）`);
    }
    for (const ing of ingredients) {
      const item = ing?.item;
      if (typeof item === "string" && item.startsWith("driveworks:") && !ourItems.has(item)) {
        fail(`recipes/${file}: 材料 "${item}" に対応するブロック/アイテムが無い`);
      }
    }
  }
  // 石切台は同じ材料から選んで作れるので、かぶってよい
  if (json?.["minecraft:recipe_shapeless"] && !recipe.tags?.includes("stonecutter")) {
    const key = ingredients
      .map((i) => (typeof i === "string" ? i : i?.item))
      .sort()
      .join("+");
    if (byIngredients.has(key)) warn(`recipes/${file}: 材料が ${byIngredients.get(key)} と同じ（作業台では片方しか出ない）`);
    else byIngredients.set(key, file);
  }
}

// ---- 7b. クリエイティブ欄のグループ定義 --------------------------------------
//
// 「カタログには書いたのにメニューでまとまらない」を静的に潰すための検査。
// v1.1.0 では全ブロックの menu_category が "items" のままで、
// カタログ側の category_name と食い違っていたためグループが出なかった。

{
  const catalogPath = path.join(BP, "item_catalog", "crafting_item_catalog.json");
  if (fs.existsSync(catalogPath)) {
    const catalog = readJson(catalogPath);

    /** 識別子 → その定義が申告している menu_category.category */
    const categoryOf = new Map();
    for (const [dir, root] of [
      ["blocks", "minecraft:block"],
      ["items", "minecraft:item"],
    ]) {
      for (const file of listJson(path.join(BP, dir))) {
        const desc = readJson(path.join(BP, dir, file))?.[root]?.description;
        if (!desc?.identifier) continue;
        categoryOf.set(desc.identifier, desc.menu_category?.category ?? "items");
      }
    }

    const listed = new Set();
    for (const category of catalog?.["minecraft:crafting_items_catalog"]?.categories ?? []) {
      const categoryName = category.category_name;
      for (const group of category.groups ?? []) {
        const groupName = group.group_identifier?.name;
        // グループの表示名は「グループ名そのもの」が翻訳キーになる
        if (groupName) needKey(groupName, "item_catalog");

        const icon = group.group_identifier?.icon;
        if (icon && !categoryOf.has(icon)) {
          fail(`item_catalog: アイコンの "${icon}" に対応する定義が無い`);
        }

        for (const id of group.items ?? []) {
          listed.add(id);
          if (!categoryOf.has(id)) {
            fail(`item_catalog: "${id}" に対応するブロック/アイテム定義が無い`);
            continue;
          }
          if (categoryOf.get(id) !== categoryName) {
            fail(
              `item_catalog: "${id}" の menu_category.category (${categoryOf.get(id)}) が ` +
                `グループのカテゴリー (${categoryName}) と違う`
            );
          }
        }
      }
    }

    // 新しく足したブロックをカタログに入れ忘れると、そこだけ野良で散らばる
    for (const id of categoryOf.keys()) {
      if (!listed.has(id)) fail(`item_catalog: "${id}" がどのグループにも入っていない`);
    }
  }
}

// ---- 8. スクリプトが使う翻訳キー --------------------------------------------

{
  const used = new Set();
  walk(path.join(BP, "scripts"), (file) => {
    if (!file.endsWith(".js")) return;
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(/["'](driveworks\.[A-Za-z0-9_.]+)["']/g)) used.add(m[1]);
    // `driveworks.msg.belt.dir_${next}` のような動的キーは接頭辞だけ拾って除外する
    for (const m of text.matchAll(/`(driveworks\.[A-Za-z0-9_.]*)\$\{/g)) {
      for (const key of [...used]) {
        if (key.startsWith(m[1])) used.delete(key);
      }
    }
  });
  for (const key of used) needKey(key, "scripts");
}

// ---- 10. manifest のバージョン ----------------------------------------------

{
  const bpManifest = readJson(path.join(BP, "manifest.json"));
  const rpManifest = readJson(path.join(RP, "manifest.json"));
  const versions = new Map();
  const record = (label, v) => versions.set(label, JSON.stringify(v));

  if (bpManifest) {
    record("BP header", bpManifest.header?.version);
    for (const mod of bpManifest.modules ?? []) record(`BP module(${mod.type})`, mod.version);
    for (const dep of bpManifest.dependencies ?? []) {
      if (dep.uuid) record("BP dependency(RP)", dep.version);
    }
  }
  if (rpManifest) {
    record("RP header", rpManifest.header?.version);
    for (const mod of rpManifest.modules ?? []) record(`RP module(${mod.type})`, mod.version);
  }

  if (new Set(versions.values()).size > 1) {
    fail(`manifest のバージョンが揃っていない: ${[...versions].map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }

  // RP が BP の依存 UUID と一致しているか
  const rpUuid = rpManifest?.header?.uuid;
  const depUuid = (bpManifest?.dependencies ?? []).find((d) => d.uuid)?.uuid;
  if (rpUuid && depUuid && rpUuid !== depUuid) {
    fail(`BP の依存 UUID (${depUuid}) が RP の header.uuid (${rpUuid}) と違う`);
  }

  const expected = (bpManifest?.header?.version ?? []).join(".");
  for (const pack of [BP, RP]) {
    for (const file of fs.readdirSync(path.join(pack, "texts"))) {
      if (!file.endsWith(".lang")) continue;
      const text = fs.readFileSync(path.join(pack, "texts", file), "utf8");
      const m = text.match(/^pack\.name=.*?v(\d+\.\d+\.\d+)/m);
      if (m && m[1] !== expected) {
        fail(`${path.basename(pack)}/texts/${file}: pack.name の v${m[1]} が manifest の ${expected} と違う`);
      }
    }
  }
}

// ---- 11. 画面に出る文字は日本語と ASCII だけ --------------------------------
// Minecraft のフォントに無い文字は □ になり、エラーも警告も出ない（v2.7.0 でゴーグルの ⚡ や全角括弧を直した）。
// かな・和文の句読点（U+3000〜30FF）と漢字は出る。※ … ← ▶ ⚡ のような記号や全角英数・括弧は出ない。

{
  const unsafe = /[^\t\x20-\x7e　-ヿ一-鿿§]/u;
  const check = (where, text) => {
    const m = unsafe.exec(text);
    if (m) fail(`${where}: 画面で □ になる文字 "${m[0]}" (U+${m[0].codePointAt(0).toString(16).toUpperCase()})`);
  };
  for (const pack of [BP, RP]) {
    for (const file of fs.readdirSync(path.join(pack, "texts"))) {
      if (!file.endsWith(".lang")) continue;
      fs.readFileSync(path.join(pack, "texts", file), "utf8").split(/\r?\n/).forEach((line, i) => {
        if (!line.startsWith("#")) check(`${path.basename(pack)}/texts/${file}:${i + 1}`, line);
      });
    }
  }
  // スクリプトはコメントとログ（console.*）を除いた行
  walk(path.join(BP, "scripts"), (file) => {
    if (!file.endsWith(".js")) return;
    fs.readFileSync(file, "utf8").split(/\r?\n/).forEach((line, i) => {
      const code = line.trim();
      if (/^(\*|\/\/|\/\*)/.test(code) || code.includes("console.")) return;
      check(`scripts/${path.basename(file)}:${i + 1}`, code.replace(/\s\/\/.*$/, ""));
    });
  });
}

// ---- 結果 -------------------------------------------------------------------

console.log(`checked ${jsonCount} json files`);
if (warnings.length) {
  for (const w of warnings) console.warn("  ! " + w);
  console.warn(`${warnings.length} warning(s)`);
}
if (problems.length === 0) {
  console.log("OK: 静的チェックはすべて通過");
} else {
  for (const p of problems) console.error("  x " + p);
  console.error(`${problems.length} problem(s)`);
  process.exit(1);
}
