import { Module } from '@nestjs/common';
import { DojosController } from './dojos.controller';
import { DojosService } from './dojos.service';
import { DojoHierarchyController } from './dojo-hierarchy.controller';
import { DojoHierarchyService } from './dojo-hierarchy.service';
import { PrismaService } from '@/prisma/prisma.service';

@Module({
  controllers: [DojosController, DojoHierarchyController],
  providers: [DojosService, DojoHierarchyService, PrismaService]
})
export class DojosModule {}
