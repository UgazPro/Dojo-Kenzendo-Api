import { Body, Controller, Param, ParseIntPipe, Patch } from '@nestjs/common';
import { DojoHierarchyService } from './dojo-hierarchy.service';
import { LinkDojoParentDto } from './dojo.dto';
import { Roles } from '@/guards/roles/roles.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { UserTokenDecode } from '@/users/users.dto';

@Controller('dojos')
export class DojoHierarchyController {
    constructor(private readonly dojoHierarchyService: DojoHierarchyService) {}

    @Roles('Administrador', 'Líder Maestro')
    @Patch('/:id/parent')
    linkDojoParent(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
        @Body() dto: LinkDojoParentDto,
    ) {
        return this.dojoHierarchyService.linkDojoParent(
            id,
            dto.parentDojoId,
            user,
        );
    }
}
