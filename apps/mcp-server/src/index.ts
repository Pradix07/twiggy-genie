import { validateMcpEnv } from './config/env.js';
import { createMcpApp } from './server.js';

async function bootstrap(): Promise<void> {
  const env = validateMcpEnv(process.env);
  const { start, stop } = createMcpApp(env);
  const server = await start();

  console.info(
    JSON.stringify({
      event: 'mcp_server_started',
      service: env.MCP_SERVER_NAME,
      transport: env.MCP_SERVER_TRANSPORT,
      port: env.MCP_PORT,
    }),
  );

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.info(JSON.stringify({ event: 'mcp_server_stopping', signal }));
    try {
      await stop(server);
      process.exit(0);
    } catch {
      process.exit(1);
    }
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });
}

bootstrap().catch(() => {
  console.error(
    JSON.stringify({
      event: 'mcp_server_bootstrap_failed',
      message: 'MCP server failed to start due to invalid configuration or port conflict',
    }),
  );
  process.exit(1);
});
