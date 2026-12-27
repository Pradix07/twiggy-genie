import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AddressesModule } from './addresses/addresses.module';
import { AgentModule } from './agent/agent.module';
import { AuthModule } from './auth/auth.module';
import { CartModule } from './cart/cart.module';
import { RequestLoggingMiddleware } from './common/middleware/request-logging.middleware';
import { AppConfigModule } from './config/config.module';
import { DatabaseModule } from './database/database.module';
import { EvalModule } from './eval/eval.module';
import { GroupsModule } from './groups/groups.module';
import { HealthModule } from './health/health.module';
import { OrdersModule } from './orders/orders.module';
import { RestaurantsModule } from './restaurants/restaurants.module';
import { SuggestionsModule } from './suggestions/suggestions.module';
import { UsersModule } from './users/users.module';

@Module({
  imports: [
    AppConfigModule,
    ThrottlerModule.forRoot([
      {
        ttl: 60_000,
        limit: 60,
      },
    ]),
    DatabaseModule,
    HealthModule,
    AuthModule,
    UsersModule,
    AddressesModule,
    RestaurantsModule,
    CartModule,
    OrdersModule,
    AgentModule,
    GroupsModule,
    SuggestionsModule,
    EvalModule,
  ],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer): void {
    consumer.apply(RequestLoggingMiddleware).forRoutes('*');
  }
}
