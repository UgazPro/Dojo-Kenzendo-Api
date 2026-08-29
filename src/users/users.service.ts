import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { badResponse, baseResponse } from '../utilities/base.dto';
import { CreateUsersDTO, UpdateUserDTO, UserTokenDecode } from './users.dto';
import * as bcrypt from 'bcryptjs';

export function resolveTokenRoleNames(user: UserTokenDecode | undefined | null): string[] {
    const roles = user?.roles ?? [];
    return roles
        .map(r => typeof r.rol === 'string' ? r.rol : r.rol?.rol)
        .filter((r): r is string => !!r);
}

@Injectable()

export class UsersService {

    constructor(
        private prismaService: PrismaService
    ) { }

    private async getUserRoleNames(user: UserTokenDecode): Promise<string[]> {
        const fromToken = resolveTokenRoleNames(user);
        if (fromToken.length > 0) {
            return fromToken;
        }
        const roles = await this.prismaService.userRoles.findMany({
            where: { userId: user.id },
            select: { rol: { select: { rol: true } } },
        });
        return roles.map(r => r.rol.rol);
    }

    private buildUserResponseInclude() {
        return {
            roles: {
                include: {
                    rol: true
                },
            },
            dojo: {
                select: {
                    dojo: true,
                    id: true,
                }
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
                        }
                    }
                }
            }
        };
    }

    private readonly roleHierarchy = [
        'Administrador',
        'Líder Maestro',
        'Comisión de Grado',
        'Líder Instructor',
        'Instructor',
        'Estudiante',
        'Representante',
    ];

    private getVisibleRoles(highestRole: string): string[] {
        const index = this.roleHierarchy.indexOf(highestRole);
        return this.roleHierarchy.slice(index);
    }

    async getUsers(
        user: UserTokenDecode,
        dojoId?: string,
        userId?: string,
        deleted?: boolean,
    ) {
        const where: any = {};

        const roleNames = await this.getUserRoleNames(user);
        const isAdmin = roleNames.includes('Administrador');
        if (isAdmin) {
            if (dojoId) {
                where.dojoId = Number(dojoId);
            }
        } else {
            const highestRole: string = this.roleHierarchy.find(r => roleNames.includes(r)) as string;
            const visibleRoles = this.getVisibleRoles(highestRole);
            where.roles = { some: { rol: { rol: { in: visibleRoles } } } };

            const isLiderMaestroOrGrado = highestRole === 'Líder Maestro' || highestRole === 'Comisión de Grado';
            if (isLiderMaestroOrGrado) {
                const childDojos = await this.prismaService.dojos.findMany({
                    where: { parentDojoId: user.dojoId },
                    select: { id: true }
                });
                where.dojoId = { in: [user.dojoId, ...childDojos.map(d => d.id)] };
            } else {
                where.dojoId = user.dojoId;
            }
        }

        where.NOT = [
            {
                roles: { some: { rol: { rol: 'Administrador' } } },
                NOT: { roles: { some: { NOT: { rol: { rol: 'Administrador' } } } } },
            },
        ];

        if (userId) {
            where.id = Number(userId);
        }

        if (!deleted) {
            where.deleted = false;
        }

        try {
            const users = await this.prismaService.users.findMany({
                include: this.buildUserResponseInclude(),
                where: {
                    id: { not: user.id },
                    ...where,
                },
                orderBy: {
                    id: 'asc',
                }
            }).then(user => user.map(us => {
                let { password, ...userWithoutPassword } = us;
                return {
                    ...userWithoutPassword,
                    roles: us?.roles.sort((a,b) => a.rolId - b.rolId).map(role => ({ rol: role.rol.rol, id: role.rol.id })) || [],
                }
            }).sort((a, b) => {
                const rankA = Math.max(...(a.userRanks?.filter(r => r.martialArt.id == 1).map(r => r.currentRankId) ?? [0]));
                const rankB = Math.max(...(b.userRanks?.filter(r => r.martialArt.id == 1).map(r => r.currentRankId) ?? [0]));
                return rankB - rankA;
            }));
            return users;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async getProfileInfo(user: UserTokenDecode) {
        try {
            const userId = user.id;
            if (!userId) {
                badResponse.message = 'Usuario no encontrado en token';
                return badResponse;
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
                    roles: {
                        select: {
                            rol: {
                                select: {
                                    id: true,
                                    rol: true
                                }
                            }
                        }
                    },
                    dojo: {
                        select: { dojo: true, id: true, code: true }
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
                                }
                            }
                        }
                    }
                }
            }).then(user => {
                return {
                    ...user,
                    roles: user?.roles.map(role => ({ rol: role.rol.rol, id: role.rol.id })) || [],
                }
            })

            if (!userFound) {
                badResponse.message = 'Usuario no existe';
                return badResponse;
            }

            return userFound;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async getAllInfoByUser(id: number, user: UserTokenDecode) {
        try {
            const roles = ['Administrador', 'Líder Instructor', 'Instructor', 'Líder Maestro'];
            const findUser = await this.prismaService.users.findUnique({
                where: { id },
                select: {
                    dojoId: true,
                    id: true,
                }
            });

            if (!findUser) {
                badResponse.message = 'Usuario no existe';
                return badResponse;
            }

            const userRoleNames = await this.getUserRoleNames(user);
            if (findUser?.dojoId !== user.dojoId && !userRoleNames.some(r => roles.includes(r))) {
                badResponse.message = 'No tienes permiso para ver este usuario';
                return badResponse;
            }
            const now = new Date();
            const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
            const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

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
                        }
                    },
                    select: {
                        scheduleId: true,
                        attendanceDate: true,
                    }
                }),
                this.prismaService.dojoAttendance.findMany({
                    where: {
                        userId: findUser.id,
                        attendanceDate: {
                            gte: startOfMonth,
                            lte: endOfMonth,
                        }
                    },
                    select: {
                        scheduleId: true,
                        attendanceDate: true,
                    }
                }),
                this.prismaService.payments.findMany({
                    where: {
                        userId: findUser.id,
                        payment_date: {
                            gte: startOfMonth,
                            lte: endOfMonth,
                        }
                    },
                    select: {
                        id: true,
                        payment_date: true,
                        amount: true,
                    }
                }),
                this.prismaService.exams.findMany({
                    where: { userId: findUser.id },
                    include: {
                        activity: true,
                        martialArt: true,
                        ranks: true,
                    }
                }),
                this.prismaService.appliedStudents.findMany({
                    where: { userId: findUser.id },
                    include: {
                        activity: true,
                        martialArt: true,
                        ranks: true,
                    }
                }),
                this.prismaService.activities.findFirst({
                    where: {
                        date: { gt: now },
                        AppliedStudents: {
                            some: { userId: findUser.id }
                        }
                    },
                    orderBy: { date: 'asc' },
                }),
                this.prismaService.activityAttendance.findMany({
                    where: { userId: findUser.id },
                    include: { activity: true },
                    orderBy: { activity: { date: 'desc' } }
                }),
            ]);

            const normalizeDate = (date: Date) => new Date(date).toISOString().split('T')[0];

            const dojoSessions = new Set(
                dojoAttendance.map(item => `${item.scheduleId}-${normalizeDate(item.attendanceDate)}`),
            );

            const userSessions = new Set(
                userAttendance.map(item => `${item.scheduleId}-${normalizeDate(item.attendanceDate)}`),
            );

            const attendancePercentage = dojoSessions.size > 0
                ? Number(((userSessions.size / dojoSessions.size) * 100).toFixed(2))
                : 0;

            const paymentsUpToDate = paymentsThisMonth.length > 0;

            const approvedExamKeys = new Set(
                exams.map(exam => `${exam.activityId}-${exam.martialArtId}-${exam.ranksId}`),
            );

            const appliedExamKeys = new Set(
                appliedStudents.map(applied => `${applied.activityId}-${applied.martialArtId}-${applied.ranksId}`),
            );

            const examsHistory = appliedStudents.map(applied => {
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
                .filter(exam => {
                    const key = `${exam.activityId}-${exam.martialArtId}-${exam.ranksId}`;
                    return !appliedExamKeys.has(key);
                })
                .map(exam => ({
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
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async getRoles(user: UserTokenDecode) {
        try {
            const roles = await this.prismaService.roles.findMany();
            return roles;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async getUserFormOptions(user: UserTokenDecode) {
        try {
            const [
                roles,
                dojos,
                martialArt,
                ranks,
            ] = await Promise.all([
                this.prismaService.roles.findMany(),
                this.prismaService.dojos.findMany({
                    select: { id: true, dojo: true }
                }),
                this.prismaService.martialArts.findMany(),
                this.prismaService.ranks.findMany({
                    select: { id: true, code: true, rank_name: true, belt: true, }
                }),
            ]);

            return {
                roles,
                dojos,
                martialArt,
                ranks,
            }

        } catch {
            badResponse.message = 'Error al obtener las opciones del formulario';
            return badResponse;
        }
    }

    async createUser(user: CreateUsersDTO, profileImg: string, currentUser: UserTokenDecode) {
        try {
            const isAdmin = (await this.getUserRoleNames(currentUser)).includes('Administrador');
            const dojoId = isAdmin ? user.dojoId : currentUser.dojoId;
            const identificationNumber = user.identification.replace(/\D/g, '');
            const hashed = await bcrypt.hash(identificationNumber, 12);
            const userCreated = await this.prismaService.users.create({
                data: {
                    identification: user.identification,
                    name: user.name,
                    lastName: user.lastName,
                    password: hashed,
                    email: user.email,
                    username: user.username,
                    address: user.address,
                    phone: user.phone,
                    sex: user.sex,
                    dojoId: dojoId,
                    birthday: user.birthday,
                    profileImg: profileImg,
                    active: true,
                    deleted: false,
                    enrollmentDate: user.enrollmentDate,
                    roles: {
                        create: user.rolIds.map(rolId => ({ rolId })),
                    },
                },
                include: this.buildUserResponseInclude(),
            });

            await this.prismaService.userRanks.createMany({
                data: user.martialArtRank.map(maritalArtRank => ({
                    userId: userCreated.id,
                    martialArtId: maritalArtRank.martialArtId,
                    currentRankId: maritalArtRank.rankId,
                }))
            })

            baseResponse.data = userCreated;
            baseResponse.message = 'Usuario creado correctamente';
            return baseResponse;

        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async updateUserPassword(user: UserTokenDecode, oldPassword: string, password: string) {
        try {
            const userRecord = await this.prismaService.users.findUnique({
                where: { id: user.id },
            });

            if (!userRecord) {
                badResponse.message = 'Usuario no encontrado';
                return badResponse;
            }

            const isMatch = await bcrypt.compare(oldPassword, userRecord.password);
            if (!isMatch) {
                badResponse.message = 'Contraseña actual incorrecta';
                return badResponse;
            }


            const hashed = await bcrypt.hash(password, 12);
            await this.prismaService.users.update({
                data: {
                    password: hashed,
                },
                where: {
                    id: user.id,
                }
            });
            baseResponse.message = 'Contraseña actualizada correctamente';
            return baseResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async updateUser(user: UpdateUserDTO, id: number, profileImg: string, currentUser: UserTokenDecode) {
        try {
            const userUpdated = await this.prismaService.$transaction(async (tx) => {
                const updated = await tx.users.update({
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
                        profileImg: profileImg,
                    },
                    where: {
                        id: id,
                    },
                    include: this.buildUserResponseInclude(),
                });

                const canManageRoles = id !== currentUser.id;

                if (canManageRoles) {
                    if (user.rolIds?.length) {
                        await tx.userRoles.createMany({
                            data: user.rolIds.map(rolId => ({ userId: id, rolId })),
                            skipDuplicates: true,
                        });
                    }

                    if (user.martialArtRank?.length) {
                        for (const { martialArtId, rankId } of user.martialArtRank) {
                            await tx.userRanks.upsert({
                                where: {
                                    userId_martialArtId: { userId: id, martialArtId },
                                },
                                update: { currentRankId: rankId },
                                create: { userId: id, martialArtId, currentRankId: rankId },
                            });
                        }
                    }
                }

                return updated;
            });

            baseResponse.data = userUpdated;
            baseResponse.message = 'Usuario actualizado correctamente';
            return baseResponse;

        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }

    async deleteUser(id: number) {
        try {
            await this.prismaService.users.update({
                data: {
                    deleted: true,
                    active: false,
                },
                where: {
                    id: id,
                }
            });
            baseResponse.message = 'Usuario eliminado correctamente';
            return baseResponse;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            badResponse.message = message;
            return badResponse;
        }
    }
}
