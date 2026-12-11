import { Body, Controller, Get, Param, ParseIntPipe, Patch, Post, Req } from '@nestjs/common';
import { AuthService } from './auth.service';
import { AuthUser, Public, Roles, UserRole } from './auth.types';
import { AuditService } from '../audit/audit.service';

@Controller('api')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly auditService: AuditService,
  ) {}

  @Public()
  @Post('auth/login')
  async login(@Body() body: { username: string; password: string }) {
    const result = await this.authService.login(body?.username, body?.password);
    await this.auditService.log(result.user.id, result.user.username, 'user', result.user.id, 'login', 'เข้าสู่ระบบ');
    return result;
  }

  @Get('auth/me')
  me(@Req() req: { user: AuthUser }) {
    return req.user;
  }

  @Roles('admin')
  @Get('users')
  listUsers() {
    return this.authService.listUsers();
  }

  @Roles('admin')
  @Post('users')
  async createUser(
    @Body() body: { username: string; displayName: string; password: string; role: UserRole },
    @Req() req: { user: AuthUser },
  ) {
    const created = (await this.authService.createUser(body)) as { id: number; username: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'user',
      created.id,
      'create',
      `สร้างผู้ใช้ ${created.username}`,
    );
    return created;
  }

  @Roles('admin')
  @Patch('users/:id')
  async updateUser(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { displayName?: string; role?: UserRole; active?: boolean; password?: string },
    @Req() req: { user: AuthUser },
  ) {
    const updated = await this.authService.updateUser(id, body);
    await this.auditService.log(req.user.id, req.user.username, 'user', id, 'update', 'แก้ไขข้อมูล/สถานะผู้ใช้งาน');
    return updated;
  }
}
