import {
    ConflictException,
    ForbiddenException,
    Injectable,
    NotFoundException,
    UnauthorizedException,
} from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { PrismaService } from '../prisma/prisma.service';
import { Prisma } from '@/generated/prisma/client';
import { CreateUsersDTO, UpdateUserDTO, UserTokenDecode } from './users.dto';
import {
    hasAnyRole,
    resolveTokenRoleNames,
    ROLE_HIERARCHY,
} from '@/common/auth/roles';
import { ok } from '../utilities/base.dto';
import { AuditService } from '@/audit/audit.service';
import { AuditAction } from '@/generated/prisma/enums';

const MANAGE_USERS_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Líder Instructor',
    'Instructor',
] as const;

const MANAGE_ROLES_ROLES = ['Administrador', 'Líder Maestro'] as const;

@Injectable()
export class UsersService {
    constructor(
        private prismaService: PrismaService,
        private readonly auditService: AuditService,
    ) {}

    private async getUserRoleNames(user: UserTokenDecode): Promise<string[]> {
        const fromToken = resolveTokenRoleNames(user);
        if (fromToken.length > 0) {
            return fromToken;
        }

        const roles = await this.prismaService.userRoles.findMany({
            where: { userId: user.id },
            select: { rol: { select: { rol: true } } },
        });

        return roles.map((role) => role.rol.rol);
    }

    private buildUserResponseSelect() {
        return {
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
            mustChangePassword: true,
            createdAt: true,
            enrollmentDate: true,
            roles: {
                select: {
                    rolId: true,
                    rol: { select: { id: true, rol: true } },
                },
            },
            dojo: {
                select: {
                    dojo: true,
                    id: true,
                },
            },
            userRanks: {
                select: {
                    currentRankId: true,
                    martialArt: true,
                    rank: {
                        select: {
                            id: true,
                            rank_name: true,
                            belt: true,
                            icon: true,
                            code: true,
                        },
                    },
                },
            },
        } as const;
    }

    private getVisibleRoles(highestRole: string): string[] {
        const index = ROLE_HIERARCHY.indexOf(
            highestRole as (typeof ROLE_HIERARCHY)[number],
        );

        if (index < 0) {
            return ['Representante'];
        }

        return [...ROLE_HIERARCHY.slice(index)];
    }

    private normalizeRoles(
        roles: Array<{ rolId?: number; rol: { id: number; rol: string } }>,
    ) {
        return roles
            .sort((a, b) => (a.rolId ?? 0) - (b.rolId ?? 0))
            .map((role) => ({ rol: role.rol.rol, id: role.rol.id }));
    }

    private async getManagedDojoIds(user: UserTokenDecode): Promise<number[]> {
        const roleNames = await this.getUserRoleNames(user);
        const isAdmin = roleNames.includes('Administrador');
        const isLeader = roleNames.includes('Líder Maestro');

        if (isAdmin) {
            return [];
        }

        if (!isLeader) {
            return [user.dojoId];
        }

        const children = await this.prismaService.dojos.findMany({
            where: { parentDojoId: user.dojoId },
            select: { id: true },
        });

        return [user.dojoId, ...children.map((dojo) => dojo.id)];
    }

    async getUsers(
        user: UserTokenDecode,
        dojoId?: string,
        userId?: string,
        deleted?: boolean,
    ) {
        const roleNames = await this.getUserRoleNames(user);
        const isAdmin = roleNames.includes('Administrador');
        const highestRole = ROLE_HIERARCHY.find((role) =>
            roleNames.includes(role),
        );

        const where: Prisma.UsersWhereInput = {
            id: { not: user.id },
        };

        if (isAdmin) {
            if (dojoId) {
                where.dojoId = Number(dojoId);
            }
        } else {
            const visibleRoles = this.getVisibleRoles(
                highestRole ?? 'Representante',
            );
            where.roles = { some: { rol: { rol: { in: visibleRoles } } } };
            where.NOT = {
                roles: { some: { rol: { rol: 'Administrador' } } },
            };

            if (
                highestRole === 'Líder Maestro' ||
                highestRole === 'Comisión de Grado'
            ) {
                const childDojos = await this.prismaService.dojos.findMany({
                    where: { parentDojoId: user.dojoId },
                    select: { id: true },
                });
                where.dojoId = {
                    in: [user.dojoId, ...childDojos.map((dojo) => dojo.id)],
                };
            } else {
                where.dojoId = user.dojoId;
            }
        }

        if (userId) {
            where.id = Number(userId);
        }

        const includeDeleted = deleted === true && isAdmin;
        if (!includeDeleted) {
            where.deleted = false;
        }

        const users = await this.prismaService.users.findMany({
            select: this.buildUserResponseSelect(),
            where,
            orderBy: {
                id: 'asc',
            },
        });

        return users
            .map((foundUser) => ({
                ...foundUser,
                roles: this.normalizeRoles(foundUser.roles),
            }))
            .sort((a, b) => {
                const rankA = Math.max(
                    ...(a.userRanks
                        ?.filter((rank) => rank.martialArt.id === 1)
                        .map((rank) => rank.currentRankId) ?? [0]),
                );
                const rankB = Math.max(
                    ...(b.userRanks
                        ?.filter((rank) => rank.martialArt.id === 1)
                        .map((rank) => rank.currentRankId) ?? [0]),
                );

                return rankB - rankA;
            });
    }

    async getProfileInfo(user: UserTokenDecode) {
        const userId = user.id;

        if (!userId) {
            throw new UnauthorizedException(
                'Usuario no encontrado en el token',
            );
        }

        const userFound = await this.prismaService.users.findUnique({
            where: { id: userId },
            select: {
                identification: true,
                name: true,
                lastName: true,
                username: true,
                email: true,
                address: true,
                phone: true,
                enrollmentDate: true,
                birthday: true,
                sex: true,
                mustChangePassword: true,
                roles: {
                    select: {
                        rol: {
                            select: {
                                id: true,
                                rol: true,
                            },
                        },
                    },
                },
                dojo: {
                    select: { dojo: true, id: true, code: true },
                },
                userRanks: {
                    select: {
                        martialArt: true,
                        rank: {
                            select: {
                                id: true,
                                rank_name: true,
                                belt: true,
                                icon: true,
                                code: true,
                            },
                        },
                    },
                },
            },
        });

        if (!userFound) {
            throw new NotFoundException('Usuario no existe');
        }

        return {
            ...userFound,
            roles: userFound.roles.map((role) => ({
                rol: role.rol.rol,
                id: role.rol.id,
            })),
        };
    }

    async getAllInfoByUser(id: number, user: UserTokenDecode) {
        const findUser = await this.prismaService.users.findUnique({
            where: { id },
            select: {
                dojoId: true,
                id: true,
                deleted: true,
            },
        });

        if (!findUser || findUser.deleted) {
            throw new NotFoundException('Usuario no existe');
        }

        const canSeeAllDojos = hasAnyRole(user, [
            'Administrador',
            'Líder Maestro',
        ]);

        if (findUser.dojoId !== user.dojoId && !canSeeAllDojos) {
            throw new ForbiddenException(
                'No tienes permiso para ver este usuario',
            );
        }

        const now = new Date();
        const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
        const endOfMonth = new Date(
            now.getFullYear(),
            now.getMonth() + 1,
            0,
            23,
            59,
            59,
            999,
        );

        const [
            dojoAttendance,
            userAttendance,
            paymentsThisMonth,
            exams,
            appliedStudents,
            upcomingExamActivity,
            activityAttendanceHistory,
        ] = await Promise.all([
            this.prismaService.dojoAttendance.findMany({
                where: {
                    dojoId: findUser.dojoId,
                    attendanceDate: {
                        gte: startOfMonth,
                        lte: endOfMonth,
                    },
                },
                select: {
                    scheduleId: true,
                    attendanceDate: true,
                },
            }),
            this.prismaService.dojoAttendance.findMany({
                where: {
                    userId: findUser.id,
                    attendanceDate: {
                        gte: startOfMonth,
                        lte: endOfMonth,
                    },
                },
                select: {
                    scheduleId: true,
                    attendanceDate: true,
                },
            }),
            this.prismaService.payments.findMany({
                where: {
                    userId: findUser.id,
                    payment_date: {
                        gte: startOfMonth,
                        lte: endOfMonth,
                    },
                },
                select: {
                    id: true,
                    payment_date: true,
                    amount: true,
                },
            }),
            this.prismaService.exams.findMany({
                where: { userId: findUser.id },
                include: {
                    activity: true,
                    martialArt: true,
                    ranks: true,
                },
            }),
            this.prismaService.appliedStudents.findMany({
                where: { userId: findUser.id },
                include: {
                    activity: true,
                    martialArt: true,
                    ranks: true,
                },
            }),
            this.prismaService.activities.findFirst({
                where: {
                    date: { gt: now },
                    AppliedStudents: {
                        some: { userId: findUser.id },
                    },
                },
                orderBy: { date: 'asc' },
            }),
            this.prismaService.activityAttendance.findMany({
                where: { userId: findUser.id },
                include: { activity: true },
                orderBy: { activity: { date: 'desc' } },
            }),
        ]);

        const normalizeDate = (date: Date) =>
            new Date(date).toISOString().split('T')[0];

        const dojoSessions = new Set(
            dojoAttendance.map(
                (item) =>
                    `${item.scheduleId}-${normalizeDate(item.attendanceDate)}`,
            ),
        );

        const userSessions = new Set(
            userAttendance.map(
                (item) =>
                    `${item.scheduleId}-${normalizeDate(item.attendanceDate)}`,
            ),
        );

        const attendancePercentage =
            dojoSessions.size > 0
                ? Number(
                      ((userSessions.size / dojoSessions.size) * 100).toFixed(
                          2,
                      ),
                  )
                : 0;

        const paymentsUpToDate = paymentsThisMonth.length > 0;

        const approvedExamKeys = new Set(
            exams.map(
                (exam) =>
                    `${exam.activityId}-${exam.martialArtId}-${exam.ranksId}`,
            ),
        );

        const appliedExamKeys = new Set(
            appliedStudents.map(
                (applied) =>
                    `${applied.activityId}-${applied.martialArtId}-${applied.ranksId}`,
            ),
        );

        const examsHistory = appliedStudents.map((applied) => {
            const key = `${applied.activityId}-${applied.martialArtId}-${applied.ranksId}`;
            const approved = approvedExamKeys.has(key);

            return {
                activity: applied.activity,
                martialArt: applied.martialArt,
                rank: applied.ranks,
                approved,
            };
        });

        const approvedOnly = exams
            .filter((exam) => {
                const key = `${exam.activityId}-${exam.martialArtId}-${exam.ranksId}`;
                return !appliedExamKeys.has(key);
            })
            .map((exam) => ({
                activity: exam.activity,
                martialArt: exam.martialArt,
                rank: exam.ranks,
                approved: true,
            }));

        return {
            attendancePercentage,
            paymentStatus: paymentsUpToDate ? 'AL_DIA' : 'DEUDA',
            examsHistory: [...examsHistory, ...approvedOnly],
            upcomingExam: upcomingExamActivity ?? null,
            activityAttendanceHistory,
        };
    }

    async getRoles() {
        return this.prismaService.roles.findMany({
            orderBy: { id: 'asc' },
        });
    }

    async getUserFormOptions() {
        const [roles, dojos, martialArt, ranks] = await Promise.all([
            this.prismaService.roles.findMany(),
            this.prismaService.dojos.findMany({
                select: { id: true, dojo: true },
            }),
            this.prismaService.martialArts.findMany(),
            this.prismaService.ranks.findMany({
                select: { id: true, code: true, rank_name: true, belt: true },
            }),
        ]);

        return {
            roles,
            dojos,
            martialArt,
            ranks,
        };
    }

    async createUser(
        user: CreateUsersDTO,
        profileImg: string,
        currentUser: UserTokenDecode,
    ) {
        const currentRoles = await this.getUserRoleNames(currentUser);
        const isAdmin = currentRoles.includes('Administrador');

        if (!isAdmin && !hasAnyRole(currentUser, MANAGE_USERS_ROLES)) {
            throw new ForbiddenException(
                'No tienes permisos para crear usuarios',
            );
        }

        if (!isAdmin) {
            await this.assertAssignableRoles(user.rolIds, currentRoles);
        }

        const dojoId = isAdmin ? user.dojoId : currentUser.dojoId;
        const generatedPassword = user.password
            ? undefined
            : randomBytes(12).toString('base64url');
        const password = await bcrypt.hash(
            user.password ?? generatedPassword!,
            12,
        );

        const { userCreated, createdRanks } =
            await this.prismaService.$transaction(async (transaction) => {
                const created = await transaction.users.create({
                    data: {
                        identification: user.identification,
                        name: user.name,
                        lastName: user.lastName,
                        password,
                        email: user.email,
                        username: user.username,
                        address: user.address,
                        phone: user.phone,
                        sex: user.sex,
                        dojoId,
                        birthday: user.birthday,
                        profileImg,
                        active: true,
                        deleted: false,
                        mustChangePassword: true,
                        enrollmentDate: user.enrollmentDate,
                        roles: {
                            create: user.rolIds.map((rolId) => ({ rolId })),
                        },
                    },
                    select: this.buildUserResponseSelect(),
                });

                const createdRanks = user.martialArtRank.length
                    ? await transaction.userRanks.createManyAndReturn({
                          data: user.martialArtRank.map((martialArtRank) => ({
                              userId: created.id,
                              martialArtId: martialArtRank.martialArtId,
                              currentRankId: martialArtRank.rankId,
                          })),
                          select: {
                              id: true,
                              userId: true,
                              martialArtId: true,
                              currentRankId: true,
                          },
                      })
                    : [];

                return { userCreated: created, createdRanks };
            });

        await this.auditService.log({
            entity: 'User',
            entityId: userCreated.id,
            action: AuditAction.CREATE,
            userId: currentUser.id,
            description: `Usuario ${userCreated.name} ${userCreated.lastName} creado`,
            after: {
                ...userCreated,
                roles: this.normalizeRoles(userCreated.roles),
            },
            metadata: { dojoId },
        });

        for (const rank of createdRanks) {
            await this.auditService.log({
                entity: 'UserRank',
                entityId: rank.id,
                action: AuditAction.CREATE,
                userId: currentUser.id,
                description: `Rango inicial asignado a ${userCreated.name} ${userCreated.lastName}`,
                after: rank,
                metadata: {
                    targetUserId: userCreated.id,
                    martialArtId: rank.martialArtId,
                    previousRankId: null,
                    newRankId: rank.currentRankId,
                },
            });
        }

        return ok(
            {
                ...userCreated,
                roles: this.normalizeRoles(userCreated.roles),
                ...(generatedPassword
                    ? { temporaryPassword: generatedPassword }
                    : {}),
            },
            'Usuario creado correctamente',
        );
    }

    async updateUserPassword(
        user: UserTokenDecode,
        oldPassword: string,
        password: string,
    ) {
        const userRecord = await this.prismaService.users.findUnique({
            where: { id: user.id },
            select: { id: true, password: true, deleted: true },
        });

        if (!userRecord || userRecord.deleted) {
            throw new NotFoundException('Usuario no encontrado');
        }

        const isMatch = await bcrypt.compare(oldPassword, userRecord.password);
        if (!isMatch) {
            throw new UnauthorizedException('Contraseña actual incorrecta');
        }

        const hashed = await bcrypt.hash(password, 12);
        await this.prismaService.users.update({
            where: { id: user.id },
            data: {
                password: hashed,
                mustChangePassword: false,
                tokenVersion: { increment: 1 },
            },
        });

        await this.auditService.log({
            entity: 'User',
            entityId: user.id,
            action: AuditAction.UPDATE,
            userId: user.id,
            description: 'Contraseña de usuario actualizada',
            metadata: { field: 'password' },
        });

        return ok(null, 'Contraseña actualizada correctamente');
    }

    async updateUser(
        user: UpdateUserDTO,
        id: number,
        profileImg: string,
        currentUser: UserTokenDecode,
    ) {
        const targetUser = await this.prismaService.users.findUnique({
            where: { id },
            select: {
                id: true,
                dojoId: true,
                deleted: true,
                roles: { select: { rol: { select: { rol: true } } } },
            },
        });

        if (!targetUser || targetUser.deleted) {
            throw new NotFoundException('Usuario no existe');
        }

        const currentRoles = await this.getUserRoleNames(currentUser);
        const isAdmin = currentRoles.includes('Administrador');
        const isSelf = currentUser.id === id;
        const canManageUsers = hasAnyRole(currentUser, MANAGE_USERS_ROLES);
        const canManageRoles = hasAnyRole(currentUser, MANAGE_ROLES_ROLES);

        if (!isSelf && !canManageUsers) {
            throw new ForbiddenException(
                'No tienes permisos para actualizar este usuario',
            );
        }

        if (!isAdmin && !isSelf) {
            const managedDojoIds = await this.getManagedDojoIds(currentUser);
            if (!managedDojoIds.includes(targetUser.dojoId)) {
                throw new ForbiddenException(
                    'No puedes administrar usuarios de otro dojo',
                );
            }
        }

        if (user.rolIds?.length) {
            if (!canManageRoles) {
                throw new ForbiddenException(
                    'No tienes permisos para asignar roles',
                );
            }
            if (!isAdmin) {
                await this.assertAssignableRoles(user.rolIds, currentRoles);
            }
        }

        if (user.martialArtRank?.length && !canManageUsers) {
            throw new ForbiddenException(
                'No tienes permisos para actualizar rangos',
            );
        }

        if (user.password && !isAdmin) {
            throw new ForbiddenException(
                'Usa el endpoint de cambio de contraseña para actualizar tu clave',
            );
        }

        const password = user.password
            ? await bcrypt.hash(user.password, 12)
            : undefined;

        const before = await this.prismaService.users.findUnique({
            where: { id },
            select: this.buildUserResponseSelect(),
        });

        type RankRecord = {
            id: number;
            userId: number;
            martialArtId: number;
            currentRankId: number;
        };

        const { userUpdated, rankChanges } =
            await this.prismaService.$transaction(async (transaction) => {
                const updated = await transaction.users.update({
                    where: { id },
                    data: {
                        identification: user.identification,
                        name: user.name,
                        lastName: user.lastName,
                        email: user.email,
                        sex: user.sex,
                        username: user.username,
                        address: user.address,
                        phone: user.phone,
                        birthday: user.birthday,
                        ...(profileImg ? { profileImg } : {}),
                        ...(password
                            ? {
                                  password,
                                  mustChangePassword: false,
                                  tokenVersion: { increment: 1 },
                              }
                            : {}),
                    },
                    select: this.buildUserResponseSelect(),
                });

                if (user.rolIds?.length) {
                    await transaction.userRoles.createMany({
                        data: user.rolIds.map((rolId) => ({
                            userId: id,
                            rolId,
                        })),
                        skipDuplicates: true,
                    });
                }

                const rankChanges: Array<{
                    before: RankRecord | null;
                    after: RankRecord;
                }> = [];

                if (user.martialArtRank?.length) {
                    for (const {
                        martialArtId,
                        rankId,
                    } of user.martialArtRank) {
                        const existingRank =
                            await transaction.userRanks.findUnique({
                                where: {
                                    userId_martialArtId: {
                                        userId: id,
                                        martialArtId,
                                    },
                                },
                                select: {
                                    id: true,
                                    userId: true,
                                    martialArtId: true,
                                    currentRankId: true,
                                },
                            });

                        const updatedRank =
                            await transaction.userRanks.upsert({
                                where: {
                                    userId_martialArtId: {
                                        userId: id,
                                        martialArtId,
                                    },
                                },
                                update: { currentRankId: rankId },
                                create: {
                                    userId: id,
                                    martialArtId,
                                    currentRankId: rankId,
                                },
                                select: {
                                    id: true,
                                    userId: true,
                                    martialArtId: true,
                                    currentRankId: true,
                                },
                            });

                        if (
                            !existingRank ||
                            existingRank.currentRankId !==
                                updatedRank.currentRankId
                        ) {
                            rankChanges.push({
                                before: existingRank,
                                after: updatedRank,
                            });
                        }
                    }
                }

                return { userUpdated: updated, rankChanges };
            });

        await this.auditService.log({
            entity: 'User',
            entityId: id,
            action: AuditAction.UPDATE,
            userId: currentUser.id,
            description: `Usuario ${userUpdated.name} ${userUpdated.lastName} actualizado`,
            before,
            after: {
                ...userUpdated,
                roles: this.normalizeRoles(userUpdated.roles),
            },
            metadata: {
                dojoId: targetUser.dojoId,
                rolesUpdated: Boolean(user.rolIds?.length),
                ranksUpdated: Boolean(user.martialArtRank?.length),
                passwordUpdated: Boolean(password),
            },
        });

        if (rankChanges.length) {
            const martialArtIds = [
                ...new Set(
                    rankChanges.map((change) => change.after.martialArtId),
                ),
            ];
            const martialArts = await this.prismaService.martialArts.findMany({
                where: { id: { in: martialArtIds } },
                select: { id: true, martialArt: true },
            });
            const martialArtNames = new Map(
                martialArts.map((martialArt) => [
                    martialArt.id,
                    martialArt.martialArt,
                ]),
            );

            for (const change of rankChanges) {
                const martialArtName =
                    martialArtNames.get(change.after.martialArtId) ??
                    'arte marcial';

                await this.auditService.log({
                    entity: 'UserRank',
                    entityId: change.after.id,
                    action: change.before
                        ? AuditAction.UPDATE
                        : AuditAction.CREATE,
                    userId: currentUser.id,
                    description: change.before
                        ? `Rango de ${userUpdated.name} ${userUpdated.lastName} actualizado en ${martialArtName}`
                        : `Rango de ${userUpdated.name} ${userUpdated.lastName} asignado en ${martialArtName}`,
                    before: change.before,
                    after: change.after,
                    metadata: {
                        targetUserId: id,
                        martialArtId: change.after.martialArtId,
                        previousRankId:
                            change.before?.currentRankId ?? null,
                        newRankId: change.after.currentRankId,
                    },
                });
            }
        }

        return ok(
            {
                ...userUpdated,
                roles: this.normalizeRoles(userUpdated.roles),
            },
            'Usuario actualizado correctamente',
        );
    }

    async deleteUser(id: number, currentUser: UserTokenDecode) {
        if (id === currentUser.id) {
            throw new ForbiddenException(
                'No puedes eliminar tu propio usuario',
            );
        }

        const targetUser = await this.prismaService.users.findUnique({
            where: { id },
            select: {
                id: true,
                deleted: true,
                dojoId: true,
                roles: { select: { rol: { select: { rol: true } } } },
            },
        });

        if (!targetUser || targetUser.deleted) {
            throw new NotFoundException('Usuario no existe');
        }

        const currentRoles = await this.getUserRoleNames(currentUser);
        const isAdmin = currentRoles.includes('Administrador');
        const targetIsAdmin = targetUser.roles.some(
            (role) => role.rol.rol === 'Administrador',
        );

        if (targetIsAdmin && !isAdmin) {
            throw new ForbiddenException(
                'No puedes eliminar a un administrador',
            );
        }

        if (!isAdmin) {
            const managedDojoIds = await this.getManagedDojoIds(currentUser);
            if (!managedDojoIds.includes(targetUser.dojoId)) {
                throw new ForbiddenException(
                    'No puedes eliminar usuarios de otro dojo',
                );
            }
        }

        const before = await this.prismaService.users.findUnique({
            where: { id },
            select: this.buildUserResponseSelect(),
        });

        await this.prismaService.users.update({
            where: { id },
            data: {
                deleted: true,
                active: false,
                tokenVersion: { increment: 1 },
            },
        });

        await this.auditService.log({
            entity: 'User',
            entityId: id,
            action: AuditAction.DELETE,
            userId: currentUser.id,
            description: `Usuario ${before?.name ?? id} ${before?.lastName ?? ''} eliminado`,
            before,
            after: before ? { ...before, deleted: true, active: false } : null,
            metadata: { dojoId: targetUser.dojoId },
        });

        return ok(null, 'Usuario eliminado correctamente');
    }

    private async assertAssignableRoles(
        roleIds: number[],
        currentRoles: string[],
    ): Promise<void> {
        if (!roleIds.length) {
            return;
        }

        const roles = await this.prismaService.roles.findMany({
            where: { id: { in: roleIds } },
            select: { rol: true },
        });

        if (roles.length !== new Set(roleIds).size) {
            throw new ConflictException('Uno o más roles no existen');
        }

        const hasPrivilegedRole = roles.some((role) =>
            ['Administrador', 'Líder Maestro'].includes(role.rol),
        );

        if (hasPrivilegedRole && !currentRoles.includes('Administrador')) {
            throw new ForbiddenException(
                'Solo un administrador puede asignar roles privilegiados',
            );
        }
    }
}
