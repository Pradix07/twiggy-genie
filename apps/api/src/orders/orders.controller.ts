import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import {
  ApproveConfirmationDto,
  ApproveHighValueConfirmationDto,
} from './dto/approve-confirmation.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { ListOrdersDto } from './dto/list-orders.dto';
import { PlaceOrderDto } from './dto/place-order.dto';
import { PreviewOrderDto } from './dto/preview-order.dto';
import { OrdersService } from './orders.service';

@Controller('orders')
@UseGuards(AuthGuard)
export class OrdersController {
  constructor(@Inject(OrdersService) private readonly ordersService: OrdersService) {}

  @Post('preview')
  @HttpCode(HttpStatus.OK)
  async preview(@CurrentUser() user: AuthenticatedUser, @Body() dto: PreviewOrderDto) {
    return this.ordersService.previewOrder(user.id, dto);
  }

  /** HUMAN HTTP API ONLY — NEVER expose as an AI/MCP tool. */
  @Post('confirmations/:id/approve')
  @HttpCode(HttpStatus.OK)
  async approve(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') confirmationId: string,
    @Body() dto: ApproveConfirmationDto,
  ) {
    return this.ordersService.approveConfirmation(user.id, confirmationId, dto);
  }

  /** HUMAN HTTP API ONLY — NEVER expose as an AI/MCP tool. */
  @Post('confirmations/:id/approve-high-value')
  @HttpCode(HttpStatus.OK)
  async approveHighValue(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') confirmationId: string,
    @Body() dto: ApproveHighValueConfirmationDto,
  ) {
    return this.ordersService.approveHighValueConfirmation(user.id, confirmationId, dto);
  }

  @Post()
  async placeOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PlaceOrderDto,
    @Headers('idempotency-key') idempotencyKey: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.ordersService.placeOrder(user.id, dto, idempotencyKey);
    res.status(result.statusCode);
    return result.body;
  }

  @Get()
  async listOrders(@CurrentUser() user: AuthenticatedUser, @Query() query: ListOrdersDto) {
    return this.ordersService.listOrders(user.id, query.page, query.limit);
  }

  @Get(':id')
  async getOrder(@CurrentUser() user: AuthenticatedUser, @Param('id') orderId: string) {
    return this.ordersService.getOrderById(user.id, orderId);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  async cancelOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') orderId: string,
    @Body() dto: CancelOrderDto,
  ) {
    return this.ordersService.cancelOrder(user.id, orderId, dto);
  }
}
