import {
    ExceptionFilter,
    Catch,
    ArgumentsHost,
    HttpException,
    HttpStatus,
    Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '@/generated/prisma/client';

interface ErrorPayload {
    success: false;
    statusCode: number;
    error: string;
    message: string;
    path: string;
    timestamp: string;
    details?: unknown;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
    private readonly logger = new Logger(AllExceptionsFilter.name);

    catch(exception: unknown, host: ArgumentsHost) {
        const ctx = host.switchToHttp();
        const response = ctx.getResponse<Response>();
        const request = ctx.getRequest<Request>();

        let status = HttpStatus.INTERNAL_SERVER_ERROR;
        let error = 'Internal Server Error';
        let message = 'Error interno del servidor';
        let details: unknown;

        if (exception instanceof HttpException) {
            status = exception.getStatus();
            const res = exception.getResponse();
            error = exception.name;

            if (typeof res === 'string') {
                message = res;
            } else {
                const body = res as Record<string, unknown>;
                const rawMessage = body.message;

                if (Array.isArray(rawMessage)) {
                    message = rawMessage.join('; ');
                    details = rawMessage;
                } else if (typeof rawMessage === 'string') {
                    message = rawMessage;
                } else if (typeof body.error === 'string') {
                    message = body.error;
                }

                error =
                    typeof body.error === 'string'
                        ? body.error
                        : exception.name;
            }
        } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
            const mapped = this.mapPrismaError(exception);
            status = mapped.status;
            error = mapped.error;
            message = mapped.message;
            this.logger.warn(`Prisma ${exception.code}: ${exception.message}`);
        } else {
            this.logger.error(
                exception instanceof Error
                    ? exception.stack
                    : String(exception),
            );
        }

        const payload: ErrorPayload = {
            success: false,
            statusCode: status,
            error,
            message,
            path: request?.url ?? '',
            timestamp: new Date().toISOString(),
            ...(details !== undefined ? { details } : {}),
        };

        response.status(status).json(payload);
    }

    private mapPrismaError(exception: Prisma.PrismaClientKnownRequestError): {
        status: number;
        error: string;
        message: string;
    } {
        switch (exception.code) {
            case 'P2002':
                return {
                    status: HttpStatus.CONFLICT,
                    error: 'Conflict',
                    message: 'Ya existe un registro con esos datos.',
                };
            case 'P2003':
                return {
                    status: HttpStatus.CONFLICT,
                    error: 'Conflict',
                    message:
                        'No se puede completar la operación porque el registro está en uso.',
                };
            case 'P2025':
                return {
                    status: HttpStatus.NOT_FOUND,
                    error: 'Not Found',
                    message: 'El registro solicitado no existe.',
                };
            default:
                return {
                    status: HttpStatus.INTERNAL_SERVER_ERROR,
                    error: 'Internal Server Error',
                    message: 'Error al procesar la solicitud.',
                };
        }
    }
}
