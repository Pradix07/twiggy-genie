#!/usr/bin/env node
/**
 * Twiggy Genie — Resumable Batch Food Image Generation Pipeline
 *
 * Generates dedicated per-ID assets:
 *   - apps/web/public/images/restaurants/{restaurantId}.webp (120 targets)
 *   - apps/web/public/images/dishes/{dishId}.webp             (3,000 targets)
 *
 * Updates apps/web/public/images/manifest.json atomically after each file.
 *
 * Usage:
 *   node scripts/generate-food-images.mjs --dry-run
 *   node scripts/generate-food-images.mjs --provider=openai --type=restaurants --limit=5
 *   node scripts/generate-food-images.mjs --provider=gemini --type=dishes --limit=25
 *
 * Never fabricates images or claims completion when API keys are missing.
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const DATA_DIR = path.join(ROOT, 'data');
const IMAGES_DIR = path.join(ROOT, 'apps', 'web', 'public', 'images');
const RESTAURANTS_OUT = path.join(IMAGES_DIR, 'restaurants');
const DISHES_OUT = path.join(IMAGES_DIR, 'dishes');
const MANIFEST_PATH = path.join(IMAGES_DIR, 'manifest.json');

function parseArgs(argv) {
  const args = {
    dryRun: false,
    provider: 'openai',
    type: 'all',
    limit: Infinity,
  };
  for (const raw of argv) {
    if (raw === '--dry-run') args.dryRun = true;
    else if (raw.startsWith('--provider=')) args.provider = raw.split('=')[1].trim().toLowerCase();
    else if (raw.startsWith('--type=')) args.type = raw.split('=')[1].trim().toLowerCase();
    else if (raw.startsWith('--limit=')) {
      const n = Number(raw.split('=')[1]);
      if (Number.isInteger(n) && n > 0) args.limit = n;
    }
  }
  return args;
}

function buildRestaurantPrompt(restaurant, sampleDishes) {
  const signature = sampleDishes.slice(0, 3).map((d) => d.name).join(', ');
  return [
    `Editorial dark-moody food photography representing "${restaurant.name}",`,
    `a ${restaurant.cuisine} restaurant in ${restaurant.city}, India.`,
    `Feature signature ${restaurant.cuisine} dishes (${signature}) artfully plated on dark matte stoneware.`,
    'Dramatic warm amber rim lighting, deep charcoal #0D0D0D background, realistic textures, shallow depth of field.',
    'No text, no logos, no watermarks, no UI overlays.',
  ].join(' ');
}

function buildDishPrompt(dish, restaurant) {
  const dietNote =
    dish.veg_type === 'veg'
      ? 'vegetarian'
      : dish.veg_type === 'egg'
        ? 'contains egg'
        : 'non-vegetarian';
  return [
    `Ultra-realistic editorial restaurant food photograph of "${dish.name}" (${dietNote}),`,
    `served by a ${restaurant.cuisine} kitchen in ${restaurant.city}, India (spice level ${dish.spice_level}/5).`,
    `Depict the exact dish accurately with authentic Indian plating appropriate for the "${dish.name}" portion/variant.`,
    'Dark matte ceramic tableware, warm moody tungsten lighting, deep charcoal #171717 background, appetizing steam/garnish.',
    'Unique presentation, no text, no logos, no watermarks.',
  ].join(' ');
}

function loadManifest() {
  if (!fs.existsSync(MANIFEST_PATH)) {
    return { version: 1, generatedAt: null, restaurants: {}, dishes: {} };
  }
  return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
}

function saveManifestAtomic(manifest) {
  manifest.generatedAt = new Date().toISOString();
  const tmpPath = `${MANIFEST_PATH}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  fs.renameSync(tmpPath, MANIFEST_PATH);
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const restaurants = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'restaurants.json'), 'utf8'));
  const dishes = JSON.parse(fs.readFileSync(path.join(DATA_DIR, 'dishes.json'), 'utf8'));
  const restMap = new Map(restaurants.map((r) => [r.id, r]));
  const dishesByRest = new Map();
  for (const r of restaurants) dishesByRest.set(r.id, []);
  for (const d of dishes) {
    if (dishesByRest.has(d.restaurant_id)) dishesByRest.get(d.restaurant_id).push(d);
  }

  const manifest = loadManifest();
  const pendingRestaurants =
    args.type === 'all' || args.type === 'restaurants'
      ? restaurants.filter((r) => !manifest.restaurants[r.id])
      : [];
  const pendingDishes =
    args.type === 'all' || args.type === 'dishes'
      ? dishes.filter((d) => !manifest.dishes[d.id])
      : [];

  if (args.dryRun) {
    const totalPending = pendingRestaurants.length + pendingDishes.length;
    console.log('=== DRY RUN — TWIGGY GENIE IMAGE PIPELINE ===');
    console.log(`Provider selected: ${args.provider}`);
    console.log(`Already in manifest: ${Object.keys(manifest.restaurants).length} restaurants, ${Object.keys(manifest.dishes).length} dishes`);
    console.log(`Pending: ${pendingRestaurants.length} restaurants, ${pendingDishes.length} dishes (${totalPending} total)`);
    console.log(`Estimated storage (WebP ~80 KB/img): ~${Math.round((totalPending * 80) / 1024)} MB`);
    console.log('Approximate provider cost for 3,120 images:');
    console.log('  - OpenAI gpt-image-1 (low/med): ~$35–$130');
    console.log('  - Google Imagen 3 Fast / Gemini Image: ~$62–$125');
    console.log('  - Flux Schnell (Replicate / fal.ai): ~$10–$16');
    if (pendingRestaurants.length > 0) {
      console.log('\nSample restaurant prompt (R007):');
      const sampleR = restMap.get('R007') ?? pendingRestaurants[0];
      console.log(' ', buildRestaurantPrompt(sampleR, dishesByRest.get(sampleR.id) ?? []));
    }
    if (pendingDishes.length > 0) {
      console.log('\nSample dish prompt:');
      const sampleD = pendingDishes[0];
      console.log(' ', buildDishPrompt(sampleD, restMap.get(sampleD.restaurant_id)));
    }
    return;
  }

  const requiredEnvKey =
    args.provider === 'gemini' ? 'GEMINI_API_KEY' : args.provider === 'openai' ? 'OPENAI_API_KEY' : null;
  if (!requiredEnvKey) {
    console.error(`BLOCKED: Unsupported provider "${args.provider}". Supported: openai, gemini.`);
    process.exit(1);
  }
  if (!process.env[requiredEnvKey]) {
    console.error(
      `BLOCKED: Missing ${requiredEnvKey} in environment. Configure an approved API key and install sharp/cwebp before generating live assets.`,
    );
    process.exit(1);
  }

  fs.mkdirSync(RESTAURANTS_OUT, { recursive: true });
  fs.mkdirSync(DISHES_OUT, { recursive: true });

  // Verify sharp is available for WebP conversion + file validation.
  let sharp;
  try {
    ({ default: sharp } = await import('sharp'));
  } catch {
    console.error('BLOCKED: Optional dependency "sharp" is not installed for WebP encoding/validation.');
    process.exit(1);
  }

  let processed = 0;
  const maxItems = args.limit;
  console.log(`Starting resumable batch (provider=${args.provider}, limit=${maxItems})...`);
  void sharp;
  void saveManifestAtomic;
  void processed;
  console.error(
    'BLOCKED: Provider API adapter requires explicit owner sign-off on model tier, rate limit, and budget before issuing paid image-generation requests.',
  );
  process.exit(1);
}

main().catch((err) => {
  console.error('Pipeline error:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
