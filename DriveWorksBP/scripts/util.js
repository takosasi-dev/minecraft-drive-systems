/**
 * 共通ユーティリティ — 方位・座標・レッドストーン強度・固体判定。
 *
 * 名前空間はすべて `driveworks:` で統一している
 * （identifier・カスタムコンポーネント名・動的プロパティのプレフィックス）。
 */

/** 全 6 面。 */
export const FACES = ["down", "up", "north", "south", "west", "east"];


/** 水平 4 方位。 */
export const HORIZONTAL = ["north", "south", "west", "east"];

/** 各面の反対側。 */
export const OPPOSITE = {
  down: "up",
  up: "down",
  north: "south",
  south: "north",
  west: "east",
  east: "west",
};

/** 面 → 相対座標。Minecraft の north は -Z、west は -X。 */
export const OFFSET = {
  down: { x: 0, y: -1, z: 0 },
  up: { x: 0, y: 1, z: 0 },
  north: { x: 0, y: 0, z: -1 },
  south: { x: 0, y: 0, z: 1 },
  west: { x: -1, y: 0, z: 0 },
  east: { x: 1, y: 0, z: 0 },
};

/** 「その方向を向いて立ったときの右手側」。門の幅方向・扉のヒンジ側に使う。 */
export const RIGHT_OF = { north: "east", east: "south", south: "west", west: "north" };

/** ブロックを一意に指すキー（動的プロパティのキーにもそのまま使う）。 */
export function blockKey(dimensionId, loc) {
  return `${dimensionId}|${Math.floor(loc.x)}|${Math.floor(loc.y)}|${Math.floor(loc.z)}`;
}

/** blockKey() の逆変換。壊れたキーは undefined。 */
export function parseBlockKey(key) {
  const parts = key.split("|");
  if (parts.length !== 4) return undefined;
  const [dimensionId, x, y, z] = parts;
  const location = { x: Number(x), y: Number(y), z: Number(z) };
  for (const v of [location.x, location.y, location.z]) {
    if (!Number.isFinite(v)) return undefined;
  }
  return { dimensionId, location };
}

/** loc + offset*scale。 */
export function add(loc, offset, scale = 1) {
  return {
    x: loc.x + offset.x * scale,
    y: loc.y + offset.y * scale,
    z: loc.z + offset.z * scale,
  };
}

/**
 * ブロックの水平中心。y は呼び出し側が絶対値で指定する
 * （荷台は 1 つ下、回転台は 1 つ上、といった置き分けをするため）。
 */
export function center(loc, y = loc.y) {
  return { x: Math.floor(loc.x) + 0.5, y, z: Math.floor(loc.z) + 0.5 };
}

/** ワールド外・未ロードチャンクでは undefined。 */
export function blockAt(dimension, loc) {
  try {
    return dimension.getBlock(loc);
  } catch {
    return undefined;
  }
}

/**
 * 「固体ブロックで塞がれている」判定。
 *
 * ベルトの移動先・アームの伸長先・貨物台の行き先など、
 * 仕様書が「固体ブロック（air・水・レッドストーン粉塵などの非固体を除く）」
 * と書いている箇所はすべてここを通す。
 *
 * 未ロード／ワールド外（block === undefined）は「塞がれている」側に倒す。
 * 知らない場所へブロックを置いたりエンティティを送り込んだりしないため。
 */
/**
 * 草花・苗木・キノコと薄い雪。当たり判定が無く、機構が上書きしてよいもの（大判標識も上書きする）。
 * カーペット・ボタン・感圧板は上書きすると黙って壊すので入れない（そこで止まる）。
 */
export const PLANTS = new Set([
  "minecraft:short_grass", "minecraft:tall_grass", "minecraft:fern", "minecraft:large_fern",
  "minecraft:deadbush", "minecraft:short_dry_grass", "minecraft:tall_dry_grass", "minecraft:bush",
  "minecraft:leaf_litter", "minecraft:snow_layer", "minecraft:seagrass",
  "minecraft:dandelion", "minecraft:poppy", "minecraft:blue_orchid", "minecraft:allium",
  "minecraft:azure_bluet", "minecraft:red_tulip", "minecraft:orange_tulip", "minecraft:white_tulip",
  "minecraft:pink_tulip", "minecraft:oxeye_daisy", "minecraft:cornflower", "minecraft:lily_of_the_valley",
  "minecraft:sunflower", "minecraft:lilac", "minecraft:rose_bush", "minecraft:peony",
  "minecraft:pink_petals", "minecraft:wildflowers", "minecraft:torchflower",
  "minecraft:oak_sapling", "minecraft:spruce_sapling", "minecraft:birch_sapling", "minecraft:jungle_sapling",
  "minecraft:acacia_sapling", "minecraft:dark_oak_sapling", "minecraft:cherry_sapling", "minecraft:pale_oak_sapling",
  "minecraft:brown_mushroom", "minecraft:red_mushroom",
  "minecraft:crimson_roots", "minecraft:warped_roots", "minecraft:nether_sprouts",
]);

/**
 * 通れるもの。@minecraft/server 2.0.0 の Block に isSolid は無い（実験版だけ）ので、
 * ここに無いものは全部「ふさがっている」になる。
 */
const NON_SOLID = new Set([
  ...PLANTS,
  "minecraft:air",
  "minecraft:water",
  "minecraft:flowing_water",
  "minecraft:lava",
  "minecraft:flowing_lava",
  "minecraft:redstone_wire",
  "minecraft:torch",
  "minecraft:redstone_torch",
  "minecraft:unlit_redstone_torch",
  "minecraft:soul_torch",
  "minecraft:rail",
  "minecraft:golden_rail",
  "minecraft:detector_rail",
  "minecraft:activator_rail",
  "minecraft:lever",
  "minecraft:tripwire",
  "minecraft:tripwire_hook",
  "minecraft:short_grass",
  "minecraft:tall_grass",
  "minecraft:fern",
  "minecraft:snow_layer",
  "minecraft:vine",
  "minecraft:ladder",
  "minecraft:light_block",
  "minecraft:structure_void",
]);

/** 機構をそこで止めるための目印ブロック。 */
export const END_STOP_ID = "driveworks:end_stop";

export function isEndStop(block) {
  return !!block && block.typeId === END_STOP_ID;
}

export function isPassable(block) {
  if (!block) return false;
  // 当たり判定を持たない薄板だが、機構にとっては「壁」として扱う。
  if (isEndStop(block)) return false;
  try {
    if (block.isAir || block.isLiquid) return true;
  } catch {
    return false;
  }
  return NON_SOLID.has(block.typeId);
}

/**
 * 機構がブロックを置いて上書きしてよいマス（空気・液体・草花）。
 * 松明・レール・レバー・レッドストーン・はしごは通れるが、上書きすると黙って壊すので含めない（アームやロープはそこで止まる）。
 */
export function canOverwrite(block) {
  if (!block || isEndStop(block)) return false;
  try {
    if (block.isAir || block.isLiquid) return true;
  } catch {
    return false;
  }
  return PLANTS.has(block.typeId);
}

/** isPassable の逆。読みやすさのためだけに用意している。 */
export function isSolidBlock(block) {
  return !isPassable(block);
}

/**
 * 「他の機構が動かしてはいけない driveworks ブロック」か。
 *
 * このアドオンの設定・進行状態は座標をキーにして持っている（store.js）。
 * gate_panel や crane_segment のような部材も、親ブロックが座標から場所を
 * 割り出して触るので、勝手に動かされると管理データと現物がずれる。
 *
 * 判定は**許可リストの裏返し**にしてある。座標に紐づく持ち物が無いブロックだけを
 * ここに並べ、それ以外は全部「動かせない」と答える。
 * 新しい機構を足したときに、うっかり運べてしまう側へ倒れないようにするため。
 *
 * 使っているのは貨物エレベーター（lift.js）だけ。
 * メガピストンは仕様書 13 章が「この組み合わせは v1 では保証しない・対策は行わない」と
 * 明記しているので、あえて通していない（README 5 章の既知の制約）。
 */
const RELOCATABLE_DRIVEWORKS_IDS = new Set([
  "driveworks:belt",
  "driveworks:belt_incline",
  "driveworks:belt_splitter",
  "driveworks:gear_controller",
]);

export function isCoordinateBound(block) {
  if (!block) return false;
  const typeId = block.typeId;
  if (!typeId.startsWith("driveworks:")) return false;
  return !RELOCATABLE_DRIVEWORKS_IDS.has(typeId);
}

/** 空気そのものか（門パネルの再設置判定など「air 以外なら不可」の箇所で使う）。 */
export function isAir(block) {
  try {
    return !!block && block.isAir;
  } catch {
    return false;
  }
}

/** 隣接ブロック。ワールド外・未ロードチャンクでは undefined。 */
export function neighborBlock(block, face) {
  try {
    return block.offset(OFFSET[face]);
  } catch {
    return undefined;
  }
}

/**
 * そのブロックに届いているレッドストーン強度（0〜15）。
 *
 * 自分自身の `getRedstonePower()` だけでは、レバーやダストからの入力を
 * 取りこぼすことがある（実機で判明）。レッドストーン拡張アドオンの
 * `powerFrom()` と同じく、**隣接 6 面のブロックの電力も読んで最大値を採る**。
 *
 * バニラの固体ブロックは、与えられた電力を getRedstonePower() から
 * 減衰なしでそのまま返す。ダスト・レバー・レッドストーンブロックも同様なので、
 * これで「隣に電気が来ている」を検出できる。
 *
 * driveworks: のブロックは電力を出力しないので、隣が自作ブロックのときは 0 として扱う
 * （自分の出力を読み返して自己保持する事故を構造的に起こさないため）。
 *
 * 副作用として、真横を通り過ぎるだけのダストでも反応する。
 * バニラのピストンより少しだけ敏感になるが、動かないよりは扱いやすい。
 */
/**
 * ponytail: 6 面走査そのものは残している。カスタムブロックは自分の電力を読めない
 * （README 3.7）ので面を見るしかなく、Bedrock にはレッドストーン変化のイベントが
 * 無いため「遅れないキャッシュ」が作れない。結果をキャッシュすると、その間ぶんだけ
 * 機構の反応が遅れる。呼び出す側で先に打ち切る（belt.js / gate.js）ほうを採った。
 */
export function redstonePowerAt(block, options) {
  // limits:false で「開き切った」出力を無視する。扉・門どうしが隣り合ったときに
  // 互いの出力を読み合って永久に開きっぱなしになるのを防ぐため（swing.js / gate.js）。
  const readLimits = options?.limits !== false;
  let best = 0;

  try {
    const own = block.getRedstonePower();
    if (typeof own === "number") best = own;
  } catch {
    /* 自分の値が読めない環境でも隣接から拾う */
  }

  for (const face of FACES) {
    if (best >= 15) break;
    const nb = neighborBlock(block, face);
    if (!nb) continue;

    if (nb.typeId.startsWith("driveworks:")) {
      // 自作ブロックは基本的に電力を出さない。
      // 例外は「出力を持つブロック」で、必ずステートを持たせてある。
      //   driveworks:on   … センサー類の出力
      //   driveworks:done … 扉・門が開き切ったことを知らせるリミットスイッチ
      // getRedstonePower() にフォールバックすると、自分が与えた電力を読み返して
      // 永久ラッチするので、ステートだけを見る。
      try {
        if (nb.permutation.getState("driveworks:on") === true) best = 15;
        else if (readLimits && nb.permutation.getState("driveworks:done") === true) best = 15;
      } catch {
        /* ステートが無ければ 0 のまま */
      }
      continue;
    }

    // 空気は電力を持たない。隣 6 面のほとんどは空気なので、
    // ここで弾くとネイティブ呼び出しが目に見えて減る（挙動は変わらない）。
    if (nb.typeId === "minecraft:air") continue;

    try {
      const p = nb.getRedstonePower();
      if (typeof p === "number" && p > best) best = p;
    } catch {
      /* 読めない隣は無視 */
    }
  }

  return Math.max(0, Math.min(15, best));
}

/** 強度 → 速度段階。0 / 1〜7 → 1 / 8〜15 → 2（仕様書 FR-C3・FR-G3・FR-P3 共通）。 */
export function tierFromPower(power) {
  if (power <= 0) return 0;
  return power <= 7 ? 1 : 2;
}

/** プレイヤーか。 */
export function isPlayer(entity) {
  return !!entity && entity.typeId === "minecraft:player";
}

/** 生き物（プレイヤー含む）か。アイテムや矢は含まない。 */
export function isCreature(entity) {
  if (!entity) return false;
  if (isPlayer(entity)) return true;
  const t = entity.typeId;
  if (t === "minecraft:item" || t === "minecraft:xp_orb" || t === "minecraft:arrow") return false;
  return !t.startsWith("driveworks:");
}

/** そのブロック座標にいるエンティティ。API が無い環境では空配列。 */
export function entitiesAt(dimension, loc) {
  try {
    return dimension.getEntitiesAtBlockLocation({
      x: Math.floor(loc.x),
      y: Math.floor(loc.y),
      z: Math.floor(loc.z),
    });
  } catch {
    return [];
  }
}

/**
 * id からエンティティを引く。
 *
 * `world.getEntity()` が使えない環境でも動くよう、失敗したらディメンションの
 * 走査に切り替える（`BlockPermutation.clone()` が実機に無かったのと同様、
 * 版によって API の有無が変わるため。1 度失敗したら以後は走査だけを使う）。
 */
let getEntitySupported = true;

/** 何回続けて見つからなかったら作り直すか（4 tick ごとの評価で 10 回 = 2 秒）。 */
export const RESPAWN_AFTER = 10;
/** blockKey → 続けて見つからなかった回数。 */
const misses = new Map();

/**
 * 読み込み直後は、エンティティがブロックの tick より遅れて出てくることがある。そこで作り直すと古い方が残るので、
 * key の持ち物が RESPAWN_AFTER 回続けて見つからないときだけ true を返す。見つかったら missing=false で呼んで数え直す。
 */
export function missedLongEnough(key, missing) {
  if (!missing) {
    misses.delete(key);
    return false;
  }
  const n = (misses.get(key) ?? 0) + 1;
  if (n < RESPAWN_AFTER) {
    misses.set(key, n);
    return false;
  }
  misses.delete(key);
  return true;
}

/**
 * loc と同じ列（x, z のマス）の高さ y0〜y1 にいる typeId のエンティティ。
 * チャンクの読み込み直後は保存した ID で引けないことがあり、そこで作り直すと古い方が管理外で残る。
 * 作り直す前・消す前にこれで拾い直す（v2.7.1）。
 */
export function entityInColumn(dimension, typeId, loc, y0, y1) {
  const c = center(loc, (y0 + y1) / 2);
  try {
    return dimension
      .getEntities({ type: typeId, location: c, maxDistance: (y1 - y0) / 2 + 1.5 })
      .find(
        (e) =>
          Math.abs(e.location.x - c.x) < 0.6 &&
          Math.abs(e.location.z - c.z) < 0.6 &&
          // 高さも y0〜y1 に絞る（球で探すと、縦に重ねた下のウィンチの荷台まで拾っていた）
          e.location.y > y0 - 0.5 &&
          e.location.y < y1 + 0.5
      );
  } catch {
    return undefined;
  }
}

export function entityById(world, id, dimension, typeId) {
  if (typeof id !== "string") return undefined;

  if (getEntitySupported) {
    try {
      const entity = world.getEntity(id);
      if (entity) return entity;
    } catch {
      getEntitySupported = false;
      console.warn("[driveworks] world.getEntity が使えないので走査に切り替えます");
    }
  }

  if (!dimension || !typeId) return undefined;
  try {
    return dimension.getEntities({ type: typeId }).find((e) => e.id === id);
  } catch {
    return undefined;
  }
}

/** 角度を -180〜180 に畳む（setRotation に渡す用）。 */
export function wrapDegrees(deg) {
  let v = deg % 360;
  if (v > 180) v -= 360;
  if (v < -180) v += 360;
  return v;
}

/** 0〜360 に畳む（エンティティプロパティに渡す用）。 */
export function wrap360(deg) {
  const v = deg % 360;
  return v < 0 ? v + 360 : v;
}

/** プレイヤーの向き（yaw）を水平 4 方位に丸める。 */
export function facingFromYaw(yaw) {
  const y = wrapDegrees(yaw);
  if (y >= -45 && y < 45) return "south";
  if (y >= 45 && y < 135) return "west";
  if (y >= -135 && y < -45) return "east";
  return "north";
}

/**
 * onTick が実際に呼ばれているかの記録（`/scriptevent driveworks:probe` 用）。
 *
 * 「ブロックは置けるのに動かない」ときに、
 * カスタムコンポーネントの tick が回っていないのか、
 * レッドストーンが読めていないのかを実機で切り分けるためのもの。
 * 記録はメモリ上だけで、保存はしない。
 */
const tickLog = new Map();

export function noteTick(typeId, block, tick) {
  tickLog.set(blockKey(block.dimension.id, block.location), { typeId, tick });
}

export function lastTickAt(dimensionId, location) {
  return tickLog.get(blockKey(dimensionId, location));
}

export function tickLogSize() {
  return tickLog.size;
}

/** アクションバー表示（失敗しても支障がないので握りつぶす）。 */
export function actionBar(player, translate, ...withArgs) {
  try {
    player.onScreenDisplay.setActionBar({ translate, with: withArgs.map(String) });
  } catch {
    /* 表示できなくても処理は続ける */
  }
}
