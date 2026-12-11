import { Body, Controller, Get, Patch, Req } from '@nestjs/common';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { CompanySettingsDto, SettingsService } from './settings.service';

@Controller('api/settings')
export class SettingsController {
  constructor(
    private readonly settingsService: SettingsService,
    private readonly auditService: AuditService,
  ) {}

  @Get('company')
  getCompany() {
    return this.settingsService.getCompany();
  }

  @Roles('admin')
  @Patch('company')
  async updateCompany(@Body() body: CompanySettingsDto, @Req() req: { user: AuthUser }) {
    const updated = (await this.settingsService.updateCompany(body)) as { id: number };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'company',
      updated.id,
      'update',
      'แก้ไขข้อมูลบริษัท/รูปแบบเลขเอกสาร',
    );
    return updated;
  }
}
