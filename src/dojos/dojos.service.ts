import { PrismaService } from '@/prisma/prisma.service';
import { ConfigService } from '@nestjs/config';
import {
    Injectable,
    BadRequestException,
    ConflictException,
    ForbiddenException,
    InternalServerErrorException,
    NotFoundException,
    HttpException,
} from '@nestjs/common';
import {
    AssignInstructorDto,
    AttendanceFilter,
    DojoDto,
    DojoImagesDto,
    MarkAttendanceDto,
    ScheduleDojoDTO,
    ScheduleDTO,
} from './dojo.dto';
import { ok } from '@/utilities/base.dto';
import { UserTokenDecode } from '@/users/users.dto';
import { hasAnyRole, resolveTokenRoleNames } from '@/common/auth/roles';
import { Prisma } from '@/generated/prisma/client';
import { AuditService } from '@/audit/audit.service';
import { AuditAction } from '@/generated/prisma/enums';

@Injectable()
export class DojosService {
    constructor(
        private readonly prismaService: PrismaService,
        private readonly configService: ConfigService,
        private readonly auditService: AuditService,
    ) {}

    private toSocialMediaJson(
        socialMedia?: DojoDto['socialMedia'],
    ): Prisma.InputJsonValue {
        return (socialMedia ?? []).map((item) => ({
            socialMedia: item.socialMedia,
            link: item.link,
            directUrl: item.directUrl,
        })) as Prisma.InputJsonValue;
    }

    private getDojoSnapshot(id: number) {
        return this.prismaService.dojos.findUnique({
            where: { id },
            include: {
                dojoMartialArts: true,
                dojoImages: true,
                Schedules: true,
                PaymentMethods: true,
            },
        });
    }

    private async syncDojoMartialArts(dojoId: number, martialArtIds: number[]) {
        const uniqueIds = Array.from(new Set(martialArtIds));

        const currentRelations =
            await this.prismaService.dojoMartialArts.findMany({
                where: { dojoId },
                select: { martialArtId: true },
            });

        const currentIds: Set<number> = new Set(
            currentRelations.map((item) => item.martialArtId),
        );
        const requestedIds = new Set(uniqueIds);

        const toCreate = uniqueIds.filter((id) => !currentIds.has(id));
        const toDelete = Array.from(currentIds).filter(
            (id: number) => !requestedIds.has(id),
        );

        if (toCreate.length === 0 && toDelete.length === 0) {
            return;
        }

        await this.prismaService.$transaction([
            ...(toDelete.length > 0
                ? [
                      this.prismaService.dojoMartialArts.deleteMany({
                          where: {
                              dojoId,
                              martialArtId: { in: toDelete },
                          },
                      }),
                  ]
                : []),
            ...(toCreate.length > 0
                ? [
                      this.prismaService.dojoMartialArts.createMany({
                          data: toCreate.map((martialArtId) => ({
                              dojoId,
                              martialArtId,
                          })),
                          skipDuplicates: true,
                      }),
                  ]
                : []),
        ]);
    }

    private isInvalidScheduleRange(startTime: string, endTime: string) {
        return startTime >= endTime;
    }

    private hasScheduleOverlap(
        startA: string,
        endA: string,
        startB: string,
        endB: string,
    ) {
        return startA < endB && endA > startB;
    }

    private async findScheduleOverlap(
        item: ScheduleDTO,
        excludeIds: number[] = [],
    ) {
        return await this.prismaService.schedules.findFirst({
            where: {
                dojoId: item.dojoId,
                day: item.day,
                martialArtId: item.martialArtId,
                ...(excludeIds.length > 0 ? { id: { notIn: excludeIds } } : {}),
                startTime: { lt: item.endTime },
                endTime: { gt: item.startTime },
            },
            select: {
                id: true,
                name: true,
                startTime: true,
                endTime: true,
            },
        });
    }

    private getScheduleOccupiedMessage(
        action: 'crear' | 'actualizar',
        item: ScheduleDTO,
    ) {
        return `No se puede ${action} el horario (${item.day} ${item.startTime} - ${item.endTime}) porque ese horario ya esta ocupado para este dojo y arte marcial`;
    }

    async getDojoAndChildrenIds(dojoId: number): Promise<number[]> {
        const children = await this.prismaService.dojos.findMany({
            where: { parentDojoId: dojoId },
            select: { id: true },
        });
        return [dojoId, ...children.map((c) => c.id)];
    }

    private isLiderMaestroOrAdmin(user: UserTokenDecode): boolean {
        return hasAnyRole(user, ['Administrador', 'Líder Maestro']);
    }

    private assertCanManageDojo(user: UserTokenDecode, dojoId: number): void {
        if (
            hasAnyRole(user, ['Administrador', 'Líder Maestro']) ||
            user.dojoId === dojoId
        ) {
            return;
        }

        throw new ForbiddenException('No puedes administrar otro dojo');
    }

    async getDojos(dojoId?: string) {
        const where: any = {};

        if (dojoId) {
            where.id = Number(dojoId);
        }

        const users = await this.prismaService.users
            .findMany({
                select: {
                    id: true,
                    name: true,
                    lastName: true,
                    profileImg: true,
                    dojoId: true,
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
                    userRanks: {
                        select: {
                            rank: true,
                            martialArt: {
                                select: {
                                    martialArt: true,
                                    icon: true,
                                },
                            },
                        },
                    },
                },
                where: {
                    roles: {
                        some: {
                            rol: {
                                rol: {
                                    in: ['Líder Instructor', 'Líder Maestro'],
                                },
                            },
                        },
                    },
                },
            })
            .then((user) =>
                user.map((us) => {
                    return {
                        ...us,
                        roles:
                            us?.roles.map((role) => ({
                                rol: role.rol.rol,
                                id: role.rol.id,
                            })) || [],
                    };
                }),
            );

        const dojos = await this.prismaService.dojos.findMany({
            where,
            orderBy: { id: 'asc' },
            select: {
                id: true,
                dojo: true,
                address: true,
                addressShort: true,
                logo: true,
                code: true,
                parentDojoId: true,

                dojoMartialArts: {
                    include: { martialArt: true },
                },
            },
        });

        return Promise.all(
            dojos.map(async (dojo) => {
                const childDojoIds = (
                    await this.getDojoAndChildrenIds(dojo.id)
                ).filter((id) => id !== dojo.id);
                return {
                    ...dojo,
                    dojoMartialArts: dojo.dojoMartialArts.map(
                        (dma) => dma.martialArt,
                    ),
                    leaderInstructor: users.find(
                        (user) => user.dojoId === dojo.id,
                    ),
                    childDojos: childDojoIds,
                    students: await this.prismaService.users.count({
                        where: {
                            dojoId: dojo.id,
                            roles: { some: { rol: { rol: 'Estudiante' } } },
                            active: true,
                            deleted: false,
                        },
                    }),
                };
            }),
        );
    }

    async getFullInfoDojo(code: string) {
        const dojoInfo = await this.prismaService.dojos.findFirst({
            where: { code },
            orderBy: { id: 'asc' },
            include: {
                dojoMartialArts: {
                    include: { martialArt: true },
                },
                Schedules: {
                    select: {
                        id: true,
                        name: true,
                        day: true,
                        startTime: true,
                        endTime: true,
                        martialArts: {
                            select: {
                                id: true,
                                martialArt: true,
                                icon: true,
                            },
                        },
                    },
                },
                dojoImages: true,
                childDojos: {
                    select: {
                        id: true,
                        dojo: true,
                        code: true,
                    },
                },
                parentDojo: {
                    select: {
                        id: true,
                        dojo: true,
                        code: true,
                    },
                },
            },
        });

        if (!dojoInfo) {
            throw new NotFoundException('Dojo no encontrado');
        }

        const childDojoIds = dojoInfo.childDojos.map((d) => d.id);
        const allDojoIds = [dojoInfo.id, ...childDojoIds];

        const [totalStudents, usersByRole] = await Promise.all([
            this.prismaService.users.count({
                where: {
                    dojoId: { in: allDojoIds },
                    roles: { some: { rol: { rol: 'Estudiante' } } },
                    active: true,
                    deleted: false,
                },
            }),
            this.prismaService.users
                .findMany({
                    where: {
                        dojoId: dojoInfo.id,
                        active: true,
                        deleted: false,
                        roles: {
                            some: {
                                rol: {
                                    rol: {
                                        in: [
                                            'Líder Instructor',
                                            'Instructor',
                                            'Líder Maestro',
                                        ],
                                    },
                                },
                            },
                        },
                    },
                    select: {
                        id: true,
                        name: true,
                        profileImg: true,
                        lastName: true,
                        email: true,
                        phone: true,
                        userRanks: {
                            select: {
                                rank: true,
                                martialArt: {
                                    select: {
                                        martialArt: true,
                                        icon: true,
                                    },
                                },
                            },
                        },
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
                    },
                })
                .then((user) =>
                    user.map((us) => {
                        return {
                            ...us,
                            roles:
                                us?.roles.map((role) => ({
                                    rol: role.rol.rol,
                                    id: role.rol.id,
                                })) || [],
                        };
                    }),
                ),
        ]);

        const studentsByDojo = await Promise.all(
            allDojoIds.map(async (dojoId) => {
                const count = await this.prismaService.users.count({
                    where: {
                        dojoId,
                        roles: { some: { rol: { rol: 'Estudiante' } } },
                        active: true,
                        deleted: false,
                    },
                });
                return { dojoId, count };
            }),
        );

        const masters = [...usersByRole].sort((a, b) => {
            const roleIdA = Math.min(
                ...a.roles.map((role) => role.id ?? Number.MAX_SAFE_INTEGER),
            );
            const roleIdB = Math.min(
                ...b.roles.map((role) => role.id ?? Number.MAX_SAFE_INTEGER),
            );
            const maxRankA = Math.max(
                0,
                ...a.userRanks.map((userRank) => userRank.rank?.id ?? 0),
            );
            const maxRankB = Math.max(
                0,
                ...b.userRanks.map((userRank) => userRank.rank?.id ?? 0),
            );

            if (roleIdA !== roleIdB) {
                return roleIdA - roleIdB;
            }

            if (maxRankA !== maxRankB) {
                return maxRankB - maxRankA;
            }

            return `${a.lastName} ${a.name}`.localeCompare(
                `${b.lastName} ${b.name}`,
            );
        });

        return {
            ...dojoInfo,
            dojoMartialArts: dojoInfo.dojoMartialArts.map(
                (dma) => dma.martialArt,
            ),
            totalStudents,
            studentsByDojo,
            masters,
        };
    }

    async getMartialArts(user: UserTokenDecode) {
        const where: any = {};

        if (!resolveTokenRoleNames(user).includes('Administrador')) {
            where.dojoMartialArts = {
                some: {
                    dojoId: user.dojoId,
                },
            };
        }

        return await this.prismaService.martialArts.findMany({
            orderBy: { id: 'asc' },
            where,
        });
    }

    async getRanks() {
        return await this.prismaService.ranks.findMany({
            orderBy: { id: 'asc' },
        });
    }

    async getAttendanceDojo(attendanceDojo: AttendanceFilter) {
        try {
            const report = await this.prismaService.dojoAttendance.groupBy({
                by: ['scheduleId'],
                _count: {
                    userId: true, // Cuenta los alumnos
                },
                where: {
                    attendanceDate: {
                        gte: attendanceDojo.startOfWeek, // Fecha de inicio de semana
                        lte: attendanceDojo.endOfWeek, // Fecha de fin de semana
                    },
                    dojoId: attendanceDojo.dojoId,
                },
            });
            return report;
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al generar el reporte de asistencia',
            );
        }
    }

    async createDojo(
        dojoData: DojoDto,
        logo: string,
        banner: string,
        user: UserTokenDecode,
    ) {
        try {
            const newDojo = await this.prismaService.$transaction(
                async (transaction) => {
                    const dojo = await transaction.dojos.create({
                        data: {
                            dojo: dojoData.dojo,
                            address: dojoData.address,
                            addressShort: dojoData.addressShort,
                            latitude: dojoData.latitude,
                            longitude: dojoData.longitude,
                            logo: logo,
                            code: dojoData.code,
                            phone: dojoData.phone,
                            email: dojoData.email,
                            description: dojoData.description,
                            founded: dojoData.founded,
                            slogan: dojoData.slogan,
                            translate: dojoData.translate,
                            socialMedia: this.toSocialMediaJson(
                                dojoData.socialMedia,
                            ),
                        },
                    });

                    if (banner) {
                        await transaction.dojoImages.create({
                            data: {
                                dojoId: dojo.id,
                                type: 'banner',
                                url: banner,
                            },
                        });
                    }

                    if (dojoData.martialArts.length > 0) {
                        await transaction.dojoMartialArts.createMany({
                            data: dojoData.martialArts.map((martialArtId) => ({
                                martialArtId,
                                dojoId: dojo.id,
                            })),
                            skipDuplicates: true,
                        });
                    }

                    return transaction.dojos.findUnique({
                        where: { id: dojo.id },
                    });
                },
            );

            if (newDojo) {
                await this.auditService.log({
                    entity: 'Dojo',
                    entityId: newDojo.id,
                    action: AuditAction.CREATE,
                    userId: user.id,
                    description: `Dojo ${newDojo.dojo} creado`,
                    after: await this.getDojoSnapshot(newDojo.id),
                });
            }

            return ok(newDojo, 'Dojo creado correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException('Error al crear el dojo');
        }
    }

    async updateDojo(
        dojoData: DojoDto,
        id: number,
        user: UserTokenDecode,
        logo?: string,
        banner?: string,
    ) {
        try {
            const before = await this.getDojoSnapshot(id);
            const dojo = await this.prismaService.dojos.update({
                where: { id },
                data: {
                    dojo: dojoData.dojo,
                    address: dojoData.address,
                    addressShort: dojoData.addressShort,
                    latitude: dojoData.latitude,
                    longitude: dojoData.longitude,
                    logo,
                    code: dojoData.code,
                    phone: dojoData.phone,
                    email: dojoData.email,
                    description: dojoData.description,
                    founded: dojoData.founded,
                    slogan: dojoData.slogan,
                    translate: dojoData.translate,
                    socialMedia: this.toSocialMediaJson(dojoData.socialMedia),
                },
            });
            if (banner) {
                const findBanner =
                    await this.prismaService.dojoImages.findFirst({
                        where: { dojoId: dojo.id, type: 'banner' },
                    });

                if (findBanner) {
                    await this.prismaService.dojoImages.update({
                        where: { id: findBanner.id, type: 'banner' },
                        data: {
                            url: banner,
                        },
                    });
                } else {
                    await this.prismaService.dojoImages.create({
                        data: {
                            dojoId: dojo.id,
                            type: 'banner',
                            url: banner,
                        },
                    });
                }
            }

            await this.syncDojoMartialArts(dojo.id, dojoData.martialArts);

            const dojoUpdated = await this.getDojoSnapshot(dojo.id);

            await this.auditService.log({
                entity: 'Dojo',
                entityId: dojo.id,
                action: AuditAction.UPDATE,
                userId: user.id,
                description: `Dojo ${dojo.dojo} actualizado`,
                before,
                after: dojoUpdated,
            });

            return ok(dojoUpdated, 'Dojo actualizado correctamente');
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al actualizar el dojo',
            );
        }
    }

    async deleteDojo(id: number, user: UserTokenDecode) {
        const before = await this.getDojoSnapshot(id);
        const deleted = await this.prismaService.dojos.delete({
            where: { id },
        });

        await this.auditService.log({
            entity: 'Dojo',
            entityId: id,
            action: AuditAction.DELETE,
            userId: user.id,
            description: `Dojo ${deleted.dojo} eliminado`,
            before,
            after: deleted,
        });

        return deleted;
    }

    //Schedules

    async getScheduleDojo(dojoId?: string) {
        const where: any = {};
        if (dojoId) {
            where.dojoId = Number(dojoId);
        }

        return await this.prismaService.dojos.findMany({
            where,
            include: {
                Schedules: {
                    include: {
                        martialArts: true,
                    },
                },
            },
        });
    }

    //Get class attendance status
    async getClassAttendanceStatus(
        dojoId: number,
        scheduleId: number,
        date: Date,
    ) {
        // 1. Obtener todos los alumnos que pertenecen a ese dojo
        const allStudents = await this.prismaService.users.findMany({
            where: {
                dojoId,
                roles: { some: { rol: { rol: 'Estudiante' } } },
                active: true,
            },
            select: { id: true, name: true, lastName: true },
        });

        // 2. Obtener los IDs de quienes marcaron asistencia ese día para ese horario
        const startOfDay = new Date(date.setHours(0, 0, 0, 0));
        const endOfDay = new Date(date.setHours(23, 59, 59, 999));

        const attendance = await this.prismaService.dojoAttendance.findMany({
            where: {
                scheduleId,
                attendanceDate: { gte: startOfDay, lte: endOfDay },
            },
            select: { userId: true },
        });

        const presentIds = attendance.map((a) => a.userId);

        // 3. Cruzar la información
        return allStudents.map((student) => ({
            ...student,
            status: presentIds.includes(student.id) ? 'Presente' : 'Ausente',
        }));
    }

    //Get student attendance history
    async getStudentAttendanceHistory(userId: number) {
        return this.prismaService.dojoAttendance.findMany({
            where: {
                userId,
            },
            include: {
                schedule: {
                    include: { martialArts: true },
                },
                dojo: true,
            },
            orderBy: { attendanceDate: 'desc' },
        });
    }

    async createScheduleDojo(
        schedule: ScheduleDojoDTO,
        user: UserTokenDecode,
    ) {
        try {
            for (let index = 0; index < schedule.schedule.length; index++) {
                const item = schedule.schedule[index];

                if (this.isInvalidScheduleRange(item.startTime, item.endTime)) {
                    throw new BadRequestException(
                        `No se puede crear el horario (${item.day} ${item.startTime} - ${item.endTime}) porque el rango de horas es invalido`,
                    );
                }

                const overlapInRequest = schedule.schedule.find(
                    (candidate, candidateIndex) =>
                        candidateIndex < index &&
                        candidate.dojoId === item.dojoId &&
                        candidate.day === item.day &&
                        candidate.martialArtId === item.martialArtId &&
                        this.hasScheduleOverlap(
                            item.startTime,
                            item.endTime,
                            candidate.startTime,
                            candidate.endTime,
                        ),
                );

                if (overlapInRequest) {
                    throw new BadRequestException(
                        this.getScheduleOccupiedMessage('crear', item),
                    );
                }

                const scheduleOverlap = await this.findScheduleOverlap(item);
                if (scheduleOverlap) {
                    throw new BadRequestException(
                        this.getScheduleOccupiedMessage('crear', item),
                    );
                }
            }

            const createdSchedules =
                await this.prismaService.schedules.createManyAndReturn({
                    data: schedule.schedule.map((item) => ({
                        dojoId: item.dojoId,
                        day: item.day,
                        name: item.name,
                        startTime: item.startTime,
                        endTime: item.endTime,
                        martialArtId: item.martialArtId,
                    })),
                });

            for (const created of createdSchedules) {
                await this.auditService.log({
                    entity: 'Schedule',
                    entityId: created.id,
                    action: AuditAction.CREATE,
                    userId: user.id,
                    description: `Horario "${created.name}" creado para el dojo ${created.dojoId}`,
                    after: created,
                    metadata: { dojoId: created.dojoId },
                });
            }

            const scheduleUpdated = await this.prismaService.schedules.findMany(
                {
                    where: { dojoId: schedule.schedule[0].dojoId },
                    select: {
                        id: true,
                        name: true,
                        day: true,
                        startTime: true,
                        endTime: true,
                        martialArts: {
                            select: {
                                id: true,
                                martialArt: true,
                                icon: true,
                            },
                        },
                    },
                },
            );

            return ok(scheduleUpdated, 'Horario del dojo creado correctamente');
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al crear el horario del dojo',
            );
        }
    }

    async updateScheduleDojo(
        schedule: ScheduleDojoDTO,
        user: UserTokenDecode,
    ) {
        try {
            const beforeSchedules = await this.prismaService.schedules.findMany({
                where: {
                    OR: schedule.schedule.map((item) => ({
                        dojoId: item.dojoId,
                        day: item.day,
                        martialArtId: item.martialArtId,
                    })),
                },
            });

            for (let index = 0; index < schedule.schedule.length; index++) {
                const item = schedule.schedule[index];

                if (this.isInvalidScheduleRange(item.startTime, item.endTime)) {
                    throw new BadRequestException(
                        `No se puede actualizar el horario (${item.day} ${item.startTime} - ${item.endTime}) porque el rango de horas es invalido`,
                    );
                }

                const overlapInRequest = schedule.schedule.find(
                    (candidate, candidateIndex) =>
                        candidateIndex < index &&
                        candidate.dojoId === item.dojoId &&
                        candidate.day === item.day &&
                        candidate.martialArtId === item.martialArtId &&
                        this.hasScheduleOverlap(
                            item.startTime,
                            item.endTime,
                            candidate.startTime,
                            candidate.endTime,
                        ),
                );

                if (overlapInRequest) {
                    throw new BadRequestException(
                        this.getScheduleOccupiedMessage('actualizar', item),
                    );
                }

                const schedulesToUpdate =
                    await this.prismaService.schedules.findMany({
                        where: {
                            dojoId: item.dojoId,
                            day: item.day,
                            martialArtId: item.martialArtId,
                        },
                        select: {
                            id: true,
                        },
                    });

                const scheduleOverlap = await this.findScheduleOverlap(
                    item,
                    schedulesToUpdate.map((row) => row.id),
                );
                if (scheduleOverlap) {
                    throw new BadRequestException(
                        this.getScheduleOccupiedMessage('actualizar', item),
                    );
                }
            }

            const updatedSchedules: any[] = [];
            for (const item of schedule.schedule) {
                const updatedSchedule =
                    await this.prismaService.schedules.updateMany({
                        where: {
                            dojoId: item.dojoId,
                            day: item.day,
                            martialArtId: item.martialArtId,
                        },
                        data: {
                            name: item.name,
                            startTime: item.startTime,
                            endTime: item.endTime,
                        },
                    });
                updatedSchedules.push(updatedSchedule);
            }

            for (const item of schedule.schedule) {
                const affected = beforeSchedules.filter(
                    (row) =>
                        row.dojoId === item.dojoId &&
                        row.day === item.day &&
                        row.martialArtId === item.martialArtId,
                );

                for (const row of affected) {
                    await this.auditService.log({
                        entity: 'Schedule',
                        entityId: row.id,
                        action: AuditAction.UPDATE,
                        userId: user.id,
                        description: `Horario "${item.name}" actualizado para el dojo ${item.dojoId}`,
                        before: row,
                        after: {
                            ...row,
                            name: item.name,
                            startTime: item.startTime,
                            endTime: item.endTime,
                        },
                        metadata: { dojoId: item.dojoId },
                    });
                }
            }

            return ok(
                updatedSchedules,
                'Horario del dojo actualizado correctamente',
            );
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al actualizar el horario del dojo',
            );
        }
    }

    async deleteScheduleDojo(id: number, user: UserTokenDecode) {
        const schedule = await this.prismaService.schedules.findUnique({
            where: { id },
        });

        if (!schedule) {
            throw new NotFoundException('Horario no encontrado');
        }

        this.assertCanManageDojo(user, schedule.dojoId);

        try {
            await this.prismaService.schedules.delete({
                where: { id },
            });

            await this.auditService.log({
                entity: 'Schedule',
                entityId: id,
                action: AuditAction.DELETE,
                userId: user.id,
                description: `Horario "${schedule.name}" eliminado del dojo ${schedule.dojoId}`,
                before: schedule,
                metadata: { dojoId: schedule.dojoId },
            });

            return ok(null, 'Horario del dojo eliminado correctamente');
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al eliminar el horario del dojo',
            );
        }
    }

    async assignInstructorRole(
        data: AssignInstructorDto,
        user: UserTokenDecode,
    ) {
        try {
            if (!this.isLiderMaestroOrAdmin(user)) {
                throw new ForbiddenException(
                    'No tienes permisos para asignar instructores',
                );
            }

            const findUser = await this.prismaService.users.findUnique({
                where: { id: data.userId },
                include: { roles: { include: { rol: true } } },
            });

            if (!findUser) {
                throw new NotFoundException('Usuario no encontrado');
            }

            if (!this.isLiderMaestroOrAdmin(user)) {
                this.assertCanManageDojo(user, findUser.dojoId);
            }

            const alreadyInstructor = findUser.roles.some(
                (r) => r.rol.rol === 'Instructor',
            );
            if (alreadyInstructor) {
                throw new ConflictException('El usuario ya es instructor');
            }

            const instructorRole = await this.prismaService.roles.findFirst({
                where: { rol: 'Instructor' },
            });

            if (!instructorRole) {
                throw new NotFoundException(
                    'El rol Instructor no existe en el sistema',
                );
            }

            await this.prismaService.userRoles.create({
                data: {
                    userId: data.userId,
                    rolId: instructorRole.id,
                },
            });

            await this.auditService.log({
                entity: 'User',
                entityId: data.userId,
                action: AuditAction.UPDATE,
                userId: user.id,
                description: `Rol de Instructor asignado a ${findUser.name} ${findUser.lastName}`,
                before: {
                    ...findUser,
                    password: undefined,
                    roles: findUser.roles.map((role) => role.rol.rol),
                },
                after: {
                    ...findUser,
                    password: undefined,
                    roles: [
                        ...findUser.roles.map((role) => role.rol.rol),
                        'Instructor',
                    ],
                },
                metadata: {
                    dojoId: findUser.dojoId,
                    role: 'Instructor',
                },
            });

            return ok(null, 'Rol de Instructor asignado correctamente');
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
    async getDojoImages(dojoId: number) {
        try {
            const images = await this.prismaService.dojoImages.findMany({
                where: { dojoId },
                orderBy: { id: 'asc' },
            });
            return images;
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al obtener las imágenes del dojo',
            );
        }
    }

    async addDojoImages(data: DojoImagesDto, user: UserTokenDecode) {
        try {
            const created =
                await this.prismaService.dojoImages.createManyAndReturn({
                    data: data.urls.map((url) => ({
                        dojoId: data.dojoId,
                        type: data.type,
                        url,
                    })),
                    skipDuplicates: true,
                });

            for (const image of created) {
                await this.auditService.log({
                    entity: 'DojoImage',
                    entityId: image.id,
                    action: AuditAction.CREATE,
                    userId: user.id,
                    description: `Imagen de dojo agregada (${data.type})`,
                    after: image,
                    metadata: { dojoId: data.dojoId, type: data.type },
                });
            }

            return ok(created, 'Imágenes agregadas correctamente');
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al agregar las imágenes del dojo',
            );
        }
    }

    async deleteDojoImage(id: number, user: UserTokenDecode) {
        const image = await this.prismaService.dojoImages.findUnique({
            where: { id },
        });

        if (!image) {
            throw new NotFoundException('Imagen no encontrada');
        }

        this.assertCanManageDojo(user, image.dojoId);

        try {
            await this.prismaService.dojoImages.delete({ where: { id } });

            await this.auditService.log({
                entity: 'DojoImage',
                entityId: id,
                action: AuditAction.DELETE,
                userId: user.id,
                description: `Imagen de dojo eliminada (${image.type})`,
                before: image,
                metadata: { dojoId: image.dojoId },
            });

            return ok(null, 'Imagen eliminada correctamente');
        } catch (err) {
            if (err instanceof HttpException) {
                throw err;
            }

            throw new InternalServerErrorException(
                'Error al eliminar la imagen del dojo',
            );
        }
    }

    //Attendance

    // 1. Lógica para detectar el horario actual del Dojo
    async getCurrentSchedule(dojoId: number) {
        const timeZone =
            this.configService.get<string>('DOJO_TIMEZONE') ??
            'America/Caracas';
        const now = new Date();

        const weekday = new Intl.DateTimeFormat('es-VE', {
            timeZone,
            weekday: 'long',
        }).format(now);

        const normalizedWeekday = weekday
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '');
        const currentDay =
            normalizedWeekday.charAt(0).toUpperCase() +
            normalizedWeekday.slice(1).toLowerCase();

        const currentTime = new Intl.DateTimeFormat('en-GB', {
            timeZone,
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
        }).format(now);

        return this.prismaService.schedules.findFirst({
            where: {
                dojoId,
                day: currentDay,
                startTime: { lte: currentTime },
                endTime: { gte: currentTime },
            },
            include: { martialArts: true },
        });
    }

    // 2. Registrar la asistencia masiva
    async markBulkAttendance(data: MarkAttendanceDto, user: UserTokenDecode) {
        const { scheduleId, userIds, reason, came } = data;

        if (!userIds.length) {
            throw new BadRequestException('Debe enviar al menos un usuario');
        }

        const isAdmin = resolveTokenRoleNames(user).includes('Administrador');
        const dojoId = isAdmin ? data.dojoId : user.dojoId;

        const schedule = await this.prismaService.schedules.findUnique({
            where: { id: scheduleId },
            select: { dojoId: true },
        });

        if (!schedule || schedule.dojoId !== dojoId) {
            throw new BadRequestException(
                'El horario no pertenece al dojo indicado',
            );
        }

        const uniqueUserIds = [...new Set(userIds)];
        const validUsers = await this.prismaService.users.count({
            where: {
                id: { in: uniqueUserIds },
                dojoId,
                active: true,
                deleted: false,
            },
        });

        if (validUsers !== uniqueUserIds.length) {
            throw new BadRequestException(
                'Uno o más usuarios no pertenecen al dojo o están inactivos',
            );
        }

        const now = new Date();
        const startOfDay = new Date(now);
        startOfDay.setHours(0, 0, 0, 0);
        const endOfDay = new Date(now);
        endOfDay.setHours(23, 59, 59, 999);

        const attendanceRecords = uniqueUserIds.map((userId) => ({
            userId,
            dojoId,
            reason,
            came: came ?? true,
            scheduleId,
            attendanceDate: now,
            markedBy: user.id,
        }));

        return this.prismaService.$transaction(async (transaction) => {
            await transaction.dojoAttendance.deleteMany({
                where: {
                    scheduleId,
                    userId: { in: uniqueUserIds },
                    attendanceDate: { gte: startOfDay, lte: endOfDay },
                },
            });

            return transaction.dojoAttendance.createMany({
                data: attendanceRecords,
            });
        });
    }
}
