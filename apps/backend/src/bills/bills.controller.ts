import { billPdfName } from '../documents/pdf-renderer.service';
import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  ParseIntPipe,
  Patch,
  Post,
  Query,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import { AuthUser, Roles } from '../auth/auth.types';
import { AuditService } from '../audit/audit.service';
import { BillDto, BillsService } from './bills.service';

@Controller('api/bills')
export class BillsController {
  constructor(
    private readonly billsService: BillsService,
    private readonly auditService: AuditService,
  ) {}

  @Get()
  list(@Query() query: Record<string, string>) {
    return this.billsService.list(query);
  }

  @Get('export/excel')
  async exportExcel(@Query() query: Record<string, string>, @Res() res: Response) {
    const buf = await this.billsService.exportExcel(query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="bills.xlsx"');
    res.send(buf);
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.billsService.getById(id);
  }

  @Get(':id/html')
  async getHtml(@Param('id', ParseIntPipe) id: number, @Query('copy') copy?: string) {
    const copyMode = copy === 'all' || copy === 'copy1' ? copy : 'original';
    return { html: await this.billsService.getPrintableHtml(id, copyMode) };
  }

  @Get(':id/pdf')
  async getPdf(
    @Param('id', ParseIntPipe) id: number,
    @Query('copy') copy: string,
    @Query('download') download: string,
    @Res() res: Response,
  ) {
    const copyMode = copy === 'all' || copy === 'copy1' ? copy : 'original';
    const bill = await this.billsService.getById(id);
    const buf = await this.billsService.generatePdfBuffer(id, copyMode);
    const filename = `${billPdfName(bill.number || bill.draft_ref, bill.items)}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`);
    res.send(buf);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: BillDto, @Req() req: { user: AuthUser }) {
    const created = await this.billsService.createDraft(body, req.user.id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      created.id,
      'create',
      `สร้างร่างใบเสร็จ/ใบกำกับภาษี ${created.draft_ref}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Post('from-invoices')
  async createFromInvoices(
    @Body()
    body: {
      invoiceIds: number[];
      issueDate?: string;
      paymentDate?: string;
      paymentMethod?: 'cash' | 'transfer' | 'cheque';
    },
    @Req() req: { user: AuthUser },
  ) {
    const created = await this.billsService.createDraftFromInvoices(body, req.user.id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      created.id,
      'create_from_invoices',
      `สร้างใบเสร็จจากใบแจ้งหนี้ ${body.invoiceIds.join(', ')}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Post('transfer-from-invoices')
  async transferFromInvoices(
    @Body()
    body: {
      invoiceIds: number[];
      issueDate?: string;
      paymentMethod?: 'cash' | 'transfer' | 'cheque';
    },
    @Req() req: { user: AuthUser },
  ) {
    const result = await this.billsService.transferFromInvoices(body, req.user.id);
    for (const bill of result.created) {
      await this.auditService.log(
        req.user.id,
        req.user.username,
        'bill',
        Number(bill.id),
        'transfer_from_invoice',
        `Transfer ใบแจ้งหนี้เป็นใบเสร็จ ${bill.number || bill.draft_ref}`,
      );
    }
    return result;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: BillDto, @Req() req: { user: AuthUser }) {
    const updated = await this.billsService.updateDraft(id, body);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      id,
      'update',
      `แก้ไขใบเสร็จ/ใบกำกับภาษี ${updated.number || updated.draft_ref}`,
    );
    return updated;
  }

  @Roles('admin', 'operator')
  @Post(':id/issue')
  async issue(
    @Param('id', ParseIntPipe) id: number,
    @Headers('idempotency-key') idempotencyKey: string,
    @Req() req: { user: AuthUser },
  ) {
    const issued = await this.billsService.issue(id, req.user.id, idempotencyKey);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      id,
      'issue',
      `ออกใบเสร็จ/ใบกำกับภาษี ${issued.number}`,
    );
    return issued;
  }

  @Roles('admin', 'operator')
  @Post(':id/cancel')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: { reason: string }, @Req() req: { user: AuthUser }) {
    const cancelled = await this.billsService.cancel(id, body?.reason);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      id,
      'cancel',
      `ยกเลิกใบเสร็จ: ${body?.reason || '-'}`,
    );
    return cancelled;
  }

  @Roles('admin')
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: AuthUser }) {
    const deleted = await this.billsService.remove(id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'bill',
      id,
      'delete',
      `ลบใบเสร็จ ${deleted.number} (ถาวร)`,
    );
    return deleted;
  }

  @Post('bulk-export')
  async bulkExport(@Body() body: { ids: number[] }, @Res() res: Response) {
    const zipBuf = await this.billsService.bulkExportZip(body?.ids ?? []);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="bills-pdf.zip"');
    res.send(zipBuf);
  }
}
