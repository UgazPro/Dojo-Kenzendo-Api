import { PrismaService } from '@/prisma/prisma.service';
import {
    Injectable,
    BadRequestException,
    ForbiddenException,
    InternalServerErrorException,
    NotFoundException,
    HttpException,
} from '@nestjs/common';
import { ok } from '@/utilities/base.dto';
import { hasAnyRole } from '@/common/auth/roles';
import { UserTokenDecode } from '@/users/users.dto';
import { AuditService } from '@/audit/audit.service';
import { AuditAction } from '@/generated/prisma/enums';

@Injectable()
export class DojoHierarchyService {
    constructor(
        private readonly prismaService: PrismaService,
        private readonly auditService: AuditService,
    ) {}

    private async isDescendantOf(
        dojoId: number,
        ancestorId: number,
    ): Promise<boolean> {
        let currentId: number | null = dojoId;

        while (currentId != null) {
            if (currentId === ancestorId) {
                return true;
            }

            const dojo = await this.prismaService.dojos.findUnique({
                where: { id: currentId },
                select: { parentDojoId: true },
            });

            currentId = dojo?.parentDojoId ?? null;
        }

        return false;
    }

    async linkDojoParent(
        dojoId: number,
        parentDojoId: number | undefined,
        user: UserTokenDecode,
    ) {
        if (!hasAnyRole(user, ['Administrador']) && user.dojoId !== dojoId) {
            throw new ForbiddenException(
                'No puedes modificar la jerarquía de otro dojo',
            );
        }

        try {
            const dojo = await this.prismaService.dojos.findUnique({
                where: { id: dojoId },
                select: { id: true },
            });

            if (!dojo) {
                throw new NotFoundException('Dojo no encontrado');
            }

            if (parentDojoId != null) {
                const parent = await this.prismaService.dojos.findUnique({
                    where: { id: parentDojoId },
                    select: { id: true },
                });

                if (!parent) {
                    throw new NotFoundException('Dojo padre no encontrado');
                }

                if (parentDojoId === dojoId) {
                    throw new BadRequestException(
                        'Un dojo no puede ser hijo de sí mismo',
                    );
                }

                if (await this.isDescendantOf(parentDojoId, dojoId)) {
                    throw new BadRequestException(
                        'No se puede enlazar porque crearía un ciclo en la jerarquía',
                    );
                }
            }

            const before = await this.prismaService.dojos.findUnique({
                where: { id: dojoId },
                select: { id: true, dojo: true, parentDojoId: true },
            });

            const updatedDojo = await this.prismaService.dojos.update({
                where: { id: dojoId },
                data: { parentDojoId: parentDojoId ?? null },
            });

            await this.auditService.log({
                entity: 'Dojo',
                entityId: dojoId,
                action: AuditAction.UPDATE,
                userId: user.id,
                description:
                    'Jerarquía del dojo actualizada',
                before,
                after: updatedDojo,
                metadata: { parentDojoId: parentDojoId ?? null },
            });

            return ok(
                updatedDojo,
                parentDojoId
                    ? 'Dojo padre enlazado correctamente'
                    : 'Enlace de dojo padre eliminado correctamente',
            );
        } catch (error) {
            if (error instanceof HttpException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al enlazar el dojo padre',
            );
        }
    }
}
