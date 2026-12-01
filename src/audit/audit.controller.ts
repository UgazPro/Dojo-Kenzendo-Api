import {
    BadRequestException,
    Controller,
    Get,
    ParseIntPipe,
    Query,
} from '@nestjs/common';
import { AuditAction } from '@/generated/prisma/enums';
import { Roles } from '@/guards/roles/roles.decorator';
import { AuditService } from './audit.service';

@Controller('audit-logs')
export class AuditController {
    constructor(private readonly auditService: AuditService) {}

    @Roles('Administrador')
    @Get()
    getAuditLogs(
        @Query('entity') entity?: string,
        @Query('entityId', new ParseIntPipe({ optional: true }))
        entityId?: number,
        @Query('userId', new ParseIntPipe({ optional: true })) userId?: number,
        @Query('action') action?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('limit', new ParseIntPipe({ optional: true })) limit?: number,
        @Query('offset', new ParseIntPipe({ optional: true })) offset?: number,
    ) {
        let parsedAction: AuditAction | undefined;

        if (action) {
            if (!Object.values(AuditAction).includes(action as AuditAction)) {
                throw new BadRequestException(
                    `Acción de auditoría inválida: ${action}`,
                );
            }
            parsedAction = action as AuditAction;
        }

        const parsedStartDate = startDate ? new Date(startDate) : undefined;
        const parsedEndDate = endDate ? new Date(endDate) : undefined;

        if (parsedStartDate && Number.isNaN(parsedStartDate.getTime())) {
            throw new BadRequestException('startDate no es una fecha válida');
        }
        if (parsedEndDate && Number.isNaN(parsedEndDate.getTime())) {
            throw new BadRequestException('endDate no es una fecha válida');
        }

        if (parsedEndDate) {
            parsedEndDate.setHours(23, 59, 59, 999);
        }

        return this.auditService.findAll({
            entity,
            entityId,
            userId,
            action: parsedAction,
            startDate: parsedStartDate,
            endDate: parsedEndDate,
            limit,
            offset,
        });
    }
}
