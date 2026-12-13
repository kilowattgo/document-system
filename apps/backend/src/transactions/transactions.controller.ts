import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { SalesTransactionDto, TransactionsService } from './transactions.service';

@Controller('api/transactions')
export class TransactionsController {
  constructor(
    private readonly transactionsService: TransactionsService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  list(@Query() query: Record<string, string>) {
    return this.transactionsService.list(query);
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.transactionsService.getById(id);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: SalesTransactionDto, @Req() req: { user: AuthUser }) {
    const created = await this.transactionsService.create(body, req.user.id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'transaction',
      Number(created.id),
      'create',
      `บันทึกรายการซื้อ-ขาย ${created.ref_code}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: SalesTransactionDto,
    @Req() req: { user: AuthUser },
  ) {
    const updated = await this.transactionsService.update(id, body);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'transaction',
      id,
      'update',
      `แก้ไขรายการซื้อ-ขาย ${updated.ref_code}`,
    );
    return updated;
  }

  @Roles('admin', 'operator')
  @Post(':id/generate-invoice')
  async generateInvoice(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { issueDate?: string },
    @Req() req: { user: AuthUser },
  ) {
    const invoice = await this.transactionsService.generateInvoice(id, req.user.id, body);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'transaction',
      id,
      'generate_invoice',
      `สร้างใบแจ้งหนี้ ${invoice.draft_ref} จากรายการซื้อ-ขาย #${id}`,
    );
    return invoice;
  }

  @Roles('admin')
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: AuthUser }) {
    const deleted = await this.transactionsService.remove(id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'transaction',
      id,
      'delete',
      `ลบรายการซื้อ-ขาย ${deleted.ref_code} (ถาวร)`,
    );
    return deleted;
  }
}
