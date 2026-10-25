import { existsSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { loadEnvFile } from 'node:process';
import { PrismaPg } from '@prisma/adapter-pg';
import * as bcrypt from 'bcryptjs';
import { PrismaClient } from '../src/generated/prisma/client';

for (const envFile of ['.env', '.env.local']) {
  if (existsSync(envFile)) {
    loadEnvFile(envFile);
  }
}

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error(
    'DATABASE_URL no está definida. Configúrala antes de ejecutar el seed.',
  );
}

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString }),
});

const ROLES = [
  'Administrador',
  'Líder Maestro',
  'Comisión de Grado',
  'Líder Instructor',
  'Instructor',
  'Estudiante',
  'Representante',
];

const MARTIAL_ARTS = [
  { martialArt: 'Karate', icon: 'karate-icono.png' },
  { martialArt: 'Kobudo', icon: 'kobudo-icono.png' },
  { martialArt: 'Kendo Iaido', icon: 'kendo-iaido-icono.png' },
];

const RANKS = [
  { code: '10 Kyu', rank_name: '', belt: 'Blanco', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '9 Kyu', rank_name: '', belt: 'Blanco Punta Amarillo', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '8 Kyu', rank_name: '', belt: 'Blanco Raya Amarillo', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '7 Kyu', rank_name: '', belt: 'Amarillo', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '6 Kyu', rank_name: '', belt: 'Naranja', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '5 Kyu', rank_name: 'Senpai', belt: 'Verde', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '4 Kyu', rank_name: 'Senpai', belt: 'Azul', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '3 Kyu', rank_name: 'Sendoin', belt: 'Marron', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '2 Kyu', rank_name: 'Sendoin', belt: 'Marron Punta Negra', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '1 Kyu', rank_name: 'Sendoin', belt: 'Marron Raya Negra', icon: 'white-belt.png', martialArt: 'Karate' },
  { code: '0 Kyu', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '1 Dan', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '2 Dan', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '3 Dan', rank_name: 'Shihandai', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '4 Dan', rank_name: 'Junshihan', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '5 Dan', rank_name: 'Shihan', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '6 Dan', rank_name: 'Renshi', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '7 Dan', rank_name: 'Kyoshi', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Karate' },
  { code: '11 Kyu', rank_name: '', belt: 'Blanco', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '10 Kyu', rank_name: '', belt: 'Blanco Punta Amarillo', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '9 Kyu', rank_name: '', belt: 'Blanco Raya Amarillo', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '8 Kyu', rank_name: '', belt: 'Amarillo', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '7 Kyu', rank_name: '', belt: 'Naranja', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '6 Kyu', rank_name: 'Senpai', belt: 'Verde', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '5 Kyu', rank_name: 'Senpai', belt: 'Azul', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '4 Kyu', rank_name: 'Senpai', belt: 'Morado', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '3 Kyu', rank_name: 'Sendoin', belt: 'Marron', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '2 Kyu', rank_name: 'Sendoin', belt: 'Marron Punta Negra', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '1 Kyu', rank_name: 'Sendoin', belt: 'Marron Raya Negra', icon: 'white-belt.png', martialArt: 'Kobudo' },
  { code: '0 Kyu', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '1 Dan', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '2 Dan', rank_name: 'Shidoin', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '3 Dan', rank_name: 'Shihandai', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '4 Dan', rank_name: 'Junshihan', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '5 Dan', rank_name: 'Shihan', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '6 Dan', rank_name: 'Renshi', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
  { code: '7 Dan', rank_name: 'Kyoshi', belt: 'Negro', icon: 'black-belt.png', martialArt: 'Kobudo' },
];

const DOJOS = [
  { dojo: 'Dojo Kenzendo', code: 'KZD' },
  { dojo: 'Dojo Okikonbukan', code: 'OKB' },
  { dojo: 'Dojo Okinawakan', code: 'OKK' },
];

const DOJO_MARTIAL_ARTS: Array<{ dojo: string; martialArt: string }> = [
  { dojo: 'KZD', martialArt: 'Karate' },
  { dojo: 'KZD', martialArt: 'Kobudo' },
  { dojo: 'OKB', martialArt: 'Karate' },
  { dojo: 'OKB', martialArt: 'Kobudo' },
  { dojo: 'OKB', martialArt: 'Kendo Iaido' },
  { dojo: 'OKK', martialArt: 'Karate' },
  { dojo: 'OKK', martialArt: 'Kobudo' },
  { dojo: 'OKK', martialArt: 'Kendo Iaido' },
];

async function seedCatalogs() {
  for (const rol of ROLES) {
    await prisma.roles.upsert({
      where: { rol },
      update: {},
      create: { rol },
    });
  }

  for (const martialArt of MARTIAL_ARTS) {
    await prisma.martialArts.upsert({
      where: { martialArt: martialArt.martialArt },
      update: { icon: martialArt.icon },
      create: martialArt,
    });
  }

  const martialArts = await prisma.martialArts.findMany({
    where: { martialArt: { in: MARTIAL_ARTS.map((item) => item.martialArt) } },
    select: { id: true, martialArt: true },
  });
  const martialArtIdByName = new Map(martialArts.map((item) => [item.martialArt, item.id]));

  for (const rank of RANKS) {
    const martialArtId = martialArtIdByName.get(rank.martialArt);

    if (!martialArtId) {
      throw new Error(`Arte marcial no encontrada: ${rank.martialArt}`);
    }

    await prisma.ranks.upsert({
      where: { martialArtId_code: { martialArtId, code: rank.code } },
      update: {
        rank_name: rank.rank_name,
        belt: rank.belt,
        icon: rank.icon,
      },
      create: {
        martialArtId,
        code: rank.code,
        rank_name: rank.rank_name,
        belt: rank.belt,
        icon: rank.icon,
      },
    });
  }

  for (const dojo of DOJOS) {
    await prisma.dojos.upsert({
      where: { code: dojo.code },
      update: { dojo: dojo.dojo },
      create: {
        dojo: dojo.dojo,
        code: dojo.code,
        address: '',
        latitude: 10.6447,
        longitude: -71.6104,
      },
    });
  }

  const dojos = await prisma.dojos.findMany({
    where: { code: { in: DOJOS.map((item) => item.code) } },
    select: { id: true, code: true },
  });
  const dojoIdByCode = new Map(dojos.map((item) => [item.code, item.id]));

  for (const relation of DOJO_MARTIAL_ARTS) {
    const dojoId = dojoIdByCode.get(relation.dojo);
    const martialArtId = martialArtIdByName.get(relation.martialArt);

    if (!dojoId || !martialArtId) {
      throw new Error(`Relación dojo/arte inválida: ${relation.dojo} - ${relation.martialArt}`);
    }

    await prisma.dojoMartialArts.upsert({
      where: { dojoId_martialArtId: { dojoId, martialArtId } },
      update: {},
      create: { dojoId, martialArtId },
    });
  }

  return { dojoIdByCode };
}

async function seedAdmin(dojoIdByCode: Map<string, number>) {
  const username = process.env.SEED_ADMIN_USERNAME ?? 'admin';
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@dojo.local';
  const identification = process.env.SEED_ADMIN_IDENTIFICATION ?? '00000001';
  const dojoCode = process.env.SEED_ADMIN_DOJO_CODE ?? 'KZD';
  const dojoId = dojoIdByCode.get(dojoCode);

  if (!dojoId) {
    throw new Error(`Dojo no encontrado para el administrador: ${dojoCode}`);
  }

  const existing = await prisma.users.findFirst({
    where: {
      OR: [{ username }, { email }, { identification }],
    },
    select: { id: true, username: true },
  });

  if (existing) {
    console.log(`Seed: el usuario administrador "${existing.username}" ya existe, no se modifica.`);
    return;
  }

  const plainPassword = process.env.SEED_ADMIN_PASSWORD ?? randomBytes(18).toString('base64url');
  const password = await bcrypt.hash(plainPassword, 12);

  const adminRole = await prisma.roles.findUnique({
    where: { rol: 'Administrador' },
    select: { id: true },
  });

  if (!adminRole) {
    throw new Error('El rol Administrador no existe.');
  }

  const admin = await prisma.users.create({
    data: {
      identification,
      name: 'Super',
      lastName: 'Admin',
      username,
      email,
      password,
      address: '',
      phone: '',
      sex: 'Masculino',
      dojoId,
      birthday: new Date('2000-01-01'),
      profileImg: '',
      active: true,
      deleted: false,
      enrollmentDate: new Date(),
      mustChangePassword: true,
      roles: {
        create: { rolId: adminRole.id },
      },
    },
    select: { id: true, username: true },
  });

  console.log(`Seed: administrador "${admin.username}" creado.`);
  console.log(`Seed: contraseña inicial: ${plainPassword}`);
  console.log('Seed: cambia esta contraseña en el primer inicio de sesión.');
}

async function main() {
  console.log('Seed: iniciando carga inicial...');
  const { dojoIdByCode } = await seedCatalogs();
  await seedAdmin(dojoIdByCode);
  console.log('Seed: carga inicial completada.');
}

main()
  .catch((error) => {
    console.error('Seed: error durante la carga inicial.', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
