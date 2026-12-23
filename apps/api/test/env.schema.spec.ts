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
    expect(result.TRUST_PROXY_HOPS).toBe(0);
    expect(result.SESSION_TTL_HOURS).toBe(168);
    expect(result.OPENAI_API_KEY).toBeUndefined();
    expect(result.OPENAI_MODEL).toBe('gpt-4o-mini');
    expect(result.AGENT_MAX_STEPS).toBe(8);
  });

  it('validates optional OPENAI_API_KEY, OPENAI_MODEL, and AGENT_MAX_STEPS safely', () => {
    const blankKey = validateEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
      OPENAI_API_KEY: '   ',
    });
    expect(blankKey.OPENAI_API_KEY).toBeUndefined();

    const custom = validateEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
      OPENAI_MODEL: 'gpt-4o',
      AGENT_MAX_STEPS: '12',
    });
    expect(custom.OPENAI_MODEL).toBe('gpt-4o');
    expect(custom.AGENT_MAX_STEPS).toBe(12);

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
        AGENT_MAX_STEPS: '0',
      }),
    ).toThrowError(/AGENT_MAX_STEPS/);

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
        AGENT_MAX_STEPS: '21',
      }),
    ).toThrowError(/AGENT_MAX_STEPS/);
  });

  it('validates explicit TRUST_PROXY_HOPS and rejects unsafe values', () => {
    const enabled = validateEnv({
      DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
      TRUST_PROXY_HOPS: '1',
    });
    expect(enabled.TRUST_PROXY_HOPS).toBe(1);

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
        TRUST_PROXY_HOPS: '-1',
      }),
    ).toThrowError(/TRUST_PROXY_HOPS/);

    expect(() =>
      validateEnv({
        DATABASE_URL: 'postgresql://user:pass@localhost:5432/twiggy_genie',
        TRUST_PROXY_HOPS: '10',
      }),
    ).toThrowError(/TRUST_PROXY_HOPS/);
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
