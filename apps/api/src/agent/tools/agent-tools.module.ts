import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AddressesModule } from '../../addresses/addresses.module';
import { CartModule } from '../../cart/cart.module';
import type { AppEnv } from '../../config/env.schema';
import { OrdersModule } from '../../orders/orders.module';
import { RestaurantsModule } from '../../restaurants/restaurants.module';
import { UsersModule } from '../../users/users.module';
import { GENIE_TOOL_PORT, type GenieToolPort } from './genie-tool.port';
import { LocalServicesToolAdapter } from './local-services-tool.adapter';
import { McpHttpToolAdapter } from './mcp-http-tool.adapter';

@Module({
  imports: [
    RestaurantsModule,
    CartModule,
    OrdersModule,
    UsersModule,
    AddressesModule,
  ],
  providers: [
    LocalServicesToolAdapter,
    {
      provide: GENIE_TOOL_PORT,
      inject: [ConfigService, LocalServicesToolAdapter],
      useFactory: (
        configService: ConfigService<AppEnv, true>,
        localAdapter: LocalServicesToolAdapter,
      ): GenieToolPort => {
        const transport = configService.get('TOOL_TRANSPORT', { infer: true });
        const mcpUrl = configService.get('MCP_SERVER_URL', { infer: true });
        if (transport === 'mcp' && mcpUrl) {
          return new McpHttpToolAdapter(configService);
        }
        return localAdapter;
      },
    },
  ],
  exports: [LocalServicesToolAdapter, GENIE_TOOL_PORT],
})
export class AgentToolsModule {}
