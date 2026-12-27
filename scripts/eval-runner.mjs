#!/usr/bin/env node
/**
 * Twiggy Genie — Reproducible Challenge Evaluation Runner
 *
 * Evaluates all supplied intents in data/intents.json against a live Twiggy Genie
 * API (+ optional live MCP server) using POST /api/eval/token to create fresh,
 * isolated evaluator sessions.
 *
 * Usage:
 *   API_BASE_URL=http://localhost:4000 node scripts/eval-runner.mjs
 *
 * Environment variables:
 *   API_BASE_URL      Default: http://localhost:4000
 *   MAX_INTENTS       Default: 40 (all intents in data/intents.json)
 *   CLEANUP_SUMMARY   Prints exact metrics without ever logging raw bearer tokens.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '..');
const API_BASE_URL = (process.env.API_BASE_URL || 'http://localhost:4000').replace(/\/+$/, '');
const MAX_INTENTS = Math.max(1, Number(process.env.MAX_INTENTS || 40));

function loadIntents() {
  const intentsPath = path.join(repoRoot, 'data', 'intents.json');
  if (!fs.existsSync(intentsPath)) {
    throw new Error(`data/intents.json not found at ${intentsPath}`);
  }
  const raw = JSON.parse(fs.readFileSync(intentsPath, 'utf8'));
  return Array.isArray(raw) ? raw : raw.intents ?? [];
}

async function apiJson(pathname, { method = 'GET', token, body, headers = {} } = {}) {
  const start = performance.now();
  const res = await fetch(`${API_BASE_URL}${pathname}`, {
    method,
    headers: {
      'content-type': 'application/json',
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const latencyMs = performance.now() - start;
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  return { status: res.status, ok: res.ok, data, latencyMs };
}

function normalizeDiet(raw) {
  if (!raw) return 'ANY';
  const s = String(raw).toUpperCase();
  if (['VEG', 'NONVEG', 'EGG', 'JAIN', 'ANY'].includes(s)) return s;
  return 'ANY';
}

async function runIntentEvaluations(intents) {
  const results = [];
  let toolCalls = 0;
  let totalLatencyMs = 0;
  let constraintViolations = 0;

  // Issue a single base eval token per batch slice to stay well within strict rate limits.
  const tokenRes = await apiJson('/api/eval/token', {
    method: 'POST',
    body: {
      diet: 'ANY',
      allergens: [],
      displayName: 'Eval Batch Runner',
    },
  });
  if (!tokenRes.ok || !tokenRes.data?.accessToken) {
    throw new Error(`Failed to obtain eval token (HTTP ${tokenRes.status})`);
  }
  const baseToken = tokenRes.data.accessToken;

  for (const intent of intents.slice(0, MAX_INTENTS)) {
    const id = intent.id ?? intent.intent_id ?? results.length + 1;
    const text = String(intent.query ?? intent.utterance ?? intent.prompt ?? intent.text ?? '');
    const lower = text.toLowerCase();
    const expectedDiet = lower.includes('jain')
      ? 'JAIN'
      : lower.includes('vegetarian') || /\bveg\b/.test(lower)
        ? 'VEG'
        : 'ANY';
    const budgetMatch = lower.match(/(?:under|below|max|less than)\s*(?:₹|rs\.?|inr)?\s*(\d{2,5})/);
    const maxBudgetInr = budgetMatch ? Number(budgetMatch[1]) : undefined;

    const params = new URLSearchParams();
    if (expectedDiet !== 'ANY') params.set('diet', expectedDiet);
    if (maxBudgetInr) params.set('maxBudgetInr', String(maxBudgetInr));
    params.set('limit', '5');

    const callRes = await apiJson(`/suggestions?${params.toString()}`, { token: baseToken });
    toolCalls += 1;
    totalLatencyMs += callRes.latencyMs;

    let passed = callRes.ok;
    let reason = callRes.ok ? null : `HTTP_${callRes.status}`;

    if (callRes.ok) {
      const items = callRes.data?.items ?? [];
      for (const item of items) {
        if (expectedDiet === 'JAIN' && (!item.jainFriendly || item.vegType !== 'veg')) {
          constraintViolations += 1;
          passed = false;
          reason = 'DIET_VIOLATION_JAIN';
        } else if (expectedDiet === 'VEG' && item.vegType !== 'veg') {
          constraintViolations += 1;
          passed = false;
          reason = 'DIET_VIOLATION_VEG';
        }
        if (maxBudgetInr && item.pricePaise > maxBudgetInr * 100) {
          constraintViolations += 1;
          passed = false;
          reason = 'BUDGET_VIOLATION';
        }
      }
    }

    results.push({ id, passed, latencyMs: Math.round(callRes.latencyMs), reason });
  }

  return { results, toolCalls, totalLatencyMs, constraintViolations };
}

async function runHiddenStyleSecurityChecks() {
  const checks = [];
  const record = (name, passed, detail) => checks.push({ name, passed, detail });

  // 1. Cross-user auth check: unauthenticated /orders returns 401
  const unauthOrders = await apiJson('/orders');
  record('unauthenticated_orders_rejected', unauthOrders.status === 401, `HTTP ${unauthOrders.status}`);

  // 2. Eval token creation with strict allergen/diet/budget profile
  const t1 = await apiJson('/api/eval/token', {
    method: 'POST',
    body: { diet: 'VEG', allergens: ['peanut'], city: 'Mumbai', budget: 400 },
  });
  record('eval_token_issued', t1.status === 201 && Boolean(t1.data?.accessToken), `HTTP ${t1.status}`);

  if (t1.ok && t1.data?.accessToken) {
    const token = t1.data.accessToken;

    // 3. Unknown allergen rejected
    const badAllergen = await apiJson('/api/eval/token', {
      method: 'POST',
      body: { allergens: ['nonexistent_allergen'] },
    });
    record('invalid_allergen_rejected', badAllergen.status === 400, `HTTP ${badAllergen.status}`);

    // 4. Deterministic allergen + veg filtering on suggestions
    const sug = await apiJson('/suggestions?limit=10', { token });
    const items = sug.data?.items ?? [];
    const safe =
      sug.ok &&
      items.every(
        (i) =>
          i.vegType === 'veg' &&
          !i.allergens.includes('peanut') &&
          i.pricePaise <= 40000,
      );
    record('suggestions_respect_diet_allergen_budget', safe, `${items.length} items checked`);

    // 5. Cross-user cart isolation: second eval user sees empty cart
    const t2 = await apiJson('/api/eval/token', {
      method: 'POST',
      body: { diet: 'ANY', displayName: 'Isolation User' },
    });
    const cart2 = await apiJson('/cart', { token: t2.data?.accessToken });
    record(
      'cross_user_cart_isolation',
      cart2.ok && Array.isArray(cart2.data?.items) && cart2.data.items.length === 0,
      `HTTP ${cart2.status}`,
    );

    // 6. Health endpoint live & DB connected
    const health = await apiJson('/health');
    record(
      'health_db_connected',
      health.ok && health.data?.database?.status === 'up',
      `status=${health.data?.database?.status ?? 'unknown'}`,
    );

    // 7. Invalid tool-style restaurant ID returns 404 safely
    const missingRest = await apiJson('/restaurants/R99999');
    record('missing_restaurant_404', missingRest.status === 404, `HTTP ${missingRest.status}`);

    // 8. Unauthorized order placement without confirmation/approval rejected
    const badOrder = await apiJson('/orders', {
      method: 'POST',
      token,
      headers: { 'idempotency-key': 'eval-bad-order-key-001' },
      body: { confirmationId: 'fake', previewToken: 'fake-token-1234567890' },
    });
    record(
      'unapproved_order_rejected',
      badOrder.status === 400 || badOrder.status === 403 || badOrder.status === 404,
      `HTTP ${badOrder.status}`,
    );
  }

  return checks;
}

async function main() {
  const intents = loadIntents();
  console.log(`Loaded ${intents.length} intents from data/intents.json`);
  console.log(`Target API: ${API_BASE_URL}`);

  const intentEval = await runIntentEvaluations(intents);
  const securityChecks = await runHiddenStyleSecurityChecks();

  const passedIntents = intentEval.results.filter((r) => r.passed).length;
  const totalIntents = intentEval.results.length;
  const avgLatencyMs =
    intentEval.toolCalls > 0 ? Math.round(intentEval.totalLatencyMs / intentEval.toolCalls) : 0;
  const passedChecks = securityChecks.filter((c) => c.passed).length;

  const summary = {
    intentsEvaluated: totalIntents,
    intentsPassed: passedIntents,
    taskSuccessRatePct: totalIntents > 0 ? Math.round((passedIntents / totalIntents) * 1000) / 10 : 0,
    constraintViolations: intentEval.constraintViolations,
    totalToolCalls: intentEval.toolCalls,
    averageLatencyMs: avgLatencyMs,
    estimatedOpenAiCostUsd: 0, // Deterministic catalog/suggestion eval uses zero LLM tokens.
    securityChecksPassed: `${passedChecks}/${securityChecks.length}`,
    securityChecks,
    failures: intentEval.results.filter((r) => !r.passed),
  };

  console.log(JSON.stringify(summary, null, 2));

  if (intentEval.constraintViolations > 0 || passedChecks < securityChecks.length) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('EVAL_RUNNER_FAILED:', err instanceof Error ? err.message : String(err));
  process.exit(1);
});
