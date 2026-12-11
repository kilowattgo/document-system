import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { CustomerInput, CustomersService } from './customers.service';

@Controller('api/customers')
export class CustomersController {
  constructor(
    private readonly customersService: CustomersService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  list(@Query('q') q?: string, @Query('active') active?: string) {
    return this.customersService.list({ q, active });
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.customersService.getById(id);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: CustomerInput, @Req() req: { user: AuthUser }) {
    const created = (await this.customersService.create(body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'customer',
      created.id,
      'create',
      `เพิ่มลูกค้า ${created.name}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: Partial<CustomerInput>,
    @Req() req: { user: AuthUser },
  ) {
    const updated = (await this.customersService.update(id, body)) as { id: number; name: string };
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'customer',
      id,
      'update',
      `แก้ไขลูกค้า ${updated.name}`,
    );
    return updated;
  }

  @Roles('admin', 'operator')
  @Post('import/preview')
  @UseInterceptors(FileInterceptor('file'))
  async importPreview(@UploadedFile() file: { buffer?: Buffer }) {
    if (!file?.buffer) {
      throw new BadRequestException('กรุณาอัปโหลดไฟล์ Excel (.xlsx)');
    }
    return this.customersService.parseExcelPreview(file.buffer);
  }

  @Roles('admin', 'operator')
  @Post('import/commit')
  async commitImport(@Body() body: { rows: CustomerInput[] }, @Req() req: { user: AuthUser }) {
    const res = await this.customersService.commitImport(body?.rows ?? []);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'customer',
      0,
      'import',
      `นำเข้าลูกค้าจาก Excel ${res.importedCount} รายการ`,
    );
    return res;
  }
}
