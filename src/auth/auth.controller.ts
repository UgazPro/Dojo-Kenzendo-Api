import {
    Body,
    Controller,
    ForbiddenException,
    Param,
    ParseIntPipe,
    Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service';
import { GoogleAuthDTO, LoginDTO } from './auth.dto';
import { Public } from '@/common/decorators/public.decorator';
import { CurrentUser } from '@/common/decorators/current-user.decorator';
import { UserTokenDecode } from '@/users/users.dto';

@Controller('auth')
export class AuthController {
    constructor(private readonly authService: AuthService) {}

    @Public()
    @Throttle({ default: { limit: 5, ttl: 60_000 } })
    @Post('/login')
    async login(@Body() credentials: LoginDTO) {
        return await this.authService.login(credentials);
    }

    @Public()
    @Throttle({ default: { limit: 10, ttl: 60_000 } })
    @Post('/google')
    async googleAuth(@Body('token') token: string) {
        return await this.authService.authenticateWithGoogle(token);
    }

    @Post('/complete-profile/:id')
    async completeProfile(
        @CurrentUser() user: UserTokenDecode,
        @Param('id', ParseIntPipe) id: number,
        @Body() userData: GoogleAuthDTO,
    ) {
        if (user.id !== id) {
            throw new ForbiddenException(
                'No puedes modificar el perfil de otro usuario',
            );
        }

        return await this.authService.updateGoogleAuth(id, userData);
    }
}
