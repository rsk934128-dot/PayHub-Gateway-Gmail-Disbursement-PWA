import React, { useState, useEffect, useRef, useMemo } from 'react';
import jsQR from 'jsqr';
import {
  ShieldCheck,
  QrCode,
  ScanLine,
  CheckCircle2,
  AlertTriangle,
  AlertCircle,
  Search,
  Upload,
  Camera,
  CameraOff,
  FileText,
  Copy,
  Check,
  RotateCcw,
  Eye,
  Sparkles,
  Link2,
  ArrowRight,
  Lock,
} from 'lucide-react';
import { PaymentGateway, Transaction, TransactionStatus, TransactionType } from '../types';
import {
  buildVerificationUrl,
  computeVerificationDigest,
  decodeQrPayload,
  TransactionVerificationReport,
  verifyTransactionRecord,
} from '../services/qr/verification.service';
import { TransactionQrModal } from './TransactionQrModal';

interface Props {
  initialTransaction?: Transaction | null;
  initialVerificationSig?: string;
  initialSource?: 'URL_PARAMS' | 'JSON_PAYLOAD' | 'LEDGER_LOOKUP' | 'MANUAL';
  transactions: Transaction[];
  onOpenInvoice?: (tx: Transaction) => void;
  onViewDetails?: (tx: Transaction) => void;
  onClearUrlParams?: () => void;
  lang?: 'en' | 'bn';
  theme?: 'light' | 'dark';
}

export const TransactionVerificationView: React.FC<Props> = ({
  initialTransaction,
  initialVerificationSig,
  initialSource = 'MANUAL',
  transactions,
  onOpenInvoice,
  onViewDetails,
  onClearUrlParams,
  lang = 'en',
  theme = 'light',
}) => {
  // Pre-filled Form Fields
  const [trxId, setTrxId] = useState<string>(initialTransaction?.trxId || '');
  const [invoiceNo, setInvoiceNo] = useState<string>(initialTransaction?.invoiceNo || '');
  const [gateway, setGateway] = useState<PaymentGateway>(initialTransaction?.gateway || 'BKASH');
  const [txType, setTxType] = useState<TransactionType>(initialTransaction?.type || 'DISBURSEMENT');
  const [amountStr, setAmountStr] = useState<string>(
    initialTransaction ? String(initialTransaction.amount) : ''
  );
  const [currency, setCurrency] = useState<'BDT' | 'USD' | 'EUR' | 'GBP'>(
    initialTransaction?.currency || 'BDT'
  );
  const [receiver, setReceiver] = useState<string>(initialTransaction?.receiver || '');
  const [sender, setSender] = useState<string>(initialTransaction?.sender || '');
  const [status, setStatus] = useState<TransactionStatus>(
    initialTransaction?.status || 'COMPLETED'
  );
  const [createdAt, setCreatedAt] = useState<string>(
    initialTransaction?.createdAt || new Date().toISOString()
  );
  const [note, setNote] = useState<string>(
    initialTransaction?.note || initialTransaction?.metadata?.note || ''
  );
  const [providedSig, setProvidedSig] = useState<string>(initialVerificationSig || '');
  const [sourceBadge, setSourceBadge] = useState<
    'URL_PARAMS' | 'JSON_PAYLOAD' | 'LEDGER_LOOKUP' | 'MANUAL'
  >(initialTransaction ? initialSource : 'MANUAL');

  // Interactive Verification Report
  const [report, setReport] = useState<TransactionVerificationReport | null>(null);
  const [hasVerified, setHasVerified] = useState<boolean>(!!initialTransaction);

  // Scanner & Paste Tools State
  const [rawPayloadInput, setRawPayloadInput] = useState<string>('');
  const [scanError, setScanError] = useState<string | null>(null);
  const [scanSuccessMsg, setScanSuccessMsg] = useState<string | null>(null);
  const [isCameraActive, setIsCameraActive] = useState<boolean>(false);
  const [copiedLink, setCopiedLink] = useState<boolean>(false);

  // QR Generator Modal State
  const [qrModalTx, setQrModalTx] = useState<Transaction | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cameraStreamRef = useRef<MediaStream | null>(null);
  const scanRafRef = useRef<number | null>(null);

  // Helper to apply a Transaction into the pre-filled form & run verification
  const populateAndVerify = (
    tx: Transaction,
    sig?: string,
    source: 'URL_PARAMS' | 'JSON_PAYLOAD' | 'LEDGER_LOOKUP' | 'MANUAL' = 'URL_PARAMS'
  ) => {
    setTrxId(tx.trxId);
    setInvoiceNo(tx.invoiceNo);
    setGateway(tx.gateway);
    setTxType(tx.type);
    setAmountStr(String(tx.amount));
    setCurrency(tx.currency);
    setReceiver(tx.receiver);
    setSender(tx.sender);
    setStatus(tx.status);
    setCreatedAt(tx.createdAt);
    setNote(tx.note || tx.metadata?.note || '');
    const effectiveSig = sig || tx.metadata?.verificationSig || '';
    setProvidedSig(effectiveSig);
    setSourceBadge(source);
    setHasVerified(true);

    const verification = verifyTransactionRecord(tx, transactions, effectiveSig || undefined);
    setReport(verification);
  };

  // Sync whenever initialTransaction prop changes (e.g., redirected from QR scan)
  useEffect(() => {
    if (initialTransaction) {
      populateAndVerify(initialTransaction, initialVerificationSig, initialSource);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialTransaction, initialVerificationSig, initialSource]);

  // Clean up camera stream on unmount
  useEffect(() => {
    return () => {
      stopCamera();
    };
  }, []);

  const currentTransactionCandidate = useMemo<Transaction>(() => {
    const parsedAmt = parseFloat(amountStr);
    return {
      id: report?.matchedLedgerTx?.id || `tx_verify_${trxId || 'preview'}`,
      trxId: trxId.trim() || 'TRX-PENDING',
      invoiceNo: invoiceNo.trim() || 'INV-PENDING',
      gateway,
      type: txType,
      amount: Number.isFinite(parsedAmt) && parsedAmt >= 0 ? parsedAmt : 0,
      currency,
      receiver: receiver.trim() || 'Beneficiary Account',
      sender: sender.trim() || 'PayHub Merchant Pool',
      status,
      createdAt: createdAt || new Date().toISOString(),
      idempotencyKey:
        report?.matchedLedgerTx?.idempotencyKey || `verify_${trxId.trim() || 'key'}`,
      note: note.trim() || undefined,
      gmailReceiptSent: report?.matchedLedgerTx?.gmailReceiptSent ?? false,
      gmailMessageId: report?.matchedLedgerTx?.gmailMessageId,
      gmailRecipient: report?.matchedLedgerTx?.gmailRecipient,
      metadata: {
        ...(report?.matchedLedgerTx?.metadata || {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      },
    };
  }, [
    trxId,
    invoiceNo,
    gateway,
    txType,
    amountStr,
    currency,
    receiver,
    sender,
    status,
    createdAt,
    note,
    report,
  ]);

  const handleManualVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setScanError(null);
    setScanSuccessMsg(null);

    if (!trxId.trim() && !invoiceNo.trim()) {
      setScanError(
        lang === 'bn'
          ? 'যাচাই করতে অনুগ্রহ করে TrxID বা Invoice নাম্বার দিন।'
          : 'Please enter a Transaction ID or Invoice Number to verify.'
      );
      return;
    }

    // If user typed only a TrxID or InvoiceNo without filling other fields, try auto-filling from ledger
    const matched = transactions.find(
      (t) =>
        (trxId.trim() && t.trxId.toLowerCase() === trxId.trim().toLowerCase()) ||
        (invoiceNo.trim() && t.invoiceNo.toLowerCase() === invoiceNo.trim().toLowerCase())
    );

    if (matched && !amountStr.trim()) {
      populateAndVerify(matched, computeVerificationDigest(matched), 'LEDGER_LOOKUP');
      return;
    }

    const verification = verifyTransactionRecord(
      currentTransactionCandidate,
      transactions,
      providedSig.trim() || undefined
    );
    setReport(verification);
    setHasVerified(true);
    setSourceBadge('MANUAL');
  };

  const handleDecodeRawPayload = (raw: string, feedbackPrefix?: string) => {
    setScanError(null);
    setScanSuccessMsg(null);

    const decoded = decodeQrPayload(raw, transactions);
    if (!decoded) {
      setScanError(
        lang === 'bn'
          ? 'কিউআর ডেটা ডিকোড করা যায়নি। সঠিক PayHub Verification URL, JSON পে-লোড বা TrxID দিন।'
          : 'Could not decode QR payload. Please provide a valid PayHub verification URL, JSON payload, or TrxID.'
      );
      return false;
    }

    populateAndVerify(decoded.transaction, decoded.verificationCode, decoded.source);

    // Sync URL query params so the browser reflects the pre-filled verification link
    try {
      const url = new URL(buildVerificationUrl(decoded.transaction));
      window.history.replaceState({}, '', `${url.pathname}${url.search}`);
    } catch {}

    setScanSuccessMsg(
      feedbackPrefix ||
        (lang === 'bn'
          ? `সফলভাবে ডিকোড ও প্রি-ফিল করা হয়েছে: ${decoded.transaction.trxId}`
          : `Decoded & pre-filled verification view for ${decoded.transaction.trxId}`)
    );
    return true;
  };

  const handleFileUploadQr = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setScanError(null);
    setScanSuccessMsg(null);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          setRawPayloadInput(code.data);
          handleDecodeRawPayload(
            code.data,
            lang === 'bn'
              ? 'ছবি থেকে QR কোড স্ক্যান সফল হয়েছে!'
              : 'QR code image scanned & redirected to pre-filled verification!'
          );
        } else {
          setScanError(
            lang === 'bn'
              ? 'এই ছবিতে কোনো বৈধ QR কোড পাওয়া যায়নি।'
              : 'No readable QR code was detected in the uploaded image.'
          );
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const stopCamera = () => {
    if (scanRafRef.current) {
      cancelAnimationFrame(scanRafRef.current);
      scanRafRef.current = null;
    }
    if (cameraStreamRef.current) {
      cameraStreamRef.current.getTracks().forEach((track) => track.stop());
      cameraStreamRef.current = null;
    }
    setIsCameraActive(false);
  };

  const startCamera = async () => {
    setScanError(null);
    setScanSuccessMsg(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setScanError(
        lang === 'bn'
          ? 'এই ব্রাউজারে ক্যামেরা অ্যাক্সেস সমর্থিত নয়। নিচের ছবি আপলোড ব্যবহার করুন।'
          : 'Camera access is unavailable in this browser context. Use QR image upload or link paste below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      cameraStreamRef.current = stream;
      setIsCameraActive(true);

      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.setAttribute('playsinline', 'true');
          videoRef.current.play().catch(() => {});
          scanRafRef.current = requestAnimationFrame(tickCameraScan);
        }
      }, 100);
    } catch (err: any) {
      setScanError(
        err?.message ||
          (lang === 'bn'
            ? 'ক্যামেরা পারমিশন পাওয়া যায়নি।'
            : 'Camera permission denied or no camera detected.')
      );
      setIsCameraActive(false);
    }
  };

  const tickCameraScan = () => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    if (!video || !canvas) return;

    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      canvas.width = video.videoWidth;
      canvas.height = video.videoHeight;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const code = jsQR(imageData.data, imageData.width, imageData.height);
        if (code && code.data) {
          setRawPayloadInput(code.data);
          stopCamera();
          handleDecodeRawPayload(
            code.data,
            lang === 'bn'
              ? 'ক্যামেরা থেকে QR কোড স্ক্যান সম্পন্ন!'
              : 'Live camera QR scan succeeded — verification pre-filled!'
          );
          return;
        }
      }
    }
    scanRafRef.current = requestAnimationFrame(tickCameraScan);
  };

  const handleReset = () => {
    setTrxId('');
    setInvoiceNo('');
    setGateway('BKASH');
    setTxType('DISBURSEMENT');
    setAmountStr('');
    setCurrency('BDT');
    setReceiver('');
    setSender('');
    setStatus('COMPLETED');
    setCreatedAt(new Date().toISOString());
    setNote('');
    setProvidedSig('');
    setReport(null);
    setHasVerified(false);
    setSourceBadge('MANUAL');
    setRawPayloadInput('');
    setScanError(null);
    setScanSuccessMsg(null);
    if (onClearUrlParams) onClearUrlParams();
  };

  const handleCopyVerificationUrl = () => {
    const url = buildVerificationUrl(currentTransactionCandidate);
    navigator.clipboard.writeText(url);
    setCopiedLink(true);
    setTimeout(() => setCopiedLink(false), 2500);
  };

  const isLight = theme === 'light';

  return (
    <div className="space-y-6">
      {/* Executive Header Banner */}
      <div className="p-6 rounded-2xl brand-card-hub border shadow-xl flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-indigo-600 to-cyan-500 text-white flex items-center justify-center shrink-0 shadow-lg">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                {lang === 'bn'
                  ? 'কিউআর ট্রানজ্যাকশন ভেরিফিকেশন সেন্টার'
                  : 'QR Transaction Verification Center'}
              </h2>
              {hasVerified && sourceBadge !== 'MANUAL' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 border border-indigo-300 dark:border-indigo-700">
                  <Sparkles className="w-3 h-3" />
                  <span>
                    {sourceBadge === 'URL_PARAMS'
                      ? lang === 'bn'
                        ? 'QR স্ক্যান থেকে প্রি-ফিলড'
                        : 'Pre-filled from QR Scan'
                      : sourceBadge === 'JSON_PAYLOAD'
                      ? 'Pre-filled from QR JSON'
                      : 'Loaded from Ledger'}
                  </span>
                </span>
              )}
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">
              {lang === 'bn'
                ? 'যেকোনো পেমেন্টের QR কোড তৈরি করুন, স্ক্যান করে সরাসরি প্রি-ফিলড ভেরিফিকেশন পেজে আসুন এবং ক্রিপ্টোগ্রাফিক ও লেজার যাচাই করুন।'
                : 'Generate scannable QR codes for any transaction, scan to land on this pre-filled verification view, and audit cryptographic & ledger integrity.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {transactions.length > 0 && (
            <button
              type="button"
              onClick={() => setQrModalTx(hasVerified && trxId ? currentTransactionCandidate : transactions[0])}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md transition cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>{lang === 'bn' ? 'QR কোড দেখুন' : 'Generate QR Code'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleReset}
            className={`flex items-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-semibold transition cursor-pointer ${
              isLight
                ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
            }`}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'রিসেট' : 'Clear'}</span>
          </button>
        </div>
      </div>

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left 7 Cols: Pre-Filled Verification Form & Multi-Factor Verification Certificate */}
        <div className="lg:col-span-7 space-y-6">
          {/* Verification Status Banner */}
          {hasVerified && report && (
            <div
              className={`p-5 rounded-2xl border shadow-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                report.overallStatus === 'VERIFIED_LEDGER'
                  ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-300 dark:border-emerald-700'
                  : report.overallStatus === 'VERIFIED_VOUCHER'
                  ? 'bg-cyan-50 dark:bg-cyan-950/60 border-cyan-300 dark:border-cyan-700'
                  : 'bg-rose-50 dark:bg-rose-950/60 border-rose-300 dark:border-rose-700'
              }`}
            >
              <div className="flex items-start gap-3.5">
                <div
                  className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                    report.overallStatus === 'VERIFIED_LEDGER'
                      ? 'bg-emerald-600 text-white'
                      : report.overallStatus === 'VERIFIED_VOUCHER'
                      ? 'bg-cyan-600 text-white'
                      : 'bg-rose-600 text-white'
                  }`}
                >
                  {report.overallStatus === 'TAMPER_WARNING' ? (
                    <AlertTriangle className="w-6 h-6" />
                  ) : (
                    <CheckCircle2 className="w-6 h-6" />
                  )}
                </div>
                <div>
                  <h3
                    className={`text-sm font-extrabold ${
                      report.overallStatus === 'VERIFIED_LEDGER'
                        ? 'text-emerald-900 dark:text-emerald-200'
                        : report.overallStatus === 'VERIFIED_VOUCHER'
                        ? 'text-cyan-900 dark:text-cyan-200'
                        : 'text-rose-900 dark:text-rose-200'
                    }`}
                  >
                    {report.overallStatus === 'VERIFIED_LEDGER'
                      ? lang === 'bn'
                        ? 'লেনদেন লেজার ও সিগনেচার দ্বারা ১০০% ভেরিফাইড'
                        : '100% Verified Against Ledger & Signature'
                      : report.overallStatus === 'VERIFIED_VOUCHER'
                      ? lang === 'bn'
                        ? 'ডিজিটাল QR ভাউচার সিগনেচার ভেরিফাইড'
                        : 'Signed QR Voucher Authenticated'
                      : lang === 'bn'
                      ? 'সতর্কতা: তথ্য বা সিগনেচারে গরমিল পাওয়া গেছে!'
                      : 'Verification Conflict / Tamper Warning Detected'}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                    {report.overallStatus === 'VERIFIED_LEDGER'
                      ? `Matched TrxID ${trxId} (${invoiceNo}) in local PayHub Gateway Ledger.`
                      : report.overallStatus === 'VERIFIED_VOUCHER'
                      ? `Cryptographic token ${providedSig || computeVerificationDigest(currentTransactionCandidate)} is valid.`
                      : 'One or more pre-filled transaction fields conflict with the ledger or verification digest.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {onOpenInvoice && (
                  <button
                    type="button"
                    onClick={() => onOpenInvoice(report.matchedLedgerTx || currentTransactionCandidate)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'ইনভয়েস PDF' : 'Invoice PDF'}</span>
                  </button>
                )}
                {onViewDetails && (
                  <button
                    type="button"
                    onClick={() => onViewDetails(report.matchedLedgerTx || currentTransactionCandidate)}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold shadow cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'বিস্তারিত' : 'Details'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Pre-Filled Transaction Verification Form */}
          <form
            onSubmit={handleManualVerify}
            className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-5"
          >
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div>
                <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Search className="w-4 h-4 text-indigo-500" />
                  <span>
                    {lang === 'bn'
                      ? 'প্রি-ফিল্ড ট্রানজ্যাকশন ভেরিফিকেশন ফর্ম'
                      : 'Pre-Filled Transaction Verification Details'}
                  </span>
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {lang === 'bn'
                    ? 'QR স্ক্যান করলে নিচের তথ্যগুলো স্বয়ংক্রিয়ভাবে পূরণ হয়; অথবা নিজে TrxID লিখে যাচাই করুন।'
                    : 'Auto-populated when arriving from a scanned QR code, or enter details to cross-check.'}
                </p>
              </div>

              {hasVerified && (
                <button
                  type="button"
                  onClick={handleCopyVerificationUrl}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 text-[11px] font-semibold cursor-pointer"
                >
                  {copiedLink ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copiedLink ? 'Verify Link Copied' : 'Copy Verify URL'}</span>
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Transaction ID (TrxID)
                </label>
                <input
                  type="text"
                  value={trxId}
                  onChange={(e) => setTrxId(e.target.value)}
                  placeholder="e.g. BKS9K2A8114"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Invoice Reference
                </label>
                <input
                  type="text"
                  value={invoiceNo}
                  onChange={(e) => setInvoiceNo(e.target.value)}
                  placeholder="e.g. INV-2026-0901"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Payment Gateway
                </label>
                <select
                  value={gateway}
                  onChange={(e) => setGateway(e.target.value as PaymentGateway)}
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="BKASH">bKash B2C</option>
                  <option value="NAGAD">Nagad PGW</option>
                  <option value="STRIPE">Stripe Global</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Settlement Status
                </label>
                <select
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TransactionStatus)}
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-indigo-500"
                >
                  <option value="COMPLETED">COMPLETED</option>
                  <option value="PENDING">PENDING</option>
                  <option value="FAILED">FAILED</option>
                  <option value="REVERSED">REVERSED</option>
                </select>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Amount &amp; Currency
                </label>
                <div className="flex gap-2">
                  <input
                    type="number"
                    step="0.01"
                    value={amountStr}
                    onChange={(e) => setAmountStr(e.target.value)}
                    placeholder="0.00"
                    className="flex-1 rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                  <select
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value as any)}
                    className="w-24 rounded-xl px-2.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs font-bold focus:outline-none"
                  >
                    <option value="BDT">BDT</option>
                    <option value="USD">USD</option>
                    <option value="EUR">EUR</option>
                    <option value="GBP">GBP</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Beneficiary / Receiver Account
                </label>
                <input
                  type="text"
                  value={receiver}
                  onChange={(e) => setReceiver(e.target.value)}
                  placeholder="017XXXXXXXX / email / wallet"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Sender / Merchant Pool
                </label>
                <input
                  type="text"
                  value={sender}
                  onChange={(e) => setSender(e.target.value)}
                  placeholder="PayHub Merchant Pool"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1 flex items-center gap-1">
                  <Lock className="w-3 h-3 text-indigo-500" />
                  <span>Verification Signature Token</span>
                </label>
                <input
                  type="text"
                  value={providedSig}
                  onChange={(e) => setProvidedSig(e.target.value)}
                  placeholder="PHV-XXXXXXXX-XXXXXXXX"
                  className="w-full rounded-xl px-3.5 py-2.5 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-indigo-600 dark:text-indigo-400 font-mono text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>
            </div>

            {note && (
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                <span className="font-semibold text-slate-500 dark:text-slate-400 mr-2">Memo:</span>
                <span className="text-slate-800 dark:text-slate-200">{note}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                Expected Digest: <strong className="text-indigo-600 dark:text-indigo-400">{computeVerificationDigest(currentTransactionCandidate)}</strong>
              </div>

              <div className="flex items-center gap-2">
                {trxId.trim() && (
                  <button
                    type="button"
                    onClick={() => setQrModalTx(report?.matchedLedgerTx || currentTransactionCandidate)}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-indigo-300 dark:border-indigo-700 bg-indigo-50 dark:bg-indigo-950/60 text-indigo-700 dark:text-indigo-300 text-xs font-bold hover:brightness-95 transition cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'QR তৈরি করুন' : 'Show QR'}</span>
                  </button>
                )}
                <button
                  type="submit"
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md transition cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{lang === 'bn' ? 'যাচাই করুন' : 'Verify Transaction'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Multi-Factor Audit Checks List */}
          {report && (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-3">
              <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {lang === 'bn' ? 'মাল্টি-ফ্যাক্টর অডিট ফলাফল' : 'Multi-Factor Verification Checks'}
                </h4>
                <span className="text-[10px] font-mono text-slate-400">
                  {new Date(report.verifiedAt).toLocaleTimeString()}
                </span>
              </div>

              <div className="space-y-2.5">
                {report.checks.map((chk) => (
                  <div
                    key={chk.id}
                    className={`p-3 rounded-xl border flex items-start gap-3 text-xs ${
                      chk.passed
                        ? 'bg-emerald-50/70 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60'
                        : chk.warning
                        ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800/60'
                        : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800/60'
                    }`}
                  >
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : chk.warning ? (
                      <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold text-slate-900 dark:text-white">
                        {lang === 'bn' ? chk.labelBn : chk.label}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5">
                        {lang === 'bn' ? chk.detailBn : chk.detail}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 5 Cols: Scan QR (Camera / Image / Paste) + Quick Pick Ledger Transactions */}
        <div className="lg:col-span-5 space-y-6">
          {/* QR Scanner & Decoder Panel */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <ScanLine className="w-4 h-4 text-cyan-500" />
                <span>{lang === 'bn' ? 'QR কোড স্ক্যান ও ডিকোড' : 'Scan or Decode QR Code'}</span>
              </h3>
              <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cyan-50 dark:bg-cyan-950 text-cyan-700 dark:text-cyan-300 border border-cyan-200 dark:border-cyan-800">
                Auto Pre-Fill
              </span>
            </div>

            {/* Camera / Upload Action Buttons */}
            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                onClick={isCameraActive ? stopCamera : startCamera}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer shadow-sm ${
                  isCameraActive
                    ? 'bg-rose-600 hover:bg-rose-500 text-white'
                    : 'bg-indigo-600 hover:bg-indigo-500 text-white'
                }`}
              >
                {isCameraActive ? (
                  <>
                    <CameraOff className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'ক্যামেরা বন্ধ' : 'Stop Camera'}</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>{lang === 'bn' ? 'ক্যামেরা স্ক্যান' : 'Camera Scan'}</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className={`flex items-center justify-center gap-2 px-3 py-2.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                  isLight
                    ? 'bg-slate-50 hover:bg-slate-100 border-slate-300 text-slate-800'
                    : 'bg-slate-800 hover:bg-slate-700 border-slate-700 text-white'
                }`}
              >
                <Upload className="w-4 h-4 text-indigo-500" />
                <span>{lang === 'bn' ? 'QR ছবি আপলোড' : 'Upload QR Image'}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                onChange={handleFileUploadQr}
                className="hidden"
              />
            </div>

            {/* Live Camera Feed */}
            {isCameraActive && (
              <div className="relative rounded-2xl overflow-hidden border-2 border-indigo-500 bg-black">
                <video ref={videoRef} className="w-full h-56 object-cover" />
                <canvas ref={canvasRef} className="hidden" />
                <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                  <div className="w-36 h-36 border-2 border-cyan-400 rounded-2xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                </div>
                <div className="absolute bottom-2 inset-x-0 text-center text-[11px] font-mono text-cyan-300">
                  Align PayHub QR code inside frame...
                </div>
              </div>
            )}

            {/* Paste QR Link or JSON Payload */}
            <div className="space-y-2">
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                {lang === 'bn'
                  ? 'QR ভেরিফিকেশন লিংক বা JSON পে-লোড পেস্ট করুন:'
                  : 'Paste Scanned QR URL, JSON Payload, or TrxID:'}
              </label>
              <textarea
                rows={3}
                value={rawPayloadInput}
                onChange={(e) => setRawPayloadInput(e.target.value)}
                placeholder="https://.../?view=verify&trx=BKS9K2A8114... or { trxId: ... }"
                className="w-full rounded-xl p-3 border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
              <button
                type="button"
                onClick={() => handleDecodeRawPayload(rawPayloadInput)}
                className="w-full flex items-center justify-center gap-1.5 py-2.5 rounded-xl bg-slate-900 dark:bg-indigo-600 hover:bg-slate-800 dark:hover:bg-indigo-500 text-white text-xs font-bold transition cursor-pointer shadow"
              >
                <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
                <span>{lang === 'bn' ? 'ডিকোড ও প্রি-ফিল করুন' : 'Decode & Pre-Fill Verification'}</span>
              </button>
            </div>

            {scanError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{scanError}</span>
              </div>
            )}

            {scanSuccessMsg && (
              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 text-xs flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{scanSuccessMsg}</span>
              </div>
            )}
          </div>

          {/* Quick-Select Ledger Transaction to Generate QR & Test Scan */}
          <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                {lang === 'bn' ? 'সাম্প্রতিক লেনদেন থেকে QR তৈরি ও টেস্ট' : 'Recent Ledger Transactions (QR & Verify)'}
              </h3>
              <span className="text-[11px] font-mono text-slate-400">
                {Math.min(5, transactions.length)} shown
              </span>
            </div>

            <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
              {transactions.slice(0, 6).map((tx) => (
                <div
                  key={tx.id}
                  className="p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 flex items-center justify-between gap-2 text-xs hover:border-indigo-400 transition"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold text-white ${
                          tx.gateway === 'BKASH'
                            ? 'bg-rose-600'
                            : tx.gateway === 'NAGAD'
                            ? 'bg-orange-500'
                            : 'bg-indigo-600'
                        }`}
                      >
                        {tx.gateway}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-white truncate">
                        {tx.trxId}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-0.5 truncate">
                      {tx.currency === 'BDT' ? '৳' : tx.currency} {tx.amount.toLocaleString()} &bull; {tx.receiver}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setQrModalTx(tx)}
                      className="p-1.5 rounded-lg bg-indigo-100 dark:bg-indigo-950/70 text-indigo-700 dark:text-indigo-300 hover:bg-indigo-200 dark:hover:bg-indigo-900 transition cursor-pointer"
                      title="Generate QR code for this transaction"
                    >
                      <QrCode className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const url = buildVerificationUrl(tx);
                        setRawPayloadInput(url);
                        handleDecodeRawPayload(url);
                      }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[11px] font-semibold transition cursor-pointer"
                      title="Simulate scanning QR & pre-fill verification view"
                    >
                      <span>{lang === 'bn' ? 'যাচাই' : 'Verify'}</span>
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* QR Code Generator Modal */}
      <TransactionQrModal
        isOpen={!!qrModalTx}
        onClose={() => setQrModalTx(null)}
        transaction={qrModalTx}
        lang={lang}
        onOpenVerificationView={(tx, verificationUrl) => {
          setRawPayloadInput(verificationUrl);
          handleDecodeRawPayload(verificationUrl);
        }}
      />
    </div>
  );
};
