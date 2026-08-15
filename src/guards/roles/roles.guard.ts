import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { ROLES_KEY } from './roles.decorator';
import { resolveTokenRoleNames } from '@/users/users.service';

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private reflector: Reflector) { }

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride<string[]>(
      ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (!requiredRoles) return true;

    const { user } = context.switchToHttp().getRequest();

    const userRoles = resolveTokenRoleNames(user) ?? [];
    if (!user || !requiredRoles.some(role => userRoles.includes(role))) {
      throw new ForbiddenException('No tienes permisos suficientes');
    }

    return true;
  }
}
