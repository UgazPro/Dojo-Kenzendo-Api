import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { OAuth2Client } from 'google-auth-library';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { GoogleAuthDTO, LoginDTO, ResponseLogin } from './auth.dto';
import { ok } from '../utilities/base.dto';

interface LoginUser {
    id: number;
    identification: string;
    name: string;
    lastName: string;
    email: string;
    username: string;
    address: string;
    phone: string;
    sex: string;
    dojoId: number;
    birthday: Date;
    profileImg: string;
    active: boolean;
    deleted: boolean;
    tokenVersion: number;
    mustChangePassword: boolean;
    createdAt: Date;
    enrollmentDate: Date;
    password: string;
    roles: Array<{ rol: { id: number; rol: string } }>;
    dojo: { id: number; dojo: string; code: string };
}

const loginUserSelect = {
    id: true,
    identification: true,
    name: true,
    lastName: true,
    email: true,
    username: true,
    address: true,
    phone: true,
    sex: true,
    dojoId: true,
    birthday: true,
    profileImg: true,
    active: true,
    deleted: true,
    tokenVersion: true,
    mustChangePassword: true,
    createdAt: true,
    enrollmentDate: true,
    password: true,
    roles: {
        select: {
            rol: {
                select: { id: true, rol: true },
            },
        },
    },
    dojo: {
        select: {
            id: true,
            dojo: true,
            code: true,
        },
    },
} as const;

@Injectable()
export class AuthService {
    private readonly googleClient: OAuth2Client;

    constructor(
        private readonly prismaService: PrismaService,
        private readonly configService: ConfigService,
        private readonly jwtService: JwtService,
    ) {
        this.googleClient = new OAuth2Client(
            this.configService.get<string>('GOOGLE_CLIENT_ID'),
        );
    }

    async authenticateWithGoogle(idToken: string) {
        let payload;

        try {
            const ticket = await this.googleClient.verifyIdToken({
                idToken,
                audience: this.configService.get<string>('GOOGLE_CLIENT_ID'),
            });
            payload = ticket.getPayload();
        } catch {
            throw new UnauthorizedException(
                'Token de Google no válido o expirado',
            );
        }

        if (!payload?.email) {
            throw new UnauthorizedException(
                'Token de Google no válido o expirado',
            );
        }

        const user = await this.prismaService.users.findUnique({
            where: { email: payload.email },
            select: loginUserSelect,
        });

        if (!user || user.deleted || !user.active) {
            throw new UnauthorizedException(
                'No existe una cuenta activa asociada a este correo',
            );
        }

        return this.buildLoginResponse(user);
    }

    async updateGoogleAuth(id: number, userData: GoogleAuthDTO) {
        const user = await this.prismaService.users.findUnique({
            where: { id },
            select: { id: true, deleted: true, active: true },
        });

        if (!user || user.deleted || !user.active) {
            throw new UnauthorizedException('Usuario no encontrado');
        }

        await this.prismaService.users.update({
            where: { id },
            data: {
                identification: userData.identification,
                address: userData.address,
                phone: userData.phone,
                birthday: userData.birthday,
                dojoId: userData.dojoId,
                enrollmentDate: userData.enrollmentDate,
            },
        });

        return ok(null, 'Perfil actualizado correctamente');
    }

    async login(credentials: LoginDTO) {
        const user = await this.prismaService.users.findUnique({
            where: { username: credentials.username },
            select: loginUserSelect,
        });

        if (!user || user.deleted || !user.active) {
            throw new UnauthorizedException('Credenciales inválidas');
        }

        const isValid = await bcrypt.compare(
            credentials.password,
            user.password,
        );

        if (!isValid) {
            throw new UnauthorizedException('Credenciales inválidas');
        }

        return this.buildLoginResponse(user);
    }

    private async buildLoginResponse(user: LoginUser): Promise<ResponseLogin> {
        const roles = user.roles;
        const safeUser: Partial<LoginUser> = { ...user };
        delete safeUser.password;

        const token = await this.jwtService.signAsync({
            ...safeUser,
            sub: user.id,
            id: user.id,
            dojoId: user.dojoId,
            roles: roles.map((role) => ({
                id: role.rol.id,
                rol: role.rol.rol,
            })),
            tokenVersion: user.tokenVersion,
            mustChangePassword: user.mustChangePassword,
        });

        const response: ResponseLogin = {
            success: true,
            message: `Bienvenido ${user.name} ${user.lastName}`,
            data: null,
            token,
        };

        return response;
    }
}
