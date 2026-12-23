import { Module } from '@nestjs/common';
import { AppConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { UsersModule } from '../users/users.module';
import { AgentCheckpointerService } from './agent-checkpointer.service';
import { AgentController } from './agent.controller';
import { ConversationStoreService } from './conversation-store.service';
import { GenieGraphService } from './genie-graph.service';
import { AgentToolsModule } from './tools/agent-tools.module';

/**
 * Day 6 Agent module exposing authenticated `/agent/threads` HTTP endpoints.
 */
@Module({
  imports: [AppConfigModule, DatabaseModule, UsersModule, AgentToolsModule],
  controllers: [AgentController],
  providers: [
    AgentCheckpointerService,
    ConversationStoreService,
    GenieGraphService,
  ],
  exports: [
    AgentCheckpointerService,
    ConversationStoreService,
    GenieGraphService,
  ],
})
export class AgentModule {}
