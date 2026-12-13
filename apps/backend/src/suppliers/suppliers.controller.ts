import { Body, Controller, Delete, Get, Param, ParseIntPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { SupplierInput, SuppliersService } from './suppliers.service';

@Controller('api/suppliers')
export class SuppliersController {
  constructor(
    private readonly suppliersService: SuppliersService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  list(@Query('q') q?: string, @Query('active') active?: string) {
    return this.suppliersService.list({ q, active });
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.suppliersService.getById(id);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: SupplierInput, @Req() req: { user: AuthUser }) {
    const created = (await this.suppliersService.create(body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'supplier',
      created.id,
      'create',
      `เพิ่มผู้ขาย ${created.name}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Partial<SupplierInput>,
    @Req() req: { user: AuthUser },
  ) {
    const updated = (await this.suppliersService.update(id, body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'supplier',
      id,
      'update',
      `แก้ไขผู้ขาย ${updated.name}`,
    );
    return updated;
  }

  @Roles('admin')
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: AuthUser }) {
    const deleted = await this.suppliersService.remove(id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'supplier',
      id,
      'delete',
      `ลบผู้ขาย ${deleted.name}`,
    );
    return deleted;
  }
}
