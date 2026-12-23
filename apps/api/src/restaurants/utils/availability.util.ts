export type AvailabilityReason = 'CLOSED_BY_RESTAURANT' | 'OUTSIDE_OPERATING_HOURS' | null;

export interface RestaurantScheduleInput {
  isOpen: boolean;
  openMinute: number;
  closeMinute: number;
  spansMidnight: boolean;
  timezone: string;
}

export interface RestaurantAvailability {
  isOpenFlag: boolean;
  withinOperatingHours: boolean;
  isOrderable: boolean;
  status: 'OPEN' | 'CLOSED';
  reason: AvailabilityReason;
  evaluatedAt: string;
  timezone: string;
}

/**
 * Returns the minute-of-day (0..1439) for the given Date in the target IANA timezone.
 */
export function getMinuteOfDayInTimezone(date: Date, timezone: string): number {
  const formatter = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

  const parts = formatter.formatToParts(date);
  const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const minuteRaw = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  // Node/ICU can emit 24 for midnight under hour12: false.
  const hour = hourRaw === 24 ? 0 : hourRaw;
  return hour * 60 + minuteRaw;
}

/**
 * Checks whether a minute-of-day falls inside a restaurant's schedule window.
 * Supports overnight spans such as 18:00-02:00 (openMinute=1080, closeMinute=120).
 */
export function isWithinOperatingWindow(
  nowMinute: number,
  openMinute: number,
  closeMinute: number,
  spansMidnight: boolean,
): boolean {
  if (!spansMidnight) {
    return nowMinute >= openMinute && nowMinute < closeMinute;
  }
  return nowMinute >= openMinute || nowMinute < closeMinute;
}

/**
 * Computes authoritative restaurant availability combining the database `isOpen`
 * flag with the actual operating schedule in the restaurant's timezone.
 * Never relies on `isOpen` alone.
 */
export function evaluateRestaurantAvailability(
  restaurant: RestaurantScheduleInput,
  now: Date = new Date(),
): RestaurantAvailability {
  const nowMinute = getMinuteOfDayInTimezone(now, restaurant.timezone);
  const withinOperatingHours = isWithinOperatingWindow(
    nowMinute,
    restaurant.openMinute,
    restaurant.closeMinute,
    restaurant.spansMidnight,
  );
  const isOrderable = restaurant.isOpen && withinOperatingHours;

  let reason: AvailabilityReason = null;
  if (!restaurant.isOpen) {
    reason = 'CLOSED_BY_RESTAURANT';
  } else if (!withinOperatingHours) {
    reason = 'OUTSIDE_OPERATING_HOURS';
  }

  return {
    isOpenFlag: restaurant.isOpen,
    withinOperatingHours,
    isOrderable,
    status: isOrderable ? 'OPEN' : 'CLOSED',
    reason,
    evaluatedAt: now.toISOString(),
    timezone: restaurant.timezone,
  };
}
