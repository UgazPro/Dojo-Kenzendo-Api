import { PrismaService } from '@/prisma/prisma.service';
import {
    Injectable,
    BadRequestException,
    ForbiddenException,
    InternalServerErrorException,
    NotFoundException,
    HttpException,
} from '@nestjs/common';
import {
    ActivityDto,
    ActivityFilterDto,
    ActivityImagesDto,
    AppliedManyStudentsDto,
    AuthorizeAppliedDto,
    ExamStudentsDto,
    MarkActivityAttendanceDto,
} from './activities.dto';
import { ok } from '@/utilities/base.dto';
import { UserTokenDecode } from '@/users/users.dto';
import { hasAnyRole, resolveTokenRoleNames } from '@/common/auth/roles';

const MANAGER_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Comisión de Grado',
    'Líder Instructor',
    'Instructor',
] as const;

@Injectable()
export class ActivitiesService {
    constructor(private readonly prismaService: PrismaService) {}

    private isManager(user: UserTokenDecode): boolean {
        return hasAnyRole(user, MANAGER_ROLES);
    }

    private async getAllowedDojoIds(
        user: UserTokenDecode,
    ): Promise<number[] | null> {
        if (hasAnyRole(user, ['Administrador'])) {
            return null;
        }

        if (hasAnyRole(user, ['Líder Maestro'])) {
            const children = await this.prismaService.dojos.findMany({
                where: { parentDojoId: user.dojoId },
                select: { id: true },
            });

            return [user.dojoId, ...children.map((dojo) => dojo.id)];
        }

        return [user.dojoId];
    }

    private async assertDojosInScope(
        dojoIds: number[],
        user: UserTokenDecode,
    ): Promise<void> {
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (allowedDojoIds === null) {
            return;
        }

        if (dojoIds.some((dojoId) => !allowedDojoIds.includes(dojoId))) {
            throw new ForbiddenException(
                'No puedes administrar actividades de otro dojo',
            );
        }
    }

    private async assertUsersInScope(
        userIds: number[],
        user: UserTokenDecode,
    ): Promise<void> {
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (allowedDojoIds === null) {
            return;
        }

        const uniqueUserIds = [...new Set(userIds)];
        const users = await this.prismaService.users.findMany({
            where: { id: { in: uniqueUserIds } },
            select: { id: true, dojoId: true },
        });

        if (users.length !== uniqueUserIds.length) {
            throw new NotFoundException('Uno o más usuarios no existen');
        }

        if (
            users.some(
                (foundUser) => !allowedDojoIds.includes(foundUser.dojoId),
            )
        ) {
            throw new ForbiddenException(
                'No puedes administrar usuarios de otro dojo',
            );
        }
    }

    private async assertActivityInScope(
        activityId: number,
        user: UserTokenDecode,
    ): Promise<void> {
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (allowedDojoIds === null) {
            return;
        }

        const activity = await this.prismaService.activities.findUnique({
            where: { id: activityId },
            select: {
                deleted: true,
                ActivityDojos: { select: { dojoId: true } },
            },
        });

        if (!activity || activity.deleted) {
            throw new NotFoundException('Actividad no encontrada');
        }

        if (
            !activity.ActivityDojos.some((activityDojo) =>
                allowedDojoIds.includes(activityDojo.dojoId),
            )
        ) {
            throw new ForbiddenException(
                'No puedes administrar actividades de otro dojo',
            );
        }
    }

    private async assertApplicationsInScope(
        ids: number[],
        user: UserTokenDecode,
    ): Promise<void> {
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (allowedDojoIds === null) {
            return;
        }

        const applications = await this.prismaService.appliedStudents.findMany({
            where: { id: { in: ids } },
            select: { user: { select: { dojoId: true } } },
        });

        if (applications.length !== new Set(ids).size) {
            throw new NotFoundException('Una o más postulaciones no existen');
        }

        if (
            applications.some(
                (application) =>
                    !allowedDojoIds.includes(application.user.dojoId),
            )
        ) {
            throw new ForbiddenException(
                'No puedes administrar postulaciones de otro dojo',
            );
        }
    }

    async getActivities(filters: ActivityFilterDto) {
        const where: any = {
            deleted: filters.deleted ?? false,
        };

        // Por defecto solo próximas (hoy en adelante) si no se pide historial
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (!filters?.includePast) {
            where.date = { gte: today };
        }

        if (filters?.dojoId) {
            where.ActivityDojos = { some: { dojoId: filters.dojoId } };
        }

        if (filters?.startDate && filters?.endDate) {
            const start = new Date(filters.startDate);
            start.setHours(0, 0, 0, 0);
            const end = new Date(filters.endDate);
            end.setHours(23, 59, 59, 999);
            where.date = { gte: start, lte: end };
        }

        if (filters?.place) {
            where.place = { contains: filters.place, mode: 'insensitive' };
        }

        if (filters?.name) {
            where.name = { contains: filters.name, mode: 'insensitive' };
        }

        try {
            const activities = await this.prismaService.activities.findMany({
                where,
                include: {
                    ActivityDojos: {
                        select: {
                            dojo: {
                                select: {
                                    id: true,
                                    dojo: true,
                                    address: true,
                                },
                            },
                        },
                    },
                    _count: {
                        select: {
                            AppliedStudents: true,
                        },
                    },
                },
                orderBy: { date: 'asc' },
            });

            return activities.map(({ _count, ...activity }) => ({
                ...activity,
                postulated: _count.AppliedStudents,
            }));
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener las actividades',
            );
        }
    }

    async getCurrentActivity(dojoId?: number) {
        const now = new Date();
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(now);
        endOfDay.setHours(23, 59, 59, 999);

        const where: any = {
            date: {
                gte: startOfDay,
                lte: endOfDay,
            },
        };

        if (dojoId) {
            where.ActivityDojos = { some: { dojoId } };
        }

        try {
            const activity = await this.prismaService.activities.findFirst({
                where,
                orderBy: { date: 'asc' },
                include: {
                    ActivityDojos: {
                        include: {
                            dojo: {
                                select: { id: true, dojo: true, address: true },
                            },
                        },
                    },
                },
            });
            return activity;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async createActivity(activity: ActivityDto, user: UserTokenDecode) {
        await this.assertDojosInScope(activity.dojoIds, user);

        const today = new Date();
        const minDate = new Date();
        minDate.setDate(today.getDate() + 7);

        if (activity.date < minDate) {
            throw new BadRequestException(
                'La fecha debe ser al menos 7 días después de hoy',
            );
        }

        try {
            const created = await this.prismaService.activities.create({
                data: {
                    name: activity.name,
                    date: activity.date,
                    place: activity.place,
                    type: activity.type,
                    description: activity.description,
                    latitude: activity.latitude,
                    longitude: activity.longitude,
                    price: activity.price,
                },
            });

            await this.prismaService.activityDojos.createMany({
                data: activity.dojoIds.map((dojoId) => ({
                    dojoId,
                    activityId: created.id,
                })),
                skipDuplicates: true,
            });

            const newActivity = await this.prismaService.activities.findUnique({
                where: { id: created.id },
                include: {
                    ActivityDojos: {
                        select: {
                            dojo: {
                                select: { id: true, dojo: true, address: true },
                            },
                        },
                    },
                },
            });

            return ok(newActivity, 'Actividad creada correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async updateActivity(
        id: number,
        activity: ActivityDto,
        user: UserTokenDecode,
    ) {
        await this.assertActivityInScope(id, user);
        await this.assertDojosInScope(activity.dojoIds, user);

        const today = new Date();
        const minDate = new Date();
        minDate.setDate(today.getDate() + 7);

        if (activity.date < minDate) {
            throw new BadRequestException(
                'La fecha debe ser al menos 7 días después de hoy',
            );
        }

        try {
            await this.prismaService.activities.update({
                where: { id },
                data: {
                    name: activity.name,
                    date: activity.date,
                    place: activity.place,
                    type: activity.type,
                    description: activity.description,
                    latitude: activity.latitude,
                    longitude: activity.longitude,
                },
            });

            await this.prismaService.activityDojos.deleteMany({
                where: { activityId: id },
            });

            if (activity.dojoIds.length) {
                await this.prismaService.activityDojos.createMany({
                    data: activity.dojoIds.map((dojoId) => ({
                        dojoId,
                        activityId: id,
                    })),
                    skipDuplicates: true,
                });
            }

            const updated = await this.prismaService.activities.findUnique({
                where: { id },
                include: {
                    ActivityDojos: {
                        select: {
                            dojo: {
                                select: { id: true, dojo: true, address: true },
                            },
                        },
                    },
                },
            });

            return ok(updated, 'Actividad actualizada correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async deleteActivity(id: number, user: UserTokenDecode) {
        try {
            const findActivity = await this.prismaService.activities.findUnique(
                { where: { id } },
            );

            if (!findActivity) {
                throw new NotFoundException('Actividad no encontrada');
            }

            if (!resolveTokenRoleNames(user).includes('Administrador')) {
                throw new ForbiddenException(
                    'No tienes permisos para eliminar esta actividad',
                );
            }

            await this.prismaService.activities.update({
                where: { id },
                data: {
                    deleted: true,
                },
            });

            return ok(null, 'Actividad eliminada correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async getActivityAttendance(activityId: number) {
        try {
            const attendance =
                await this.prismaService.activityAttendance.findMany({
                    where: { activityId },
                    include: {
                        user: {
                            select: {
                                id: true,
                                name: true,
                                lastName: true,
                                identification: true,
                            },
                        },
                    },
                });
            return attendance;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async markActivityAttendance(
        data: MarkActivityAttendanceDto,
        user: UserTokenDecode,
    ) {
        if (!data.userIds.length) {
            throw new BadRequestException('Debe enviar al menos un usuario');
        }

        await this.assertActivityInScope(data.activityId, user);

        const activity = await this.prismaService.activities.findUnique({
            where: { id: data.activityId },
            select: { id: true, deleted: true },
        });

        if (!activity || activity.deleted) {
            throw new NotFoundException('Actividad no encontrada');
        }

        const uniqueUserIds = [...new Set(data.userIds)];
        await this.assertUsersInScope(uniqueUserIds, user);
        const validUsers = await this.prismaService.users.count({
            where: {
                id: { in: uniqueUserIds },
                active: true,
                deleted: false,
            },
        });

        if (validUsers !== uniqueUserIds.length) {
            throw new BadRequestException(
                'Uno o más usuarios no existen o están inactivos',
            );
        }

        try {
            const records = uniqueUserIds.map((userId) => ({
                activityId: data.activityId,
                userId,
            }));

            const result =
                await this.prismaService.activityAttendance.createMany({
                    data: records,
                    skipDuplicates: true,
                });

            return ok(result, 'Asistencia registrada correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al registrar la asistencia',
            );
        }
    }

    //Historial de exámenes
    async getExams(
        user: UserTokenDecode,
        activityId?: number,
        userId?: number,
        martialArtId?: number,
    ) {
        const where: any = {};
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (activityId) where.activityId = activityId;
        if (userId) where.userId = userId;

        if (!this.isManager(user)) {
            where.userId = user.id;
        } else if (allowedDojoIds !== null) {
            where.user = { dojoId: { in: allowedDojoIds } };
        }
        if (martialArtId) where.martialArtId = martialArtId;

        try {
            const exams = await this.prismaService.exams.findMany({
                where,
                include: {
                    activity: {
                        select: {
                            id: true,
                            name: true,
                            description: true,
                            date: true,
                        },
                    },
                    user: {
                        select: {
                            id: true,
                            name: true,
                            lastName: true,
                        },
                    },
                    ranks: {
                        include: {
                            martialArt: true,
                        },
                    },
                    previousRank: {
                        include: {
                            martialArt: true,
                        },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });
            return exams;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async saveExam(exam: ExamStudentsDto, user: UserTokenDecode) {
        await this.assertUsersInScope(
            exam.exams.map((item) => item.userId),
            user,
        );

        try {
            const examPairs = exam.exams.map((item) => ({
                userId: item.userId,
                martialArtId: item.martialArtId,
            }));
            const examStatusByPair = new Map(
                exam.exams.map((item) => [
                    `${item.userId}-${item.martialArtId}`,
                    item.status,
                ]),
            );

            const getUsersApplied =
                await this.prismaService.appliedStudents.findMany({
                    where: {
                        OR: examPairs,
                        authorized: true,
                    },
                    orderBy: { createdAt: 'desc' },
                });

            const unauthorizedPairs = examPairs.filter(
                (pair) =>
                    !getUsersApplied.some(
                        (a) =>
                            a.userId === pair.userId &&
                            a.martialArtId === pair.martialArtId,
                    ),
            );

            if (unauthorizedPairs.length > 0) {
                throw new BadRequestException(
                    'Algunos estudiantes no tienen postulaciones autorizadas. Deben ser aprobadas por un Líder Maestro primero.',
                );
            }
            const currentUserRanks =
                await this.prismaService.userRanks.findMany({
                    where: {
                        OR: examPairs,
                    },
                    select: {
                        userId: true,
                        martialArtId: true,
                        currentRankId: true,
                    },
                });
            const currentRankByPair = new Map(
                currentUserRanks.map((item) => [
                    `${item.userId}-${item.martialArtId}`,
                    item.currentRankId,
                ]),
            );
            const missingPreviousRank = getUsersApplied.find(
                (item) =>
                    !currentRankByPair.has(
                        `${item.userId}-${item.martialArtId}`,
                    ),
            );

            if (missingPreviousRank) {
                throw new BadRequestException(
                    'No se encontro el rango actual del usuario para registrar el examen.',
                );
            }

            const penalizedUntilDate = new Date();
            penalizedUntilDate.setFullYear(
                penalizedUntilDate.getFullYear() + 1,
            );

            await this.prismaService.$transaction([
                this.prismaService.exams.createMany({
                    data: getUsersApplied.map((item) => ({
                        martialArtId: item.martialArtId,
                        userId: item.userId,
                        previousRankId: currentRankByPair.get(
                            `${item.userId}-${item.martialArtId}`,
                        )!,
                        ranksId: item.ranksId,
                        activityId: item.activityId,
                        status:
                            examStatusByPair.get(
                                `${item.userId}-${item.martialArtId}`,
                            ) || 'Pendiente',
                    })),
                }),
                ...getUsersApplied
                    .filter((item) => {
                        const status = examStatusByPair.get(
                            `${item.userId}-${item.martialArtId}`,
                        );
                        return (
                            status === 'Aprobado' ||
                            status === 'AprobadoConPenalizacion'
                        );
                    })
                    .map((item) => {
                        const status = examStatusByPair.get(
                            `${item.userId}-${item.martialArtId}`,
                        );
                        const updateData: any = { currentRankId: item.ranksId };
                        if (status === 'AprobadoConPenalizacion') {
                            updateData.penalizedUntil = penalizedUntilDate;
                        }
                        return this.prismaService.userRanks.update({
                            where: {
                                userId_martialArtId: {
                                    userId: item.userId,
                                    martialArtId: item.martialArtId,
                                },
                            },
                            data: updateData,
                        });
                    }),
                this.prismaService.appliedStudents.deleteMany({
                    where: {
                        OR: examPairs,
                    },
                }),
            ]);

            return ok(null, 'Resultado de Examen guardado correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async getAppliedStudents(
        user: UserTokenDecode,
        activityId?: number,
        userId?: number,
        martialArtId?: number,
    ) {
        const where: any = {};
        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (activityId) where.activityId = activityId;
        if (userId) where.userId = userId;
        if (martialArtId) where.martialArtId = martialArtId;

        if (!this.isManager(user)) {
            where.userId = user.id;
        } else if (allowedDojoIds !== null) {
            where.user = { dojoId: { in: allowedDojoIds } };
        }

        try {
            const applied = await this.prismaService.appliedStudents.findMany({
                where,
                include: {
                    activity: {
                        select: {
                            id: true,
                            name: true,
                            description: true,
                            date: true,
                        },
                    },
                    user: {
                        select: {
                            id: true,
                            name: true,
                            lastName: true,
                        },
                    },
                    ranks: true,
                },
            });

            const pairs = [
                ...new Map(
                    applied.map((item) => [
                        `${item.userId}-${item.martialArtId}`,
                        {
                            userId: item.userId,
                            martialArtId: item.martialArtId,
                        },
                    ]),
                ).values(),
            ];

            const currentRanks = pairs.length
                ? await this.prismaService.userRanks.findMany({
                      where: { OR: pairs },
                      select: {
                          userId: true,
                          martialArtId: true,
                          rank: true,
                      },
                  })
                : [];

            const currentRankByPair = new Map(
                currentRanks.map((item) => [
                    `${item.userId}-${item.martialArtId}`,
                    item.rank,
                ]),
            );

            return applied
                .map((item) => ({
                    ...item,
                    currentRank:
                        currentRankByPair.get(
                            `${item.userId}-${item.martialArtId}`,
                        ) ?? null,
                }))
                .sort((a, b) =>
                    a.authorized === b.authorized ? 0 : a.authorized ? 1 : -1,
                );
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener las postulaciones',
            );
        }
    }

    async getAppliedStudentSuggestion({
        dojoId,
        user,
    }: {
        dojoId?: number;
        user: UserTokenDecode;
    }) {
        try {
            const where: any = {
                deleted: false,
            };

            const roleNames = resolveTokenRoleNames(user);
            const isAdmin = roleNames.includes('Administrador');
            const isLiderMaestro = roleNames.includes('Líder Maestro');
            if (isAdmin) {
                if (dojoId) where.dojoId = dojoId;
            } else if (isLiderMaestro) {
                const children = await this.prismaService.dojos.findMany({
                    where: { parentDojoId: user.dojoId },
                    select: { id: true },
                });
                where.dojoId = {
                    in: [user.dojoId, ...children.map((d) => d.id)],
                };
            } else {
                where.dojoId = user.dojoId;
            }

            const now = new Date();
            const minDate = new Date(now);
            minDate.setMonth(minDate.getMonth() - 8);

            const students = await this.prismaService.users.findMany({
                where,
                select: {
                    id: true,
                    name: true,
                    lastName: true,
                    enrollmentDate: true,
                    identification: true,
                    birthday: true,
                    dojo: {
                        select: {
                            dojoMartialArts: {
                                select: {
                                    martialArtId: true,
                                    martialArt: {
                                        select: {
                                            id: true,
                                            martialArt: true,
                                        },
                                    },
                                },
                            },
                        },
                    },
                },
            });

            if (!students.length) {
                return [];
            }

            const userIds = students.map((item) => item.id);
            const martialArtIds = [
                ...new Set(
                    students.flatMap((item) =>
                        item.dojo.dojoMartialArts.map(
                            (dojoMartialArt) => dojoMartialArt.martialArtId,
                        ),
                    ),
                ),
            ];
            const exams = await this.prismaService.exams.findMany({
                where: {
                    userId: { in: userIds },
                    martialArtId: { in: martialArtIds },
                    status: 'Aprobado',
                },
                select: {
                    userId: true,
                    martialArtId: true,
                    ranksId: true,
                    activity: {
                        select: {
                            date: true,
                        },
                    },
                },
                orderBy: { activity: { date: 'desc' } },
            });
            const ranks = await this.prismaService.ranks.findMany({
                where: {
                    martialArtId: { in: martialArtIds },
                },
                select: {
                    id: true,
                    martialArtId: true,
                    code: true,
                    rank_name: true,
                    belt: true,
                    icon: true,
                },
                orderBy: { id: 'asc' },
            });

            const userRanks = await this.prismaService.userRanks.findMany({
                where: {
                    userId: { in: userIds },
                    martialArtId: { in: martialArtIds },
                },
                select: {
                    userId: true,
                    martialArtId: true,
                    penalizedUntil: true,
                },
            });

            const penalizedByUserAndMartialArt = new Map<string, Date | null>();
            for (const ur of userRanks) {
                const key = `${ur.userId}-${ur.martialArtId}`;
                penalizedByUserAndMartialArt.set(key, ur.penalizedUntil);
            }

            const lastExamByUserAndMartialArt = new Map<
                string,
                { date: Date; ranksId: number }
            >();
            for (const exam of exams) {
                const key = `${exam.userId}-${exam.martialArtId}`;
                if (!lastExamByUserAndMartialArt.has(key)) {
                    lastExamByUserAndMartialArt.set(key, {
                        date: exam.activity.date,
                        ranksId: exam.ranksId,
                    });
                }
            }
            const firstRankByMartialArt = new Map<
                number,
                (typeof ranks)[number]
            >();
            for (const rank of ranks) {
                if (!firstRankByMartialArt.has(rank.martialArtId)) {
                    firstRankByMartialArt.set(rank.martialArtId, rank);
                }
            }
            const rankById = new Map(ranks.map((rank) => [rank.id, rank]));

            const studentsSuggestion = students.map((student) => {
                const ageUser = Math.floor(
                    (now.getTime() - student.birthday.getTime()) /
                        (1000 * 60 * 60 * 24 * 365.25),
                );
                const suggestedByMartialArt = student.dojo.dojoMartialArts.map(
                    (item) => {
                        const key = `${student.id}-${item.martialArtId}`;
                        const lastApprovedExam =
                            lastExamByUserAndMartialArt.get(key) || null;
                        const lastExamDate = lastApprovedExam?.date || null;
                        const hasEnoughEnrollmentTime =
                            student.enrollmentDate <= minDate;
                        const hasEnoughTimeFromLastExam =
                            !lastExamDate || lastExamDate <= minDate;

                        const penalizedUntil =
                            penalizedByUserAndMartialArt.get(key) || null;
                        const isPenalized =
                            penalizedUntil && penalizedUntil > now;

                        const rankInitial = ageUser > 12 ? 2 : 1;
                        const firstRank = firstRankByMartialArt.get(
                            item.martialArtId,
                        );
                        const postulationRankId = lastApprovedExam
                            ? lastApprovedExam.ranksId + 1
                            : Number(firstRank?.id) + rankInitial || 1;
                        const postulationRank =
                            rankById.get(postulationRankId) || null;

                        return {
                            martialArtId: item.martialArt.id,
                            martialArt: item.martialArt.martialArt,
                            lastExamDate,
                            postulationRank,
                            penalizedUntil: penalizedUntil || null,
                            suggested:
                                hasEnoughEnrollmentTime &&
                                hasEnoughTimeFromLastExam &&
                                !isPenalized,
                        };
                    },
                );

                const parseStudent = {
                    id: student.id,
                    name: student.name,
                    lastName: student.lastName,
                    enrollmentDate: student.enrollmentDate,
                    identification: student.identification,
                    birthday: student.birthday,
                };

                return {
                    ...parseStudent,
                    suggestedByMartialArt,
                    suggested: suggestedByMartialArt.some(
                        (item) => item.suggested,
                    ),
                };
            });

            return studentsSuggestion;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async createAppliedStudent(
        data: AppliedManyStudentsDto,
        currentUser: UserTokenDecode,
    ) {
        try {
            if (!data.appliedStudents?.length) {
                throw new BadRequestException(
                    'Debe enviar al menos un estudiante para postular.',
                );
            }

            const now = new Date();
            const defaultMinDate = new Date(now);
            defaultMinDate.setMonth(defaultMinDate.getMonth() - 8);

            const roleNames = resolveTokenRoleNames(currentUser);
            const isAdmin = roleNames.includes('Administrador');
            const isLiderMaestro = roleNames.includes('Líder Maestro');
            const canUseExceptions = isAdmin || isLiderMaestro;
            let allowedDojoIds: number[] = [currentUser.dojoId];
            if (isAdmin) {
                allowedDojoIds = [];
            } else if (isLiderMaestro) {
                const children = await this.prismaService.dojos.findMany({
                    where: { parentDojoId: currentUser.dojoId },
                    select: { id: true },
                });
                allowedDojoIds = [
                    currentUser.dojoId,
                    ...children.map((d) => d.id),
                ];
            }

            const preparedApplications: Array<{
                activityId: number;
                userId: number;
                martialArtId: number;
                rankId: number;
                exceptionMonths: boolean;
                customRankId: number | null;
            }> = [];

            for (const item of data.appliedStudents) {
                const findUser = await this.prismaService.users.findUnique({
                    where: { id: item.userId },
                });

                if (!findUser) {
                    throw new NotFoundException(
                        `Usuario con id ${item.userId} no encontrado.`,
                    );
                }

                if (!isAdmin && !allowedDojoIds.includes(findUser.dojoId)) {
                    throw new ForbiddenException(
                        `No tienes permiso para postular al usuario ${findUser.name} ${findUser.lastName}`,
                    );
                }

                const minDate =
                    item.exceptionMonths && canUseExceptions
                        ? new Date(
                              now.getFullYear(),
                              now.getMonth() - 6,
                              now.getDate(),
                          )
                        : defaultMinDate;

                const ageUser = Math.floor(
                    (now.getTime() - findUser.birthday.getTime()) /
                        (1000 * 60 * 60 * 24 * 365.25),
                );
                const validateEnrollment = findUser.enrollmentDate > minDate;

                if (validateEnrollment) {
                    throw new BadRequestException(
                        'El usuario debe tener al menos 8 meses de inscripción en la escuela para ser postulado.',
                    );
                }

                if (ageUser < 5) {
                    throw new BadRequestException(
                        'El usuario debe tener al menos 5 años para ser postulado.',
                    );
                }

                //Buscar su ultima postulacion en el arte marcial
                const findLastApplication =
                    await this.prismaService.appliedStudents.findFirst({
                        where: {
                            userId: item.userId,
                            martialArtId: item.martialArtId,
                        },
                        orderBy: { createdAt: 'desc' },
                    });

                //Buscar su ultimo examen aprobado en el arte marcial
                const findLastExam = await this.prismaService.exams.findFirst({
                    where: {
                        userId: item.userId,
                        martialArtId: item.martialArtId,
                        status: { in: ['Aprobado', 'AprobadoConPenalizacion'] },
                    },
                    orderBy: { createdAt: 'desc' },
                });

                //En caso de que no existan examenes, se busca el rango inicial segun el arte marcial
                const findFistRankPostulation =
                    await this.prismaService.ranks.findFirst({
                        where: {
                            martialArtId: item.martialArtId,
                        },
                        orderBy: { id: 'asc' },
                    });

                if (findLastExam && findLastExam.createdAt > minDate) {
                    throw new BadRequestException(
                        'Para poder postular a esta actividad, deben haber pasado al menos 8 meses desde el último examen en esta arte marcial.',
                    );
                }

                if (
                    findLastApplication &&
                    findLastApplication.createdAt > minDate
                ) {
                    throw new BadRequestException(
                        'Ya existe una postulación reciente para este usuario y arte marcial. Por favor espera antes de postular nuevamente.',
                    );
                }

                //Calcular rankId: si customRankId es proporcionado y el usuario tiene permisos, usarlo
                let rankId: number;
                if (item.customRankId && canUseExceptions) {
                    rankId = item.customRankId;
                } else {
                    //Si es mayor a 12 años, el rango inicial es 2 (Cinturón Blanco Raya Amarillo), si es menor o igual a 12 años, el rango inicial es 1 (Blanco Punta Amarillo)
                    const rankInitial = ageUser > 12 ? 2 : 1;
                    //En caso de tener un examen registrado, se asigna al siguiente rango, de lo contrario, se asigna el rango inicial del arte marcial segun la edad del usuario
                    rankId = findLastExam
                        ? findLastExam.ranksId + 1
                        : Number(findFistRankPostulation?.id) + rankInitial ||
                          1;
                }

                preparedApplications.push({
                    activityId: data.activityId,
                    userId: item.userId,
                    martialArtId: item.martialArtId,
                    rankId,
                    exceptionMonths: !!(
                        item.exceptionMonths && canUseExceptions
                    ),
                    customRankId:
                        item.customRankId && canUseExceptions
                            ? item.customRankId
                            : null,
                });
            }

            const canAuthorize = isAdmin || isLiderMaestro;

            const createdStudents = await this.prismaService.$transaction(
                preparedApplications.map((item) =>
                    this.prismaService.appliedStudents.create({
                        data: {
                            activityId: item.activityId,
                            userId: item.userId,
                            martialArtId: item.martialArtId,
                            ranksId: item.rankId,
                            authorized: canAuthorize,
                            exceptionMonths: item.exceptionMonths,
                            customRankId: item.customRankId,
                        },
                        select: {
                            id: true,
                            authorized: true,
                            exceptionMonths: true,
                            customRankId: true,
                            user: {
                                select: {
                                    id: true,
                                    name: true,
                                    lastName: true,
                                },
                            },
                            ranks: {
                                include: {
                                    martialArt: true,
                                },
                            },
                        },
                    }),
                ),
            );

            if (createdStudents.length === 1) {
                const created = createdStudents[0];
                return ok(
                    created,
                    `Estudiante ${created.user.name} ${created.user.lastName} postulado correctamente para el examen de ${created.ranks.martialArt.martialArt} a Cinturón ${created.ranks.belt} ${created.ranks.code}${created.ranks.rank_name ? ` (${created.ranks.rank_name})` : ''}`,
                );
            }

            const martialArts = [
                ...new Set(
                    createdStudents.map(
                        (item) => item.ranks.martialArt.martialArt,
                    ),
                ),
            ];
            return ok(
                createdStudents,
                `Estudiantes aplicados correctamente para examenes de ${martialArts.join(' y ')}`,
            );
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async getPendingAuthorizations(user: UserTokenDecode) {
        try {
            const roleNames = resolveTokenRoleNames(user);
            const isAdmin = roleNames.includes('Administrador');
            const isLiderMaestro = roleNames.includes('Líder Maestro');

            if (!isAdmin && !isLiderMaestro) {
                throw new ForbiddenException(
                    'No tienes permisos para ver postulaciones pendientes',
                );
            }

            let dojoIds: number[] = [];
            if (isAdmin) {
                const dojos = await this.prismaService.dojos.findMany({
                    select: { id: true },
                });
                dojoIds = dojos.map((d) => d.id);
            } else {
                const children = await this.prismaService.dojos.findMany({
                    where: { parentDojoId: user.dojoId },
                    select: { id: true },
                });
                dojoIds = [user.dojoId, ...children.map((d) => d.id)];
            }

            const pending = await this.prismaService.appliedStudents.findMany({
                where: {
                    authorized: false,
                    rejectionReason: null,
                    user: {
                        dojoId: { in: dojoIds },
                    },
                },
                include: {
                    activity: {
                        select: { id: true, name: true, date: true },
                    },
                    user: {
                        select: {
                            id: true,
                            name: true,
                            lastName: true,
                            dojoId: true,
                        },
                    },
                    martialArt: {
                        select: { id: true, martialArt: true },
                    },
                    ranks: {
                        select: { id: true, code: true, belt: true },
                    },
                },
                orderBy: { createdAt: 'desc' },
            });

            return pending;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async authorizeAppliedStudents(
        data: AuthorizeAppliedDto,
        user: UserTokenDecode,
    ) {
        try {
            const roleNames = resolveTokenRoleNames(user);
            const canAuthorize =
                roleNames.includes('Administrador') ||
                roleNames.includes('Líder Maestro');
            if (!canAuthorize) {
                throw new ForbiddenException(
                    'No tienes permisos para autorizar postulaciones',
                );
            }

            await this.assertApplicationsInScope(data.ids, user);

            await this.prismaService.appliedStudents.updateMany({
                where: { id: { in: data.ids } },
                data: { authorized: true },
            });

            return ok(
                { authorizedIds: data.ids },
                `${data.ids.length} postulaciones autorizadas correctamente`,
            );
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    async rejectAppliedStudents(
        data: AuthorizeAppliedDto,
        user: UserTokenDecode,
    ) {
        try {
            const roleNames = resolveTokenRoleNames(user);
            const canReject =
                roleNames.includes('Administrador') ||
                roleNames.includes('Líder Maestro');
            if (!canReject) {
                throw new ForbiddenException(
                    'No tienes permisos para rechazar postulaciones',
                );
            }

            await this.assertApplicationsInScope(data.ids, user);

            const updated = await this.prismaService.appliedStudents.updateMany(
                {
                    where: { id: { in: data.ids } },
                    data: {
                        authorized: false,
                        rejectionReason: data.reason || '',
                        rejectedAt: new Date(),
                    },
                },
            );

            return ok(
                { rejectedCount: updated.count },
                `${updated.count} postulaciones rechazadas correctamente`,
            );
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error interno al procesar la solicitud',
            );
        }
    }

    // Images
    async getActivityImages(activityId: number) {
        try {
            const images = await this.prismaService.activitiesImages.findMany({
                where: { activityId },
                orderBy: { id: 'asc' },
            });
            return images;
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener las imágenes de la actividad',
            );
        }
    }

    async addActivityImages(data: ActivityImagesDto, user: UserTokenDecode) {
        await this.assertActivityInScope(data.activityId, user);

        try {
            const created =
                await this.prismaService.activitiesImages.createMany({
                    data: data.urls.map((url) => ({
                        activityId: data.activityId,
                        url,
                    })),
                    skipDuplicates: true,
                });
            return ok(created, 'Imágenes agregadas correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al agregar las imágenes de la actividad',
            );
        }
    }

    async deleteActivityImage(id: number, user: UserTokenDecode) {
        const image = await this.prismaService.activitiesImages.findUnique({
            where: { id },
            select: {
                id: true,
                activity: {
                    select: {
                        deleted: true,
                        ActivityDojos: { select: { dojoId: true } },
                    },
                },
            },
        });

        if (!image || image.activity.deleted) {
            throw new NotFoundException('Imagen no encontrada');
        }

        const allowedDojoIds = await this.getAllowedDojoIds(user);

        if (
            allowedDojoIds !== null &&
            !image.activity.ActivityDojos.some((activityDojo) =>
                allowedDojoIds.includes(activityDojo.dojoId),
            )
        ) {
            throw new ForbiddenException(
                'No puedes administrar imágenes de otro dojo',
            );
        }

        try {
            await this.prismaService.activitiesImages.delete({ where: { id } });
            return ok(null, 'Imagen eliminada correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al eliminar la imagen de la actividad',
            );
        }
    }
}
