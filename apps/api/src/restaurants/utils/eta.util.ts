export interface Coordinates {
  lat: number;
  lng: number;
}

export type PrepTimeBasis = 'average_available_dishes' | 'dish_actual';
export type EtaEstimateBasis = 'deterministic_haversine_estimate' | 'prep_only_no_coordinates';

export interface EtaAssumptions {
  roadDistanceMultiplier: 1.3;
  averageSpeedKmh: 20;
  handoffBufferMinutes: 5;
  disclaimer: string;
}

export interface EtaEstimate {
  prepMinutes: number | null;
  prepTimeBasis: PrepTimeBasis;
  travelMinutes: number | null;
  totalMinutes: number | null;
  distanceKm: number | null;
  estimateBasis: EtaEstimateBasis;
  assumptions: EtaAssumptions;
}

const EARTH_RADIUS_KM = 6371;
const ROAD_DISTANCE_MULTIPLIER = 1.3;
const AVERAGE_SPEED_KMH = 20; // 3 min/km
const HANDOFF_BUFFER_MINUTES = 5;

const ETA_ASSUMPTIONS: EtaAssumptions = {
  roadDistanceMultiplier: ROAD_DISTANCE_MULTIPLIER,
  averageSpeedKmh: AVERAGE_SPEED_KMH,
  handoffBufferMinutes: HANDOFF_BUFFER_MINUTES,
  disclaimer:
    'Deterministic estimate using Haversine distance × 1.3, 20 km/h average urban speed, and 5-minute handoff buffer. Not live traffic, road routing, or rider tracking.',
};

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function calculateHaversineKm(from: Coordinates, to: Coordinates): number {
  const dLat = toRadians(to.lat - from.lat);
  const dLng = toRadians(to.lng - from.lng);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(from.lat)) * Math.cos(toRadians(to.lat)) * Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return EARTH_RADIUS_KM * c;
}

/**
 * Computes a transparent, deterministic ETA estimate.
 * Missing customer coordinates yield null travelMinutes/totalMinutes/distanceKm.
 */
export function calculateEta(
  prepMinutes: number | null,
  prepTimeBasis: PrepTimeBasis,
  restaurantCoords: Coordinates,
  customerCoords: Coordinates | null,
): EtaEstimate {
  if (!customerCoords) {
    return {
      prepMinutes,
      prepTimeBasis,
      travelMinutes: null,
      totalMinutes: null,
      distanceKm: null,
      estimateBasis: 'prep_only_no_coordinates',
      assumptions: ETA_ASSUMPTIONS,
    };
  }

  const straightKm = calculateHaversineKm(restaurantCoords, customerCoords);
  const roadKm = round2(straightKm * ROAD_DISTANCE_MULTIPLIER);
  const minutesPerKm = 60 / AVERAGE_SPEED_KMH; // 3
  const travelMinutes = Math.max(
    HANDOFF_BUFFER_MINUTES,
    Math.ceil(roadKm * minutesPerKm + HANDOFF_BUFFER_MINUTES),
  );
  const totalMinutes = prepMinutes !== null ? prepMinutes + travelMinutes : null;

  return {
    prepMinutes,
    prepTimeBasis,
    travelMinutes,
    totalMinutes,
    distanceKm: roadKm,
    estimateBasis: 'deterministic_haversine_estimate',
    assumptions: ETA_ASSUMPTIONS,
  };
}
