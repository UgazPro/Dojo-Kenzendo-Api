import { Body, Controller, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { DojoHierarchyService } from './dojo-hierarchy.service';
import { LinkDojoParentDto } from './dojo.dto';
import { Roles } from '@/guards/roles/roles.decorator';

@Controller('dojos')
export class DojoHierarchyController {

    constructor(private readonly dojoHierarchyService: DojoHierarchyService) { }

    @Roles('Administrador', 'Líder Maestro')
    @Patch('/:id/parent')
    linkDojoParent(
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: LinkDojoParentDto,
    ) {
        return this.dojoHierarchyService.linkDojoParent(id, dto.parentDojoId);
    }
}
