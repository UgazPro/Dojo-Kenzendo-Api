import { PrismaClient } from '@/generated/prisma/client';
import { Injectable, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaPg } from '@prisma/adapter-pg';

@Injectable()
export class PrismaService
    extends PrismaClient
    implements OnModuleInit, OnModuleDestroy
{
    constructor(configService: ConfigService) {
        const connectionString = configService.get<string>('DATABASE_URL');

        if (!connectionString) {
            throw new Error('DATABASE_URL no está definida.');
        }

        const adapter = new PrismaPg({
            connectionString,
            max: configService.get<number>('DATABASE_POOL_MAX') ?? 10,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 5_000,
        });

        super({
            adapter,
            log: ['warn', 'error'],
        });
    }

    async onModuleInit(): Promise<void> {
        await this.$connect();
    }

    async onModuleDestroy(): Promise<void> {
        await this.$disconnect();
    }
}
