# Dataset Integrity & Complete Food Image Generation Audit

## 1. Executive Summary
- **Total restaurants:** `120` (`R001`–`R120`; matches `restaurants.csv` row count `120`)
- **Total dishes:** `3,000` (`D0001`–`D3000`; matches `dishes.csv` row count `3,000`)
- **Duplicate restaurant IDs:** `0`
- **Duplicate dish IDs:** `0`
- **Orphan `dish.restaurant_id` references:** `0`
- **Restaurants without exactly 25 dishes:** `0`
- **Actual dish-to-official-cuisine mismatches:** **`0`** (zero base dishes appear across multiple cuisines)
- **Jain dietary contradictions:** `0`
- **Missing allergen links (prawn/crab → shellfish, peanut → peanut, egg → egg, dairy → dairy):** `0`
- **Official dataset files modified:** **NONE** (preserved verbatim per India AI Open Round 2 rules and Day 0–1 lock)

## 2. Root Cause of "Suspicious" Restaurant Menus (e.g., `R007`)
All 120 restaurants have 25 dishes drawn **100% consistently** from their **official `cuisine` field**:
- `South Indian` (18 restaurants): `Mysore Masala Dosa`, `Rava Upma`, `Masala Dosa`, `Medu Vada`, `Lemon Rice`, `Chettinad Chicken`, `Idli Sambar`
- `Chinese` (15): `Veg Manchurian`, `Chilli Paneer`, `Veg Hakka Noodles`, `Schezwan Fried Rice`, `Kung Pao Chicken`, `Egg Fried Rice`
- `Biryani` (14): `Hyderabadi Chicken Biryani`, `Veg Dum Biryani`, `Egg Biryani`, `Paneer Biryani`, `Mutton Biryani`
- `Street Food` (15): `Pav Bhaji`, `Bhel Puri`, `Vada Pav`, `Dabeli`, `Chicken Kathi Roll`, `Pani Puri`
- `Healthy` (15): `Grilled Chicken Bowl`, `Millet Khichdi`, `Sprouts Chaat`, `Paneer Tikka Salad`, `Quinoa Salad`
- `Desserts` (13): `Gulab Jamun`, `Rasmalai`, `Fruit Custard`, `Chocolate Brownie`, `Peanut Chikki`
- `North Indian` (15): `Jeera Rice`, `Dal Makhani`, `Paneer Butter Masala`, `Kadai Paneer`, `Chole Bhature`, `Aloo Paratha`, `Butter Chicken`, `Rogan Josh`
- `Seafood` (15): `Crab Masala`, `Fish Fry`, `Prawn Curry`, `Veg Thali (Coastal)`

**However, the official challenge dataset generator combined restaurant name prefixes randomly and independently of `cuisine`:**
- **58 out of 120 restaurants** contain a cuisine-themed word in `name` that contradicts their official `cuisine` field (examples: `R007` *"Dosa Junction 7"* has official `cuisine: "Desserts"` and 25/25 dessert dishes; `R001` *"Chaat Hub 1"* has `cuisine: "South Indian"`; `R009` *"Dragon Express 9"* has `cuisine: "North Indian"`; `R031` *"Biryani Express 31"* has `cuisine: "Desserts"`; `R047` *"Coastal Point 47"* has `cuisine: "Desserts"`).
- **Recommendation:** Do **not** alter `data/restaurants.json` or `data/dishes.json`, because dish-to-`cuisine` integrity is 100% consistent and renaming/rewriting official records would break evaluation parity with the supplied ZIP (including `intents.json`). Treat `restaurant.cuisine` as authoritative when displaying themes and generating image prompts.

## 3. Duplicate Dish Names Within the Same Restaurant
- **120 / 120 restaurants** contain duplicate exact dish names under distinct dish IDs (**882 extra duplicate rows** across the 3,000 dishes).
- Variant distribution: `base: 682`, `Regular: 564`, `Large: 571`, `Special: 560`, `Combo: 609`, `Other: 14`.
- Example (`R001` *"Chaat Hub 1"*, `South Indian`): duplicate `Rava Upma` (×2), `Medu Vada` (×2), `Idli Sambar (Regular)` (×2), `Chettinad Chicken (Special)` (×2), `Lemon Rice (Special)` (×2).
- This is an artifact of the official dataset's random sampling with replacement. All 3,000 dish IDs remain intact.

## 4. Dietary Heuristic Checks (False Positives Cleared)
Our automated keyword audit flagged 106 rows, all **culinarily valid**:
- `Chocolate Brownie` (63 rows, `veg_type: "egg"`): valid — traditional brownies contain egg (and are correctly tagged with the `egg` allergen).
- `Rogan Josh` (43 rows, `veg_type: "nonveg"`): valid — Rogan Josh is a meat curry (lamb/mutton).
- **0 confirmed dietary contradictions**, **0 Jain contradictions**, **0 missing allergens**.

## 5. Image Generation Feasibility & Blocker Report
- **Target unique assets:** `120` restaurant images + `3,000` dish images = **`3,120` WebP images**.
- **Configured API keys in `.env`:** **NONE** (`OPENAI_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GOOGLE_GENAI_API_KEY`, `REPLICATE_API_TOKEN`, `FAL_KEY`, `STABILITY_API_KEY`, `TOGETHER_API_KEY`, `BFL_API_KEY`, `HF_TOKEN` are all absent).
- **Local image-conversion CLI tools:** `ffmpeg`: absent, `magick`: absent, `cwebp`: absent (`node` and `python` are installed; `sharp` is not yet installed).
- **Available disk space (`C:`):** `761.3 GB` free (`951.65 GB` total) — **sufficient** (3,120 optimized WebP assets at ~60–120 KB each require ~200–380 MB total).
- **Estimated generation costs (for 3,120 images, approximate):**
  - OpenAI `gpt-image-1` (low/medium ~\$0.011–\$0.042/img): **~\$35–\$130**
  - Google Imagen 3 Fast / Gemini Image (~\$0.02–\$0.04/img): **~\$62–\$125**
  - Flux Schnell via Replicate/fal.ai (~\$0.003–\$0.005/img): **~\$10–\$16**
- **Blocker status:** **BLOCKED** pending owner selection of an image-generation provider, API key configuration in `.env`, budget approval, and WebP encoder (`sharp` package or `cwebp`).
- **Generated assets so far:** `0` restaurant-ID images, `0` dish-ID images (`3,120` pending). Existing 6 editorial images in `apps/web/public/images/` are **never** silently substituted for unrelated dish IDs.

## 6. Architecture Implemented (Honest Exact-ID Manifest)
- Removed generic keyword-based `getLocalDishImage()` from `apps/web/src/lib/format.ts`.
- Added `apps/web/public/images/manifest.json` linking exact `restaurantId` → `/images/restaurants/{restaurantId}.webp` and `dishId` → `/images/dishes/{dishId}.webp` (currently empty `{}` honestly reflecting 0 generated ID assets).
- Added `apps/web/src/lib/image-manifest.ts` (`getRestaurantImagePath`, `getDishImagePath`).
- Added resumable pipeline script `scripts/generate-food-images.mjs` supporting `--dry-run`, `--provider=openai|gemini`, `--type=restaurants|dishes|all`, `--limit=N`, retries, and atomic manifest writes.
