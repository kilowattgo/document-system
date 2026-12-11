import { SetMetadata } from '@nestjs/common';

export type UserRole = 'admin' | 'operator' | 'viewer';

export const ROLES_KEY = 'roles';
export const Roles = (...roles: UserRole[]) => SetMetadata(ROLES_KEY, roles);

export const PUBLIC_KEY = 'isPublic';
export const Public = () => SetMetadata(PUBLIC_KEY, true);

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: UserRole;
}
