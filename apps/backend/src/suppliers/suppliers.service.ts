import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService, SqlRunner } from '../database/database.service';

export interface SupplierInput {
  code?: string;
  name: string;
  taxId?: string;
  contactName?: string;
  phone?: string;
  email?: string;
  address?: string;
  active?: boolean;
}

@Injectable()
export class SuppliersService {
  constructor(private readonly dbService: DatabaseService) {}

  async list(params?: { q?: string; active?: string }) {
    const conditions: string[] = [];
    const args: unknown[] = [];
    let idx = 1;

    if (params?.q && params.q.trim()) {
      const term = `%${params.q.trim()}%`;
      conditions.push(`(name ILIKE $${idx} OR code ILIKE $${idx} OR tax_id ILIKE $${idx} OR contact_name ILIKE $${idx})`);
      args.push(term);
      idx++;
    }
    if (params?.active === 'true' || params?.active === '1') {
      conditions.push('active = TRUE');
    } else if (params?.active === 'false' || params?.active === '0') {
      conditions.push('active = FALSE');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return this.dbService.query(`SELECT * FROM suppliers ${where} ORDER BY active DESC, id DESC`, args);
  }

  async getById(id: number, runner?: SqlRunner): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM suppliers WHERE id = $1', [id], runner);
    if (!row) throw new NotFoundException('ไม่พบข้อมูลผู้ขาย (Supplier)');
    return row;
  }

  async create(input: SupplierInput, runner?: SqlRunner) {
    const name = (input.name ?? '').trim();
    if (!name) throw new BadRequestException('กรุณาระบุชื่อผู้ขาย / ร้านค้า');
    const code = (input.code ?? '').trim() || `SUP-${Date.now().toString().slice(-5)}`;

    return this.dbService.queryOne(
      `INSERT INTO suppliers (code, name, tax_id, contact_name, phone, email, address, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE)
       RETURNING *`,
      [
        code,
        name,
        (input.taxId ?? '').trim(),
        (input.contactName ?? '').trim(),
        (input.phone ?? '').trim(),
        (input.email ?? '').trim(),
        (input.address ?? '').trim(),
      ],
      runner,
    );
  }

  async update(id: number, input: Partial<SupplierInput>) {
    const cur = await this.getById(id);
    const name = input.name !== undefined ? input.name.trim() : String(cur.name);
    if (!name) throw new BadRequestException('กรุณาระบุชื่อผู้ขาย / ร้านค้า');

    return this.dbService.queryOne(
      `UPDATE suppliers SET
        code = $1, name = $2, tax_id = $3, contact_name = $4,
        phone = $5, email = $6, address = $7, active = $8, updated_at = NOW()
       WHERE id = $9
       RETURNING *`,
      [
        input.code !== undefined ? input.code.trim() : cur.code,
        name,
        input.taxId !== undefined ? input.taxId.trim() : cur.tax_id,
        input.contactName !== undefined ? input.contactName.trim() : cur.contact_name,
        input.phone !== undefined ? input.phone.trim() : cur.phone,
        input.email !== undefined ? input.email.trim() : cur.email,
        input.address !== undefined ? input.address.trim() : cur.address,
        input.active !== undefined ? Boolean(input.active) : cur.active,
        id,
      ],
    );
  }

  async remove(id: number) {
    const cur = await this.getById(id);
    const used = await this.dbService.queryOne<{ id: number }>(
      'SELECT id FROM purchase_expenses WHERE supplier_id = $1 LIMIT 1',
      [id],
    );
    if (used) {
      throw new ConflictException('ไม่สามารถลบผู้ขายที่ถูกอ้างอิงในรายการต้นทุนซื้อแล้วได้ (แนะนำให้ปิดการใช้งานแทน)');
    }
    await this.dbService.query('DELETE FROM suppliers WHERE id = $1', [id]);
    return { deleted: true, id, name: cur.name };
  }
}
