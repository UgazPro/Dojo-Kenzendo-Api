import { Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { AuditAction } from '@/generated/prisma/enums';
import { PrismaService } from '@/prisma/prisma.service';

export interface AuditLogInput {
    entity: string;
    entityId: number;
    action: AuditAction;
    userId?: number | null;
    description?: string;
    before?: unknown;
    after?: unknown;
    metadata?: unknown;
}

export interface AuditLogFilters {
    entity?: string;
    entityId?: number;
    userId?: number;
    action?: AuditAction;
    startDate?: Date;
    endDate?: Date;
    limit?: number;
    offset?: number;
}

const SENSITIVE_KEYS = new Set([
    'password',
    'temporaryPassword',
    'tokenVersion',
]);

@Injectable()
export class AuditService {
    private readonly logger = new Logger(AuditService.name);

    constructor(private readonly prismaService: PrismaService) {}

    private toJson(value: unknown): Prisma.InputJsonValue | undefined {
        if (value === undefined || value === null) {
            return undefined;
        }

        const serialized = JSON.stringify(value, (key, nestedValue) =>
            SENSITIVE_KEYS.has(key) ? undefined : nestedValue,
        );

        if (serialized === undefined) {
            return undefined;
        }

        return JSON.parse(serialized) as Prisma.InputJsonValue;
    }

    async log(
        input: AuditLogInput,
        client: Prisma.TransactionClient | PrismaService = this.prismaService,
    ): Promise<void> {
        try {
            await client.auditLogs.create({
                data: {
                    entity: input.entity,
                    entityId: input.entityId,
                    action: input.action,
                    userId: input.userId ?? null,
                    description: input.description ?? '',
                    before: this.toJson(input.before),
                    after: this.toJson(input.after),
                    metadata: this.toJson(input.metadata),
                },
            });
        } catch (error) {
            // La auditoría nunca debe romper la operación principal.
            this.logger.error(
                `No se pudo registrar la auditoría de ${input.entity}#${input.entityId} (${input.action})`,
                error instanceof Error ? error.stack : undefined,
            );
        }
    }

    async findAll(filters: AuditLogFilters) {
        const where: Prisma.AuditLogsWhereInput = {};

        if (filters.entity) {
            where.entity = filters.entity;
        }
        if (filters.entityId) {
            where.entityId = filters.entityId;
        }
        if (filters.userId) {
            where.userId = filters.userId;
        }
        if (filters.action) {
            where.action = filters.action;
        }
        if (filters.startDate || filters.endDate) {
            where.createdAt = {
                ...(filters.startDate ? { gte: filters.startDate } : {}),
                ...(filters.endDate ? { lte: filters.endDate } : {}),
            };
        }

        const take = Math.min(Math.max(filters.limit ?? 50, 1), 200);
        const skip = Math.max(filters.offset ?? 0, 0);

        const [items, total] = await this.prismaService.$transaction([
            this.prismaService.auditLogs.findMany({
                where,
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            lastName: true,
                            username: true,
                        },
                    },
                },
                orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
                take,
                skip,
            }),
            this.prismaService.auditLogs.count({ where }),
        ]);

        return { items, total, limit: take, offset: skip };
    }
}
