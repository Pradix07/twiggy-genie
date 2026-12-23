import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { validateMcpEnv } from '../src/config/env.js';
import { createMcpApp } from '../src/server.js';
import { GENIE_TOOL_NAMES } from '../src/tools/schemas.js';

const RUN_E2E = process.env.RUN_LIVE_E2E_TESTS === '1';
const API_URL = (process.env.API_BASE_URL ?? 'http://127.0.0.1:4000').replace(/\/+$/, '');

async function connectMcp(mcpUrl: string, headers: Record<string, string> = {}) {
  const client = new Client({ name: 'mcp-e2e-client', version: '0.1.0' });
  const transport = new StreamableHTTPClientTransport(new URL(mcpUrl), {
    requestInit: { headers },
  });
  await client.connect(transport);
  return client;
}

function parseToolJson(result: unknown): Record<string, unknown> {
  const r = result as { content?: Array<{ type: string; text?: string }> };
  return JSON.parse(r.content?.[0]?.text ?? '{}') as Record<string, unknown>;
}

describe.skipIf(!RUN_E2E)('MCP ↔ apps/api ↔ PostgreSQL End-to-End Integration', () => {
  it('runs complete Streamable HTTP protocol & order lifecycle safely against live API', async () => {
    const runTag = randomUUID().slice(0, 8);
    const emailA = `mcp-e2e-a-${runTag}@example.invalid`;
    const emailB = `mcp-e2e-b-${runTag}@example.invalid`;
    const password = 'StrongPassword!2026';

    // 1. Verify apps/api GET /health.
    const apiHealth = await fetch(`${API_URL}/health`);
    expect(apiHealth.status).toBe(200);
    const apiHealthBody = (await apiHealth.json()) as { status: string; database: { status: string } };
    expect(apiHealthBody.status).toBe('ok');
    expect(apiHealthBody.database.status).toBe('up');

    // 2. Register two isolated test users via apps/api.
    const regA = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailA, password, displayName: 'MCP E2E A' }),
    });
    expect(regA.status).toBe(201);
    const userA = (await regA.json()) as { accessToken: string; user: { id: string } };

    const regB = await fetch(`${API_URL}/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: emailB, password, displayName: 'MCP E2E B' }),
    });
    expect(regB.status).toBe(201);
    const userB = (await regB.json()) as { accessToken: string; user: { id: string } };

    const bearerA = `Bearer ${userA.accessToken}`;
    const bearerB = `Bearer ${userB.accessToken}`;

    // Create default address for User A.
    const addrRes = await fetch(`${API_URL}/addresses`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: bearerA },
      body: JSON.stringify({
        label: 'Home',
        line1: '10 MG Road',
        city: 'Bengaluru',
        postalCode: '560001',
        lat: 12.9716,
        lng: 77.5946,
      }),
    });
    expect(addrRes.status).toBe(201);
    const addrA = (await addrRes.json()) as { id: string };

    // 3. Boot real MCP server over stateless Streamable HTTP.
    const env = {
      ...validateMcpEnv({
        API_BASE_URL: API_URL,
        CORS_ORIGIN: 'http://localhost:3000',
        MCP_ALLOWED_HOSTS: '127.0.0.1,localhost',
      }),
      MCP_PORT: 0,
    };
    const { start, stop } = createMcpApp(env);
    const mcpServer = await start();

    try {
      const mcpPort = (mcpServer.address() as AddressInfo).port;
      const mcpBase = `http://127.0.0.1:${mcpPort}`;
      const mcpEndpoint = `${mcpBase}/mcp`;

      // Verify apps/mcp-server GET /health.
      const mcpHealth = await fetch(`${mcpBase}/health`);
      expect(mcpHealth.status).toBe(200);
      expect(((await mcpHealth.json()) as { status: string }).status).toBe('ok');

      // 4. Verify initialize + tools/list returns exact 8 tools.
      const clientA = await connectMcp(mcpEndpoint, { Authorization: bearerA });
      const listed = await clientA.listTools();
      expect(listed.tools.map((t) => t.name).sort()).toEqual([...GENIE_TOOL_NAMES].sort());
      expect(listed.tools).toHaveLength(8);

      // 5. search_restaurants (open only).
      const searchRes = await clientA.callTool({
        name: 'search_restaurants',
        arguments: { openOnly: true, limit: 5 },
      });
      expect(searchRes.isError).toBeFalsy();
      const searchData = parseToolJson(searchRes) as {
        untrustedCatalogData: boolean;
        items: Array<{ id: string }>;
      };
      expect(searchData.untrustedCatalogData).toBe(true);
      expect(searchData.items.length).toBeGreaterThan(0);
      const openRestaurantId = searchData.items[0].id;

      // 6. get_menu.
      const menuRes = await clientA.callTool({
        name: 'get_menu',
        arguments: { restaurantId: openRestaurantId, availableOnly: true, limit: 5 },
      });
      expect(menuRes.isError).toBeFalsy();
      const menuData = parseToolJson(menuRes) as {
        items: Array<{ id: string; pricePaise: number }>;
      };
      expect(menuData.items.length).toBeGreaterThan(0);
      const dish = menuData.items[0];

      // 7. add_to_cart.
      const addRes = await clientA.callTool({
        name: 'add_to_cart',
        arguments: { dishId: dish.id, quantity: 1 },
      });
      expect(addRes.isError).toBeFalsy();

      // 8. view_cart.
      const viewRes = await clientA.callTool({ name: 'view_cart', arguments: {} });
      expect(viewRes.isError).toBeFalsy();
      const cartData = parseToolJson(viewRes) as { subtotalPaise: number };
      expect(cartData.subtotalPaise).toBe(dish.pricePaise);

      // 9. preview_order via MCP (MUST NOT leak previewToken).
      const mcpPreview = await clientA.callTool({
        name: 'preview_order',
        arguments: { addressId: addrA.id },
      });
      expect(mcpPreview.isError).toBeFalsy();
      const previewText = JSON.stringify(mcpPreview);
      expect(previewText).not.toContain('previewToken');
      expect(previewText).not.toContain('approvalToken');

      // 10. Unauthorized place_order without x-approval-token header fails.
      const mcpPreviewData = parseToolJson(mcpPreview) as { confirmationId: string };
      const unauthPlace = await clientA.callTool({
        name: 'place_order',
        arguments: { confirmationId: mcpPreviewData.confirmationId },
      });
      expect(unauthPlace.isError).toBe(true);
      expect(JSON.stringify(unauthPlace)).toContain('MISSING_APPROVAL_TOKEN');

      // 11. Human-only approval flow performed through non-MCP apps/api endpoints.
      const apiPreviewRes = await fetch(`${API_URL}/orders/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: bearerA },
        body: JSON.stringify({ addressId: addrA.id }),
      });
      expect(apiPreviewRes.status).toBe(200);
      const apiPreview = (await apiPreviewRes.json()) as {
        confirmationId: string;
        previewToken: string;
        pricing: { totalAmountPaise: number };
        requiresHighValueAck: boolean;
      };

      const approveRes = await fetch(
        `${API_URL}/orders/confirmations/${apiPreview.confirmationId}/approve`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: bearerA },
          body: JSON.stringify({
            previewToken: apiPreview.previewToken,
            expectedTotalPaise: apiPreview.pricing.totalAmountPaise,
          }),
        },
      );
      expect(approveRes.status).toBe(200);
      const approved = (await approveRes.json()) as { approvalToken: string };

      if (apiPreview.requiresHighValueAck) {
        const hvRes = await fetch(
          `${API_URL}/orders/confirmations/${apiPreview.confirmationId}/approve-high-value`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: bearerA },
            body: JSON.stringify({
              approvalToken: approved.approvalToken,
              expectedTotalPaise: apiPreview.pricing.totalAmountPaise,
            }),
          },
        );
        expect(hvRes.status).toBe(200);
      }

      // 12. place_order via MCP using trusted out-of-band x-approval-token header + idempotency.
      const clientApproved = await connectMcp(mcpEndpoint, {
        Authorization: bearerA,
        'x-approval-token': approved.approvalToken,
      });
      const idemKey = `e2e-mcp-${runTag}`;
      const place1 = await clientApproved.callTool({
        name: 'place_order',
        arguments: { confirmationId: apiPreview.confirmationId, idempotencyKey: idemKey },
      });
      expect(place1.isError).toBeFalsy();
      const placedOrder = parseToolJson(place1) as { id: string; orderNumber: string; status: string };
      expect(placedOrder.status).toBe('PLACED');
      expect(JSON.stringify(place1)).not.toContain(approved.approvalToken);

      // Idempotent replay returns identical order.
      const place2 = await clientApproved.callTool({
        name: 'place_order',
        arguments: { confirmationId: apiPreview.confirmationId, idempotencyKey: idemKey },
      });
      expect(place2.isError).toBeFalsy();
      expect((parseToolJson(place2) as { id: string }).id).toBe(placedOrder.id);

      // 13. track_order by owner succeeds; cross-user track_order returns 404.
      const trackA = await clientA.callTool({
        name: 'track_order',
        arguments: { orderId: placedOrder.id },
      });
      expect(trackA.isError).toBeFalsy();

      const clientB = await connectMcp(mcpEndpoint, { Authorization: bearerB });
      const trackB = await clientB.callTool({
        name: 'track_order',
        arguments: { orderId: placedOrder.id },
      });
      expect(trackB.isError).toBe(true);
      expect(JSON.stringify(trackB)).toContain('404');

      // 14. Concurrent clients isolation check.
      const [cartA, cartB] = await Promise.all([
        clientA.callTool({ name: 'view_cart', arguments: {} }),
        clientB.callTool({ name: 'view_cart', arguments: {} }),
      ]);
      expect(cartA.isError).toBeFalsy();
      expect(cartB.isError).toBeFalsy();

      // 15. cancel_order by owner succeeds (PLACED -> CANCELLED).
      const cancelRes = await clientA.callTool({
        name: 'cancel_order',
        arguments: { orderId: placedOrder.id, reason: 'E2E test cleanup' },
      });
      expect(cancelRes.isError).toBeFalsy();
      expect((parseToolJson(cancelRes) as { status: string }).status).toBe('CANCELLED');

      await Promise.all([clientA.close(), clientApproved.close(), clientB.close()]);
    } finally {
      await stop(mcpServer);
    }
  });
});
