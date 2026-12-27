import { Body, Controller, HttpCode, HttpStatus, Inject, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CreateEvalTokenDto } from './dto/eval-token.dto';
import { EvalService } from './eval.service';

@Controller('api/eval')
@UseGuards(ThrottlerGuard)
export class EvalController {
  constructor(@Inject(EvalService) private readonly evalService: EvalService) {}

  @Post('token')
  @HttpCode(HttpStatus.CREATED)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  async createToken(@Body() dto: CreateEvalTokenDto) {
    return this.evalService.issueEvalToken(dto);
  }
}
