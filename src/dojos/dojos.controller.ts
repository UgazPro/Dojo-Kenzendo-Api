import {
    BadRequestException,
    Body,
    Controller,
    Delete,
    ForbiddenException,
    Get,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
    UploadedFiles,
    UseInterceptors,
} from '@nestjs/common';
import {
    FileFieldsInterceptor,
    FilesInterceptor,
} from '@nestjs/platform-express';
import { DojosService } from './dojos.service';
import {
    AssignInstructorDto,
    AttendanceFilter,
    DojoDto,
    DojoImagesDto,
    MarkAttendanceDto,
    ScheduleDojoDTO,
} from './dojo.dto';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { Public } from '@/common/decorators/public.decorator';
import { hasAnyRole } from '@/common/auth/roles';
import { createImageUploadOptions } from '@/common/upload/image-upload';
import { Roles } from '@/guards/roles/roles.decorator';
import { UserTokenDecode } from '@/users/users.dto';

const MANAGE_DOJOS_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Líder Instructor',
] as const;

const MANAGE_SCHEDULES_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Líder Instructor',
    'Instructor',
] as const;

@Controller('dojos')
export class DojosController {
    constructor(private readonly dojosService: DojosService) {}

    private parseDojoData(dojoDataRaw: string): DojoDto {
        try {
            return JSON.parse(dojoDataRaw) as DojoDto;
        } catch {
            throw new BadRequestException(
                'El campo dojoData debe ser un JSON valido',
            );
        }
    }

    private assertDojoAccess(user: UserTokenDecode, dojoId: number): void {
        if (
            hasAnyRole(user, ['Administrador', 'Líder Maestro']) ||
            user.dojoId === dojoId
        ) {
            return;
        }

        throw new ForbiddenException('No puedes administrar otro dojo');
    }

    @Public()
    @Get()
    getDojos(@Query('dojoId') dojoId?: string) {
        return this.dojosService.getDojos(dojoId);
    }

    @Public()
    @Get('/info/:code')
    getFullInfoDojo(@Param('code') code: string) {
        return this.dojosService.getFullInfoDojo(code);
    }

    @Get('/martial-arts')
    async getMartialArts(@CurrentUser() user: UserTokenDecode) {
        return await this.dojosService.getMartialArts(user);
    }

    @Get('/ranks')
    async getRanks() {
        return await this.dojosService.getRanks();
    }

    @Roles('Administrador', 'Líder Maestro')
    @Post()
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'logo', maxCount: 1 },
                { name: 'banner', maxCount: 1 },
            ],
            createImageUploadOptions('dojos', 2),
        ),
    )
    createDojo(
        @CurrentUser() user: UserTokenDecode,
        @Body('dojoData') dojoDataRaw: string,
        @UploadedFiles()
        files: { logo?: Express.Multer.File[]; banner?: Express.Multer.File[] },
    ) {
        const dojoData = this.parseDojoData(dojoDataRaw);
        const logo = files?.logo?.[0]
            ? `/uploads/dojos/${files.logo[0].filename}`
            : '';
        const banner = files?.banner?.[0]
            ? `/uploads/dojos/${files.banner[0].filename}`
            : '';

        if (!logo) {
            throw new BadRequestException(
                'El logo es obligatorio y no fue enviado en form-data con la clave "logo"',
            );
        }

        return this.dojosService.createDojo(dojoData, logo, banner, user);
    }

    @Roles(...MANAGE_DOJOS_ROLES)
    @Put('/:id')
    @UseInterceptors(
        FileFieldsInterceptor(
            [
                { name: 'logo', maxCount: 1 },
                { name: 'banner', maxCount: 1 },
            ],
            createImageUploadOptions('dojos', 2),
        ),
    )
    updateDojo(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
        @Body('dojoData') dojoDataRaw: string,
        @UploadedFiles()
        files: { logo?: Express.Multer.File[]; banner?: Express.Multer.File[] },
    ) {
        this.assertDojoAccess(user, id);

        const dojoData = this.parseDojoData(dojoDataRaw);
        const logo = files?.logo?.[0]
            ? `/uploads/dojos/${files.logo[0].filename}`
            : undefined;
        const banner = files?.banner?.[0]
            ? `/uploads/dojos/${files.banner[0].filename}`
            : undefined;

        return this.dojosService.updateDojo(dojoData, id, user, logo, banner);
    }

    @Roles('Administrador')
    @Delete('/:id')
    deleteDojo(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.dojosService.deleteDojo(id, user);
    }

    @Public()
    @Get('/schedules')
    getScheduleDojo(@Query('dojoId') dojoId?: string) {
        return this.dojosService.getScheduleDojo(dojoId);
    }

    @Roles(...MANAGE_SCHEDULES_ROLES)
    @Post('/schedules')
    createScheduleDojo(
        @CurrentUser() user: UserTokenDecode,
        @Body() schedule: ScheduleDojoDTO,
    ) {
        for (const item of schedule.schedule) {
            this.assertDojoAccess(user, item.dojoId);
        }

        return this.dojosService.createScheduleDojo(schedule, user);
    }

    @Roles(...MANAGE_SCHEDULES_ROLES)
    @Put('/schedules')
    updateScheduleDojo(
        @CurrentUser() user: UserTokenDecode,
        @Body() schedule: ScheduleDojoDTO,
    ) {
        for (const item of schedule.schedule) {
            this.assertDojoAccess(user, item.dojoId);
        }

        return this.dojosService.updateScheduleDojo(schedule, user);
    }

    @Roles(...MANAGE_SCHEDULES_ROLES)
    @Delete('/schedules/:id')
    deleteScheduleDojo(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.dojosService.deleteScheduleDojo(id, user);
    }

    @Public()
    @Get('/images/:dojoId')
    getDojoImages(@Param('dojoId', ParseIntPipe) dojoId: number) {
        return this.dojosService.getDojoImages(dojoId);
    }

    @Roles(...MANAGE_DOJOS_ROLES)
    @Post('/images')
    @UseInterceptors(
        FilesInterceptor('images', 10, createImageUploadOptions('dojos', 10)),
    )
    addDojoImages(
        @CurrentUser() user: UserTokenDecode,
        @Query('dojoId', ParseIntPipe) dojoId: number,
        @Query('type') type: string,
        @UploadedFiles() files: Express.Multer.File[],
    ) {
        this.assertDojoAccess(user, dojoId);

        const urls = files.map((file) => `/uploads/dojos/${file.filename}`);
        const payload: DojoImagesDto = { dojoId, type, urls };

        return this.dojosService.addDojoImages(payload, user);
    }

    @Roles(...MANAGE_DOJOS_ROLES)
    @Delete('/images/:id')
    deleteDojoImage(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.dojosService.deleteDojoImage(id, user);
    }

    @Roles('Administrador', 'Líder Maestro')
    @Post('/users/instructor')
    async assignInstructor(
        @CurrentUser() user: UserTokenDecode,
        @Body() data: AssignInstructorDto,
    ) {
        return this.dojosService.assignInstructorRole(data, user);
    }

    @Roles(...MANAGE_SCHEDULES_ROLES)
    @Post('/attendance')
    async getAttendanceDojo(
        @CurrentUser() user: UserTokenDecode,
        @Body() attendanceDojo: AttendanceFilter,
    ) {
        this.assertDojoAccess(user, attendanceDojo.dojoId);

        return await this.dojosService.getAttendanceDojo(attendanceDojo);
    }

    @Get('/attendance/current-class')
    async getCurrentClass(@CurrentUser() user: UserTokenDecode) {
        const schedule = await this.dojosService.getCurrentSchedule(
            user.dojoId,
        );
        if (!schedule) {
            throw new BadRequestException(
                'No hay clases activas en este momento',
            );
        }

        return schedule;
    }

    @Roles(...MANAGE_SCHEDULES_ROLES)
    @Post('/attendance/mark')
    async mark(
        @CurrentUser() user: UserTokenDecode,
        @Body() markAttendanceDto: MarkAttendanceDto,
    ) {
        return this.dojosService.markBulkAttendance(markAttendanceDto, user);
    }
}
