import { PaymentGateway, Transaction, TransactionStatus, TransactionType } from '../../types';

export interface VerificationTokenResult {
  transaction: Transaction;
  verificationCode: string;
  isValidSignature: boolean;
  source: 'URL_PARAMS' | 'JSON_PAYLOAD' | 'LEDGER_LOOKUP' | 'MANUAL';
}

export interface VerificationCheckItem {
  id: string;
  label: string;
  labelBn: string;
  passed: boolean;
  warning?: boolean;
  detail: string;
  detailBn: string;
}

export interface TransactionVerificationReport {
  overallStatus: 'VERIFIED_LEDGER' | 'VERIFIED_VOUCHER' | 'TAMPER_WARNING' | 'NOT_FOUND';
  matchedLedgerTx?: Transaction;
  checks: VerificationCheckItem[];
  verifiedAt: string;
}

const VALID_GATEWAYS: PaymentGateway[] = ['BKASH', 'NAGAD', 'STRIPE'];
const VALID_TYPES: TransactionType[] = ['DISBURSEMENT', 'PAYMENT_RECEIVED', 'REFUND'];
const VALID_STATUSES: TransactionStatus[] = ['COMPLETED', 'PENDING', 'FAILED', 'REVERSED'];
const VALID_CURRENCIES: Array<'BDT' | 'USD' | 'EUR' | 'GBP'> = ['BDT', 'USD', 'EUR', 'GBP'];

/**
 * Deterministic verification signature digest (FNV-1a + salted mixing)
 * Allows cross-device verification of QR voucher parameters and tamper detection.
 */
export function computeVerificationDigest(tx: Pick<
  Transaction,
  'trxId' | 'invoiceNo' | 'gateway' | 'amount' | 'currency' | 'receiver' | 'status'
>): string {
  const canonical = [
    tx.trxId.trim(),
    tx.invoiceNo.trim(),
    tx.gateway,
    Number(tx.amount).toFixed(2),
    tx.currency,
    tx.receiver.trim(),
    tx.status,
    'PAYHUB_V2_INTEGRITY',
  ].join('|');

  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < canonical.length; i++) {
    const ch = canonical.charCodeAt(i);
    h1 ^= ch;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= (ch << 5) | (ch >>> 2);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  const part1 = (h1 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  const part2 = (h2 >>> 0).toString(16).padStart(8, '0').toUpperCase();
  return `PHV-${part1}-${part2}`;
}

/**
 * Build the canonical app URL that redirects a QR scanner straight to the
 * pre-filled transaction verification view within the app.
 */
export function buildVerificationUrl(tx: Transaction, origin?: string): string {
  const baseOrigin =
    origin || (typeof window !== 'undefined' ? window.location.origin : 'https://payhub.internal');

  const sig = computeVerificationDigest(tx);
  const params = new URLSearchParams();
  params.set('view', 'verify');
  params.set('trx', tx.trxId);
  params.set('inv', tx.invoiceNo);
  params.set('gw', tx.gateway);
  params.set('type', tx.type);
  params.set('amt', String(tx.amount));
  params.set('cur', tx.currency);
  params.set('rec', tx.receiver);
  if (tx.sender) params.set('snd', tx.sender);
  params.set('dt', tx.createdAt);
  params.set('status', tx.status);
  const note = tx.note || tx.metadata?.note;
  if (note) params.set('note', String(note).slice(0, 120));
  params.set('sig', sig);

  return `${baseOrigin}/?${params.toString()}`;
}

/**
 * Safely sanitize untrusted query parameter strings
 */
function sanitizeString(value: string | null | undefined, maxLen = 160): string {
  if (!value) return '';
  return value.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

/**
 * Parse pre-filled verification transaction details from URL search string
 */
export function parseVerificationFromUrl(
  search: string,
  ledgerTransactions: Transaction[] = []
): VerificationTokenResult | null {
  try {
    const searchParams = new URLSearchParams(search);
    const viewParam = searchParams.get('view');
    const isVerifyView = viewParam === 'verify' || viewParam === 'receipt';
    const trxParam = sanitizeString(searchParams.get('trx'), 80);

    if (!isVerifyView && !trxParam) return null;
    if (!isVerifyView) return null;

    const invParam = sanitizeString(searchParams.get('inv'), 80);
    const rawGw = sanitizeString(searchParams.get('gw'), 20).toUpperCase() as PaymentGateway;
    const gateway: PaymentGateway = VALID_GATEWAYS.includes(rawGw) ? rawGw : 'BKASH';

    const rawType = sanitizeString(searchParams.get('type'), 30).toUpperCase() as TransactionType;
    const type: TransactionType = VALID_TYPES.includes(rawType) ? rawType : 'DISBURSEMENT';

    const rawStatus = sanitizeString(searchParams.get('status'), 20).toUpperCase() as TransactionStatus;
    const status: TransactionStatus = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'COMPLETED';

    const rawCur = sanitizeString(searchParams.get('cur'), 10).toUpperCase() as 'BDT' | 'USD' | 'EUR' | 'GBP';
    const currency = VALID_CURRENCIES.includes(rawCur) ? rawCur : 'BDT';

    const rawAmt = Number(searchParams.get('amt'));
    const amount = Number.isFinite(rawAmt) && rawAmt >= 0 ? rawAmt : 0;

    const receiver = sanitizeString(searchParams.get('rec'), 120) || 'Beneficiary Account';
    const sender = sanitizeString(searchParams.get('snd'), 120) || 'PayHub Merchant Pool';
    const note = sanitizeString(searchParams.get('note'), 160);
    const sigParam = sanitizeString(searchParams.get('sig'), 40);

    const rawDate = sanitizeString(searchParams.get('dt'), 60);
    const parsedDate = rawDate && !Number.isNaN(Date.parse(rawDate)) ? rawDate : new Date().toISOString();

    const matched = ledgerTransactions.find(
      (t) =>
        (trxParam && t.trxId.toLowerCase() === trxParam.toLowerCase()) ||
        (invParam && t.invoiceNo.toLowerCase() === invParam.toLowerCase())
    );

    const candidateTx: Transaction = {
      id: matched?.id || `tx_verify_${trxParam || Date.now()}`,
      trxId: trxParam || matched?.trxId || 'TRX-UNKNOWN',
      invoiceNo: invParam || matched?.invoiceNo || 'INV-VERIFIED',
      gateway: searchParams.get('gw') ? gateway : matched?.gateway || gateway,
      type: searchParams.get('type') ? type : matched?.type || type,
      amount: searchParams.get('amt') !== null ? amount : matched?.amount ?? 0,
      currency: searchParams.get('cur') ? currency : matched?.currency || currency,
      receiver: searchParams.get('rec') ? receiver : matched?.receiver || receiver,
      sender: searchParams.get('snd') ? sender : matched?.sender || sender,
      status: searchParams.get('status') ? status : matched?.status || status,
      createdAt: rawDate ? parsedDate : matched?.createdAt || parsedDate,
      idempotencyKey: matched?.idempotencyKey || `qr_verify_${trxParam || 'token'}`,
      note: note || matched?.note || matched?.metadata?.note,
      gmailReceiptSent: matched?.gmailReceiptSent ?? false,
      gmailMessageId: matched?.gmailMessageId,
      gmailRecipient: matched?.gmailRecipient,
      metadata: {
        ...(matched?.metadata || {}),
        ...(note ? { note } : {}),
        verificationSig: sigParam || undefined,
      },
    };

    const expectedDigest = computeVerificationDigest(candidateTx);
    const isValidSignature = sigParam ? sigParam === expectedDigest : Boolean(matched);

    return {
      transaction: candidateTx,
      verificationCode: sigParam || expectedDigest,
      isValidSignature,
      source: 'URL_PARAMS',
    };
  } catch {
    return null;
  }
}

/**
 * Decode either a scanned QR URL, relative query string, or PayHub JSON payload
 */
export function decodeQrPayload(
  rawInput: string,
  ledgerTransactions: Transaction[] = []
): VerificationTokenResult | null {
  const trimmed = rawInput.trim();
  if (!trimmed) return null;

  // 1. Try URL parsing (full http(s) URL or /?view=...)
  if (trimmed.startsWith('http://') || trimmed.startsWith('https://') || trimmed.startsWith('/?') || trimmed.startsWith('?')) {
    try {
      const queryPart = trimmed.includes('?') ? trimmed.slice(trimmed.indexOf('?')) : '';
      if (queryPart) {
        // Ensure view=verify fallback if user pasted a direct ?trx= link
        const params = new URLSearchParams(queryPart);
        if (!params.get('view') && params.get('trx')) {
          params.set('view', 'verify');
        }
        const parsed = parseVerificationFromUrl(`?${params.toString()}`, ledgerTransactions);
        if (parsed) return parsed;
      }
    } catch {
      // fall through
    }
  }

  // 2. Try JSON payload parsing (Offline JSON QR format)
  if (trimmed.startsWith('{')) {
    try {
      const obj = JSON.parse(trimmed);
      if (obj && (obj.trxId || obj.invoiceNo)) {
        const rawGw = String(obj.gateway || 'BKASH').toUpperCase() as PaymentGateway;
        const gateway: PaymentGateway = VALID_GATEWAYS.includes(rawGw) ? rawGw : 'BKASH';
        const rawType = String(obj.type || 'DISBURSEMENT').toUpperCase() as TransactionType;
        const type: TransactionType = VALID_TYPES.includes(rawType) ? rawType : 'DISBURSEMENT';
        const rawStatus = String(obj.status || 'COMPLETED').toUpperCase() as TransactionStatus;
        const status: TransactionStatus = VALID_STATUSES.includes(rawStatus) ? rawStatus : 'COMPLETED';
        const rawCur = String(obj.currency || 'BDT').toUpperCase() as 'BDT' | 'USD' | 'EUR' | 'GBP';
        const currency = VALID_CURRENCIES.includes(rawCur) ? rawCur : 'BDT';

        const tx: Transaction = {
          id: `tx_json_${sanitizeString(obj.trxId, 60)}`,
          trxId: sanitizeString(obj.trxId, 80) || 'TRX-JSON',
          invoiceNo: sanitizeString(obj.invoiceNo, 80) || 'INV-JSON',
          gateway,
          type,
          amount: Number.isFinite(Number(obj.amount)) ? Number(obj.amount) : 0,
          currency,
          receiver: sanitizeString(obj.receiver, 120) || 'Beneficiary Account',
          sender: sanitizeString(obj.sender, 120) || 'PayHub Enterprise Gateway',
          status,
          createdAt: obj.completedAt && !Number.isNaN(Date.parse(obj.completedAt))
            ? obj.completedAt
            : new Date().toISOString(),
          idempotencyKey: sanitizeString(obj.idempotencyHash || obj.idempotencyKey, 100) || `json_${Date.now()}`,
          note: sanitizeString(obj.note, 160) || undefined,
          gmailReceiptSent: false,
        };

        const digest = computeVerificationDigest(tx);
        return {
          transaction: tx,
          verificationCode: sanitizeString(obj.verificationSig, 40) || digest,
          isValidSignature: obj.verificationSig ? obj.verificationSig === digest : true,
          source: 'JSON_PAYLOAD',
        };
      }
    } catch {
      // fall through
    }
  }

  // 3. Try direct TrxID or InvoiceNo lookup in local ledger
  const matched = ledgerTransactions.find(
    (t) =>
      t.trxId.toLowerCase() === trimmed.toLowerCase() ||
      t.invoiceNo.toLowerCase() === trimmed.toLowerCase()
  );

  if (matched) {
    return {
      transaction: matched,
      verificationCode: computeVerificationDigest(matched),
      isValidSignature: true,
      source: 'LEDGER_LOOKUP',
    };
  }

  return null;
}

/**
 * Run comprehensive multi-factor verification on a transaction against local ledger & cryptographic digest
 */
export function verifyTransactionRecord(
  candidate: Transaction,
  ledgerTransactions: Transaction[],
  providedSig?: string
): TransactionVerificationReport {
  const matched = ledgerTransactions.find(
    (t) =>
      t.trxId.toLowerCase() === candidate.trxId.toLowerCase() ||
      (candidate.invoiceNo && t.invoiceNo.toLowerCase() === candidate.invoiceNo.toLowerCase())
  );

  const expectedDigest = computeVerificationDigest(candidate);
  const sigMatches = !providedSig || providedSig === expectedDigest;

  const checks: VerificationCheckItem[] = [];

  // Check 1: Cryptographic Digest Integrity
  checks.push({
    id: 'digest',
    label: 'QR Payload Signature & Integrity',
    labelBn: 'কিউআর পে-লোড সিগনেচার ও ইন্টিগ্রিটি',
    passed: sigMatches,
    detail: sigMatches
      ? `Digest ${expectedDigest} matches payload fields without tampering.`
      : `Signature mismatch! Expected ${expectedDigest}, received ${providedSig}.`,
    detailBn: sigMatches
      ? `ডিজিটাল সিগনেচার ${expectedDigest} সম্পূর্ণ সঠিক রয়েছে।`
      : `সিগনেচার মেলেনি! প্রত্যাশিত ${expectedDigest}, পাওয়া গেছে ${providedSig}।`,
  });

  // Check 2: Ledger Record Presence
  checks.push({
    id: 'ledger_match',
    label: 'Gateway Ledger Cross-Check',
    labelBn: 'গেটওয়ে লেজার ক্রস-চেক',
    passed: Boolean(matched),
    warning: !matched && sigMatches,
    detail: matched
      ? `Matched ledger entry ${matched.trxId} (${matched.invoiceNo}).`
      : 'Not stored in this browser’s local ledger (external device QR voucher).',
    detailBn: matched
      ? `লোকাল লেজারের ${matched.trxId} (${matched.invoiceNo}) এর সাথে মিলেছে।`
      : 'এই ডিভাইসের লোকাল লেজারে নেই (অন্য ডিভাইস থেকে জেনারেট করা ভাউচার)।',
  });

  // Check 3: Amount & Currency Consistency
  const amountMatches = matched
    ? Math.abs(matched.amount - candidate.amount) < 0.01 && matched.currency === candidate.currency
    : candidate.amount > 0;
  checks.push({
    id: 'amount_match',
    label: 'Amount & Currency Consistency',
    labelBn: 'টাকার পরিমাণ ও কারেন্সি যাচাই',
    passed: amountMatches,
    detail: matched
      ? amountMatches
        ? `Confirmed ${matched.currency} ${matched.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} matches ledger.`
        : `Amount conflict! QR shows ${candidate.currency} ${candidate.amount}, ledger holds ${matched.currency} ${matched.amount}.`
      : `Voucher specifies ${candidate.currency} ${candidate.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}.`,
    detailBn: matched
      ? amountMatches
        ? `লেজারের সাথে ${matched.currency} ${matched.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} সম্পূর্ণ মিলেছে।`
        : `টাকার পরিমাণে গরমিল! কিউআর-এ ${candidate.amount}, লেজারে ${matched.amount}।`
      : `ভাউচারে ${candidate.currency} ${candidate.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })} উল্লেখ রয়েছে।`,
  });

  // Check 4: Gateway & Settlement Status
  const statusMatches = matched ? matched.status === candidate.status && matched.gateway === candidate.gateway : true;
  checks.push({
    id: 'status_match',
    label: 'Gateway & Settlement Status',
    labelBn: 'গেটওয়ে ও সেটেলমেন্ট স্ট্যাটাস',
    passed: statusMatches && candidate.status === 'COMPLETED',
    warning: statusMatches && candidate.status !== 'COMPLETED',
    detail: matched
      ? statusMatches
        ? `Gateway ${matched.gateway} reports status: ${matched.status}.`
        : `Status/Gateway mismatch! QR=${candidate.gateway}/${candidate.status}, Ledger=${matched.gateway}/${matched.status}.`
      : `Gateway ${candidate.gateway} status: ${candidate.status}.`,
    detailBn: matched
      ? statusMatches
        ? `গেটওয়ে ${matched.gateway} স্ট্যাটাস: ${matched.status}।`
        : `স্ট্যাটাস বা গেটওয়ে গরমিল! কিউআর=${candidate.gateway}/${candidate.status}, লেজার=${matched.gateway}/${matched.status}।`
      : `গেটওয়ে ${candidate.gateway} স্ট্যাটাস: ${candidate.status}।`,
  });

  let overallStatus: TransactionVerificationReport['overallStatus'] = 'VERIFIED_VOUCHER';
  if (!sigMatches || (matched && (!amountMatches || !statusMatches))) {
    overallStatus = 'TAMPER_WARNING';
  } else if (matched && amountMatches && statusMatches) {
    overallStatus = 'VERIFIED_LEDGER';
  } else if (!matched && !candidate.trxId) {
    overallStatus = 'NOT_FOUND';
  }

  return {
    overallStatus,
    matchedLedgerTx: matched,
    checks,
    verifiedAt: new Date().toISOString(),
  };
}
