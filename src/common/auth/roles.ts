export const ROLE_HIERARCHY = [
    'Administrador',
    'Líder Maestro',
    'Comisión de Grado',
    'Líder Instructor',
    'Instructor',
    'Estudiante',
    'Representante',
] as const;

export type RoleName = (typeof ROLE_HIERARCHY)[number];

export interface TokenRole {
    id?: number;
    rol: string;
}

export interface UserWithRoles {
    roles?: TokenRole[];
}

export function resolveTokenRoleNames(
    user: UserWithRoles | undefined | null,
): string[] {
    return (user?.roles ?? [])
        .map((role) => role.rol)
        .filter(
            (role): role is string =>
                typeof role === 'string' && role.length > 0,
        );
}

export function hasAnyRole(
    user: UserWithRoles | undefined | null,
    roles: readonly string[],
): boolean {
    const userRoles = resolveTokenRoleNames(user);
    return roles.some((role) => userRoles.includes(role));
}
