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
    UploadedFile,
    UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { createImageUploadOptions } from '../common/upload/image-upload';
import { Roles } from '@/guards/roles/roles.decorator';
import { UsersService } from './users.service';
import {
    CreateUserPayloadDTO,
    UpdateUserPayloadDTO,
    UserPassword,
    UserTokenDecode,
} from './users.dto';

const MANAGE_USERS_ROLES = [
    'Administrador',
    'Líder Maestro',
    'Líder Instructor',
    'Instructor',
] as const;

@Controller('users')
export class UsersController {
    constructor(private userService: UsersService) {}

    @Get()
    async getUsers(
        @CurrentUser() user: UserTokenDecode,
        @Query('dojoId') dojoId?: string,
        @Query('userId') userId?: string,
        @Query('deleted') deleted?: string,
    ) {
        return await this.userService.getUsers(
            user,
            dojoId,
            userId,
            deleted === 'true',
        );
    }

    @Get('/info')
    async getProfileInfo(@CurrentUser() user: UserTokenDecode) {
        return await this.userService.getProfileInfo(user);
    }

    @Put('/info')
    @UseInterceptors(
        FileInterceptor('profileImg', createImageUploadOptions('users', 1)),
    )
    async updateProfileInfo(
        @CurrentUser() user: UserTokenDecode,
        @Body() payload: UpdateUserPayloadDTO,
        @UploadedFile() file?: Express.Multer.File,
    ) {
        const profileImg = file ? `/uploads/users/${file.filename}` : '';

        return await this.userService.updateUser(
            payload.userData,
            user.id,
            profileImg,
            user,
        );
    }

    @Get('/detail/:id')
    async getAllInfoByUser(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() user: UserTokenDecode,
    ) {
        return await this.userService.getAllInfoByUser(id, user);
    }

    @Get('/roles')
    async getRoles() {
        return await this.userService.getRoles();
    }

    @Get('/form')
    async getUserFormOptions() {
        return await this.userService.getUserFormOptions();
    }

    @Roles(...MANAGE_USERS_ROLES)
    @Post()
    @UseInterceptors(
        FileInterceptor('profileImg', createImageUploadOptions('users', 1)),
    )
    async createUser(
        @Body() payload: CreateUserPayloadDTO,
        @CurrentUser() user: UserTokenDecode,
        @UploadedFile() file?: Express.Multer.File,
    ) {
        const profileImg = file ? `/uploads/users/${file.filename}` : '';

        return await this.userService.createUser(
            payload.userData,
            profileImg,
            user,
        );
    }

    @Put('/change-password')
    async changePassword(
        @CurrentUser() user: UserTokenDecode,
        @Body() password: UserPassword,
    ) {
        return await this.userService.updateUserPassword(
            user,
            password.oldPassword,
            password.password,
        );
    }

    @Put('/:id')
    @UseInterceptors(
        FileInterceptor('profileImg', createImageUploadOptions('users', 1)),
    )
    async updateUser(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() currentUser: UserTokenDecode,
        @Body() user: UpdateUserPayloadDTO,
        @UploadedFile() file?: Express.Multer.File,
    ) {
        const profileImg = file ? `/uploads/users/${file.filename}` : '';

        return await this.userService.updateUser(
            user.userData,
            id,
            profileImg,
            currentUser,
        );
    }

    @Roles(...MANAGE_USERS_ROLES)
    @Delete('/:id')
    async deleteUser(
        @Param('id', ParseIntPipe) id: number,
        @CurrentUser() currentUser: UserTokenDecode,
    ) {
        return await this.userService.deleteUser(id, currentUser);
    }
}
