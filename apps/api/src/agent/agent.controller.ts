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
  UseGuards,
} from '@nestjs/common';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { AuthGuard } from '../auth/guards/auth.guard';
import type { AuthenticatedUser } from '../auth/types/authenticated-user.type';
import { ConversationStoreService } from './conversation-store.service';
import { CreateThreadDto } from './dto/create-thread.dto';
import { ListThreadsDto } from './dto/list-threads.dto';
import { ResumeThreadDto } from './dto/resume-thread.dto';
import { SendMessageDto } from './dto/send-message.dto';
import { GenieGraphService } from './genie-graph.service';

function extractBearerToken(header?: string): string | undefined {
  if (!header) return undefined;
  const parts = header.trim().split(/\s+/);
  if (parts.length !== 2 || parts[0].toLowerCase() !== 'bearer') return undefined;
  const token = parts[1].trim();
  return token.length > 0 ? token : undefined;
}

@Controller('agent/threads')
@UseGuards(AuthGuard)
export class AgentController {
  constructor(
    @Inject(ConversationStoreService)
    private readonly conversationStore: ConversationStoreService,
    @Inject(GenieGraphService)
    private readonly genieGraphService: GenieGraphService,
  ) {}

  @Post()
  async createThread(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateThreadDto,
  ) {
    return this.conversationStore.createThread(user.id, dto.title);
  }

  @Get()
  async listThreads(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListThreadsDto,
  ) {
    return this.conversationStore.listThreads(user.id, query.page, query.limit);
  }

  @Get(':threadId/messages')
  async listMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Query() query: ListThreadsDto,
  ) {
    return this.conversationStore.listMessages(user.id, threadId, query.page, query.limit);
  }

  @Post(':threadId/messages')
  @HttpCode(HttpStatus.OK)
  async sendMessage(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Body() dto: SendMessageDto,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    return this.genieGraphService.runUserTurn(threadId, dto.message, {
      user,
      accessToken: extractBearerToken(authHeader),
    });
  }

  @Post(':threadId/resume')
  @HttpCode(HttpStatus.OK)
  async resumeThread(
    @CurrentUser() user: AuthenticatedUser,
    @Param('threadId') threadId: string,
    @Body() dto: ResumeThreadDto,
    @Headers('authorization') authHeader: string | undefined,
  ) {
    return this.genieGraphService.resumeOrderApproval(
      user,
      threadId,
      dto,
      extractBearerToken(authHeader),
    );
  }
}
