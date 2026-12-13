import { Controller, Get, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { ReportsService } from './reports.service';

@Controller('api/reports')
export class ReportsController {
  constructor(private readonly reportsService: ReportsService) {}

  @Get('monthly')
  getMonthly(@Query() query: Record<string, string>) {
    return this.reportsService.getMonthlyReport(query);
  }

  @Get('monthly/export/excel')
  async exportExcel(@Query() query: Record<string, string>, @Res() res: Response) {
    const month = this.reportsService.normalizeMonth(query.month);
    const buf = await this.reportsService.exportMonthlyExcel(query);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="monthly-report-${month}.xlsx"`);
    res.send(buf);
  }

  @Get('monthly/export/pdf')
  async exportPdf(
    @Query() query: Record<string, string>,
    @Query('download') download: string,
    @Res() res: Response,
  ) {
    const month = this.reportsService.normalizeMonth(query.month);
    const buf = await this.reportsService.exportMonthlyPdf(query);
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader(
      'Content-Disposition',
      `${download === '1' ? 'attachment' : 'inline'}; filename="monthly-report-${month}.pdf"`,
    );
    res.send(buf);
  }
}
