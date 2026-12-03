import { PaymentGateway, Transaction } from '../../types';
import { executeBkashDisbursement, validateBangladeshiMsisdn } from '../bkash/bkash.service';
import { executeNagadDisbursement } from '../nagad/nagad.service';
import { executeStripeCharge } from '../stripe/stripe.service';
import { saveTransaction } from '../ledger/ledger.service';
import { recordAuditEvent } from '../audit/audit.service';

export interface BulkDisbursementRow {
  id: string;
  rowIndex: number;
  recipient: string;
  recipientName: string;
  amount: number;
  currency: 'BDT' | 'USD';
  gateway: PaymentGateway;
  note: string;
  reference: string;
  selected: boolean;
  isValid: boolean;
  errors: string[];
  warnings: string[];
  status: 'PENDING' | 'QUEUED' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'SKIPPED';
  trxId?: string;
  executedAt?: string;
  failureReason?: string;
  idempotencyKey?: string;
  createdTransaction?: Transaction;
}

export interface BulkBatchStats {
  totalRows: number;
  validRows: number;
  invalidRows: number;
  selectedRows: number;
  queuedRows: number;
  duplicateCount: number;
  totalGrossBdt: number;
  totalGrossUsd: number;
  estimatedFeesBdt: number;
  estimatedFeesUsd: number;
  netPayoutBdt: number;
  netPayoutUsd: number;
  bkashCount: number;
  nagadCount: number;
  stripeCount: number;
}

export interface BatchExecutionProgress {
  batchId: string;
  total: number;
  processed: number;
  completed: number;
  failed: number;
  percent: number;
  currentRow: BulkDisbursementRow | null;
  isPaused: boolean;
  isFinished: boolean;
}

export interface QueuedDisbursementBatch {
  queueId: string;
  fileName: string;
  createdAt: string;
  rows: BulkDisbursementRow[];
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'PARTIAL_FAILED';
  totalBdt: number;
  totalUsd: number;
  completedCount: number;
  failedCount: number;
}

/**
 * Standardize phone numbers (+88017... or 88017... -> 017...)
 */
export function normalizePhoneNumber(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.includes('@') || trimmed.startsWith('cus_')) {
    return trimmed;
  }
  let cleaned = trimmed.replace(/[\s\-\(\)]/g, '');
  if (cleaned.startsWith('+880')) {
    cleaned = '0' + cleaned.slice(4);
  } else if (cleaned.startsWith('880') && cleaned.length >= 13) {
    cleaned = '0' + cleaned.slice(3);
  }
  return cleaned;
}

/**
 * Validate a single row and detect duplicates across the batch
 */
export function validateSingleRow(
  row: Omit<BulkDisbursementRow, 'isValid' | 'errors' | 'warnings'>,
  duplicateCounts: Record<string, number>
): { isValid: boolean; errors: string[]; warnings: string[]; normalizedRecipient: string } {
  const normalizedRecipient = normalizePhoneNumber(row.recipient);
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!row.recipientName.trim()) {
    warnings.push('Payee name is blank; default label will be used');
  }

  if (row.amount <= 0 || Number.isNaN(row.amount)) {
    errors.push('Amount must be greater than zero');
  } else if (row.gateway !== 'STRIPE' && row.amount < 10) {
    errors.push('Minimum B2C payout amount for bKash/Nagad is ৳10');
  } else if (row.amount > 1000000) {
    warnings.push('High volume disbursement (> 1,000,000); requires treasury review');
  }

  if (row.gateway === 'BKASH') {
    if (!validateBangladeshiMsisdn(normalizedRecipient)) {
      errors.push('Invalid bKash phone: must be 11 digits starting with 013-019');
    }
  } else if (row.gateway === 'NAGAD') {
    if (!validateBangladeshiMsisdn(normalizedRecipient)) {
      errors.push('Invalid Nagad phone: must be 11 digits starting with 013-019');
    }
  } else if (row.gateway === 'STRIPE') {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(normalizedRecipient) && !normalizedRecipient.startsWith('cus_')) {
      errors.push('Stripe payee must be a valid email or customer ID (cus_...)');
    }
  }

  const recKey = `${row.gateway}_${normalizedRecipient.toLowerCase()}`;
  if ((duplicateCounts[recKey] || 0) > 1) {
    warnings.push(`Duplicate recipient (${normalizedRecipient}) detected in batch`);
  }

  return {
    isValid: errors.length === 0,
    errors,
    warnings,
    normalizedRecipient,
  };
}

/**
 * Re-validates all rows in place (used after inline payee edits or appending CSVs)
 */
export function revalidateBatchRows(rows: BulkDisbursementRow[]): {
  rows: BulkDisbursementRow[];
  stats: BulkBatchStats;
} {
  const duplicateCounts: Record<string, number> = {};
  rows.forEach((r) => {
    const norm = normalizePhoneNumber(r.recipient).toLowerCase();
    const key = `${r.gateway}_${norm}`;
    duplicateCounts[key] = (duplicateCounts[key] || 0) + 1;
  });

  const validatedRows = rows.map((row, idx) => {
    const res = validateSingleRow(row, duplicateCounts);
    const currency: 'BDT' | 'USD' = row.gateway === 'STRIPE' ? 'USD' : row.currency || 'BDT';
    return {
      ...row,
      rowIndex: idx + 1,
      recipient: res.normalizedRecipient || row.recipient,
      currency,
      isValid: res.isValid,
      selected: res.isValid ? row.selected : false,
      errors: res.errors,
      warnings: res.warnings,
    };
  });

  return {
    rows: validatedRows,
    stats: calculateBatchStats(validatedRows),
  };
}

/**
 * Parses raw CSV / TSV content and validates each payee line
 */
export function parseBulkDisbursementCsv(csvContent: string): {
  rows: BulkDisbursementRow[];
  stats: BulkBatchStats;
  detectedColumns: string[];
} {
  const cleanedContent = csvContent.replace(/^\uFEFF/, '');
  const lines = cleanedContent
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) {
    return {
      rows: [],
      stats: createEmptyStats(),
      detectedColumns: [],
    };
  }

  const firstLine = lines[0];
  const delimiter = firstLine.includes('\t')
    ? '\t'
    : firstLine.includes(';')
    ? ';'
    : ',';

  const rawHeaders = splitCsvLine(firstLine, delimiter).map((h) => h.replace(/^"|"$/g, '').trim());
  const headers = rawHeaders.map((h) => h.toLowerCase());

  const colIndex = {
    recipient: headers.findIndex(
      (h) =>
        h.includes('phone') ||
        h.includes('recipient') ||
        h.includes('payee') ||
        h.includes('account') ||
        h.includes('number') ||
        h.includes('mobile') ||
        h.includes('email')
    ),
    name: headers.findIndex(
      (h) => h.includes('name') || h.includes('employee') || h.includes('beneficiary') || h.includes('staff')
    ),
    amount: headers.findIndex(
      (h) => h.includes('amount') || h.includes('salary') || h.includes('pay') || h.includes('taka') || h.includes('total')
    ),
    gateway: headers.findIndex((h) => h.includes('gateway') || h.includes('method') || h.includes('channel')),
    currency: headers.findIndex((h) => h.includes('currency') || h.includes('curr')),
    note: headers.findIndex((h) => h.includes('note') || h.includes('memo') || h.includes('purpose') || h.includes('remarks')),
    reference: headers.findIndex((h) => h.includes('ref') || h.includes('invoice') || h.includes('id')),
  };

  const hasRecognizedHeader =
    colIndex.recipient !== -1 || colIndex.amount !== -1 || colIndex.gateway !== -1 || colIndex.name !== -1;
  const dataStartLine = hasRecognizedHeader ? 1 : 0;

  const draftRows: BulkDisbursementRow[] = [];

  for (let i = dataStartLine; i < lines.length; i++) {
    const rawCols = splitCsvLine(lines[i], delimiter).map((c) => c.replace(/^"|"$/g, '').trim());
    if (rawCols.length === 0 || rawCols.every((c) => c === '')) continue;

    let recipient = '';
    let name = '';
    let amountStr = '';
    let gatewayStr = '';
    let currencyStr = '';
    let note = '';
    let reference = '';

    if (hasRecognizedHeader) {
      recipient = colIndex.recipient !== -1 ? rawCols[colIndex.recipient] || '' : rawCols[0] || '';
      name = colIndex.name !== -1 ? rawCols[colIndex.name] || '' : rawCols[1] || '';
      amountStr = colIndex.amount !== -1 ? rawCols[colIndex.amount] || '' : rawCols[2] || '';
      gatewayStr = colIndex.gateway !== -1 ? rawCols[colIndex.gateway] || '' : rawCols[3] || '';
      currencyStr = colIndex.currency !== -1 ? rawCols[colIndex.currency] || '' : '';
      note = colIndex.note !== -1 ? rawCols[colIndex.note] || '' : rawCols[4] || '';
      reference = colIndex.reference !== -1 ? rawCols[colIndex.reference] || '' : rawCols[5] || '';
    } else {
      recipient = rawCols[0] || '';
      name = rawCols[1] || '';
      amountStr = rawCols[2] || '';
      gatewayStr = rawCols[3] || '';
      note = rawCols[4] || '';
      reference = rawCols[5] || '';
    }

    const normalizedRecipient = normalizePhoneNumber(recipient);
    const amount = parseFloat(amountStr.replace(/[^0-9.-]/g, '')) || 0;

    // Auto-detect Gateway from column or recipient format
    const gwLower = gatewayStr.toLowerCase();
    let gateway: PaymentGateway = 'BKASH';
    if (gwLower.includes('nagad') || gwLower.includes('ng')) {
      gateway = 'NAGAD';
    } else if (
      gwLower.includes('stripe') ||
      gwLower.includes('card') ||
      gwLower.includes('usd') ||
      (!gwLower && (normalizedRecipient.includes('@') || normalizedRecipient.startsWith('cus_')))
    ) {
      gateway = 'STRIPE';
    } else {
      gateway = 'BKASH';
    }

    const currency: 'BDT' | 'USD' =
      gateway === 'STRIPE' || currencyStr.toUpperCase() === 'USD' ? 'USD' : 'BDT';

    if (!reference) {
      reference = `PAY-${new Date().getFullYear()}-${String(draftRows.length + 1).padStart(4, '0')}`;
    }

    draftRows.push({
      id: `bulk_row_${i + 1}_${Math.random().toString(36).slice(2, 7)}`,
      rowIndex: draftRows.length + 1,
      recipient: normalizedRecipient || recipient,
      recipientName: name || `Payee #${draftRows.length + 1}`,
      amount,
      currency,
      gateway,
      note: note || 'Bulk Payroll Disbursement',
      reference,
      selected: true,
      isValid: true,
      errors: [],
      warnings: [],
      status: 'PENDING',
    });
  }

  const revalidated = revalidateBatchRows(draftRows);
  return {
    rows: revalidated.rows,
    stats: revalidated.stats,
    detectedColumns: hasRecognizedHeader ? rawHeaders : ['Recipient', 'Name', 'Amount', 'Gateway', 'Memo', 'Reference'],
  };
}

/**
 * Computes aggregate summary statistics for the parsed batch
 */
export function calculateBatchStats(rows: BulkDisbursementRow[]): BulkBatchStats {
  let totalGrossBdt = 0;
  let totalGrossUsd = 0;
  let validRows = 0;
  let invalidRows = 0;
  let selectedRows = 0;
  let queuedRows = 0;
  let duplicateCount = 0;
  let bkashCount = 0;
  let nagadCount = 0;
  let stripeCount = 0;

  const seen = new Set<string>();

  rows.forEach((row) => {
    if (row.isValid) {
      validRows++;
      if (row.selected) selectedRows++;
      if (row.status === 'QUEUED') queuedRows++;
      if (row.currency === 'BDT') {
        totalGrossBdt += row.amount;
      } else {
        totalGrossUsd += row.amount;
      }
    } else {
      invalidRows++;
    }

    const key = `${row.gateway}_${row.recipient.toLowerCase()}`;
    if (seen.has(key)) {
      duplicateCount++;
    } else {
      seen.add(key);
    }

    if (row.gateway === 'BKASH') bkashCount++;
    else if (row.gateway === 'NAGAD') nagadCount++;
    else if (row.gateway === 'STRIPE') stripeCount++;
  });

  const estimatedFeesBdt = Number((totalGrossBdt * 0.0175).toFixed(2));
  const estimatedFeesUsd = Number((totalGrossUsd * 0.029).toFixed(2));

  return {
    totalRows: rows.length,
    validRows,
    invalidRows,
    selectedRows,
    queuedRows,
    duplicateCount,
    totalGrossBdt: Number(totalGrossBdt.toFixed(2)),
    totalGrossUsd: Number(totalGrossUsd.toFixed(2)),
    estimatedFeesBdt,
    estimatedFeesUsd,
    netPayoutBdt: Number((totalGrossBdt - estimatedFeesBdt).toFixed(2)),
    netPayoutUsd: Number((totalGrossUsd - estimatedFeesUsd).toFixed(2)),
    bkashCount,
    nagadCount,
    stripeCount,
  };
}

function createEmptyStats(): BulkBatchStats {
  return {
    totalRows: 0,
    validRows: 0,
    invalidRows: 0,
    selectedRows: 0,
    queuedRows: 0,
    duplicateCount: 0,
    totalGrossBdt: 0,
    totalGrossUsd: 0,
    estimatedFeesBdt: 0,
    estimatedFeesUsd: 0,
    netPayoutBdt: 0,
    netPayoutUsd: 0,
    bkashCount: 0,
    nagadCount: 0,
    stripeCount: 0,
  };
}

/**
 * Splits a CSV line respecting standard RFC 4180 double-quoted values
 */
function splitCsvLine(line: string, delimiter: string = ','): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === delimiter && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

/**
 * Generates ready-to-test sample payroll CSV (including a sample invalid row to demonstrate validation & inline fix)
 */
export function generateSampleCsvContent(includeValidationDemo = false): string {
  const rows = [
    'Phone_or_Email,Name,Amount,Gateway,Memo,Reference_ID',
    '01712345678,Mohammad Tanvir (Lead Eng),45000,BKASH,Monthly Engineering Salary,SAL-2026-001',
    '01898765432,Nasrin Akter (Product Designer),38000,NAGAD,Product Design Stipend,SAL-2026-002',
    '01911223344,Farhan Hossain (QA Lead),32000,BKASH,Quality Assurance Remuneration,SAL-2026-003',
    '01755667788,Sumaiya Islam (Marketing),28000,NAGAD,Digital Marketing Commission,SAL-2026-004',
    'john.doe@globalfintech.io,John Doe (US Consultant),850,STRIPE,Monthly Architecture Retainer,INV-2026-005',
    '01600112233,Ariful Islam (DevOps),42000,BKASH,Infrastructure Management,SAL-2026-006',
    '01788990011,Tariqul Alam (Sales Ops),25000,NAGAD,B2B Sales Bonus,SAL-2026-007',
  ];
  if (includeValidationDemo) {
    rows.push('012998877,Invalid Payee Demo,5,BKASH,Fix phone and min amount to queue,SAL-2026-ERR');
  }
  return rows.join('\r\n');
}

/**
 * Executes a single queued disbursement row and saves it to the ledger
 */
async function processSingleBulkRow(
  row: BulkDisbursementRow,
  batchId: string,
  userEmail?: string
): Promise<BulkDisbursementRow> {
  const rowIdempotency = `bulk_${batchId}_row${row.rowIndex}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  row.idempotencyKey = rowIdempotency;

  try {
    let createdTrx: Transaction | null = null;

    if (row.gateway === 'BKASH') {
      const res = await executeBkashDisbursement({
        receiverMsisdn: row.recipient,
        amount: row.amount,
        currency: 'BDT',
        merchantInvoiceNumber: row.reference,
        note: row.note,
        idempotencyKey: rowIdempotency,
      });

      createdTrx = {
        id: res.paymentID || `tx_bkash_${Date.now()}`,
        trxId: res.trxID,
        invoiceNo: row.reference,
        gateway: 'BKASH',
        type: 'DISBURSEMENT',
        amount: row.amount,
        currency: 'BDT',
        receiver: row.recipient,
        sender: 'PayHub Merchant Pool',
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        idempotencyKey: rowIdempotency,
        note: row.note,
        gmailReceiptSent: false,
        gmailRecipient: row.recipient.includes('@') ? row.recipient : undefined,
        metadata: {
          batchId,
          batchRowIndex: row.rowIndex,
          recipientName: row.recipientName,
          payrollTag: 'BULK_CSV_PAYROLL',
        },
      };
    } else if (row.gateway === 'NAGAD') {
      const res = await executeNagadDisbursement({
        receiverMsisdn: row.recipient,
        amount: row.amount,
        currency: 'BDT',
        merchantInvoiceNumber: row.reference,
        idempotencyKey: rowIdempotency,
      });

      createdTrx = {
        id: res.response.issuerPaymentRefNo || `tx_nagad_${Date.now()}`,
        trxId: res.response.trxID,
        invoiceNo: row.reference,
        gateway: 'NAGAD',
        type: 'DISBURSEMENT',
        amount: row.amount,
        currency: 'BDT',
        receiver: row.recipient,
        sender: 'PayHub Merchant Pool',
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        idempotencyKey: rowIdempotency,
        note: row.note,
        gmailReceiptSent: false,
        metadata: {
          batchId,
          batchRowIndex: row.rowIndex,
          recipientName: row.recipientName,
          payrollTag: 'BULK_CSV_PAYROLL',
        },
      };
    } else if (row.gateway === 'STRIPE') {
      const res = await executeStripeCharge({
        amount: row.amount,
        currency: 'USD',
        customerEmail: row.recipient,
        customerName: row.recipientName,
        cardNumber: '4242 •••• •••• 4242',
        expMonth: '12',
        expYear: '28',
        cvc: '123',
        description: row.note,
        idempotencyKey: rowIdempotency,
      });

      createdTrx = {
        id: res.id,
        trxId: `ch_${res.id.replace('pi_', '')}`,
        invoiceNo: row.reference,
        gateway: 'STRIPE',
        type: 'DISBURSEMENT',
        amount: row.amount,
        currency: 'USD',
        receiver: row.recipient,
        sender: 'PayHub Merchant Pool',
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        idempotencyKey: rowIdempotency,
        note: row.note,
        gmailReceiptSent: false,
        gmailRecipient: row.recipient,
        metadata: {
          batchId,
          batchRowIndex: row.rowIndex,
          recipientName: row.recipientName,
          payrollTag: 'BULK_CSV_PAYROLL',
        },
      };
    }

    if (createdTrx) {
      saveTransaction(createdTrx);
      row.status = 'COMPLETED';
      row.trxId = createdTrx.trxId;
      row.executedAt = createdTrx.createdAt;
      row.createdTransaction = createdTrx;
      row.failureReason = undefined;

      recordAuditEvent({
        category: 'DISBURSEMENT',
        action: 'BULK_DISBURSEMENT_SUCCESS',
        status: 'SUCCESS',
        severity: 'INFO',
        targetResource: `${row.gateway}:${createdTrx.trxId}`,
        actor: {
          email: userEmail || 'bulk-payroll@payhub.internal',
          role: 'FINANCE_OPERATOR',
        },
        details: {
          batchId,
          rowIndex: row.rowIndex,
          recipient: row.recipient,
          recipientName: row.recipientName,
          amount: row.amount,
          currency: row.currency,
          gateway: row.gateway,
          trxId: createdTrx.trxId,
        },
      });
    }
  } catch (err: any) {
    console.error(`Row ${row.rowIndex} failed:`, err);
    row.status = 'FAILED';
    row.failureReason = err?.message || 'Gateway connection timed out';

    recordAuditEvent({
      category: 'DISBURSEMENT',
      action: 'BULK_DISBURSEMENT_FAILED',
      status: 'FAILED',
      severity: 'WARNING',
      targetResource: `${row.gateway}:${row.reference}`,
      actor: {
        email: userEmail || 'bulk-payroll@payhub.internal',
        role: 'FINANCE_OPERATOR',
      },
      details: {
        batchId,
        rowIndex: row.rowIndex,
        recipient: row.recipient,
        recipientName: row.recipientName,
        error: row.failureReason,
      },
    });
  }

  return row;
}

/**
 * Executes queued/selected valid rows with configurable concurrency for rapid queueing & dispatch
 */
export async function executeBulkDisbursementBatch(
  rows: BulkDisbursementRow[],
  batchId: string,
  userEmail?: string,
  onProgress?: (progress: BatchExecutionProgress, updatedRow: BulkDisbursementRow) => void,
  options?: {
    concurrency?: number;
    targetRowIds?: Set<string>;
  }
): Promise<{
  rows: BulkDisbursementRow[];
  completedCount: number;
  failedCount: number;
}> {
  const concurrency = Math.max(1, Math.min(options?.concurrency ?? 3, 5));
  const targetRowIds = options?.targetRowIds;

  let completedCount = 0;
  let failedCount = 0;

  const workingRows = rows.map((r) => ({ ...r }));

  const runnableIndices: number[] = [];
  for (let i = 0; i < workingRows.length; i++) {
    const row = workingRows[i];
    const inTargetSet = !targetRowIds || targetRowIds.has(row.id);

    if (!row.isValid) {
      if (inTargetSet && row.status !== 'COMPLETED') {
        row.status = 'SKIPPED';
        row.failureReason = row.errors.join('; ');
      }
      continue;
    }

    if (inTargetSet && row.status !== 'COMPLETED') {
      row.status = 'QUEUED';
      runnableIndices.push(i);
    }
  }

  const total = runnableIndices.length;
  if (total === 0) {
    return { rows: workingRows, completedCount: 0, failedCount: 0 };
  }

  let cursor = 0;

  const worker = async () => {
    while (cursor < runnableIndices.length) {
      const idx = runnableIndices[cursor++];
      const row = workingRows[idx];
      row.status = 'PROCESSING';

      if (onProgress) {
        onProgress(
          {
            batchId,
            total,
            processed: completedCount + failedCount,
            completed: completedCount,
            failed: failedCount,
            percent: Math.round(((completedCount + failedCount) / total) * 100),
            currentRow: { ...row },
            isPaused: false,
            isFinished: false,
          },
          { ...row }
        );
      }

      // Brief pacing so status transitions remain visible
      await new Promise((res) => setTimeout(res, concurrency > 1 ? 140 : 220));
      const processedRow = await processSingleBulkRow(row, batchId, userEmail);

      if (processedRow.status === 'COMPLETED') completedCount++;
      else failedCount++;

      if (onProgress) {
        onProgress(
          {
            batchId,
            total,
            processed: completedCount + failedCount,
            completed: completedCount,
            failed: failedCount,
            percent: Math.round(((completedCount + failedCount) / total) * 100),
            currentRow: { ...processedRow },
            isPaused: false,
            isFinished: completedCount + failedCount === total,
          },
          { ...processedRow }
        );
      }
    }
  };

  await Promise.all(
    Array.from({ length: Math.min(concurrency, runnableIndices.length) }, () => worker())
  );

  return {
    rows: workingRows,
    completedCount,
    failedCount,
  };
}

/**
 * Exports the batch results to a detailed audit CSV
 */
export function exportBatchAuditCsv(
  batchId: string,
  rows: BulkDisbursementRow[]
): { filename: string; blobUrl: string } {
  const headers = [
    'Row_Index',
    'Recipient_Name',
    'Account_or_Phone',
    'Gateway',
    'Amount',
    'Currency',
    'Execution_Status',
    'TrxID',
    'Reference_ID',
    'Execution_Time',
    'Failure_Reason',
    'Idempotency_Key',
  ];

  const csvRows = rows.map((r) => [
    r.rowIndex,
    `"${r.recipientName.replace(/"/g, '""')}"`,
    `"${r.recipient}"`,
    r.gateway,
    r.amount,
    r.currency,
    r.status,
    r.trxId || '',
    `"${r.reference}"`,
    r.executedAt || '',
    `"${(r.failureReason || '').replace(/"/g, '""')}"`,
    r.idempotencyKey || '',
  ]);

  const csvContent = [headers.join(','), ...csvRows.map((r) => r.join(','))].join('\r\n');
  const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
  const blobUrl = URL.createObjectURL(blob);
  const filename = `BatchAudit_${batchId}_${new Date().toISOString().slice(0, 10)}.csv`;

  return { filename, blobUrl };
}

export const BULK_PAYROLL_AUTOSAVE_KEY = 'payhub_bulk_payroll_autosave_v1';

export interface BulkPayrollAutosaveDraft {
  version: number;
  fileName: string;
  detectedColumns: string[];
  rows: BulkDisbursementRow[];
  concurrency: 1 | 3 | 5;
  batchId: string;
  isBatchFinished: boolean;
  savedAt: string;
}

/**
 * Serializes the current Bulk Payroll CSV queue to localStorage.
 * Clears storage automatically when the queue is empty.
 */
export function saveBulkPayrollDraft(
  draft: Omit<BulkPayrollAutosaveDraft, 'version' | 'savedAt'>
): string | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }

  if (!draft.rows || draft.rows.length === 0) {
    clearBulkPayrollDraft();
    return null;
  }

  const savedAt = new Date().toISOString();
  const payload: BulkPayrollAutosaveDraft = {
    version: 1,
    fileName: draft.fileName,
    detectedColumns: draft.detectedColumns,
    rows: draft.rows,
    concurrency: draft.concurrency,
    batchId: draft.batchId,
    isBatchFinished: draft.isBatchFinished,
    savedAt,
  };

  try {
    window.localStorage.setItem(BULK_PAYROLL_AUTOSAVE_KEY, JSON.stringify(payload));
    return savedAt;
  } catch (err) {
    // Fallback if storage quota is tight: omit heavy nested transaction objects
    try {
      const compactPayload: BulkPayrollAutosaveDraft = {
        ...payload,
        rows: payload.rows.map(({ createdTransaction: _tx, ...rest }) => rest),
      };
      window.localStorage.setItem(BULK_PAYROLL_AUTOSAVE_KEY, JSON.stringify(compactPayload));
      return savedAt;
    } catch (fallbackErr) {
      console.warn('Failed to auto-save bulk payroll queue to localStorage:', fallbackErr || err);
      return null;
    }
  }
}

/**
 * Restores the serialized Bulk Payroll CSV queue from localStorage and re-validates rows.
 */
export function loadBulkPayrollDraft(): {
  draft: BulkPayrollAutosaveDraft;
  stats: BulkBatchStats;
} | null {
  if (typeof window === 'undefined' || !window.localStorage) {
    return null;
  }

  try {
    const raw = window.localStorage.getItem(BULK_PAYROLL_AUTOSAVE_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as Partial<BulkPayrollAutosaveDraft>;
    if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) {
      return null;
    }

    // Recover any rows that were mid-flight if the page reloaded during execution
    const normalizedRows: BulkDisbursementRow[] = parsed.rows.map((row) => ({
      ...row,
      status: row.status === 'PROCESSING' ? 'QUEUED' : row.status,
    }));

    const revalidated = revalidateBatchRows(normalizedRows);
    const concurrency: 1 | 3 | 5 =
      parsed.concurrency === 1 || parsed.concurrency === 3 || parsed.concurrency === 5
        ? parsed.concurrency
        : 3;

    return {
      draft: {
        version: typeof parsed.version === 'number' ? parsed.version : 1,
        fileName: parsed.fileName || 'restored_payroll_queue.csv',
        detectedColumns: Array.isArray(parsed.detectedColumns) ? parsed.detectedColumns : [],
        rows: revalidated.rows,
        concurrency,
        batchId: parsed.batchId || '',
        isBatchFinished: Boolean(parsed.isBatchFinished),
        savedAt: parsed.savedAt || new Date().toISOString(),
      },
      stats: revalidated.stats,
    };
  } catch (err) {
    console.warn('Failed to restore bulk payroll queue from localStorage:', err);
    return null;
  }
}

/**
 * Removes the persisted Bulk Payroll queue draft from localStorage.
 */
export function clearBulkPayrollDraft(): void {
  if (typeof window === 'undefined' || !window.localStorage) {
    return;
  }
  try {
    window.localStorage.removeItem(BULK_PAYROLL_AUTOSAVE_KEY);
  } catch (err) {
    console.warn('Failed to clear bulk payroll queue from localStorage:', err);
  }
}

