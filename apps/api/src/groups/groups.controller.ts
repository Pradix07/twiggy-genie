import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Patch,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  AddGroupItemDto,
  CreateGroupDto,
  JoinGroupDto,
  PlaceGroupOrderDto,
  PreviewGroupOrderDto,
  UpdateGroupItemDto,
} from './dto/groups.dto';
import { GroupsService } from './groups.service';

@Controller('groups')
@UseGuards(AuthGuard)
export class GroupsController {
  constructor(@Inject(GroupsService) private readonly groupsService: GroupsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@CurrentUser() user: AuthenticatedUser, @Body() dto: CreateGroupDto) {
    return this.groupsService.createGroup(user.id, dto);
  }

  @Get()
  async list(@CurrentUser() user: AuthenticatedUser) {
    return this.groupsService.listGroups(user.id);
  }

  @Post('join')
  @HttpCode(HttpStatus.OK)
  async join(@CurrentUser() user: AuthenticatedUser, @Body() dto: JoinGroupDto) {
    return this.groupsService.joinGroup(user.id, dto);
  }

  @Get(':id')
  async get(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.groupsService.getGroup(user.id, id);
  }

  @Post(':id/rotate-code')
  @HttpCode(HttpStatus.OK)
  async rotateCode(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.groupsService.rotateJoinCode(user.id, id);
  }

  @Post(':id/lock')
  @HttpCode(HttpStatus.OK)
  async lock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.groupsService.setGroupLock(user.id, id, true);
  }

  @Post(':id/unlock')
  @HttpCode(HttpStatus.OK)
  async unlock(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.groupsService.setGroupLock(user.id, id, false);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancel(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.groupsService.cancelGroup(user.id, id);
  }

  @Post(':id/items')
  @HttpCode(HttpStatus.OK)
  async addItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: AddGroupItemDto,
  ) {
    return this.groupsService.addItem(user.id, id, dto);
  }

  @Patch(':id/items/:itemId')
  async updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
    @Body() dto: UpdateGroupItemDto,
  ) {
    return this.groupsService.updateItem(user.id, id, itemId, dto);
  }

  @Delete(':id/items/:itemId')
  async removeItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Param('itemId') itemId: string,
  ) {
    return this.groupsService.removeItem(user.id, id, itemId);
  }

  @Post(':id/preview')
  @HttpCode(HttpStatus.OK)
  async preview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: PreviewGroupOrderDto,
  ) {
    return this.groupsService.previewGroupOrder(user.id, id, dto);
  }

  @Post(':id/orders')
  async placeOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body() dto: PlaceGroupOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.groupsService.placeGroupOrder(user.id, id, dto, idempotencyKey);
    res.status(result.statusCode);
    return result.body;
  }
}
