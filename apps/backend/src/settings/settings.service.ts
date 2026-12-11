import { Injectable, NotFoundException } from '@nestjs/common';
import { DatabaseService } from '../database/database.service';

export interface CompanySettingsDto {
  nameTh?: string;
  nameEn?: string;
  address?: string;
  taxId?: string;
  branch?: string;
  tel?: string;
  email?: string;
  invoicePrefix?: string;
  billPrefix?: string;
  defaultVatRate?: number;
  defaultNotes?: string;
  logoDataUrl?: string;
  signatureDataUrl?: string;
}

@Injectable()
export class SettingsService {
  constructor(private readonly dbService: DatabaseService) {}

  async getCompany(): Promise<Record<string, any>> {
    const row = await this.dbService.queryOne('SELECT * FROM companies ORDER BY id ASC LIMIT 1');
    if (!row) {
      throw new NotFoundException('ไม่พบข้อมูลบริษัท');
    }
    return row;
  }

  async updateCompany(input: CompanySettingsDto): Promise<Record<string, any>> {
    const current = await this.getCompany();
    const cleanPrefix = (val: string | undefined, fallback: string) =>
      (val ?? fallback).trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 8) || fallback;

    await this.dbService.query(
      `UPDATE companies SET
        name_th = $1,
        name_en = $2,
        address = $3,
        tax_id = $4,
        branch = $5,
        tel = $6,
        email = $7,
        invoice_prefix = $8,
        bill_prefix = $9,
        default_vat_rate = $10,
        default_notes = $11,
        logo_data_url = $12,
        signature_data_url = $13,
        updated_at = NOW()
      WHERE id = $14`,
      [
        input.nameTh?.trim() ?? current.name_th,
        input.nameEn?.trim() ?? current.name_en,
        input.address?.trim() ?? current.address,
        input.taxId?.trim() ?? current.tax_id,
        input.branch?.trim() ?? current.branch,
        input.tel?.trim() ?? current.tel,
        input.email?.trim() ?? current.email,
        cleanPrefix(input.invoicePrefix, String(current.invoice_prefix)),
        cleanPrefix(input.billPrefix, String(current.bill_prefix)),
        input.defaultVatRate !== undefined ? Number(input.defaultVatRate) : Number(current.default_vat_rate),
        input.defaultNotes !== undefined ? input.defaultNotes : current.default_notes,
        input.logoDataUrl !== undefined ? input.logoDataUrl : current.logo_data_url,
        input.signatureDataUrl !== undefined ? input.signatureDataUrl : current.signature_data_url,
        current.id,
      ],
    );

    return this.getCompany();
  }
}
