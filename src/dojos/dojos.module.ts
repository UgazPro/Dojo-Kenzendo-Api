import { Module } from '@nestjs/common';
import { DojosController } from './dojos.controller';
import { DojosService } from './dojos.service';
import { DojoHierarchyController } from './dojo-hierarchy.controller';
import { DojoHierarchyService } from './dojo-hierarchy.service';

@Module({
    controllers: [DojosController, DojoHierarchyController],
    providers: [DojosService, DojoHierarchyService],
})
export class DojosModule {}
