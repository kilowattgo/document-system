import type { PdfCopyMode } from '../shared/pdf-preview-modal.service';
import { Injectable, inject } from '@angular/core';
import { HttpClient, HttpHeaders, HttpParams } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { AuthService } from './auth.service';

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly auth = inject(AuthService);

  getDashboardSummary(month?: string) {
    let params = new HttpParams();
    if (month) params = params.set('month', month);
    return firstValueFrom(this.http.get<any>('/api/dashboard/summary', { params }));
  }

  // Customers
  listCustomers(q?: string, active?: string) {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (active) params = params.set('active', active);
    return firstValueFrom(this.http.get<any[]>('/api/customers', { params }));
  }

  createCustomer(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/customers', payload));
  }

  updateCustomer(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/customers/${id}`, payload));
  }

  previewCustomerImport(file: File) {
    const form = new FormData();
    form.append('file', file);
    return firstValueFrom(this.http.post<any>('/api/customers/import/preview', form));
  }

  commitCustomerImport(rows: any[]) {
    return firstValueFrom(this.http.post<any>('/api/customers/import/commit', { rows }));
  }

  // Products
  listProducts(q?: string, active?: string) {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (active) params = params.set('active', active);
    return firstValueFrom(this.http.get<any[]>('/api/products', { params }));
  }

  createProduct(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/products', payload));
  }

  updateProduct(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/products/${id}`, payload));
  }

  // Invoices
  listInvoices(query: Record<string, string | number | undefined>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return firstValueFrom(this.http.get<PaginatedResponse<any>>('/api/invoices', { params }));
  }

  getInvoice(id: number) {
    return firstValueFrom(this.http.get<any>(`/api/invoices/${id}`));
  }

  createInvoice(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/invoices', payload));
  }

  updateInvoice(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/invoices/${id}`, payload));
  }

  issueInvoice(id: number, idempotencyKey?: string) {
    const headers = idempotencyKey ? new HttpHeaders({ 'Idempotency-Key': idempotencyKey }) : undefined;
    return firstValueFrom(this.http.post<any>(`/api/invoices/${id}/issue`, {}, { headers }));
  }

  cancelInvoice(id: number, reason: string) {
    return firstValueFrom(this.http.post<any>(`/api/invoices/${id}/cancel`, { reason }));
  }

  deleteInvoice(id: number) {
    return firstValueFrom(this.http.delete<{ deleted: boolean; id: number; number: string }>(`/api/invoices/${id}`));
  }

  duplicateInvoice(id: number, body?: { issueDate?: string; billingPeriod?: string }) {
    return firstValueFrom(this.http.post<any>(`/api/invoices/${id}/duplicate`, body ?? {}));
  }

  bulkGenerateDrafts(body: { sourceInvoiceIds: number[]; issueDate: string; billingPeriod: string }) {
    return firstValueFrom(this.http.post<any>('/api/invoices/bulk-drafts', body));
  }

  getInvoiceHtml(id: number, copy: PdfCopyMode = 'all') {
    return firstValueFrom(this.http.get<{ html: string }>(`/api/invoices/${id}/html`, { params: { copy } }));
  }

  getInvoicePdfBlob(id: number, copy: PdfCopyMode = 'all', download = false) {
    return this.getNamedDocumentPdf(`/api/invoices/${id}/pdf`, copy, download);
  }

  bulkExportInvoicesZip(ids: number[]) {
    return firstValueFrom(this.http.post('/api/invoices/bulk-export', { ids }, { responseType: 'blob' }));
  }

  exportInvoicesExcel(query: Record<string, string>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v) params = params.set(k, v);
    }
    return firstValueFrom(this.http.get('/api/invoices/export/excel', { params, responseType: 'blob' }));
  }

  // Bills
  listBills(query: Record<string, string | number | undefined>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return firstValueFrom(this.http.get<PaginatedResponse<any>>('/api/bills', { params }));
  }

  getBill(id: number) {
    return firstValueFrom(this.http.get<any>(`/api/bills/${id}`));
  }

  createBill(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/bills', payload));
  }

  createBillFromInvoices(payload: {
    invoiceIds: number[];
    issueDate?: string;
    paymentDate?: string;
    paymentMethod?: 'cash' | 'transfer' | 'cheque';
  }) {
    return firstValueFrom(this.http.post<any>('/api/bills/from-invoices', payload));
  }

  transferBillsFromInvoices(payload: {
    invoiceIds: number[];
    issueDate: string;
    paymentMethod?: 'cash' | 'transfer' | 'cheque';
  }) {
    return firstValueFrom(this.http.post<{ created: any[]; count: number }>('/api/bills/transfer-from-invoices', payload));
  }

  updateBill(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/bills/${id}`, payload));
  }

  issueBill(id: number, idempotencyKey?: string) {
    const headers = idempotencyKey ? new HttpHeaders({ 'Idempotency-Key': idempotencyKey }) : undefined;
    return firstValueFrom(this.http.post<any>(`/api/bills/${id}/issue`, {}, { headers }));
  }

  cancelBill(id: number, reason: string) {
    return firstValueFrom(this.http.post<any>(`/api/bills/${id}/cancel`, { reason }));
  }

  deleteBill(id: number) {
    return firstValueFrom(this.http.delete<{ deleted: boolean; id: number; number: string }>(`/api/bills/${id}`));
  }

  getBillHtml(id: number, copy: PdfCopyMode = 'all') {
    return firstValueFrom(this.http.get<{ html: string }>(`/api/bills/${id}/html`, { params: { copy } }));
  }

  getBillPdfBlob(id: number, copy: PdfCopyMode = 'all', download = false) {
    return this.getNamedDocumentPdf(`/api/bills/${id}/pdf`, copy, download);
  }

  private async getNamedDocumentPdf(url: string, copy: PdfCopyMode, download: boolean) {
    const response = await firstValueFrom(
      this.http.get(url, {
        params: { copy, download: download ? '1' : '0' },
        observe: 'response',
        responseType: 'blob',
      }),
    );
    if (!response.body) throw new Error('Missing PDF response body');
    const filename = response.headers.get('Content-Disposition')?.match(/filename="([^"]+)"/i)?.[1];
    return { blob: response.body, filename };
  }

  bulkExportBillsZip(ids: number[]) {
    return firstValueFrom(this.http.post('/api/bills/bulk-export', { ids }, { responseType: 'blob' }));
  }

  exportBillsExcel(query: Record<string, string>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v) params = params.set(k, v);
    }
    return firstValueFrom(this.http.get('/api/bills/export/excel', { params, responseType: 'blob' }));
  }

  // Suppliers
  listSuppliers(q?: string, active?: string) {
    let params = new HttpParams();
    if (q) params = params.set('q', q);
    if (active) params = params.set('active', active);
    return firstValueFrom(this.http.get<any[]>('/api/suppliers', { params }));
  }

  createSupplier(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/suppliers', payload));
  }

  updateSupplier(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/suppliers/${id}`, payload));
  }

  deleteSupplier(id: number) {
    return firstValueFrom(this.http.delete<{ deleted: boolean; id: number; name: string }>(`/api/suppliers/${id}`));
  }

  // Sales Transactions (ซื้อ-ขาย)
  listTransactions(query: Record<string, string | number | undefined>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return firstValueFrom(this.http.get<PaginatedResponse<any>>('/api/transactions', { params }));
  }

  getTransaction(id: number) {
    return firstValueFrom(this.http.get<any>(`/api/transactions/${id}`));
  }

  createTransaction(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/transactions', payload));
  }

  updateTransaction(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/transactions/${id}`, payload));
  }

  deleteTransaction(id: number) {
    return firstValueFrom(this.http.delete<{ deleted: boolean; id: number; ref_code: string }>(`/api/transactions/${id}`));
  }

  generateInvoiceFromTransaction(id: number, issueDate?: string) {
    return firstValueFrom(this.http.post<any>(`/api/transactions/${id}/generate-invoice`, { issueDate }));
  }

  // Monthly Profit & VAT Reports
  getMonthlyReport(query: Record<string, string | number | undefined>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return firstValueFrom(this.http.get<any>('/api/reports/monthly', { params }));
  }

  exportMonthlyReportExcel(query: Record<string, string | number | undefined>) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    return firstValueFrom(this.http.get('/api/reports/monthly/export/excel', { params, responseType: 'blob' }));
  }

  exportMonthlyReportPdfBlob(query: Record<string, string | number | undefined>, download = false) {
    let params = new HttpParams();
    for (const [k, v] of Object.entries(query)) {
      if (v !== undefined && v !== '') params = params.set(k, String(v));
    }
    params = params.set('download', download ? '1' : '0');
    return firstValueFrom(this.http.get('/api/reports/monthly/export/pdf', { params, responseType: 'blob' }));
  }

  // Settings, Users, Audit
  getCompanySettings() {
    return firstValueFrom(this.http.get<any>('/api/settings/company'));
  }

  updateCompanySettings(payload: any) {
    return firstValueFrom(this.http.patch<any>('/api/settings/company', payload));
  }

  listUsers() {
    return firstValueFrom(this.http.get<any[]>('/api/users'));
  }

  createUser(payload: any) {
    return firstValueFrom(this.http.post<any>('/api/users', payload));
  }

  updateUser(id: number, payload: any) {
    return firstValueFrom(this.http.patch<any>(`/api/users/${id}`, payload));
  }

  listAuditLogs(limit = 100) {
    return firstValueFrom(this.http.get<any[]>('/api/audit-logs', { params: { limit } }));
  }

  downloadBlob(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  openBlobInTab(blob: Blob): void {
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}
