import { Inject, Injectable } from '@nestjs/common';
import type { DietPreference } from '@prisma/client';
import { PrismaService } from '../database/prisma.service';
import { isDishAllowedForDiet } from '../orders/utils/diet-safety.util';
import {
  evaluateRestaurantAvailability,
  getMinuteOfDayInTimezone,
} from '../restaurants/utils/availability.util';
import type { SuggestionsQueryDto } from './dto/suggestions-query.dto';
import { WeatherService, type WeatherContext } from './weather.service';

export interface SuggestionItem {
  dishId: string;
  dishName: string;
  restaurantId: string;
  restaurantName: string;
  city: string;
  cuisine: { slug: string; name: string };
  vegType: string;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
  pricePaise: number;
  priceInr: number;
  prepMinutes: number;
  rating: number;
  score: number;
  reasons: string[];
}

export interface SuggestionsResponse {
  context: {
    mealPeriod: 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'late_night';
    timezone: 'Asia/Kolkata';
    city: string | null;
    appliedDiet: DietPreference;
    excludedAllergens: string[];
    maxSpiceLevel: number | null;
    maxBudgetPaise: number | null;
    weather: WeatherContext;
    personalizedFromHistory: boolean;
  };
  items: SuggestionItem[];
  filteredCandidateCount: number;
}

function getMealPeriod(now: Date): 'breakfast' | 'lunch' | 'snacks' | 'dinner' | 'late_night' {
  const minute = getMinuteOfDayInTimezone(now, 'Asia/Kolkata');
  const hour = minute / 60;
  if (hour >= 5 && hour < 11) return 'breakfast';
  if (hour >= 11 && hour < 16) return 'lunch';
  if (hour >= 16 && hour < 19) return 'snacks';
  if (hour >= 19 && hour < 23) return 'dinner';
  return 'late_night';
}

function mealKeywordsFor(period: ReturnType<typeof getMealPeriod>): string[] {
  switch (period) {
    case 'breakfast':
      return ['dosa', 'idli', 'paratha', 'poha', 'upma', 'omelette', 'tea', 'coffee'];
    case 'lunch':
      return ['thali', 'biryani', 'rice', 'curry', 'dal', 'roti', 'bowl', 'pulao'];
    case 'snacks':
      return ['chaat', 'samosa', 'momos', 'rolls', 'sandwich', 'fries', 'burger', 'tikka', 'brownie'];
    case 'dinner':
      return ['biryani', 'paneer', 'chicken', 'curry', 'naan', 'pizza', 'noodles', 'tandoori', 'kebab'];
    case 'late_night':
      return ['biryani', 'noodles', 'fried rice', 'pizza', 'burger', 'roll', 'maggi', 'paratha'];
  }
}

@Injectable()
export class SuggestionsService {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(WeatherService) private readonly weatherService: WeatherService,
  ) {}

  async getSuggestions(
    query: SuggestionsQueryDto,
    userId: string | null,
    now: Date = new Date(),
  ): Promise<SuggestionsResponse> {
    let profileDiet: DietPreference = 'ANY';
    let profileAllergens: string[] = [];
    let profileSpice: number | null = null;
    let profileBudgetPaise: number | null = null;
    let profileCity: string | null = null;
    const favoriteCuisines = new Set<string>();

    if (userId) {
      const [profile, pastOrders] = await Promise.all([
        this.prisma.userProfile.findUnique({
          where: { userId },
          select: {
            dietPreference: true,
            maxSpiceLevel: true,
            defaultBudget: true,
            preferredCity: true,
            excludedAllergens: { select: { allergenId: true } },
          },
        }),
        this.prisma.order.findMany({
          where: { userId, status: { not: 'CANCELLED' } },
          orderBy: { placedAt: 'desc' },
          take: 15,
          select: { restaurant: { select: { cuisine: { select: { slug: true } } } } },
        }),
      ]);

      if (profile) {
        profileDiet = profile.dietPreference;
        profileAllergens = profile.excludedAllergens.map((a) => a.allergenId.toLowerCase());
        profileSpice = profile.maxSpiceLevel;
        profileBudgetPaise = profile.defaultBudget;
        profileCity = profile.preferredCity;
      }
      for (const order of pastOrders) {
        favoriteCuisines.add(order.restaurant.cuisine.slug);
      }
    }

    const appliedDiet: DietPreference = query.diet ?? profileDiet;
    const excludedAllergens = Array.from(
      new Set([
        ...profileAllergens,
        ...(query.excludeAllergens ?? []).map((a) => a.toLowerCase()),
      ]),
    );
    const excludedSet = new Set(excludedAllergens);
    const maxSpiceLevel = query.maxSpiceLevel ?? profileSpice;
    const maxBudgetPaise =
      query.maxBudgetInr !== undefined ? Math.round(query.maxBudgetInr * 100) : profileBudgetPaise;
    const city = query.city?.trim() || profileCity;
    const limit = query.limit ?? 10;

    // Fetch candidate restaurants (catalog is 120 rows; filter availability in Asia/Kolkata).
    const restaurants = await this.prisma.restaurant.findMany({
      where: city ? { city: { equals: city, mode: 'insensitive' } } : undefined,
      include: {
        cuisine: { select: { slug: true, name: true } },
        dishes: {
          where: { isAvailable: true },
          include: { allergens: { select: { allergenId: true } } },
        },
      },
    });

    const openRestaurants = restaurants.filter((r) =>
      evaluateRestaurantAvailability(
        {
          isOpen: r.isOpen,
          openMinute: r.openMinute,
          closeMinute: r.closeMinute,
          spansMidnight: r.spansMidnight,
          timezone: r.timezone,
        },
        now,
      ).isOrderable,
    );

    // Optional real weather lookup (never fabricated) using the first matching restaurant coordinate.
    const weather: WeatherContext =
      openRestaurants.length > 0
        ? await this.weatherService.getCurrentWeather(
            Number(openRestaurants[0].lat),
            Number(openRestaurants[0].lng),
          )
        : await this.weatherService.getCurrentWeather(19.076, 72.8777);

    const mealPeriod = getMealPeriod(now);
    const mealKeywords = mealKeywordsFor(mealPeriod);
    const candidates: SuggestionItem[] = [];

    for (const r of openRestaurants) {
      for (const d of r.dishes) {
        const dishAllergens = d.allergens.map((a) => a.allergenId.toLowerCase());
        // HARD DETERMINISTIC SAFETY FILTERS (before any ranking)
        if (dishAllergens.some((a) => excludedSet.has(a))) continue;
        if (
          !isDishAllowedForDiet(
            {
              id: d.id,
              name: d.name,
              vegType: d.vegType,
              jainFriendly: d.jainFriendly,
              spiceLevel: d.spiceLevel,
              allergens: dishAllergens,
            },
            appliedDiet,
          )
        ) {
          continue;
        }
        if (maxSpiceLevel !== null && d.spiceLevel > maxSpiceLevel) continue;
        if (maxBudgetPaise !== null && d.price > maxBudgetPaise) continue;

        let score = Number(d.rating) * 18 + Number(r.rating) * 8;
        const reasons: string[] = [];

        if (appliedDiet === 'JAIN') {
          reasons.push('Jain-friendly vegetarian');
        } else if (appliedDiet === 'VEG') {
          reasons.push('Vegetarian match');
        } else if (appliedDiet === 'EGG') {
          reasons.push('Vegetarian / egg friendly');
        }

        if (excludedAllergens.length > 0) {
          reasons.push(`Free of excluded allergen(s): ${excludedAllergens.join(', ')}`);
        }

        if (maxBudgetPaise !== null) {
          reasons.push(`Within ₹${Math.round(maxBudgetPaise / 100)} budget`);
          const budgetRatio = 1 - d.price / Math.max(1, maxBudgetPaise);
          score += Math.max(0, budgetRatio) * 10;
        }

        const lowerName = d.name.toLowerCase();
        if (mealKeywords.some((kw) => lowerName.includes(kw))) {
          score += 12;
          reasons.push(`Well suited for ${mealPeriod.replace('_', ' ')}`);
        }

        if (favoriteCuisines.has(r.cuisine.slug)) {
          score += 15;
          reasons.push(`Matches your past ${r.cuisine.name} orders`);
        }

        if (weather.status === 'live' && weather.condition) {
          if (
            (weather.condition === 'rainy' || weather.condition === 'cool') &&
            (lowerName.includes('soup') ||
              lowerName.includes('chai') ||
              lowerName.includes('curry') ||
              lowerName.includes('biryani') ||
              lowerName.includes('noodle') ||
              d.spiceLevel >= 2)
          ) {
            score += 8;
            reasons.push(`Warm comfort pick for ${weather.condition} weather (${weather.temperatureC}°C)`);
          } else if (
            weather.condition === 'hot' &&
            (lowerName.includes('lassi') ||
              lowerName.includes('juice') ||
              lowerName.includes('salad') ||
              lowerName.includes('raita') ||
              lowerName.includes('ice') ||
              d.spiceLevel <= 1)
          ) {
            score += 8;
            reasons.push(`Light cooling pick for warm weather (${weather.temperatureC}°C)`);
          }
        }

        if (d.prepMinutes <= 20) {
          score += 5;
          reasons.push(`Quick prep (~${d.prepMinutes} min)`);
        }

        if (reasons.length === 0) {
          reasons.push(`Highly rated (${Number(d.rating).toFixed(1)}) and open now in ${r.city}`);
        }

        candidates.push({
          dishId: d.id,
          dishName: d.name,
          restaurantId: r.id,
          restaurantName: r.name,
          city: r.city,
          cuisine: r.cuisine,
          vegType: d.vegType,
          jainFriendly: d.jainFriendly,
          spiceLevel: d.spiceLevel,
          allergens: dishAllergens,
          pricePaise: d.price,
          priceInr: Math.round(d.price) / 100,
          prepMinutes: d.prepMinutes,
          rating: Number(d.rating),
          score: Math.round(score * 100) / 100,
          reasons: reasons.slice(0, 3),
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score || b.rating - a.rating || a.pricePaise - b.pricePaise);

    return {
      context: {
        mealPeriod,
        timezone: 'Asia/Kolkata',
        city: city ?? null,
        appliedDiet,
        excludedAllergens,
        maxSpiceLevel,
        maxBudgetPaise,
        weather,
        personalizedFromHistory: favoriteCuisines.size > 0,
      },
      items: candidates.slice(0, limit),
      filteredCandidateCount: candidates.length,
    };
  }
}
