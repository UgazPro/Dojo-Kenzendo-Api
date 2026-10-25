import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
    NODE_ENV: Joi.string()
        .valid('development', 'test', 'production')
        .default('development'),
    PORT: Joi.number().port().default(3000),
    DATABASE_URL: Joi.string().uri().required(),
    DATABASE_POOL_MAX: Joi.number().integer().min(1).max(100).default(10),
    JWT_SECRET_KEY: Joi.string().min(32).required(),
    JWT_EXPIRES_IN: Joi.string().default('7d'),
    GOOGLE_CLIENT_ID: Joi.string().optional().allow(''),
    CORS_ORIGINS: Joi.string().optional().allow(''),
    DOJO_TIMEZONE: Joi.string().default('America/Caracas'),
    SEED_ADMIN_USERNAME: Joi.string().optional(),
    SEED_ADMIN_EMAIL: Joi.string().email().optional(),
    SEED_ADMIN_IDENTIFICATION: Joi.string().optional(),
    SEED_ADMIN_PASSWORD: Joi.string().min(8).optional(),
    SEED_ADMIN_DOJO_CODE: Joi.string().optional(),
}).unknown(true);
