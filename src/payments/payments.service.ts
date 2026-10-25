import { PrismaService } from '@/prisma/prisma.service';
import {
    BadRequestException,
    ForbiddenException,
    Injectable,
    InternalServerErrorException,
    NotFoundException,
} from '@nestjs/common';
import { Prisma } from '@/generated/prisma/client';
import { PaymentDto, PaymentFilterDto, PaymentMethodDto } from './payments.dto';
import { ok } from '@/utilities/base.dto';
import { UserTokenDecode } from '@/users/users.dto';
import { hasAnyRole } from '@/common/auth/roles';

const MANAGE_PAYMENTS_ROLES = [
    'Administrador',
    'Líder Instructor',
    'Instructor',
] as const;

@Injectable()
export class PaymentsService {
    constructor(private readonly prismaService: PrismaService) {}

    private isAdmin(user: UserTokenDecode): boolean {
        return hasAnyRole(user, ['Administrador']);
    }

    private isManager(user: UserTokenDecode): boolean {
        return hasAnyRole(user, MANAGE_PAYMENTS_ROLES);
    }

    async getMonthlyPayment(user: UserTokenDecode, dojoId: string) {
        const where: { dojoId?: number } = {};

        if (!this.isAdmin(user)) {
            where.dojoId = user.dojoId;
        } else if (dojoId) {
            where.dojoId = Number(dojoId);
        }

        try {
            return await this.prismaService.monthlyPayments.findMany({
                where,
                orderBy: { id: 'asc' },
            });
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener las mensualidades',
            );
        }
    }

    async createMonthlyPayment(
        user: UserTokenDecode,
        data: { amount: number; description?: string },
    ) {
        try {
            const created = await this.prismaService.monthlyPayments.create({
                data: {
                    dojoId: user.dojoId,
                    amount: data.amount,
                    description: data.description ?? '',
                },
            });

            return ok(created, 'Mensualidad creada correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al crear la mensualidad',
            );
        }
    }

    async updateMonthlyPayment(
        user: UserTokenDecode,
        id: number,
        data: { amount: number; description?: string },
    ) {
        const monthlyPayment =
            await this.prismaService.monthlyPayments.findUnique({
                where: { id },
                select: { id: true, dojoId: true },
            });

        if (!monthlyPayment) {
            throw new NotFoundException('Mensualidad no encontrada');
        }

        if (!this.isAdmin(user) && monthlyPayment.dojoId !== user.dojoId) {
            throw new ForbiddenException(
                'No puedes modificar mensualidades de otro dojo',
            );
        }

        try {
            const updated = await this.prismaService.monthlyPayments.update({
                where: { id },
                data: {
                    amount: data.amount,
                    description: data.description ?? '',
                },
            });

            return ok(updated, 'Mensualidad actualizada correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al actualizar la mensualidad',
            );
        }
    }

    async getPaymentMethods(user: UserTokenDecode, dojoId: string) {
        const where: { dojoId?: number } = {};

        if (!this.isAdmin(user)) {
            where.dojoId = user.dojoId;
        } else if (dojoId) {
            where.dojoId = Number(dojoId);
        }

        try {
            return await this.prismaService.paymentMethods.findMany({
                where,
                orderBy: { id: 'asc' },
            });
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener los métodos de pago',
            );
        }
    }

    async createPaymentMethod(user: UserTokenDecode, data: PaymentMethodDto) {
        try {
            const created = await this.prismaService.paymentMethods.create({
                data: {
                    bank: data.bank,
                    payment_method: data.payment_method,
                    dojoId: user.dojoId,
                    email: data.email ?? '',
                    account: data.account ?? '',
                    phone: data.phone ?? '',
                    identification: data.identification ?? '',
                },
            });

            return ok(created, 'Método de pago creado correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al crear el método de pago',
            );
        }
    }

    async updatePaymentMethod(
        user: UserTokenDecode,
        id: number,
        data: PaymentMethodDto,
    ) {
        const paymentMethod =
            await this.prismaService.paymentMethods.findUnique({
                where: { id },
                select: { id: true, dojoId: true },
            });

        if (!paymentMethod) {
            throw new NotFoundException('Método de pago no encontrado');
        }

        if (!this.isAdmin(user) && paymentMethod.dojoId !== user.dojoId) {
            throw new ForbiddenException(
                'No puedes modificar métodos de pago de otro dojo',
            );
        }

        try {
            const updated = await this.prismaService.paymentMethods.update({
                where: { id },
                data: {
                    bank: data.bank,
                    payment_method: data.payment_method,
                    email: data.email ?? '',
                    account: data.account ?? '',
                    phone: data.phone ?? '',
                    identification: data.identification ?? '',
                },
            });

            return ok(updated, 'Método de pago actualizado correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al actualizar el método de pago',
            );
        }
    }

    async deletePaymentMethod(user: UserTokenDecode, id: number) {
        const paymentMethod =
            await this.prismaService.paymentMethods.findUnique({
                where: { id },
                select: { id: true, dojoId: true },
            });

        if (!paymentMethod) {
            throw new NotFoundException('Método de pago no encontrado');
        }

        if (!this.isAdmin(user) && paymentMethod.dojoId !== user.dojoId) {
            throw new ForbiddenException(
                'No puedes eliminar métodos de pago de otro dojo',
            );
        }

        try {
            await this.prismaService.paymentMethods.delete({ where: { id } });
            return ok(null, 'Método de pago eliminado correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al eliminar el método de pago',
            );
        }
    }

    async getPayments(user: UserTokenDecode, filters?: PaymentFilterDto) {
        const where: Prisma.PaymentsWhereInput = {};

        if (filters?.userId) where.userId = filters.userId;
        if (filters?.paymentMethodId) {
            where.paymentMethodId = filters.paymentMethodId;
        }

        if (!this.isManager(user)) {
            where.userId = user.id;
        }

        if (filters?.startDate || filters?.endDate) {
            const paymentDate: { gte?: Date; lte?: Date } = {};
            if (filters?.startDate) {
                paymentDate.gte = filters.startDate;
            }
            if (filters?.endDate) {
                const end = new Date(filters.endDate);
                end.setHours(23, 59, 59, 999);
                paymentDate.lte = end;
            }
            where.payment_date = paymentDate;
        }

        if (!this.isAdmin(user)) {
            where.paymentMethod = { dojoId: user.dojoId };
        } else if (filters?.dojoId) {
            where.paymentMethod = { dojoId: filters.dojoId };
        }

        try {
            return await this.prismaService.payments.findMany({
                where,
                include: {
                    user: {
                        select: {
                            id: true,
                            name: true,
                            lastName: true,
                            identification: true,
                        },
                    },
                    paymentMethod: {
                        select: {
                            id: true,
                            payment_method: true,
                            bank: true,
                            dojoId: true,
                        },
                    },
                },
                orderBy: { payment_date: 'desc' },
            });
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al obtener los pagos',
            );
        }
    }

    async createPayment(user: UserTokenDecode, data: PaymentDto) {
        const [targetUser, paymentMethod] = await Promise.all([
            this.prismaService.users.findUnique({
                where: { id: data.userId },
                select: { id: true, dojoId: true, active: true, deleted: true },
            }),
            this.prismaService.paymentMethods.findUnique({
                where: { id: data.paymentMethodId },
                select: { id: true, dojoId: true },
            }),
        ]);

        if (!targetUser || targetUser.deleted || !targetUser.active) {
            throw new NotFoundException('Usuario no encontrado');
        }

        if (!paymentMethod) {
            throw new NotFoundException('Método de pago no encontrado');
        }

        if (!this.isAdmin(user)) {
            if (
                targetUser.dojoId !== user.dojoId ||
                paymentMethod.dojoId !== user.dojoId
            ) {
                throw new ForbiddenException(
                    'No puedes registrar pagos de otro dojo',
                );
            }
        } else if (targetUser.dojoId !== paymentMethod.dojoId) {
            throw new BadRequestException(
                'El usuario y el método de pago pertenecen a dojos distintos',
            );
        }

        try {
            const created = await this.prismaService.payments.create({
                data,
            });

            return ok(created, 'Pago registrado correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al registrar el pago',
            );
        }
    }

    async updatePayment(user: UserTokenDecode, id: number, data: PaymentDto) {
        const payment = await this.prismaService.payments.findUnique({
            where: { id },
            select: {
                id: true,
                paymentMethod: { select: { dojoId: true } },
            },
        });

        if (!payment) {
            throw new NotFoundException('Pago no encontrado');
        }

        if (
            !this.isAdmin(user) &&
            payment.paymentMethod.dojoId !== user.dojoId
        ) {
            throw new ForbiddenException(
                'No puedes modificar pagos de otro dojo',
            );
        }

        const [targetUser, paymentMethod] = await Promise.all([
            this.prismaService.users.findUnique({
                where: { id: data.userId },
                select: { id: true, dojoId: true, active: true, deleted: true },
            }),
            this.prismaService.paymentMethods.findUnique({
                where: { id: data.paymentMethodId },
                select: { id: true, dojoId: true },
            }),
        ]);

        if (!targetUser || targetUser.deleted || !targetUser.active) {
            throw new NotFoundException('Usuario no encontrado');
        }

        if (!paymentMethod) {
            throw new NotFoundException('Método de pago no encontrado');
        }

        if (!this.isAdmin(user)) {
            if (
                targetUser.dojoId !== user.dojoId ||
                paymentMethod.dojoId !== user.dojoId
            ) {
                throw new ForbiddenException(
                    'No puedes mover pagos a otro dojo',
                );
            }
        } else if (targetUser.dojoId !== paymentMethod.dojoId) {
            throw new BadRequestException(
                'El usuario y el método de pago pertenecen a dojos distintos',
            );
        }

        try {
            const updated = await this.prismaService.payments.update({
                where: { id },
                data,
            });

            return ok(updated, 'Pago actualizado correctamente');
        } catch (error) {
            if (error instanceof InternalServerErrorException) {
                throw error;
            }

            throw new InternalServerErrorException(
                'Error al actualizar el pago',
            );
        }
    }
}
