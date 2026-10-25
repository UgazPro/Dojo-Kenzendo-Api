import {
    CanActivate,
    ExecutionContext,
    Injectable,
    UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '@/prisma/prisma.service';
import { IS_PUBLIC_KEY } from '@/common/decorators/public.decorator';
import { TokenRole } from '@/common/auth/roles';

interface AuthTokenPayload {
    sub?: number;
    id?: number;
    tokenVersion?: number;
    [key: string]: unknown;
}

interface CachedUserState {
    active: boolean;
    deleted: boolean;
    tokenVersion: number;
    dojoId: number;
    roles: TokenRole[];
}

const USER_STATE_TTL_MS = 15_000;

@Injectable()
export class AuthGuard implements CanActivate {
    private readonly userStateCache = new Map<
        number,
        { expiresAt: number; state: CachedUserState }
    >();

    constructor(
        private readonly jwtService: JwtService,
        private readonly reflector: Reflector,
        private readonly prismaService: PrismaService,
    ) {}

    async canActivate(context: ExecutionContext): Promise<boolean> {
        const isPublic = this.reflector.getAllAndOverride<boolean>(
            IS_PUBLIC_KEY,
            [context.getHandler(), context.getClass()],
        );

        if (isPublic) {
            return true;
        }

        const request = context.switchToHttp().getRequest();
        const authHeader = request.headers['authorization'];

        if (
            typeof authHeader !== 'string' ||
            !authHeader.startsWith('Bearer ')
        ) {
            throw new UnauthorizedException('Token no enviado');
        }

        const token = authHeader.slice('Bearer '.length).trim();

        if (!token) {
            throw new UnauthorizedException('Token no enviado');
        }

        let payload: AuthTokenPayload;

        try {
            payload =
                await this.jwtService.verifyAsync<AuthTokenPayload>(token);
        } catch {
            throw new UnauthorizedException('Token inválido o expirado');
        }

        const userId = payload.sub ?? payload.id;

        if (!userId || Number.isNaN(Number(userId))) {
            throw new UnauthorizedException('Token inválido o expirado');
        }

        const userState = await this.getUserState(Number(userId));

        if (!userState || userState.deleted || !userState.active) {
            throw new UnauthorizedException('Token inválido o expirado');
        }

        if ((payload.tokenVersion ?? 0) !== userState.tokenVersion) {
            throw new UnauthorizedException('Token inválido o expirado');
        }

        request['user'] = {
            ...payload,
            id: Number(userId),
            sub: Number(userId),
            dojoId: userState.dojoId,
            roles: userState.roles,
            tokenVersion: userState.tokenVersion,
        };

        return true;
    }

    private async getUserState(
        userId: number,
    ): Promise<CachedUserState | null> {
        const cached = this.userStateCache.get(userId);

        if (cached && cached.expiresAt > Date.now()) {
            return cached.state;
        }

        const user = await this.prismaService.users.findUnique({
            where: { id: userId },
            select: {
                active: true,
                deleted: true,
                tokenVersion: true,
                dojoId: true,
                roles: {
                    select: {
                        rol: {
                            select: { id: true, rol: true },
                        },
                    },
                },
            },
        });

        if (!user) {
            this.userStateCache.delete(userId);
            return null;
        }

        const state: CachedUserState = {
            active: user.active,
            deleted: user.deleted,
            tokenVersion: user.tokenVersion,
            dojoId: user.dojoId,
            roles: user.roles.map((role) => ({
                id: role.rol.id,
                rol: role.rol.rol,
            })),
        };

        this.userStateCache.set(userId, {
            expiresAt: Date.now() + USER_STATE_TTL_MS,
            state,
        });

        return state;
    }
}
