import { Module } from '@nestjs/common';
import { OptionalAuthGuard } from './guards/optional-auth.guard';
import { RestaurantsController } from './restaurants.controller';
import { RestaurantsService } from './restaurants.service';

@Module({
  controllers: [RestaurantsController],
  providers: [RestaurantsService, OptionalAuthGuard],
  exports: [RestaurantsService],
})
export class RestaurantsModule {}
