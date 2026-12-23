# `@twiggy-genie/mcp-server`

Model Context Protocol (MCP) server for **Twiggy Genie**, built with the **Official MCP TypeScript SDK** over **stateless Streamable HTTP** (`/mcp`).

## Exact 8 Registered Tools
1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Human-only approval endpoints (`POST /orders/confirmations/:id/approve` and `/approve-high-value`) are **never** registered as MCP tools.

## Required Production Environment Variables
| Variable | Default | Notes |
| --- | --- | --- |
| `NODE_ENV` | `development` | Set to `production` on Railway. |
| `MCP_PORT` | `4100` | HTTP port exposed by the MCP service. |
| `MCP_SERVER_NAME` | `twiggy-genie-mcp` | MCP server identifier. |
| `MCP_SERVER_TRANSPORT` | `streamable-http` | Locked; `stdio` is rejected. |
| `API_BASE_URL` | `http://localhost:4000` | HTTPS URL of `apps/api` in production. |
| `CORS_ORIGIN` | `http://localhost:3000` | Comma-separated exact origins. Wildcard `*` is rejected. |
| `MCP_ALLOWED_HOSTS` | `localhost,127.0.0.1,[::1]` | Comma-separated `Host` allow-list for DNS rebinding protection. Set to your Railway domain in production. |
| `MCP_REQUEST_TIMEOUT_MS` | `15000` | Upstream `apps/api` timeout (`1000`–`60000` ms). |
| `MCP_RATE_LIMIT_MAX` | `120` | Single-instance fixed-window cap for `POST /mcp`. |
| `MCP_RATE_LIMIT_WINDOW_MS` | `60000` | Rate-limit window length in ms. |

`DATABASE_URL` and `OPENAI_API_KEY` are **not** required or used by `apps/mcp-server`.

## Security Controls
- **Stateless Streamable HTTP:** Fresh `McpServer` + `StreamableHTTPServerTransport` per `POST /mcp` request (zero cross-client session leakage; `GET`/`DELETE /mcp` return `405`).
- **Auth & isolation:** Forwards strict `Authorization: Bearer <token>` headers to `apps/api`; malformed headers return `401`. Only `search_restaurants` and `get_menu` allow anonymous access. `userId` is never accepted in MCP arguments.
- **Out-of-band approval:** `place_order` requires a server-issued `x-approval-token` HTTP header supplied strictly by the trusted host integration. `previewToken` and `approvalToken` never appear in tool schemas, responses, or logs.
- **DNS rebinding & Origin checks:** `Host` headers outside `MCP_ALLOWED_HOSTS` and `Origin` headers outside `CORS_ORIGIN` are rejected with `403`.
- **Untrusted catalog data:** Restaurant/dish names and descriptions are sanitized for invisible/bidi chars, flagged for prompt-injection patterns, and tagged with `UNTRUSTED_CATALOG_DATA`.
- **Multi-instance rate limiting:** The built-in limiter is in-memory per instance; complement with edge/gateway rate limiting when scaling horizontally.

## Commands
```bash
pnpm --filter @twiggy-genie/mcp-server build
pnpm --filter @twiggy-genie/mcp-server typecheck
pnpm --filter @twiggy-genie/mcp-server lint
pnpm --filter @twiggy-genie/mcp-server test
```
