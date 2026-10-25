import {
    Body,
    Controller,
    Delete,
    Get,
    Param,
    ParseIntPipe,
    Post,
    Put,
    Query,
    UploadedFiles,
    UseInterceptors,
} from '@nestjs/common';
import { FilesInterceptor } from '@nestjs/platform-express';
import { ActivitiesService } from './activities.service';
import {
    ActivityDto,
    ActivityFilterDto,
    ActivityImagesDto,
    AppliedManyStudentsDto,
    AuthorizeAppliedDto,
    ExamStudentsDto,
    MarkActivityAttendanceDto,
} from './activities.dto';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { createImageUploadOptions } from '@/common/upload/image-upload';
import { Roles } from '@/guards/roles/roles.decorator';
import { UserTokenDecode } from '@/users/users.dto';

const MANAGE_ACTIVITIES_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Comisión de Grado',
    'Líder Instructor',
    'Instructor',
] as const;

@Controller('activities')
export class ActivitiesController {
    constructor(private readonly activitiesService: ActivitiesService) {}

    @Get()
    getActivities(
        @Query('dojoId') dojoId?: string,
        @Query('startDate') startDate?: string,
        @Query('endDate') endDate?: string,
        @Query('place') place?: string,
        @Query('name') name?: string,
        @Query('includePast') includePast?: string,
        @Query('deleted') deleted?: string,
    ) {
        const filters: ActivityFilterDto = {};
        if (dojoId) filters.dojoId = Number(dojoId);
        if (startDate) filters.startDate = new Date(startDate);
        if (endDate) filters.endDate = new Date(endDate);
        if (place) filters.place = place;
        if (name) filters.name = name;
        if (includePast !== undefined) {
            filters.includePast = includePast === 'true';
        }
        if (deleted !== undefined) filters.deleted = deleted === 'true';

        return this.activitiesService.getActivities(filters);
    }

    @Get('/current')
    getCurrentActivity(@Query('dojoId') dojoId?: string) {
        return this.activitiesService.getCurrentActivity(
            dojoId ? Number(dojoId) : undefined,
        );
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Post()
    createActivity(
        @CurrentUser() user: UserTokenDecode,
        @Body() activity: ActivityDto,
    ) {
        return this.activitiesService.createActivity(activity, user);
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Put('/:id')
    updateActivity(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
        @Body() activity: ActivityDto,
    ) {
        return this.activitiesService.updateActivity(id, activity, user);
    }

    @Roles('Administrador')
    @Delete('/:id')
    deleteActivity(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.activitiesService.deleteActivity(id, user);
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Get('/attendance/:activityId')
    getActivityAttendance(
        @Param('activityId', ParseIntPipe) activityId: number,
    ) {
        return this.activitiesService.getActivityAttendance(activityId);
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Post('/attendance/mark')
    markActivityAttendance(
        @CurrentUser() user: UserTokenDecode,
        @Body() data: MarkActivityAttendanceDto,
    ) {
        return this.activitiesService.markActivityAttendance(data, user);
    }

    @Get('/exams')
    getExams(
        @CurrentUser() user: UserTokenDecode,
        @Query('activityId') activityId?: string,
        @Query('userId') userId?: string,
        @Query('martialArtId') martialArtId?: string,
    ) {
        return this.activitiesService.getExams(
            user,
            activityId ? Number(activityId) : undefined,
            userId ? Number(userId) : undefined,
            martialArtId ? Number(martialArtId) : undefined,
        );
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Post('/exams')
    saveExam(
        @CurrentUser() user: UserTokenDecode,
        @Body() exam: ExamStudentsDto,
    ) {
        return this.activitiesService.saveExam(exam, user);
    }

    @Get('/applied-students')
    getAppliedStudents(
        @CurrentUser() user: UserTokenDecode,
        @Query('activityId', new ParseIntPipe({ optional: true }))
        activityId?: number,
        @Query('userId', new ParseIntPipe({ optional: true })) userId?: number,
        @Query('martialArtId', new ParseIntPipe({ optional: true }))
        martialArtId?: number,
    ) {
        return this.activitiesService.getAppliedStudents(
            user,
            activityId,
            userId,
            martialArtId,
        );
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Get('/applied-students/suggestions')
    getAppliedStudentSuggestions(
        @CurrentUser() user: UserTokenDecode,
        @Query('dojoId', new ParseIntPipe({ optional: true })) dojoId?: number,
    ) {
        return this.activitiesService.getAppliedStudentSuggestion({
            dojoId,
            user,
        });
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Post('/applied-students')
    createAppliedStudent(
        @CurrentUser() user: UserTokenDecode,
        @Body() data: AppliedManyStudentsDto,
    ) {
        return this.activitiesService.createAppliedStudent(data, user);
    }

    @Roles('Administrador', 'Líder Maestro')
    @Get('/applied-students/pending')
    getPendingAuthorizations(@CurrentUser() user: UserTokenDecode) {
        return this.activitiesService.getPendingAuthorizations(user);
    }

    @Roles('Administrador', 'Líder Maestro')
    @Post('/applied-students/authorize')
    authorizeAppliedStudents(
        @CurrentUser() user: UserTokenDecode,
        @Body() data: AuthorizeAppliedDto,
    ) {
        return this.activitiesService.authorizeAppliedStudents(data, user);
    }

    @Roles('Administrador', 'Líder Maestro')
    @Post('/applied-students/reject')
    rejectAppliedStudents(
        @CurrentUser() user: UserTokenDecode,
        @Body() data: AuthorizeAppliedDto,
    ) {
        return this.activitiesService.rejectAppliedStudents(data, user);
    }

    @Get('/images/:activityId')
    getActivityImages(@Param('activityId', ParseIntPipe) activityId: number) {
        return this.activitiesService.getActivityImages(activityId);
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Post('/images')
    @UseInterceptors(
        FilesInterceptor(
            'images',
            10,
            createImageUploadOptions('activities', 10),
        ),
    )
    addActivityImages(
        @CurrentUser() user: UserTokenDecode,
        @Body('activityId', ParseIntPipe) activityId: number,
        @UploadedFiles() files: Express.Multer.File[],
    ) {
        const urls = files.map(
            (file) => `/uploads/activities/${file.filename}`,
        );
        const payload: ActivityImagesDto = { activityId, urls };

        return this.activitiesService.addActivityImages(payload, user);
    }

    @Roles(...MANAGE_ACTIVITIES_ROLES)
    @Delete('/images/:id')
    deleteActivityImage(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
    ) {
        return this.activitiesService.deleteActivityImage(id, user);
    }
}
