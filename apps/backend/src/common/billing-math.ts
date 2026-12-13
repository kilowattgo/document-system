/**
 * Exact monetary calculations using integer satang (1 THB = 100 satang)
 * to avoid IEEE-754 floating point rounding errors.
 */

export type VatMode = 'exclusive' | 'inclusive' | 'zero' | 'exempt';

export interface InvoiceLineInput {
  qty: number;
  unitPrice: number;
  discount?: number;
}

export interface CalculatedLine {
  qty: number;
  unitPrice: number;
  discount: number;
  amount: number;
}

export interface InvoiceTotalsInput {
  items: InvoiceLineInput[];
  invoiceDiscount?: number;
  vatMode?: VatMode;
  vatRate?: number;
  whtRate?: number;
}

export interface CalculatedTotals {
  lines: CalculatedLine[];
  subtotal: number;
  invoiceDiscount: number;
  taxableBase: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
  whtRate: number;
  whtAmount: number;
  netTotal: number;
  amountInWordsTh: string;
}

/** Round to 2 decimal places using half-up semantics in satang. */
export function round2(value: number): number {
  const num = Number(value) || 0;
  return Math.round((num + Number.EPSILON) * 100) / 100;
}

export function toSatang(value: number): number {
  const num = Number(value) || 0;
  return Math.round((num + Number.EPSILON) * 100);
}

export function fromSatang(satang: number): number {
  return Math.round(satang) / 100;
}

export function calculateInvoiceTotals(input: InvoiceTotalsInput): CalculatedTotals {
  const vatMode: VatMode = input.vatMode ?? 'exclusive';
  const rawVatRate = Number(input.vatRate ?? 7);
  const vatRate = vatMode === 'zero' || vatMode === 'exempt' ? 0 : round2(Math.max(0, rawVatRate));
  const whtRate = round2(Math.max(0, Number(input.whtRate ?? 0)));

  const lines: CalculatedLine[] = (input.items ?? []).map((item) => {
    const qty = Number(item.qty) || 0;
    const unitPrice = Number(item.unitPrice) || 0;
    const discount = round2(Math.max(0, Number(item.discount ?? 0)));
    const gross = round2(qty * unitPrice);
    const amount = round2(Math.max(0, gross - discount));
    return { qty, unitPrice: round2(unitPrice), discount, amount };
  });

  const subtotalSatang = lines.reduce((sum, l) => sum + toSatang(l.amount), 0);
  const subtotal = fromSatang(subtotalSatang);
  const invoiceDiscountSatang = Math.min(
    subtotalSatang,
    Math.max(0, toSatang(Number(input.invoiceDiscount ?? 0))),
  );
  const invoiceDiscount = fromSatang(invoiceDiscountSatang);
  const afterDiscountSatang = Math.max(0, subtotalSatang - invoiceDiscountSatang);
  const afterDiscount = fromSatang(afterDiscountSatang);

  let taxableBase = afterDiscount;
  let vatAmount = 0;
  let grandTotal = afterDiscount;

  if (vatMode === 'exclusive') {
    taxableBase = afterDiscount;
    vatAmount = round2((afterDiscount * vatRate) / 100);
    grandTotal = fromSatang(toSatang(taxableBase) + toSatang(vatAmount));
  } else if (vatMode === 'inclusive') {
    grandTotal = afterDiscount;
    vatAmount = vatRate > 0 ? round2((afterDiscount * vatRate) / (100 + vatRate)) : 0;
    taxableBase = fromSatang(toSatang(grandTotal) - toSatang(vatAmount));
  } else {
    taxableBase = afterDiscount;
    vatAmount = 0;
    grandTotal = afterDiscount;
  }

  // Thai WHT is calculated on the pre-VAT taxable base (after discount).
  const whtAmount = whtRate > 0 ? round2((taxableBase * whtRate) / 100) : 0;
  const netTotal = fromSatang(Math.max(0, toSatang(grandTotal) - toSatang(whtAmount)));

  return {
    lines,
    subtotal,
    invoiceDiscount,
    taxableBase,
    vatRate,
    vatAmount,
    grandTotal,
    whtRate,
    whtAmount,
    netTotal,
    amountInWordsTh: toThaiBahtText(netTotal),
  };
}

export function calculateBillTotals(params: {
  items: { amount: number }[];
  vatMode?: VatMode;
  vatRate?: number;
  whtAmount?: number;
}): {
  subtotal: number;
  vatRate: number;
  vatAmount: number;
  grandTotal: number;
  whtAmount: number;
  netReceivedAmount: number;
  amountInWordsTh: string;
} {
  const vatMode: VatMode = params.vatMode ?? 'exclusive';
  const rawVatRate = Number(params.vatRate ?? 7);
  const vatRate = vatMode === 'zero' || vatMode === 'exempt' ? 0 : round2(Math.max(0, rawVatRate));

  const subtotalSatang = (params.items ?? []).reduce(
    (sum, item) => sum + Math.max(0, toSatang(Number(item.amount) || 0)),
    0,
  );
  const subtotal = fromSatang(subtotalSatang);

  let preVat = subtotal;
  let vatAmount = 0;
  let grandTotal = subtotal;

  if (vatMode === 'exclusive') {
    vatAmount = round2((preVat * vatRate) / 100);
    grandTotal = fromSatang(toSatang(preVat) + toSatang(vatAmount));
  } else if (vatMode === 'inclusive') {
    grandTotal = subtotal;
    vatAmount = vatRate > 0 ? round2((subtotal * vatRate) / (100 + vatRate)) : 0;
    preVat = fromSatang(toSatang(grandTotal) - toSatang(vatAmount));
  }

  const whtAmount = round2(Math.max(0, Number(params.whtAmount ?? 0)));
  const netReceivedAmount = fromSatang(Math.max(0, toSatang(grandTotal) - toSatang(whtAmount)));

  return {
    subtotal: preVat,
    vatRate,
    vatAmount,
    grandTotal,
    whtAmount,
    netReceivedAmount,
    amountInWordsTh: toThaiBahtText(grandTotal),
  };
}

export type ExpenseVatMode = 'none' | 'exclusive' | 'inclusive';

export interface ExpenseLineInput {
  amount: number;
  vatMode?: ExpenseVatMode;
  vatRate?: number;
  vatEligible?: boolean;
}

export interface CalculatedExpenseLine {
  vatMode: ExpenseVatMode;
  vatRate: number;
  netAmount: number;
  vatAmount: number;
  grossAmount: number;
  vatEligible: boolean;
}

export function calculateExpenseLine(input: ExpenseLineInput): CalculatedExpenseLine {
  const vatMode: ExpenseVatMode =
    input.vatMode === 'exclusive' || input.vatMode === 'inclusive' ? input.vatMode : 'none';
  const rawVatRate = Number(input.vatRate ?? 7);
  const vatRate = vatMode === 'none' ? 0 : round2(Math.max(0, rawVatRate));
  const rawAmount = round2(Math.max(0, Number(input.amount) || 0));
  const vatEligible = vatMode === 'none' ? false : input.vatEligible !== false;

  let netAmount = rawAmount;
  let vatAmount = 0;
  let grossAmount = rawAmount;

  if (vatMode === 'exclusive') {
    netAmount = rawAmount;
    vatAmount = vatRate > 0 ? round2((netAmount * vatRate) / 100) : 0;
    grossAmount = fromSatang(toSatang(netAmount) + toSatang(vatAmount));
  } else if (vatMode === 'inclusive') {
    grossAmount = rawAmount;
    vatAmount = vatRate > 0 ? round2((grossAmount * vatRate) / (100 + vatRate)) : 0;
    netAmount = fromSatang(toSatang(grossAmount) - toSatang(vatAmount));
  }

  return {
    vatMode,
    vatRate,
    netAmount,
    vatAmount,
    grossAmount,
    vatEligible,
  };
}

export function calculateTransactionTotals(input: {
  items: InvoiceLineInput[];
  expenses: ExpenseLineInput[];
  invoiceDiscount?: number;
  vatMode?: VatMode;
  vatRate?: number;
  whtRate?: number;
}) {
  const sales = calculateInvoiceTotals({
    items: input.items,
    invoiceDiscount: input.invoiceDiscount,
    vatMode: input.vatMode,
    vatRate: input.vatRate,
    whtRate: input.whtRate,
  });

  const expenseLines = (input.expenses ?? []).map((exp) => calculateExpenseLine(exp));
  const totalExpenseNet = fromSatang(expenseLines.reduce((s, e) => s + toSatang(e.netAmount), 0));
  const totalInputVat = fromSatang(expenseLines.reduce((s, e) => s + toSatang(e.vatAmount), 0));
  const eligibleInputVat = fromSatang(
    expenseLines.reduce((s, e) => s + (e.vatEligible ? toSatang(e.vatAmount) : 0), 0),
  );
  const totalExpenseGross = fromSatang(expenseLines.reduce((s, e) => s + toSatang(e.grossAmount), 0));

  // Total Expense uses actual gross paid (including Input VAT) per user requirement
  const grossProfit = fromSatang(toSatang(sales.taxableBase) - toSatang(totalExpenseGross));
  const profitMargin = sales.taxableBase > 0 ? round2((grossProfit / sales.taxableBase) * 100) : null;
  const netVat = fromSatang(toSatang(sales.vatAmount) - toSatang(eligibleInputVat));

  return {
    sales,
    expenseLines,
    totalExpenseNet,
    totalInputVat,
    eligibleInputVat,
    totalExpenseGross,
    grossProfit,
    profitMargin,
    netVat,
  };
}

const THAI_NUMS = ['ศูนย์', 'หนึ่ง', 'สอง', 'สาม', 'สี่', 'ห้า', 'หก', 'เจ็ด', 'แปด', 'เก้า'];
const THAI_PLACES = ['', 'สิบ', 'ร้อย', 'พัน', 'หมื่น', 'แสน', 'ล้าน'];

function readThaiIntGroup(numStr: string): string {
  let result = '';
  const len = numStr.length;
  for (let i = 0; i < len; i++) {
    const digit = Number(numStr[i]);
    const pos = len - i - 1;
    if (digit === 0) continue;

    if (pos === 0 && digit === 1 && len > 1) {
      result += 'เอ็ด';
    } else if (pos === 1 && digit === 2) {
      result += 'ยี่';
    } else if (pos === 1 && digit === 1) {
      result += '';
    } else {
      result += THAI_NUMS[digit];
    }
    result += THAI_PLACES[pos];
  }
  return result;
}

function readThaiInteger(intVal: number): string {
  if (intVal === 0) return 'ศูนย์';
  const str = String(intVal);
  if (str.length <= 6) {
    return readThaiIntGroup(str);
  }
  const head = str.slice(0, str.length - 6);
  const tail = str.slice(str.length - 6);
  return `${readThaiInteger(Number(head))}ล้าน${tail === '000000' ? '' : readThaiIntGroup(tail)}`;
}

/**
 * Thai BAHTTEXT equivalent matching Excel's BAHTTEXT() specification.
 */
export function toThaiBahtText(amount: number): string {
  const num = Number(amount) || 0;
  const negative = num < 0;
  const totalSatang = Math.round(Math.abs(num) * 100);
  const baht = Math.floor(totalSatang / 100);
  const satang = totalSatang % 100;

  if (totalSatang === 0) {
    return 'ศูนย์บาทถ้วน';
  }

  let text = negative ? 'ลบ' : '';
  if (baht > 0) {
    text += `${readThaiInteger(baht)}บาท`;
  }
  if (satang === 0) {
    text += 'ถ้วน';
  } else {
    text += `${readThaiInteger(satang)}สตางค์`;
  }
  return text;
}
