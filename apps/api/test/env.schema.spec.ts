import { describe, expect, it } from 'vitest';
import { validateEnv } from '../src/config/env.schema';

describe('validateEnv', () => {
  it('accepts valid configuration and applies defaults', () => {
    const result = validateEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie?schema=public',
    });

    expect(result.NODE_ENV).toBe('development');
    expect(result.API_PORT).toBe(4000);
    expect(result.CORS_ORIGIN).toBe('http://localhost:3000');
  });

  it('rejects missing DATABASE_URL without leaking values', () => {
    expect(() => validateEnv({})).toThrowError(/DATABASE_URL/);
  });

  it('rejects non-postgres DATABASE_URL without echoing the raw URL', () => {
    const secretUrl = 'mysql://secretuser:supersecret@localhost:3306/other';
    try {
      validateEnv({ DATABASE_URL: secretUrl });
      throw new Error('Expected validateEnv to throw');
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      expect(message).toContain('DATABASE_URL');
      expect(message).not.toContain('supersecret');
      expect(message).not.toContain(secretUrl);
    }
  });

  it('coerces API_PORT from string and rejects invalid port', () => {
    const ok = validateEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
      API_PORT: '4500',
    });
    expect(ok.API_PORT).toBe(4500);

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
        API_PORT: '70000',
      }),
    ).toThrowError(/API_PORT/);
  });
});
