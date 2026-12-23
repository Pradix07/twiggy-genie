import {
  CanActivate,
  ExecutionContext,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { TokenService } from '../../auth/token.service';
import type { RequestWithAuth } from '../../auth/types/authenticated-user.type';
import { PrismaService } from '../../database/prisma.service';

/**
 * Optional authentication guard for public catalog endpoints.
 * - Requests with NO Authorization header proceed anonymously (`request.user` stays undefined).
 * - Requests WITH an Authorization header are strictly validated using the same
 *   rules as AuthGuard (without weakening AuthGuard itself).
 */
@Injectable()
export class OptionalAuthGuard implements CanActivate {
  constructor(
    @Inject(PrismaService) private readonly prisma: PrismaService,
    @Inject(TokenService) private readonly tokenService: TokenService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<RequestWithAuth>();
    const authHeader = request.headers.authorization;

    if (authHeader === undefined) {
      return true;
    }

    if (typeof authHeader !== 'string') {
      throw new UnauthorizedException('Authentication required');
    }

    const bearerMatch = /^Bearer ([^\s]+)$/.exec(authHeader);
    if (!bearerMatch) {
      throw new UnauthorizedException('Authentication required');
    }

    const tokenHash = this.tokenService.hashToken(bearerMatch[1]);
    const session = await this.prisma.authSession.findUnique({
      where: { tokenHash },
      select: {
        id: true,
        expiresAt: true,
        revokedAt: true,
        user: {
          select: {
            id: true,
            email: true,
            role: true,
            status: true,
          },
        },
      },
    });

    if (
      !session ||
      session.revokedAt !== null ||
      session.expiresAt.getTime() <= Date.now() ||
      session.user.status !== 'ACTIVE'
    ) {
      throw new UnauthorizedException('Authentication required');
    }

    request.user = {
      id: session.user.id,
      email: session.user.email,
      role: session.user.role,
      sessionId: session.id,
    };

    return true;
  }
}
