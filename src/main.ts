import { NestFactory } from '@nestjs/core';
import { BadRequestException, Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ValidationError } from 'class-validator';
import helmet from 'helmet';
import * as express from 'express';
import { join } from 'path';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './filters/exception.filter';

function collectValidationMessages(errors: ValidationError[]): string[] {
    return errors.flatMap((error) => {
        const constraints = Object.values(error.constraints ?? {});
        const childConstraints = collectValidationMessages(
            error.children ?? [],
        );

        return [...constraints, ...childConstraints];
    });
}

async function bootstrap() {
    const app = await NestFactory.create(AppModule, { bodyParser: false });
    const configService = app.get(ConfigService);
    const logger = new Logger('Bootstrap');

    app.use(
        helmet({
            crossOriginResourcePolicy: { policy: 'cross-origin' },
        }),
    );
    app.use(express.json({ limit: '1mb' }));
    app.use(express.urlencoded({ extended: true, limit: '1mb' }));

    app.useGlobalFilters(new AllExceptionsFilter());
    app.useGlobalPipes(
        new ValidationPipe({
            whitelist: true,
            forbidNonWhitelisted: true,
            transform: true,
            exceptionFactory: (errors) => {
                const message = collectValidationMessages(errors).join('; ');

                return new BadRequestException(
                    message
                        ? `Errores de validación: ${message}`
                        : 'Datos de entrada inválidos',
                );
            },
        }),
    );

    const corsOrigins = (configService.get<string>('CORS_ORIGINS') ?? '')
        .split(',')
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0);

    if (
        corsOrigins.length === 0 &&
        configService.get<string>('NODE_ENV') === 'production'
    ) {
        logger.warn(
            'CORS_ORIGINS no está configurado. Se permitirán solicitudes desde cualquier origen.',
        );
    }

    app.enableCors({
        origin: corsOrigins.length > 0 ? corsOrigins : true,
        methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
        allowedHeaders: ['Content-Type', 'Authorization'],
        maxAge: 86_400,
    });

    app.use(
        '/api/uploads',
        express.static(join(process.cwd(), 'uploads'), {
            dotfiles: 'deny',
            index: false,
            maxAge: '1d',
            setHeaders: (res) => {
                res.setHeader('X-Content-Type-Options', 'nosniff');
                res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
                res.setHeader('Content-Disposition', 'inline');
            },
        }),
    );

    app.setGlobalPrefix('/api');
    app.enableShutdownHooks();

    const port = configService.get<number>('PORT') ?? 3000;
    await app.listen(port);
    logger.log(`API escuchando en el puerto ${port}`);
}

void bootstrap();
