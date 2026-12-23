import { Module } from '@nestjs/common';
import { AddressesModule } from '../../addresses/addresses.module';
import { CartModule } from '../../cart/cart.module';
import { OrdersModule } from '../../orders/orders.module';
import { RestaurantsModule } from '../../restaurants/restaurants.module';
import { UsersModule } from '../../users/users.module';
import { GENIE_TOOL_PORT } from './genie-tool.port';
import { LocalServicesToolAdapter } from './local-services-tool.adapter';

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
      useExisting: LocalServicesToolAdapter,
    },
  ],
  exports: [LocalServicesToolAdapter, GENIE_TOOL_PORT],
})
export class AgentToolsModule {}
