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
import { AuditService } from '@/audit/audit.service';
import { AppliedStudentStatus, AuditAction } from '@/generated/prisma/enums';

const MANAGER_ROLES = [
  'Administrador',
  'Líder Maestro',
  'Comisión de Grado',
  'Líder Instructor',
  'Instructor',
] as const;

@Injectable()
export class ActivitiesService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly auditService: AuditService,
  ) {}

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

    if (users.some((foundUser) => !allowedDojoIds.includes(foundUser.dojoId))) {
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
        (application) => !allowedDojoIds.includes(application.user.dojoId),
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
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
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

      await this.auditService.log({
        entity: 'Activity',
        entityId: created.id,
        action: AuditAction.CREATE,
        userId: user.id,
        description: `Actividad "${created.name}" creada`,
        after: newActivity,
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
      const before = await this.prismaService.activities.findUnique({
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

      await this.auditService.log({
        entity: 'Activity',
        entityId: id,
        action: AuditAction.UPDATE,
        userId: user.id,
        description: `Actividad "${updated?.name ?? id}" actualizada`,
        before,
        after: updated,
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
      const findActivity = await this.prismaService.activities.findUnique({
        where: { id },
      });

      if (!findActivity) {
        throw new NotFoundException('Actividad no encontrada');
      }

      if (!resolveTokenRoleNames(user).includes('Administrador')) {
        throw new ForbiddenException(
          'No tienes permisos para eliminar esta actividad',
        );
      }

      const deleted = await this.prismaService.activities.update({
        where: { id },
        data: {
          deleted: true,
        },
      });

      await this.auditService.log({
        entity: 'Activity',
        entityId: id,
        action: AuditAction.DELETE,
        userId: user.id,
        description: `Actividad "${findActivity.name}" eliminada`,
        before: findActivity,
        after: deleted,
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
      const attendance = await this.prismaService.activityAttendance.findMany({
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

      const result = await this.prismaService.activityAttendance.createMany({
        data: records,
        skipDuplicates: true,
      });

      await this.auditService.log({
        entity: 'Activity',
        entityId: data.activityId,
        action: AuditAction.UPDATE,
        userId: user.id,
        description: 'Asistencia de actividad registrada',
        metadata: {
          userIds: uniqueUserIds,
          created: result.count,
        },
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
              identification: true,
              username: true,
              profileImg: true,
            },
          },
          evaluatedBy: {
            select: {
              id: true,
              name: true,
              lastName: true,
            },
          },
          appliedBy: {
            select: {
              id: true,
              name: true,
              lastName: true,
              identification: true,
              username: true,
            },
          },
          authorizedBy: {
            select: {
              id: true,
              name: true,
              lastName: true,
              identification: true,
              username: true,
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
    await this.assertActivityInScope(exam.activityId, user);

    try {
      const activity = await this.prismaService.activities.findUnique({
        where: { id: exam.activityId },
        select: {
          id: true,
          name: true,
          date: true,
          type: true,
          deleted: true,
        },
      });

      if (!activity || activity.deleted) {
        throw new NotFoundException('Actividad no encontrada');
      }

      if (activity.type !== 'Examen') {
        throw new BadRequestException(
          'La actividad seleccionada no es un examen.',
        );
      }

      const activityDay = new Date(activity.date);
      activityDay.setHours(0, 0, 0, 0);

      const today = new Date();
      today.setHours(0, 0, 0, 0);

      if (activityDay > today) {
        throw new BadRequestException(
          `No se puede registrar el resultado del examen "${activity.name}" porque aún no ha ocurrido.`,
        );
      }

      const seenPairs = new Set<string>();
      for (const item of exam.exams) {
        const key = `${item.userId}-${item.martialArtId}`;
        if (seenPairs.has(key)) {
          throw new BadRequestException(
            `El estudiante ${item.userId} fue enviado más de una vez para la misma arte marcial.`,
          );
        }
        seenPairs.add(key);
      }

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

      const applications = await this.prismaService.appliedStudents.findMany({
        where: {
          activityId: exam.activityId,
          OR: examPairs,
          authorizedStatus: AppliedStudentStatus.APPROVED,
        },
      });

      const applicationByPair = new Map(
        applications.map((item) => [
          `${item.userId}-${item.martialArtId}`,
          item,
        ]),
      );

      const missingApplications = examPairs.filter(
        (pair) => !applicationByPair.has(`${pair.userId}-${pair.martialArtId}`),
      );

      if (missingApplications.length > 0) {
        const missing = missingApplications
          .map((item) => `${item.userId}/${item.martialArtId}`)
          .join(', ');
        throw new BadRequestException(
          `Los siguientes estudiantes no tienen postulaciones aprobadas para esta actividad (usuario/arte marcial): ${missing}. Deben ser aprobadas por un Líder Maestro o Administrador primero.`,
        );
      }

      const currentUserRanks = await this.prismaService.userRanks.findMany({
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
      const missingPreviousRank = examPairs.find(
        (pair) => !currentRankByPair.has(`${pair.userId}-${pair.martialArtId}`),
      );

      if (missingPreviousRank) {
        throw new BadRequestException(
          'No se encontró el rango actual de uno o más usuarios para registrar el examen.',
        );
      }

      const submittedApplications = examPairs.map((pair) =>
        applicationByPair.get(`${pair.userId}-${pair.martialArtId}`)!,
      );

      const penalizedUntilDate = new Date();
      penalizedUntilDate.setFullYear(penalizedUntilDate.getFullYear() + 1);

      const createdExams = await this.prismaService.$transaction(
        async (transaction) => {
          const examsCreated = await transaction.exams.createManyAndReturn({
            data: submittedApplications.map((item) => ({
              martialArtId: item.martialArtId,
              userId: item.userId,
              previousRankId: currentRankByPair.get(
                `${item.userId}-${item.martialArtId}`,
              )!,
              ranksId: item.ranksId,
              activityId: item.activityId,
              status:
                examStatusByPair.get(`${item.userId}-${item.martialArtId}`) ??
                'Pendiente',
              userApplied: item.userApplied,
              userAuthorized: item.userAuthorized,
              evaluatedById: user.id,
            })),
          });

          for (const item of submittedApplications) {
            const status = examStatusByPair.get(
              `${item.userId}-${item.martialArtId}`,
            );
            if (status !== 'Aprobado' && status !== 'AprobadoConPenalizacion') {
              continue;
            }

            const updateData: any = { currentRankId: item.ranksId };
            if (status === 'AprobadoConPenalizacion') {
              updateData.penalizedUntil = penalizedUntilDate;
            }

            await transaction.userRanks.update({
              where: {
                userId_martialArtId: {
                  userId: item.userId,
                  martialArtId: item.martialArtId,
                },
              },
              data: updateData,
            });
          }

          await transaction.appliedStudents.deleteMany({
            where: {
              activityId: exam.activityId,
              OR: examPairs,
            },
          });

          for (const created of examsCreated) {
            await this.auditService.log(
              {
                entity: 'Exam',
                entityId: created.id,
                action: AuditAction.CREATE,
                userId: user.id,
                description: `Examen de "${activity.name}" registrado con estado ${created.status}`,
                after: created,
                metadata: { activityId: activity.id },
              },
              transaction,
            );
          }

          for (const application of submittedApplications) {
            await this.auditService.log(
              {
                entity: 'AppliedStudent',
                entityId: application.id,
                action: AuditAction.DELETE,
                userId: user.id,
                description:
                  'Postulación eliminada al registrar el resultado del examen',
                before: application,
                metadata: {
                  activityId: activity.id,
                  reason: 'exam_result_saved',
                },
              },
              transaction,
            );
          }

          return examsCreated;
        },
      );

      return ok(createdExams, 'Resultado de Examen guardado correctamente');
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
    authorizedStatus?: AppliedStudentStatus,
  ) {
    const where: any = {};
    const allowedDojoIds = await this.getAllowedDojoIds(user);

    if (activityId) where.activityId = activityId;
    if (userId) where.userId = userId;
    if (martialArtId) where.martialArtId = martialArtId;
    if (authorizedStatus) where.authorizedStatus = authorizedStatus;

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
              identification: true,
              username: true,
              profileImg: true,
            },
          },
          martialArt: {
            select: {
              id: true,
              martialArt: true,
            },
          },
          appliedBy: {
            select: {
              id: true,
              name: true,
              lastName: true,
              identification: true,
              username: true,
            },
          },
          authorizedBy: {
            select: {
              id: true,
              name: true,
              lastName: true,
              identification: true,
              username: true,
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

      const statusPriority: Record<AppliedStudentStatus, number> = {
        [AppliedStudentStatus.PENDING]: 0,
        [AppliedStudentStatus.APPROVED]: 1,
        [AppliedStudentStatus.DECLINED]: 2,
      };

      return applied
        .map((item) => ({
          ...item,
          currentRank:
            currentRankByPair.get(`${item.userId}-${item.martialArtId}`) ??
            null,
        }))
        .sort((a, b) => {
          const priorityDiff =
            statusPriority[a.authorizedStatus] -
            statusPriority[b.authorizedStatus];

          if (priorityDiff !== 0) {
            return priorityDiff;
          }

          return b.createdAt.getTime() - a.createdAt.getTime();
        });
    } catch (error) {
      if (error instanceof HttpException) {
        throw error;
      }

      throw new InternalServerErrorException(
        'Error al obtener las postulaciones',
      );
    }
  }

  async getAppliedStudentHistory(id: number, user: UserTokenDecode) {
    await this.assertApplicationsInScope([id], user);

    return this.auditService.findAll({
      entity: 'AppliedStudent',
      entityId: id,
      limit: 100,
    });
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
          status: { in: ['Aprobado', 'AprobadoConPenalizacion'] },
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
          currentRankId: true,
          penalizedUntil: true,
        },
      });

      const penalizedByUserAndMartialArt = new Map<string, Date | null>();
      const currentRankIdByUserAndMartialArt = new Map<string, number>();
      for (const ur of userRanks) {
        const key = `${ur.userId}-${ur.martialArtId}`;
        penalizedByUserAndMartialArt.set(key, ur.penalizedUntil);
        currentRankIdByUserAndMartialArt.set(key, ur.currentRankId);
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
      const firstRankByMartialArt = new Map<number, (typeof ranks)[number]>();
      for (const rank of ranks) {
        if (!firstRankByMartialArt.has(rank.martialArtId)) {
          firstRankByMartialArt.set(rank.martialArtId, rank);
        }
      }
      const rankById = new Map(ranks.map((rank) => [rank.id, rank]));

      const ranksByMartialArt = new Map<number, (typeof ranks)[number][]>();
      for (const rank of ranks) {
        const list = ranksByMartialArt.get(rank.martialArtId) ?? [];
        list.push(rank);
        ranksByMartialArt.set(rank.martialArtId, list);
      }

      const getNextRank = (martialArtId: number, currentRankId: number) => {
        const list = ranksByMartialArt.get(martialArtId) ?? [];
        const currentIndex = list.findIndex(
          (rank) => rank.id === currentRankId,
        );
        if (currentIndex < 0) {
          return null;
        }
        return list[currentIndex + 1] ?? null;
      };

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
            const hasEnoughEnrollmentTime = student.enrollmentDate <= minDate;
            const hasEnoughTimeFromLastExam =
              !lastExamDate || lastExamDate <= minDate;

            const penalizedUntil =
              penalizedByUserAndMartialArt.get(key) || null;
            const isPenalized = penalizedUntil && penalizedUntil > now;

            const currentRankId =
              currentRankIdByUserAndMartialArt.get(key) ?? null;
            const currentRank = currentRankId
              ? (rankById.get(currentRankId) ?? null)
              : lastApprovedExam?.ranksId
                ? (rankById.get(lastApprovedExam.ranksId) ?? null)
                : null;
            const baseRankId =
              lastApprovedExam?.ranksId ?? currentRankId ?? null;

            const rankInitial = ageUser > 12 ? 2 : 1;
            const firstRank = firstRankByMartialArt.get(item.martialArtId);
            const initialRankId = Number(firstRank?.id) + rankInitial || 1;

            const postulationRank = baseRankId
              ? getNextRank(item.martialArtId, baseRankId)
              : (rankById.get(initialRankId) ?? null);

            const hasNextRank = Boolean(postulationRank);

            return {
              martialArtId: item.martialArt.id,
              martialArt: item.martialArt.martialArt,
              lastExamDate,
              currentRank,
              postulationRank,
              penalizedUntil: penalizedUntil || null,
              suggested:
                hasEnoughEnrollmentTime &&
                hasEnoughTimeFromLastExam &&
                !isPenalized &&
                hasNextRank,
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
          suggested: suggestedByMartialArt.some((item) => item.suggested),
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

      // Solo se puede postular al examen próximo más cercano.
      const today = new Date();
      today.setHours(0, 0, 0, 0);

      const nextExam = await this.prismaService.activities.findFirst({
        where: {
          type: 'Examen',
          deleted: false,
          date: { gte: today },
        },
        orderBy: [{ date: 'asc' }, { id: 'asc' }],
        select: { id: true, name: true, date: true },
      });

      if (!nextExam) {
        throw new BadRequestException(
          'No hay exámenes próximos disponibles para postular.',
        );
      }

      if (data.activityId !== nextExam.id) {
        throw new BadRequestException(
          `Solo se puede postular al examen más próximo: "${nextExam.name}".`,
        );
      }

      const now = new Date();
      const defaultMinDate = new Date(now);
      defaultMinDate.setMonth(defaultMinDate.getMonth() - 8);

      const roleNames = resolveTokenRoleNames(currentUser);
      const isAdmin = roleNames.includes('Administrador');
      const isLiderMaestro = roleNames.includes('Líder Maestro');
      const canUseExceptions = isAdmin || isLiderMaestro;
      const canAuthorize = canUseExceptions;
      let allowedDojoIds: number[] = [currentUser.dojoId];
      if (isAdmin) {
        allowedDojoIds = [];
      } else if (isLiderMaestro) {
        const children = await this.prismaService.dojos.findMany({
          where: { parentDojoId: currentUser.dojoId },
          select: { id: true },
        });
        allowedDojoIds = [currentUser.dojoId, ...children.map((d) => d.id)];
      }

      const preparedApplications: Array<{
        activityId: number;
        userId: number;
        martialArtId: number;
        rankId: number;
        exceptionMonths: boolean;
        customRankId: number | null;
        userApplied: number;
        userAuthorized: number | null;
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

        const existingApplication =
          await this.prismaService.appliedStudents.findFirst({
            where: {
              activityId: data.activityId,
              userId: item.userId,
              martialArtId: item.martialArtId,
            },
            select: { id: true },
          });

        if (existingApplication) {
          throw new BadRequestException(
            `El estudiante ${findUser.name} ${findUser.lastName} ya está postulado a este examen para esta arte marcial.`,
          );
        }

        const minDate =
          item.exceptionMonths && canUseExceptions
            ? new Date(now.getFullYear(), now.getMonth() - 6, now.getDate())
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

        // Rango actual registrado para el estudiante en esta arte marcial
        const currentUserRank = await this.prismaService.userRanks.findUnique({
          where: {
            userId_martialArtId: {
              userId: item.userId,
              martialArtId: item.martialArtId,
            },
          },
          select: { currentRankId: true },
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

        if (findLastApplication && findLastApplication.createdAt > minDate) {
          throw new BadRequestException(
            'Ya existe una postulación reciente para este usuario y arte marcial. Por favor espera antes de postular nuevamente.',
          );
        }

        //Calcular rankId: si customRankId es proporcionado y el usuario tiene permisos, usarlo
        let rankId: number;
        if (item.customRankId && canUseExceptions) {
          rankId = item.customRankId;
        } else {
          // Base: último examen aprobado o, si no hay exámenes, el rango actual del estudiante.
          const baseRankId =
            findLastExam?.ranksId ?? currentUserRank?.currentRankId ?? null;

          if (baseRankId) {
            // Buscar el siguiente rango dentro de la misma arte marcial.
            const nextRank = await this.prismaService.ranks.findFirst({
              where: {
                martialArtId: item.martialArtId,
                id: { gt: baseRankId },
              },
              orderBy: { id: 'asc' },
              select: { id: true },
            });

            if (!nextRank) {
              throw new BadRequestException(
                `El estudiante ${findUser.name} ${findUser.lastName} ya tiene el rango máximo en esta arte marcial.`,
              );
            }

            rankId = nextRank.id;
          } else {
            if (!findFistRankPostulation) {
              throw new BadRequestException(
                'No hay rangos configurados para la arte marcial seleccionada.',
              );
            }

            //Si es mayor a 12 años, el rango inicial es 2 (Cinturón Blanco Raya Amarillo), si es menor o igual a 12 años, el rango inicial es 1 (Blanco Punta Amarillo)
            const rankInitial = ageUser > 12 ? 2 : 1;
            rankId = Number(findFistRankPostulation.id) + rankInitial || 1;
          }
        }

        preparedApplications.push({
          activityId: data.activityId,
          userId: item.userId,
          martialArtId: item.martialArtId,
          rankId,
          exceptionMonths: !!(item.exceptionMonths && canUseExceptions),
          customRankId:
            item.customRankId && canUseExceptions ? item.customRankId : null,
          userApplied: currentUser.id,
          userAuthorized: canAuthorize ? currentUser.id : null,
        });
      }

      const createdStudents = await this.prismaService.$transaction(
        preparedApplications.map((item) =>
          this.prismaService.appliedStudents.create({
            data: {
              activityId: item.activityId,
              userId: item.userId,
              martialArtId: item.martialArtId,
              ranksId: item.rankId,
              authorizedStatus: canAuthorize
                ? AppliedStudentStatus.APPROVED
                : AppliedStudentStatus.PENDING,
              exceptionMonths: item.exceptionMonths,
              customRankId: item.customRankId,
              userApplied: item.userApplied,
              userAuthorized: item.userAuthorized,
            },
            select: {
              id: true,
              activityId: true,
              userId: true,
              martialArtId: true,
              authorizedStatus: true,
              exceptionMonths: true,
              customRankId: true,
              userApplied: true,
              userAuthorized: true,
              user: {
                select: {
                  id: true,
                  name: true,
                  lastName: true,
                  identification: true,
                  username: true,
                  profileImg: true,
                },
              },
              appliedBy: {
                select: {
                  id: true,
                  name: true,
                  lastName: true,
                  identification: true,
                  username: true,
                },
              },
              authorizedBy: {
                select: {
                  id: true,
                  name: true,
                  lastName: true,
                  identification: true,
                  username: true,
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

      for (const created of createdStudents) {
        await this.auditService.log({
          entity: 'AppliedStudent',
          entityId: created.id,
          action: AuditAction.CREATE,
          userId: currentUser.id,
          description: `Postulación creada para ${created.user.name} ${created.user.lastName}`,
          after: created,
          metadata: {
            activityId: data.activityId,
            authorizedStatus: created.authorizedStatus,
            from: null,
            to: created.authorizedStatus,
          },
        });
      }

      if (createdStudents.length === 1) {
        const created = createdStudents[0];
        return ok(
          created,
          `Estudiante ${created.user.name} ${created.user.lastName} postulado correctamente para el examen de ${created.ranks.martialArt.martialArt} a Cinturón ${created.ranks.belt} ${created.ranks.code}${created.ranks.rank_name ? ` (${created.ranks.rank_name})` : ''}`,
        );
      }

      const martialArts = [
        ...new Set(
          createdStudents.map((item) => item.ranks.martialArt.martialArt),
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

      const applications = await this.prismaService.appliedStudents.findMany({
        where: { id: { in: data.ids } },
      });

      const applicationsToApprove = applications.filter(
        (application) =>
          application.authorizedStatus !== AppliedStudentStatus.APPROVED,
      );
      const idsToApprove = applicationsToApprove.map(
        (application) => application.id,
      );

      if (!idsToApprove.length) {
        return ok(
          { authorizedIds: [], unchangedIds: data.ids },
          'Las postulaciones seleccionadas ya estaban aprobadas',
        );
      }

      await this.prismaService.$transaction(async (transaction) => {
        await transaction.appliedStudents.updateMany({
          where: { id: { in: idsToApprove } },
          data: {
            authorizedStatus: AppliedStudentStatus.APPROVED,
            userAuthorized: user.id,
            rejectionReason: null,
            rejectedAt: null,
          },
        });

        for (const application of applicationsToApprove) {
          await this.auditService.log(
            {
              entity: 'AppliedStudent',
              entityId: application.id,
              action: AuditAction.AUTHORIZE,
              userId: user.id,
              description: `Postulación aprobada (${application.authorizedStatus} → ${AppliedStudentStatus.APPROVED})`,
              before: application,
              after: {
                ...application,
                authorizedStatus: AppliedStudentStatus.APPROVED,
                userAuthorized: user.id,
                rejectionReason: null,
                rejectedAt: null,
              },
              metadata: {
                activityId: application.activityId,
                from: application.authorizedStatus,
                to: AppliedStudentStatus.APPROVED,
                changedBy: user.id,
              },
            },
            transaction,
          );
        }
      });

      return ok(
        {
          authorizedIds: idsToApprove,
          unchangedIds: data.ids.filter((id) => !idsToApprove.includes(id)),
        },
        `${idsToApprove.length} postulaciones aprobadas correctamente`,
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

      const applications = await this.prismaService.appliedStudents.findMany({
        where: { id: { in: data.ids } },
      });
      const applicationsToReject = applications.filter(
        (application) =>
          application.authorizedStatus !== AppliedStudentStatus.DECLINED,
      );
      const idsToReject = applicationsToReject.map(
        (application) => application.id,
      );

      if (!idsToReject.length) {
        return ok(
          { rejectedCount: 0, unchangedIds: data.ids },
          'Las postulaciones seleccionadas ya estaban rechazadas',
        );
      }

      const rejectedAt = new Date();
      const rejectionReason = data.reason ?? '';

      const updated = await this.prismaService.$transaction(
        async (transaction) => {
          const result = await transaction.appliedStudents.updateMany({
            where: { id: { in: idsToReject } },
            data: {
              authorizedStatus: AppliedStudentStatus.DECLINED,
              userAuthorized: user.id,
              rejectionReason,
              rejectedAt,
            },
          });

          for (const application of applicationsToReject) {
            await this.auditService.log(
              {
                entity: 'AppliedStudent',
                entityId: application.id,
                action: AuditAction.REJECT,
                userId: user.id,
                description: `Postulación rechazada (${application.authorizedStatus} → ${AppliedStudentStatus.DECLINED}): ${rejectionReason || 'sin motivo indicado'}`,
                before: application,
                after: {
                  ...application,
                  authorizedStatus: AppliedStudentStatus.DECLINED,
                  userAuthorized: user.id,
                  rejectionReason,
                  rejectedAt,
                },
                metadata: {
                  activityId: application.activityId,
                  from: application.authorizedStatus,
                  to: AppliedStudentStatus.DECLINED,
                  rejectedBy: user.id,
                  reason: rejectionReason,
                },
              },
              transaction,
            );
          }

          return result;
        },
      );

      return ok(
        {
          rejectedCount: updated.count,
          unchangedIds: data.ids.filter((id) => !idsToReject.includes(id)),
        },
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
        await this.prismaService.activitiesImages.createManyAndReturn({
          data: data.urls.map((url) => ({
            activityId: data.activityId,
            url,
          })),
          skipDuplicates: true,
        });

      for (const image of created) {
        await this.auditService.log({
          entity: 'ActivityImage',
          entityId: image.id,
          action: AuditAction.CREATE,
          userId: user.id,
          description: 'Imagen de actividad agregada',
          after: image,
          metadata: { activityId: data.activityId },
        });
      }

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
        url: true,
        activityId: true,
        activity: {
          select: {
            id: true,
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

      await this.auditService.log({
        entity: 'ActivityImage',
        entityId: id,
        action: AuditAction.DELETE,
        userId: user.id,
        description: 'Imagen de actividad eliminada',
        before: image,
        metadata: { activityId: image.activityId },
      });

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
