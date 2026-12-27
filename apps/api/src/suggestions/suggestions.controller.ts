import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { OptionalAuthGuard } from '../restaurants/guards/optional-auth.guard';
import { SuggestionsQueryDto } from './dto/suggestions-query.dto';
import { SuggestionsService } from './suggestions.service';

@Controller('suggestions')
export class SuggestionsController {
  constructor(
    @Inject(SuggestionsService) private readonly suggestionsService: SuggestionsService,
  ) {}

  @Get()
  @UseGuards(OptionalAuthGuard)
  async getSuggestions(
    @Query() query: SuggestionsQueryDto,
    @Req() req: Request & { user?: AuthenticatedUser },
  ) {
    return this.suggestionsService.getSuggestions(query, req.user?.id ?? null);
  }
}
