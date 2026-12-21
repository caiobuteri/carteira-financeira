import { Controller, Get, HttpCode, HttpStatus, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiNoContentResponse, ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiProblems } from '../../../shared/http/api-docs.js';
import { CurrentUser, type AuthenticatedUser } from '../../../shared/http/auth.js';
import { ACCESS_TOKEN_SECURITY } from '../../../shared/http/swagger.js';
import { ListNotificationsUseCase, MarkNotificationReadUseCase } from '../application/use-cases.js';
import {
  notificationPageSchema,
  notificationParamsSchema,
  notificationsQuerySchema,
  presentNotificationPage,
  type NotificationPageResponse,
  type NotificationParams,
  type NotificationsQuery,
} from './notifications.schemas.js';

@ApiTags('Notificações')
@ApiBearerAuth(ACCESS_TOKEN_SECURITY)
@Controller('notifications')
export class NotificationsController {
  constructor(
    private readonly listNotifications: ListNotificationsUseCase,
    private readonly markNotificationRead: MarkNotificationReadUseCase,
  ) {}

  @Get()
  @ApiOperation({
    summary: 'Notificações do usuário (mais recentes primeiro)',
    description:
      'Geradas de forma assíncrona pelo worker a partir dos eventos da carteira; podem levar alguns instantes para aparecer.',
  })
  @ApiOkResponse({ standardSchema: notificationPageSchema })
  @ApiProblems(400, 401)
  async list(
    @CurrentUser() user: AuthenticatedUser,
    @Query({ schema: notificationsQuerySchema }) query: NotificationsQuery,
  ): Promise<NotificationPageResponse> {
    const page = await this.listNotifications.execute({
      userId: user.id,
      limit: query.limit,
      cursor: query.cursor,
      unreadOnly: query.unread,
    });
    return presentNotificationPage(page);
  }

  @Post('read-all')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marca todas as notificações como lidas' })
  @ApiNoContentResponse({ description: 'Feito.' })
  @ApiProblems(401)
  async markAllRead(@CurrentUser() user: AuthenticatedUser): Promise<void> {
    await this.markNotificationRead.all(user.id);
  }

  @Post(':id/read')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Marca uma notificação como lida (idempotente)' })
  @ApiNoContentResponse({ description: 'Marcada como lida.' })
  @ApiProblems(400, 401, 404)
  async markRead(
    @CurrentUser() user: AuthenticatedUser,
    @Param({ schema: notificationParamsSchema }) params: NotificationParams,
  ): Promise<void> {
    await this.markNotificationRead.execute({ userId: user.id, notificationId: params.id });
  }
}
