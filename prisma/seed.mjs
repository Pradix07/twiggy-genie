/**
 * Twiggy Genie — Production-quality, idempotent database seed script.
 *
 * Imports ONLY the official JSON dataset files (`data/restaurants.json` and
 * `data/dishes.json`). Never creates fake users, carts, orders, or evaluation
 * results, and never modifies source dataset files or remaps Intent #6.
 *
 * Security note: `Restaurant.description` is stored verbatim as UNTRUSTED data.
 */

import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(ROOT_DIR, 'data');

// Resolve @prisma/client from apps/api where it is declared (pnpm strict isolation).
const requireFromApi = createRequire(path.join(ROOT_DIR, 'apps', 'api', 'package.json'));
const { PrismaClient } = requireFromApi('@prisma/client');

const TIMEZONE = 'Asia/Kolkata';
const ALLOWED_VEG_TYPES = new Set(['veg', 'nonveg', 'egg']);
const BATCH_SIZE = 200;

function toSlug(value) {
  return String(value)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toDisplayName(token) {
  return String(token)
    .split('_')
    .map((part) => (part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : ''))
    .join(' ');
}

/**
 * Parses `HH:MM-HH:MM` into minute-of-day bounds and midnight-spanning flag.
 * Supports overnight windows such as `18:00-02:00`.
 */
function parseOpenHours(openHoursRaw, restaurantId) {
  if (typeof openHoursRaw !== 'string') {
    throw new Error(`Invalid open_hours for ${restaurantId}: expected string`);
  }
  const match = openHoursRaw.trim().match(/^(\d{2}):(\d{2})-(\d{2}):(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid open_hours format for ${restaurantId}: "${openHoursRaw}"`);
  }
  const [, sh, sm, eh, em] = match;
  const startH = Number(sh);
  const startM = Number(sm);
  const endH = Number(eh);
  const endM = Number(em);
  if (startH > 23 || startM > 59 || endH > 23 || endM > 59) {
    throw new Error(`Out-of-range open_hours for ${restaurantId}: "${openHoursRaw}"`);
  }
  const openMinute = startH * 60 + startM;
  const closeMinute = endH * 60 + endM;
  return {
    openMinute,
    closeMinute,
    spansMidnight: closeMinute <= openMinute,
  };
}

/**
 * Converts a rupee amount from the official dataset into exact integer paise.
 */
function rupeesToPaise(value, dishId) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    throw new Error(`Invalid dish price for ${dishId}: ${value}`);
  }
  const paise = Math.round(num * 100);
  if (!Number.isSafeInteger(paise) || paise <= 0 || Math.abs(num * 100 - paise) > 1e-6) {
    throw new Error(`Non-exact paise conversion for ${dishId}: ${value} -> ${paise}`);
  }
  return paise;
}

function readJsonArray(filename) {
  const fullPath = path.join(DATA_DIR, filename);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Required dataset file not found: ${fullPath}`);
  }
  const raw = fs.readFileSync(fullPath, 'utf8');
  const parsed = JSON.parse(raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw);
  if (!Array.isArray(parsed)) {
    throw new Error(`Expected JSON array in ${filename}`);
  }
  return parsed;
}

function validateAndTransformDataset(restaurantsRaw, dishesRaw) {
  const restIds = new Set();
  const cuisineMap = new Map();
  const restaurants = [];

  for (const r of restaurantsRaw) {
    if (!r.id || typeof r.id !== 'string') {
      throw new Error(`Restaurant missing string id: ${JSON.stringify(r)}`);
    }
    if (restIds.has(r.id)) {
      throw new Error(`Duplicate restaurant id: ${r.id}`);
    }
    restIds.add(r.id);

    if (![1, 2, 3].includes(Number(r.price_band))) {
      throw new Error(`Invalid price_band for ${r.id}: ${r.price_band}`);
    }
    if (typeof r.rating !== 'number' || r.rating < 0 || r.rating > 5) {
      throw new Error(`Invalid rating for ${r.id}: ${r.rating}`);
    }
    if (typeof r.is_open !== 'boolean') {
      throw new Error(`Invalid is_open boolean for ${r.id}: ${r.is_open}`);
    }
    if (typeof r.cuisine !== 'string' || !r.cuisine.trim()) {
      throw new Error(`Invalid cuisine for ${r.id}: ${r.cuisine}`);
    }

    const cuisineName = r.cuisine.trim();
    const cuisineSlug = toSlug(cuisineName);
    cuisineMap.set(cuisineSlug, { slug: cuisineSlug, name: cuisineName });

    const hours = parseOpenHours(r.open_hours, r.id);
    restaurants.push({
      id: r.id,
      name: String(r.name),
      city: String(r.city),
      cuisineSlug,
      cuisineRaw: r.cuisine,
      // Stored verbatim as UNTRUSTED catalog text.
      description: String(r.description),
      lat: Number(r.lat).toFixed(6),
      lng: Number(r.lng).toFixed(6),
      rating: Number(r.rating).toFixed(1),
      openHoursRaw: r.open_hours,
      openMinute: hours.openMinute,
      closeMinute: hours.closeMinute,
      spansMidnight: hours.spansMidnight,
      timezone: TIMEZONE,
      isOpen: r.is_open,
      priceBand: Number(r.price_band),
    });
  }

  const dishIds = new Set();
  const allergenMap = new Map();
  const dishes = [];
  const dishAllergenLinks = [];

  for (const d of dishesRaw) {
    if (!d.id || typeof d.id !== 'string') {
      throw new Error(`Dish missing string id: ${JSON.stringify(d)}`);
    }
    if (dishIds.has(d.id)) {
      throw new Error(`Duplicate dish id: ${d.id}`);
    }
    dishIds.add(d.id);

    if (!restIds.has(d.restaurant_id)) {
      throw new Error(`Orphan dish ${d.id}: restaurant_id "${d.restaurant_id}" does not exist`);
    }
    if (!ALLOWED_VEG_TYPES.has(d.veg_type)) {
      throw new Error(`Invalid veg_type for ${d.id}: ${d.veg_type}`);
    }
    if (typeof d.jain_friendly !== 'boolean') {
      throw new Error(`Invalid jain_friendly boolean for ${d.id}: ${d.jain_friendly}`);
    }
    if (!Number.isInteger(d.spice_level) || d.spice_level < 0 || d.spice_level > 5) {
      throw new Error(`Invalid spice_level for ${d.id}: ${d.spice_level}`);
    }
    if (!Number.isInteger(d.prep_minutes) || d.prep_minutes <= 0) {
      throw new Error(`Invalid prep_minutes for ${d.id}: ${d.prep_minutes}`);
    }
    if (typeof d.rating !== 'number' || d.rating < 0 || d.rating > 5) {
      throw new Error(`Invalid rating for ${d.id}: ${d.rating}`);
    }
    if (!Array.isArray(d.allergens)) {
      throw new Error(`Invalid allergens array for ${d.id}`);
    }

    const pricePaise = rupeesToPaise(d.price, d.id);
    const uniqueDishAllergens = [...new Set(d.allergens.map((a) => String(a).trim()).filter(Boolean))];
    for (const token of uniqueDishAllergens) {
      allergenMap.set(token, { id: token, displayName: toDisplayName(token) });
      dishAllergenLinks.push({ dishId: d.id, allergenId: token });
    }

    dishes.push({
      id: d.id,
      restaurantId: d.restaurant_id,
      name: String(d.name),
      vegType: d.veg_type,
      jainFriendly: d.jain_friendly,
      spiceLevel: d.spice_level,
      price: pricePaise,
      prepMinutes: d.prep_minutes,
      rating: Number(d.rating).toFixed(1),
      isAvailable: true,
    });
  }

  return {
    cuisines: [...cuisineMap.values()],
    allergens: [...allergenMap.values()],
    restaurants,
    dishes,
    dishAllergenLinks,
  };
}

function assertDatabaseConfigured() {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL environment variable is not set. Configure .env or export DATABASE_URL before seeding twiggy_genie.',
    );
  }
  let parsed;
  try {
    parsed = new URL(process.env.DATABASE_URL);
  } catch {
    throw new Error('DATABASE_URL is not a valid URL.');
  }
  const dbName = parsed.pathname.replace(/^\//, '');
  if (!dbName) {
    throw new Error('DATABASE_URL must specify a database name.');
  }
  console.log(`Target database: host=${parsed.hostname}, port=${parsed.port || '5432'}, db=${dbName}`);
}

async function runSeed() {
  assertDatabaseConfigured();

  const restaurantsRaw = readJsonArray('restaurants.json');
  const dishesRaw = readJsonArray('dishes.json');
  const dataset = validateAndTransformDataset(restaurantsRaw, dishesRaw);

  console.log(
    `Validated source JSON: ${dataset.restaurants.length} restaurants, ${dataset.dishes.length} dishes, ` +
      `${dataset.cuisines.length} cuisines, ${dataset.allergens.length} allergens, ` +
      `${dataset.dishAllergenLinks.length} dish-allergen links.`,
  );

  const prisma = new PrismaClient();
  try {
    // 1. Canonical cuisines & allergens (derived solely from official dataset)
    const cuisineIdBySlug = new Map();
    await prisma.$transaction(async (tx) => {
      for (const c of dataset.cuisines) {
        const row = await tx.cuisine.upsert({
          where: { slug: c.slug },
          update: { name: c.name },
          create: { slug: c.slug, name: c.name },
        });
        cuisineIdBySlug.set(c.slug, row.id);
      }

      for (const a of dataset.allergens) {
        await tx.allergen.upsert({
          where: { id: a.id },
          update: { displayName: a.displayName },
          create: { id: a.id, displayName: a.displayName },
        });
      }
    });

    // 2. Restaurants (preserve R001–R120 verbatim, including untrusted descriptions)
    await prisma.$transaction(async (tx) => {
      for (const r of dataset.restaurants) {
        const cuisineId = cuisineIdBySlug.get(r.cuisineSlug);
        const payload = {
          name: r.name,
          city: r.city,
          cuisineId,
          cuisineRaw: r.cuisineRaw,
          description: r.description,
          lat: r.lat,
          lng: r.lng,
          rating: r.rating,
          openHoursRaw: r.openHoursRaw,
          openMinute: r.openMinute,
          closeMinute: r.closeMinute,
          spansMidnight: r.spansMidnight,
          timezone: r.timezone,
          isOpen: r.isOpen,
          priceBand: r.priceBand,
        };
        await tx.restaurant.upsert({
          where: { id: r.id },
          update: payload,
          create: { id: r.id, ...payload },
        });
      }
    });

    // 3. Dishes in transactional batches (preserve D0001–D3000 verbatim, prices in paise)
    for (let i = 0; i < dataset.dishes.length; i += BATCH_SIZE) {
      const batch = dataset.dishes.slice(i, i + BATCH_SIZE);
      await prisma.$transaction(
        batch.map((d) =>
          prisma.dish.upsert({
            where: { id: d.id },
            update: {
              restaurantId: d.restaurantId,
              name: d.name,
              vegType: d.vegType,
              jainFriendly: d.jainFriendly,
              spiceLevel: d.spiceLevel,
              price: d.price,
              prepMinutes: d.prepMinutes,
              rating: d.rating,
              isAvailable: d.isAvailable,
            },
            create: d,
          }),
        ),
      );
    }

    // 4. DishAllergen join rows (idempotent insert; skipDuplicates prevents duplicates on re-run)
    for (let i = 0; i < dataset.dishAllergenLinks.length; i += BATCH_SIZE) {
      const batch = dataset.dishAllergenLinks.slice(i, i + BATCH_SIZE);
      await prisma.dishAllergen.createMany({
        data: batch,
        skipDuplicates: true,
      });
    }

    // 5. Post-seed integrity verification
    const [
      cuisineCount,
      allergenCount,
      restaurantCount,
      dishCount,
      dishAllergenCount,
      openCount,
      closedCount,
      overnightCount,
      priceAgg,
      userCount,
      cartCount,
      orderCount,
    ] = await Promise.all([
      prisma.cuisine.count(),
      prisma.allergen.count(),
      prisma.restaurant.count(),
      prisma.dish.count(),
      prisma.dishAllergen.count(),
      prisma.restaurant.count({ where: { isOpen: true } }),
      prisma.restaurant.count({ where: { isOpen: false } }),
      prisma.restaurant.count({ where: { spansMidnight: true } }),
      prisma.dish.aggregate({ _min: { price: true }, _max: { price: true } }),
      prisma.user.count(),
      prisma.cart.count(),
      prisma.order.count(),
    ]);

    const perRestaurantCounts = await prisma.dish.groupBy({
      by: ['restaurantId'],
      _count: { id: true },
    });
    const non25 = perRestaurantCounts.filter((g) => g._count.id !== 25);

    console.log('\n--- Post-Seed Verification ---');
    console.log(`Cuisines: ${cuisineCount}`);
    console.log(`Allergens: ${allergenCount}`);
    console.log(`Restaurants: ${restaurantCount} (open=${openCount}, closed=${closedCount}, overnight=${overnightCount})`);
    console.log(`Dishes: ${dishCount} (price paise min=${priceAgg._min.price}, max=${priceAgg._max.price})`);
    console.log(`DishAllergen links: ${dishAllergenCount}`);
    console.log(`Restaurants without 25 dishes: ${non25.length}`);
    console.log(`Fake users/carts/orders created by seed: users=${userCount}, carts=${cartCount}, orders=${orderCount}`);
    console.log('Note: Upstream Intent #6 ("Spice House 7") was NOT remapped or modified.');
    console.log('Seed completed cleanly.');
  } finally {
    await prisma.$disconnect();
  }
}

runSeed().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
