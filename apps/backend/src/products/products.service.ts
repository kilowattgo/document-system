import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export interface ProductInput {
  code: string;
  name: string;
  description?: string;
  unit?: string;
  defaultPrice: number;
  taxCategory?: 'vat' | 'zero' | 'exempt';
  active?: boolean;
}

@Injectable()
export class ProductsService {
  constructor(private readonly dbService: DatabaseService) {}

  async list(params?: { q?: string; active?: string }) {
    const conditions: string[] = [];
    const args: unknown[] = [];
    let idx = 1;

    if (params?.q && params.q.trim()) {
      const term = `%${params.q.trim()}%`;
      conditions.push(`(code ILIKE $${idx} OR name ILIKE $${idx} OR description ILIKE $${idx})`);
      args.push(term);
      idx++;
    }
    if (params?.active === 'true' || params?.active === '1') {
      conditions.push('active = TRUE');
    } else if (params?.active === 'false' || params?.active === '0') {
      conditions.push('active = FALSE');
    }

    const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    return this.dbService.query(`SELECT * FROM products ${where} ORDER BY active DESC, id DESC`, args);
  }

  async getById(id: number): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM products WHERE id = $1', [id]);
    if (!row) throw new NotFoundException('ไม่พบสินค้า/บริการ');
    return row;
  }

  async create(input: ProductInput) {
    const code = (input.code ?? '').trim();
    const name = (input.name ?? '').trim();
    if (!code || !name) throw new BadRequestException('กรุณาระบุรหัสและชื่อสินค้า/บริการ');

    const exists = await this.dbService.queryOne('SELECT id FROM products WHERE code = $1', [code]);
    if (exists) throw new ConflictException(`รหัสสินค้า ${code} มีอยู่แล้ว`);

    const taxCategory = ['vat', 'zero', 'exempt'].includes(String(input.taxCategory))
      ? String(input.taxCategory)
      : 'vat';

    return this.dbService.queryOne(
      `INSERT INTO products (code, name, description, unit, default_price, tax_category, active)
       VALUES ($1, $2, $3, $4, $5, $6, TRUE)
       RETURNING *`,
      [
        code,
        name,
        (input.description ?? '').trim(),
        (input.unit ?? 'ชิ้น').trim() || 'ชิ้น',
        Math.max(0, Number(input.defaultPrice) || 0),
        taxCategory,
      ],
    );
  }

  async update(id: number, input: Partial<ProductInput>) {
    const cur = await this.getById(id);
    const code = input.code !== undefined ? input.code.trim() : String(cur.code);
    const name = input.name !== undefined ? input.name.trim() : String(cur.name);
    if (!code || !name) throw new BadRequestException('กรุณาระบุรหัสและชื่อสินค้า/บริการ');

    if (code !== cur.code) {
      const dup = await this.dbService.queryOne('SELECT id FROM products WHERE code = $1 AND id != $2', [code, id]);
      if (dup) throw new ConflictException(`รหัสสินค้า ${code} มีอยู่แล้ว`);
    }

    const taxCategory =
      input.taxCategory !== undefined && ['vat', 'zero', 'exempt'].includes(input.taxCategory)
        ? input.taxCategory
        : String(cur.tax_category);

    return this.dbService.queryOne(
      `UPDATE products SET
        code = $1, name = $2, description = $3, unit = $4,
        default_price = $5, tax_category = $6, active = $7, updated_at = NOW()
      WHERE id = $8
      RETURNING *`,
      [
        code,
        name,
        input.description !== undefined ? input.description.trim() : cur.description,
        input.unit !== undefined ? input.unit.trim() || 'ชิ้น' : cur.unit,
        input.defaultPrice !== undefined ? Math.max(0, Number(input.defaultPrice) || 0) : cur.default_price,
        taxCategory,
        input.active !== undefined ? Boolean(input.active) : cur.active,
        id,
      ],
    );
  }
}
