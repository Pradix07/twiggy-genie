import { Inject, Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PostgresSaver } from '@langchain/langgraph-checkpoint-postgres';
import { Pool } from 'pg';
import type { AppEnv } from '../config/env.schema';

export const LANGGRAPH_CHECKPOINT_SCHEMA = 'langgraph' as const;

/**
 * Manages the official LangGraph PostgreSQL checkpointer in a dedicated
 * `langgraph` schema, fully isolated from production `public` commerce tables.
 * Lazy initialization ensures unit tests and API boot stay side-effect-free.
 */
@Injectable()
export class AgentCheckpointerService implements OnModuleDestroy {
  private pool: Pool | null = null;
  private saver: PostgresSaver | null = null;
  private schemaReady = false;

  constructor(
    @Inject(ConfigService) private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  getSaver(): PostgresSaver {
    if (this.saver) {
      return this.saver;
    }

    const connectionString = this.configService.get('DATABASE_URL', { infer: true });
    this.pool = new Pool({
      connectionString,
      max: 5,
      idleTimeoutMillis: 30_000,
    });
    this.saver = new PostgresSaver(this.pool, undefined, {
      schema: LANGGRAPH_CHECKPOINT_SCHEMA,
    });
    return this.saver;
  }

  /**
   * Idempotently creates the dedicated `langgraph` schema and LangGraph
   * checkpoint tables on demand. Never modifies `public` schema tables.
   */
  async ensureSchema(): Promise<void> {
    if (this.schemaReady) {
      return;
    }

    const saver = this.getSaver();
    if (!this.pool) {
      throw new Error('Checkpoint pool was not initialized');
    }

    await this.pool.query(`CREATE SCHEMA IF NOT EXISTS "${LANGGRAPH_CHECKPOINT_SCHEMA}"`);
    await saver.setup();
    this.schemaReady = true;
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      const poolToClose = this.pool;
      this.pool = null;
      this.saver = null;
      this.schemaReady = false;
      await poolToClose.end();
    }
  }
}
