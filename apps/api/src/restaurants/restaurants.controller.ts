import { Controller, Get, Inject, Param, Query, Req, UseGuards } from '@nestjs/common';
import type { RequestWithAuth } from '../auth/types/authenticated-user.type';
import { EtaQueryDto } from './dto/eta-query.dto';
import { GetMenuDto } from './dto/get-menu.dto';
import { SearchRestaurantsDto } from './dto/search-restaurants.dto';
import { OptionalAuthGuard } from './guards/optional-auth.guard';
import { RestaurantsService } from './restaurants.service';

@Controller('restaurants')
@UseGuards(OptionalAuthGuard)
export class RestaurantsController {
  constructor(
    @Inject(RestaurantsService) private readonly restaurantsService: RestaurantsService,
  ) {}

  @Get()
  async search(@Query() query: SearchRestaurantsDto, @Req() req: RequestWithAuth) {
    return this.restaurantsService.searchRestaurants(query, req.user);
  }

  @Get('cuisines')
  async listCuisines() {
    return this.restaurantsService.listCuisines();
  }

  @Get('allergens')
  async listAllergens() {
    return this.restaurantsService.listAllergens();
  }

  @Get(':id')
  async getById(
    @Param('id') id: string,
    @Query() query: EtaQueryDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.restaurantsService.getRestaurantById(id, query, req.user);
  }

  @Get(':id/menu')
  async getMenu(
    @Param('id') id: string,
    @Query() query: GetMenuDto,
    @Req() req: RequestWithAuth,
  ) {
    return this.restaurantsService.getMenu(id, query, req.user);
  }
}
