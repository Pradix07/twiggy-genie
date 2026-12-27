import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AppEnv } from '../config/env.schema';

export interface WeatherContext {
  status: 'live' | 'disabled' | 'unavailable';
  provider: 'open-meteo' | null;
  temperatureC: number | null;
  precipitationMm: number | null;
  condition: 'rainy' | 'hot' | 'cool' | 'mild' | null;
  observedAt: string | null;
}

@Injectable()
export class WeatherService {
  constructor(@Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>) {}

  /**
   * Fetches live weather from Open-Meteo ONLY when WEATHER_PROVIDER_ENABLED=true.
   * Never fabricates weather data when disabled or unreachable.
   */
  async getCurrentWeather(lat: number, lng: number): Promise<WeatherContext> {
    const enabled = this.configService.get('WEATHER_PROVIDER_ENABLED', { infer: true });
    if (!enabled) {
      return {
        status: 'disabled',
        provider: null,
        temperatureC: null,
        precipitationMm: null,
        condition: null,
        observedAt: null,
      };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 2000);
    try {
      const url = new URL('https://api.open-meteo.com/v1/forecast');
      url.searchParams.set('latitude', lat.toFixed(4));
      url.searchParams.set('longitude', lng.toFixed(4));
      url.searchParams.set('current', 'temperature_2m,precipitation');
      url.searchParams.set('timezone', 'Asia/Kolkata');

      const response = await fetch(url.toString(), { signal: controller.signal });
      if (!response.ok) {
        return {
          status: 'unavailable',
          provider: 'open-meteo',
          temperatureC: null,
          precipitationMm: null,
          condition: null,
          observedAt: null,
        };
      }

      const data = (await response.json()) as {
        current?: { time?: string; temperature_2m?: number; precipitation?: number };
      };
      const temperatureC =
        typeof data.current?.temperature_2m === 'number' ? data.current.temperature_2m : null;
      const precipitationMm =
        typeof data.current?.precipitation === 'number' ? data.current.precipitation : null;

      let condition: WeatherContext['condition'] = null;
      if (precipitationMm !== null && precipitationMm > 0.2) {
        condition = 'rainy';
      } else if (temperatureC !== null && temperatureC >= 30) {
        condition = 'hot';
      } else if (temperatureC !== null && temperatureC <= 20) {
        condition = 'cool';
      } else if (temperatureC !== null) {
        condition = 'mild';
      }

      return {
        status: 'live',
        provider: 'open-meteo',
        temperatureC,
        precipitationMm,
        condition,
        observedAt: data.current?.time ?? null,
      };
    } catch {
      return {
        status: 'unavailable',
        provider: 'open-meteo',
        temperatureC: null,
        precipitationMm: null,
        condition: null,
        observedAt: null,
      };
    } finally {
      clearTimeout(timeoutId);
    }
  }
}
