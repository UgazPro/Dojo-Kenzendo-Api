import { PrismaService } from '@/prisma/prisma.service';
import { Injectable } from '@nestjs/common';
import { badResponse, baseResponse } from '@/utilities/base.dto';

@Injectable()
export class DojoHierarchyService {

    constructor(private readonly prismaService: PrismaService) { }

    private async isDescendantOf(dojoId: number, ancestorId: number): Promise<boolean> {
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

    async linkDojoParent(dojoId: number, parentDojoId?: number) {
        try {
            const dojo = await this.prismaService.dojos.findUnique({
                where: { id: dojoId },
                select: { id: true },
            });

            if (!dojo) {
                badResponse.message = 'Dojo no encontrado';
                return badResponse;
            }

            if (parentDojoId != null) {
                const parent = await this.prismaService.dojos.findUnique({
                    where: { id: parentDojoId },
                    select: { id: true },
                });

                if (!parent) {
                    badResponse.message = 'Dojo padre no encontrado';
                    return badResponse;
                }

                if (parentDojoId === dojoId) {
                    badResponse.message = 'Un dojo no puede ser hijo de sí mismo';
                    return badResponse;
                }

                if (await this.isDescendantOf(parentDojoId, dojoId)) {
                    badResponse.message = 'No se puede enlazar porque crearía un ciclo en la jerarquía';
                    return badResponse;
                }
            }

            const updatedDojo = await this.prismaService.dojos.update({
                where: { id: dojoId },
                data: { parentDojoId: parentDojoId ?? null },
            });

            baseResponse.data = updatedDojo;
            baseResponse.message = parentDojoId
                ? 'Dojo padre enlazado correctamente'
                : 'Enlace de dojo padre eliminado correctamente';
            return baseResponse;
        }
        catch (error) {
            badResponse.data = error;
            badResponse.message = 'Error al enlazar el dojo padre';
            return badResponse;
        }
    }
}
