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
import { InvoiceDto, InvoicesService } from './invoices.service';

@Controller('api/invoices')
export class InvoicesController {
  constructor(
    private readonly invoicesService: InvoicesService,
    private readonly auditService: AuditService,
  ) { }

  @Get()
  list(@Query() query: Record<string, string>) {
    return this.invoicesService.list(query);
  }

  @Get('export/excel')
  async exportExcel(@Query() query: Record<string, string>, @Res() res: Response) {
    const buf = await this.invoicesService.exportExcel(query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="invoices.xlsx"');
    res.send(buf);
  }

  @Get(':id')
  getById(@Param('id', ParseIntPipe) id: number) {
    return this.invoicesService.getById(id);
  }

  @Get(':id/html')
  async getHtml(@Param('id', ParseIntPipe) id: number, @Query('copy') copy?: string) {
    const copyMode = copy === 'all' || copy === 'copy1' || copy === 'copy2' ? copy : 'original';
    return { html: await this.invoicesService.getPrintableHtml(id, copyMode) };
  }

  @Get(':id/pdf')
  async getPdf(
    @Param('id', ParseIntPipe) id: number,
    @Query('copy') copy: string,
    @Query('download') download: string,
    @Res() res: Response,
  ) {
    const copyMode = copy === 'all' || copy === 'copy1' || copy === 'copy2' ? copy : 'original';
    const inv = await this.invoicesService.getById(id);
    const buf = await this.invoicesService.generatePdfBuffer(id, copyMode);
    const filename = `${inv.number || inv.draft_ref}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${download === '1' ? 'attachment' : 'inline'}; filename="${filename}"`);
    res.send(buf);
  }

  @Roles('admin', 'operator')
  @Post()
  async create(@Body() body: InvoiceDto, @Req() req: { user: AuthUser }) {
    const created = await this.invoicesService.createDraft(body, req.user.id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      created.id,
      'create',
      `สร้างร่างใบแจ้งหนี้ ${created.draft_ref}`,
    );
    return created;
  }

  @Roles('admin', 'operator')
  @Patch(':id')
  async update(@Param('id', ParseIntPipe) id: number, @Body() body: InvoiceDto, @Req() req: { user: AuthUser }) {
    const updated = await this.invoicesService.updateDraft(id, body);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      id,
      'update',
      `แก้ไขใบแจ้งหนี้ ${updated.number || updated.draft_ref}`,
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
    const issued = await this.invoicesService.issue(id, req.user.id, idempotencyKey);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      id,
      'issue',
      `ออกใบแจ้งหนี้ ${issued.number}`,
    );
    return issued;
  }

  @Roles('admin', 'operator')
  @Post(':id/cancel')
  async cancel(@Param('id', ParseIntPipe) id: number, @Body() body: { reason: string }, @Req() req: { user: AuthUser }) {
    const cancelled = await this.invoicesService.cancel(id, body?.reason);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      id,
      'cancel',
      `ยกเลิกใบแจ้งหนี้: ${body?.reason || '-'}`,
    );
    return cancelled;
  }

  @Roles('admin')
  @Delete(':id')
  async remove(@Param('id', ParseIntPipe) id: number, @Req() req: { user: AuthUser }) {
    const deleted = await this.invoicesService.remove(id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      id,
      'delete',
      `ลบใบแจ้งหนี้ ${deleted.number} (ถาวร)`,
    );
    return deleted;
  }

  @Roles('admin', 'operator')
  @Post(':id/duplicate')
  async duplicate(
    @Param('id', ParseIntPipe) id: number,
    @Body() body: { issueDate?: string; billingPeriod?: string },
    @Req() req: { user: AuthUser },
  ) {
    const dup = await this.invoicesService.duplicate(id, req.user.id, body);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      dup.id,
      'duplicate',
      `คัดลอกใบแจ้งหนี้จาก #${id}`,
    );
    return dup;
  }

  @Roles('admin', 'operator')
  @Post('bulk-drafts')
  async bulkDrafts(
    @Body() body: { sourceInvoiceIds: number[]; issueDate: string; billingPeriod: string },
    @Req() req: { user: AuthUser },
  ) {
    const result = await this.invoicesService.bulkGenerateDrafts(body, req.user.id);
    await this.auditService.log(
      req.user.id,
      req.user.username,
      'invoice',
      0,
      'bulk_draft',
      `สร้างร่างใบแจ้งหนี้รอบบิล ${body.billingPeriod} จำนวน ${result.createdCount} ใบ`,
    );
    return result;
  }

  @Post('bulk-export')
  async bulkExport(@Body() body: { ids: number[] }, @Res() res: Response) {
    const zipBuf = await this.invoicesService.bulkExportZip(body?.ids ?? []);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="invoices-pdf.zip"');
    res.send(zipBuf);
  }
}
