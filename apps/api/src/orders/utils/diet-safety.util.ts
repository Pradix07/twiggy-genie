import type { DietPreference, VegType } from '@prisma/client';

export interface SafetyViolation {
  code:
    | 'ALLERGEN_VIOLATION'
    | 'DIET_VIOLATION'
    | 'SPICE_LIMIT_EXCEEDED'
    | 'BUDGET_EXCEEDED';
  message: string;
  dishId?: string;
  details?: Record<string, unknown>;
}

export interface SafetyDishInput {
  id: string;
  name: string;
  vegType: VegType;
  jainFriendly: boolean;
  spiceLevel: number;
  allergens: string[];
}

export interface SafetyProfileInput {
  dietPreference: DietPreference;
  excludedAllergens: string[];
  maxSpiceLevel: number | null;
  defaultBudgetPaise: number | null;
}

export function isDishAllowedForDiet(dish: SafetyDishInput, diet: DietPreference): boolean {
  switch (diet) {
    case 'ANY':
    case 'NONVEG':
      return true;
    case 'EGG':
      return dish.vegType === 'veg' || dish.vegType === 'egg';
    case 'VEG':
      return dish.vegType === 'veg';
    case 'JAIN':
      return dish.vegType === 'veg' && dish.jainFriendly;
    default:
      return false;
  }
}

/**
 * Evaluates hard safety & budget policies identically in both preview and placement.
 */
export function evaluateOrderSafety(
  dishes: SafetyDishInput[],
  profile: SafetyProfileInput,
  totalAmountPaise: number,
): SafetyViolation[] {
  const violations: SafetyViolation[] = [];
  const excludedSet = new Set(profile.excludedAllergens.map((a) => a.toLowerCase()));

  for (const dish of dishes) {
    const matchedAllergens = dish.allergens.filter((a) => excludedSet.has(a.toLowerCase()));
    if (matchedAllergens.length > 0) {
      violations.push({
        code: 'ALLERGEN_VIOLATION',
        dishId: dish.id,
        message: `${dish.name} contains excluded allergen(s): ${matchedAllergens.join(', ')}`,
        details: { allergens: matchedAllergens },
      });
    }

    if (!isDishAllowedForDiet(dish, profile.dietPreference)) {
      violations.push({
        code: 'DIET_VIOLATION',
        dishId: dish.id,
        message: `${dish.name} violates diet preference ${profile.dietPreference}`,
        details: {
          dietPreference: profile.dietPreference,
          vegType: dish.vegType,
          jainFriendly: dish.jainFriendly,
        },
      });
    }

    if (profile.maxSpiceLevel !== null && dish.spiceLevel > profile.maxSpiceLevel) {
      violations.push({
        code: 'SPICE_LIMIT_EXCEEDED',
        dishId: dish.id,
        message: `${dish.name} spice level ${dish.spiceLevel} exceeds limit ${profile.maxSpiceLevel}`,
        details: { spiceLevel: dish.spiceLevel, maxSpiceLevel: profile.maxSpiceLevel },
      });
    }
  }

  if (profile.defaultBudgetPaise !== null && totalAmountPaise > profile.defaultBudgetPaise) {
    violations.push({
      code: 'BUDGET_EXCEEDED',
      message: `Order total exceeds configured budget limit`,
      details: {
        totalAmountPaise,
        budgetPaise: profile.defaultBudgetPaise,
        excessPaise: totalAmountPaise - profile.defaultBudgetPaise,
      },
    });
  }

  return violations;
}
