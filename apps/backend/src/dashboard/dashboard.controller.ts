import { Controller, Get, Query } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';
import { ReportsService } from '../reports/reports.service';

@Controller('api/dashboard')
export class DashboardController {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly reportsService: ReportsService,
  ) { }

  @Get('summary')
  async getSummary(@Query('month') month?: string) {
    const today = new Date().toISOString().slice(0, 10);
    const selectedMonth = this.reportsService.normalizeMonth(month);

    const invAgg = await this.dbService.queryOne(
      `SELECT
        COUNT(*) AS total_count,
        COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
        COALESCE(SUM(CASE WHEN status = 'issued' THEN 1 ELSE 0 END), 0) AS issued_count,
        COALESCE(SUM(CASE WHEN status = 'issued' THEN grand_total ELSE 0 END), 0) AS total_invoiced,
        COALESCE(SUM(CASE WHEN status = 'issued' AND payment_status != 'paid' THEN GREATEST(0, grand_total - paid_amount) ELSE 0 END), 0) AS total_outstanding,
        COALESCE(SUM(CASE WHEN status = 'issued' AND payment_status != 'paid' AND due_date != '' AND due_date < $1 THEN GREATEST(0, grand_total - paid_amount) ELSE 0 END), 0) AS total_overdue,
        COALESCE(SUM(CASE WHEN status = 'issued' AND payment_status != 'paid' AND due_date != '' AND due_date < $1 THEN 1 ELSE 0 END), 0) AS overdue_count
       FROM invoices`,
      [today],
    );

    const billAgg = await this.dbService.queryOne(
      `SELECT
        COUNT(*) AS total_count,
        COALESCE(SUM(CASE WHEN status = 'draft' THEN 1 ELSE 0 END), 0) AS draft_count,
        COALESCE(SUM(CASE WHEN status = 'issued' THEN 1 ELSE 0 END), 0) AS issued_count,
        COALESCE(SUM(CASE WHEN status = 'issued' THEN grand_total ELSE 0 END), 0) AS total_received
       FROM bills`,
    );

    const recentInvoices = await this.dbService.query(
      `SELECT i.id, COALESCE(i.number, i.draft_ref) AS doc_number, i.issue_date, i.due_date,
        i.grand_total, i.paid_amount, i.status, i.payment_status, c.name AS customer_name
       FROM invoices i
       JOIN customers c ON c.id = i.customer_id
       ORDER BY i.id DESC LIMIT 5`,
    );

    const recentBills = await this.dbService.query(
      `SELECT b.id, COALESCE(b.number, b.draft_ref) AS doc_number, b.issue_date, b.payment_date,
        b.grand_total, b.payment_method, b.status, c.name AS customer_name
       FROM bills b
       JOIN customers c ON c.id = b.customer_id
       ORDER BY b.id DESC LIMIT 5`,
    );

    const customerCountRow = await this.dbService.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM customers WHERE active = TRUE',
    );
    const productCountRow = await this.dbService.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM products WHERE active = TRUE',
    );
    const supplierCountRow = await this.dbService.queryOne<{ cnt: number }>(
      'SELECT COUNT(*) AS cnt FROM suppliers WHERE active = TRUE',
    );

    const [monthlyReport, monthlyTrend] = await Promise.all([
      this.reportsService.getMonthlyReport({ month: selectedMonth }),
      this.reportsService.getMonthlyTrend(selectedMonth, 6),
    ]);

    return {
      selectedMonth,
      invoices: invAgg,
      bills: billAgg,
      master: {
        customerCount: customerCountRow?.cnt ?? 0,
        productCount: productCountRow?.cnt ?? 0,
        supplierCount: supplierCountRow?.cnt ?? 0,
      },
      profitSummary: monthlyReport.summary,
      monthlyTrend,
      recentInvoices,
      recentBills,
    };
  }
}
