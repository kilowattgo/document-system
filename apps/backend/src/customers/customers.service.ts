import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import * as ExcelJS from 'exceljs';
import { DatabaseService, SqlRunner } from '../database/database.service';

export interface CustomerInput {
  code?: string;
  name: string;
  address?: string;
  taxId?: string;
  branchType?: 'head_office' | 'branch';
  branchCode?: string;
  creditTermDays?: number;
  contactName?: string;
  phone?: string;
  email?: string;
  active?: boolean;
}

@Injectable()
export class CustomersService {
  constructor(private readonly dbService: DatabaseService) {}

  async list(params?: { q?: string; active?: string }) {
    const conditions: string[] = [];
    const args: unknown[] = [];
    let idx = 1;

    if (params?.q && params.q.trim()) {
      const term = `%${params.q.trim()}%`;
      conditions.push(`(name ILIKE $${idx} OR code ILIKE $${idx} OR tax_id ILIKE $${idx} OR address ILIKE $${idx})`);
      args.push(term);
      idx++;
    }
    if (params?.active === 'true' || params?.active === '1') {
      conditions.push('active = TRUE');
    } else if (params?.active === 'false' || params?.active === '0') {
      conditions.push('active = FALSE');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return this.dbService.query(`SELECT * FROM customers ${where} ORDER BY active DESC, id DESC`, args);
  }

  async getById(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM customers WHERE id = $1', [id], runner);
    if (!row) throw new NotFoundException('ไม่พบข้อมูลลูกค้า');
    return row;
  }

  async create(input: CustomerInput, runner?: SqlRunner) {
    const name = (input.name ?? '').trim();
    if (!name) throw new BadRequestException('กรุณาระบุชื่อลูกค้า');

    const branchType = input.branchType === 'branch' ? 'branch' : 'head_office';
    const branchCode = branchType === 'branch' ? (input.branchCode ?? '').trim() : '';
    const code = (input.code ?? '').trim() || `CUST-${Date.now().toString().slice(-5)}`;
    const creditTermDays = Math.max(0, Number(input.creditTermDays ?? 30) || 0);

    return this.dbService.queryOne(
      `INSERT INTO customers (
        code, name, address, tax_id, branch_type, branch_code,
        credit_term_days, contact_name, phone, email, active
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, TRUE)
      RETURNING *`,
      [
        code,
        name,
        (input.address ?? '').trim(),
        (input.taxId ?? '').trim(),
        branchType,
        branchCode,
        creditTermDays,
        (input.contactName ?? '').trim(),
        (input.phone ?? '').trim(),
        (input.email ?? '').trim(),
      ],
      runner,
    );
  }

  async update(id: number, input: Partial<CustomerInput>) {
    const cur = await this.getById(id);
    const name = input.name !== undefined ? input.name.trim() : String(cur.name);
    if (!name) throw new BadRequestException('กรุณาระบุชื่อลูกค้า');

    const branchType =
      input.branchType !== undefined
        ? input.branchType === 'branch'
          ? 'branch'
          : 'head_office'
        : String(cur.branch_type);
    const branchCode =
      branchType === 'branch'
        ? input.branchCode !== undefined
          ? input.branchCode.trim()
          : String(cur.branch_code)
        : '';

    return this.dbService.queryOne(
      `UPDATE customers SET
        code = $1, name = $2, address = $3, tax_id = $4,
        branch_type = $5, branch_code = $6, credit_term_days = $7,
        contact_name = $8, phone = $9, email = $10, active = $11,
        updated_at = NOW()
      WHERE id = $12
      RETURNING *`,
      [
        input.code !== undefined ? input.code.trim() : cur.code,
        name,
        input.address !== undefined ? input.address.trim() : cur.address,
        input.taxId !== undefined ? input.taxId.trim() : cur.tax_id,
        branchType,
        branchCode,
        input.creditTermDays !== undefined ? Math.max(0, Number(input.creditTermDays) || 0) : cur.credit_term_days,
        input.contactName !== undefined ? input.contactName.trim() : cur.contact_name,
        input.phone !== undefined ? input.phone.trim() : cur.phone,
        input.email !== undefined ? input.email.trim() : cur.email,
        input.active !== undefined ? Boolean(input.active) : cur.active,
        id,
      ],
    );
  }

  async parseExcelPreview(buffer: Buffer) {
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as unknown as ArrayBuffer);
    const sheet = workbook.worksheets[0];
    if (!sheet) throw new BadRequestException('ไม่พบชีตข้อมูลในไฟล์ Excel');

    const rows: Array<{
      rowNumber: number;
      code: string;
      name: string;
      address: string;
      taxId: string;
      branchType: 'head_office' | 'branch';
      branchCode: string;
      creditTermDays: number;
      valid: boolean;
      error?: string;
    }> = [];

    sheet.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const cellStr = (col: number) => String(row.getCell(col).text ?? row.getCell(col).value ?? '').trim();
      const code = cellStr(1);
      const name = cellStr(2);
      const address = cellStr(3);
      const taxId = cellStr(4).replace(/\s+/g, '');
      const branchRaw = cellStr(5);
      const creditRaw = Number(cellStr(6) || 30);

      if (!code && !name && !address && !taxId) return;

      const isBranch = branchRaw !== '' && branchRaw !== '00000' && branchRaw !== 'สำนักงานใหญ่';
      const valid = name.length > 0;
      rows.push({
        rowNumber,
        code,
        name,
        address,
        taxId,
        branchType: isBranch ? 'branch' : 'head_office',
        branchCode: isBranch ? branchRaw : '',
        creditTermDays: Number.isFinite(creditRaw) && creditRaw >= 0 ? creditRaw : 30,
        valid,
        error: valid ? undefined : 'ไม่มีชื่อลูกค้า',
      });
    });

    return {
      total: rows.length,
      validCount: rows.filter((r) => r.valid).length,
      rows,
    };
  }

  async commitImport(rows: CustomerInput[]) {
    const validRows = (rows ?? []).filter((r) => r.name && r.name.trim().length > 0);
    if (validRows.length === 0) {
      throw new BadRequestException('ไม่มีข้อมูลที่ถูกต้องสำหรับนำเข้า');
    }
    return this.dbService.runInTransaction(async (client) => {
      const created: unknown[] = [];
      for (const item of validRows) {
        created.push(await this.create(item, client));
      }
      return { importedCount: created.length, items: created };
    });
  }
}
