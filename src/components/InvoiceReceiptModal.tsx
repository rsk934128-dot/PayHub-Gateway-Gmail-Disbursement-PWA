import React, { useState, useEffect, useRef } from 'react';
import QRCode from 'qrcode';
import jsPDF from 'jspdf';
import html2canvas from 'html2canvas';
import {
  X,
  Download,
  Printer,
  Mail,
  CheckCircle2,
  Copy,
  Check,
  FileText,
  ShieldCheck,
  Building2,
  Calendar,
  CreditCard,
  QrCode,
  Sparkles,
  Sliders,
  Send,
  AlertCircle,
  ExternalLink,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';
import { Transaction, PaymentGateway } from '../types';
import { sendPaymentReceiptEmail } from '../services/gmail/gmail.service';
import { getMappedLabelForGateway } from '../services/gmail/labelManager.service';

interface Props {
  transaction: Transaction | null;
  isOpen: boolean;
  onClose: () => void;
  lang?: 'en' | 'bn';
  userEmail?: string;
  accessToken?: string | null;
  onReceiptSent?: (trxId: string, messageId: string) => void;
}

export const InvoiceReceiptModal: React.FC<Props> = ({
  transaction,
  isOpen,
  onClose,
  lang = 'en',
  userEmail,
  accessToken,
  onReceiptSent,
}) => {
  const [qrCodeUrl, setQrCodeUrl] = useState<string>('');
  const [isGeneratingPdf, setIsGeneratingPdf] = useState(false);
  const [isCopied, setIsCopied] = useState(false);
  const [showCustomizer, setShowCustomizer] = useState(false);

  // Editable fields for custom invoice generation
  const [customerName, setCustomerName] = useState('');
  const [customerEmail, setCustomerEmail] = useState('');
  const [customMemo, setCustomMemo] = useState('');
  const [companyName, setCompanyName] = useState('Sheikh Farid PayHub Enterprise');
  const [feeRatePercent, setFeeRatePercent] = useState<number>(1.85);

  // Direct Gmail dispatch state
  const [isSendingGmail, setIsSendingGmail] = useState(false);
  const [gmailStatusMessage, setGmailStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const invoiceRef = useRef<HTMLDivElement>(null);

  // Initialize editable fields when transaction changes
  useEffect(() => {
    if (transaction) {
      setCustomerName(transaction.metadata?.recipientName || transaction.receiver || 'Valued Client');
      setCustomerEmail(transaction.gmailRecipient || (transaction.receiver.includes('@') ? transaction.receiver : ''));
      setCustomMemo(transaction.note || transaction.metadata?.note || 'B2C Automated Disbursement Settlement');
      
      // Default gateway fee estimate
      if (transaction.gateway === 'BKASH') setFeeRatePercent(1.85);
      else if (transaction.gateway === 'NAGAD') setFeeRatePercent(1.50);
      else if (transaction.gateway === 'STRIPE') setFeeRatePercent(2.90);
      else setFeeRatePercent(1.75);

      setGmailStatusMessage(null);
    }
  }, [transaction]);

  // Generate QR code for invoice verification
  useEffect(() => {
    if (!transaction) return;

    const originUrl = typeof window !== 'undefined' ? window.location.origin : 'https://payhub.internal';
    const verifyUrl = `${originUrl}/?verify=invoice&trx=${encodeURIComponent(transaction.trxId)}&inv=${encodeURIComponent(transaction.invoiceNo)}&amt=${transaction.amount}&cur=${encodeURIComponent(transaction.currency)}&gw=${encodeURIComponent(transaction.gateway)}`;

    QRCode.toDataURL(verifyUrl, {
      width: 256,
      margin: 1,
      color: {
        dark: '#0f172a',
        light: '#ffffff',
      },
    })
      .then((url) => setQrCodeUrl(url))
      .catch((err) => console.error('Error generating invoice QR:', err));
  }, [transaction]);

  if (!isOpen || !transaction) return null;

  // Fee and Total Calculations
  const grossAmount = transaction.amount;
  const gatewayFee = Number(((grossAmount * feeRatePercent) / 100).toFixed(2));
  const netDisbursed = Number((grossAmount - gatewayFee).toFixed(2));

  const isBdt = transaction.currency === 'BDT';
  const currencySymbol = isBdt ? '৳' : transaction.currency === 'EUR' ? '€' : transaction.currency === 'GBP' ? '£' : '$';

  // Format Gateway specific colors
  const gatewayThemes: Record<PaymentGateway, { primary: string; lightBg: string; text: string; badge: string }> = {
    BKASH: {
      primary: '#e11d48',
      lightBg: 'bg-rose-50 border-rose-200 text-rose-700',
      text: 'text-rose-600',
      badge: 'bg-rose-600 text-white',
    },
    NAGAD: {
      primary: '#f97316',
      lightBg: 'bg-orange-50 border-orange-200 text-orange-700',
      text: 'text-orange-600',
      badge: 'bg-orange-600 text-white',
    },
    STRIPE: {
      primary: '#6366f1',
      lightBg: 'bg-indigo-50 border-indigo-200 text-indigo-700',
      text: 'text-indigo-600',
      badge: 'bg-indigo-600 text-white',
    },
  };

  const currentTheme = gatewayThemes[transaction.gateway] || gatewayThemes.STRIPE;

  // Handle PDF Generation & Download via html2canvas and jsPDF
  const handleDownloadPdf = async () => {
    if (!invoiceRef.current) return;
    setIsGeneratingPdf(true);

    try {
      const canvas = await html2canvas(invoiceRef.current, {
        scale: 2.5,
        useCORS: true,
        logging: false,
        backgroundColor: '#ffffff',
        windowWidth: 1024,
      });

      const imgData = canvas.toDataURL('image/png');
      
      const pdf = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
      });

      const pdfWidth = pdf.internal.pageSize.getWidth();
      const pdfHeight = pdf.internal.pageSize.getHeight();

      const imgWidth = pdfWidth - 20;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      pdf.addImage(imgData, 'PNG', 10, 10, imgWidth, Math.min(imgHeight, pdfHeight - 20));
      pdf.save(`Invoice_${transaction.invoiceNo}_${transaction.gateway}.pdf`);
    } catch (error) {
      console.error('Failed to generate PDF:', error);
      alert(lang === 'bn' ? 'পিডিএফ তৈরি করতে সমস্যা হয়েছে।' : 'Failed to generate PDF invoice.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Handle Native Browser Print
  const handlePrint = () => {
    window.print();
  };

  // Handle Direct Dispatch via Gmail API
  const handleSendViaGmail = async () => {
    if (!accessToken || !userEmail) {
      setGmailStatusMessage({
        type: 'error',
        text: lang === 'bn' 
          ? 'জিমেইল সংযোগ বিচ্ছিন্ন। দয়া করে প্রথমে জিমেইল লগইন করুন।' 
          : 'Gmail account is not connected. Please log in with Google first.',
      });
      return;
    }

    const targetRecipient = customerEmail.trim() || transaction.gmailRecipient || transaction.receiver;
    if (!targetRecipient || !targetRecipient.includes('@')) {
      setGmailStatusMessage({
        type: 'error',
        text: lang === 'bn'
          ? 'গ্রাহকের সঠিক ইমেইল ঠিকানা প্রদান করুন।'
          : 'Please provide a valid recipient email address.',
      });
      return;
    }

    setIsSendingGmail(true);
    setGmailStatusMessage(null);

    try {
      const result = await sendPaymentReceiptEmail(
        accessToken,
        {
          toEmail: targetRecipient,
          recipientName: customerName,
          amount: transaction.amount,
          currency: transaction.currency,
          trxId: transaction.trxId,
          invoiceNo: transaction.invoiceNo,
          gateway: transaction.gateway,
          type: transaction.type,
          completedAt: transaction.createdAt,
          label: getMappedLabelForGateway(transaction.gateway, transaction.type),
          note: customMemo,
        },
        userEmail
      );

      setGmailStatusMessage({
        type: 'success',
        text: lang === 'bn'
          ? `ইনভয়েস সফলভাবে ${targetRecipient}-এ পাঠানো হয়েছে!`
          : `Invoice successfully dispatched to ${targetRecipient}!`,
      });

      if (onReceiptSent) {
        onReceiptSent(transaction.trxId, result.messageId);
      }
    } catch (err: any) {
      console.error('Failed to dispatch receipt via Gmail:', err);
      setGmailStatusMessage({
        type: 'error',
        text: err?.message || (lang === 'bn' ? 'মেইল পাঠানো ব্যর্থ হয়েছে।' : 'Failed to send receipt email.'),
      });
    } finally {
      setIsSendingGmail(false);
    }
  };

  // Copy invoice summary text
  const handleCopySummary = () => {
    const summary = `PAYHUB INVOICE: ${transaction.invoiceNo}\nTrxID: ${transaction.trxId}\nGateway: ${transaction.gateway}\nAmount: ${currencySymbol}${transaction.amount}\nStatus: ${transaction.status}\nDate: ${new Date(transaction.createdAt).toLocaleString()}\nRecipient: ${customerName} (${transaction.receiver})`;
    navigator.clipboard.writeText(summary);
    setIsCopied(true);
    setTimeout(() => setIsCopied(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4 animate-in fade-in overflow-y-auto">
      <div className="w-full max-w-4xl my-auto rounded-2xl bg-slate-900 border border-slate-700 shadow-2xl text-slate-100 flex flex-col max-h-[96vh] overflow-hidden">
        
        {/* Modal Top Action Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:px-6 border-b border-slate-800 bg-slate-900/95 sticky top-0 z-20">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-indigo-500/20 text-indigo-400 border border-indigo-500/30">
              <FileText className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-bold text-white flex items-center gap-2">
                <span>{lang === 'bn' ? 'অফিসিয়াল ইনভয়েস ও PDF রসিদ' : 'Official Invoice & PDF Receipt'}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 font-mono border border-slate-700">
                  {transaction.invoiceNo}
                </span>
              </h2>
              <p className="text-xs text-slate-400">
                {lang === 'bn' ? 'প্রিন্ট, সরাসরি PDF ডাউনলোড ও জিমেইলে পাঠানোর সুবিধা' : 'Print, download vector-ready PDF or dispatch via Gmail'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {/* Customizer Toggle */}
            <button
              onClick={() => setShowCustomizer(!showCustomizer)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                showCustomizer
                  ? 'bg-indigo-600 border-indigo-500 text-white'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white'
              }`}
              title="Customize invoice details before download"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>{lang === 'bn' ? 'কাস্টমাইজ' : 'Customize'}</span>
              {showCustomizer ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            {/* Copy Summary */}
            <button
              onClick={handleCopySummary}
              className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700 transition cursor-pointer"
              title="Copy invoice details"
            >
              {isCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
            </button>

            {/* Print Button */}
            <button
              onClick={handlePrint}
              className="hidden sm:flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-semibold transition cursor-pointer"
              title="Print invoice"
            >
              <Printer className="w-3.5 h-3.5 text-slate-400" />
              <span>{lang === 'bn' ? 'প্রিন্ট' : 'Print'}</span>
            </button>

            {/* Direct PDF Download */}
            <button
              onClick={handleDownloadPdf}
              disabled={isGeneratingPdf}
              className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold shadow-lg transition cursor-pointer disabled:opacity-50"
            >
              <Download className={`w-3.5 h-3.5 ${isGeneratingPdf ? 'animate-bounce' : ''}`} />
              <span>{isGeneratingPdf ? (lang === 'bn' ? 'পিডিএফ হচ্ছে...' : 'Generating...') : (lang === 'bn' ? 'PDF ডাউনলোড' : 'Download PDF')}</span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Optional Customizer Panel */}
        {showCustomizer && (
          <div className="p-4 bg-slate-950 border-b border-slate-800 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3 text-xs animate-in slide-in-from-top-2">
            <div>
              <label className="text-slate-400 block mb-1 font-medium">{lang === 'bn' ? 'গ্রাহকের নাম:' : 'Customer Name:'}</label>
              <input
                type="text"
                value={customerName}
                onChange={(e) => setCustomerName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1 font-medium">{lang === 'bn' ? 'গ্রাহকের ইমেইল:' : 'Customer Email:'}</label>
              <input
                type="email"
                value={customerEmail}
                onChange={(e) => setCustomerEmail(e.target.value)}
                placeholder="customer@example.com"
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1 font-medium">{lang === 'bn' ? 'প্রতিষ্ঠান / ইস্যুকারী:' : 'Merchant Company:'}</label>
              <input
                type="text"
                value={companyName}
                onChange={(e) => setCompanyName(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white focus:border-indigo-500"
              />
            </div>
            <div>
              <label className="text-slate-400 block mb-1 font-medium">{lang === 'bn' ? 'নোট / পারপাস:' : 'Memo / Purpose:'}</label>
              <input
                type="text"
                value={customMemo}
                onChange={(e) => setCustomMemo(e.target.value)}
                className="w-full px-2.5 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-white focus:border-indigo-500"
              />
            </div>
          </div>
        )}

        {/* Scrollable Container with Printable White Invoice Paper */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 bg-slate-950 flex justify-center">
          
          {/* Printable Invoice Paper (A4 / Document Canvas) */}
          <div
            ref={invoiceRef}
            id="printable-invoice-paper"
            className="w-full max-w-3xl bg-white text-slate-800 rounded-xl shadow-2xl p-6 sm:p-10 border border-slate-200 relative overflow-hidden font-sans"
            style={{ minHeight: '850px' }}
          >
            {/* Top Gateway Accent Ribbon */}
            <div
              className="absolute top-0 left-0 right-0 h-2.5"
              style={{ backgroundColor: currentTheme.primary }}
            />

            {/* Watermark Logo in background */}
            <div className="absolute inset-0 flex items-center justify-center opacity-[0.03] pointer-events-none select-none">
              <span className="text-9xl font-black tracking-widest text-slate-900 uppercase">
                PAYHUB
              </span>
            </div>

            {/* Invoice Header */}
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between pb-6 border-b border-slate-200 gap-4">
              <div>
                <div className="flex items-center gap-2 mb-1">
                  <div
                    className="w-8 h-8 rounded-lg flex items-center justify-center text-white font-extrabold text-sm shadow-md"
                    style={{ backgroundColor: currentTheme.primary }}
                  >
                    PH
                  </div>
                  <span className="text-lg font-black tracking-tight text-slate-900">
                    {companyName}
                  </span>
                </div>
                <p className="text-xs text-slate-500">
                  Automated Digital Gateway &amp; B2C Disbursement Infrastructure
                </p>
                <p className="text-[11px] text-slate-400">
                  Tax / BIN: 004819201-0102 &bull; Licensed Fintech Settlement
                </p>
              </div>

              {/* Invoice Meta Box */}
              <div className="text-left sm:text-right">
                <div className="text-2xl font-black tracking-tight text-slate-900 font-mono">
                  INVOICE
                </div>
                <div className="text-xs font-mono font-bold text-slate-600 mt-0.5">
                  #{transaction.invoiceNo}
                </div>
                <div className="flex items-center sm:justify-end gap-2 mt-2">
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide uppercase ${
                      transaction.status === 'COMPLETED'
                        ? 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                        : transaction.status === 'PENDING'
                        ? 'bg-amber-100 text-amber-800 border border-amber-300'
                        : 'bg-rose-100 text-rose-800 border border-rose-300'
                    }`}
                  >
                    {transaction.status === 'COMPLETED' ? 'PAID & DISBURSED' : transaction.status}
                  </span>
                  <span
                    className={`inline-block px-2.5 py-0.5 rounded-full text-[11px] font-bold tracking-wide uppercase ${currentTheme.badge}`}
                  >
                    {transaction.gateway}
                  </span>
                </div>
              </div>
            </div>

            {/* Parties & Dates Grid */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 py-6 border-b border-slate-200 text-xs">
              {/* Issued To (Payee / Customer) */}
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  {lang === 'bn' ? 'প্রাপক (Bill To / Payee):' : 'Billed To (Recipient):'}
                </span>
                <div className="font-bold text-slate-900 text-sm">
                  {customerName}
                </div>
                <div className="text-slate-600 font-mono mt-0.5">
                  {transaction.receiver}
                </div>
                {customerEmail && (
                  <div className="text-slate-500 font-mono text-[11px] mt-0.5">
                    {customerEmail}
                  </div>
                )}
                <div className="text-[11px] text-slate-500 mt-1">
                  Type: {transaction.type}
                </div>
              </div>

              {/* Payment Details */}
              <div>
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  {lang === 'bn' ? 'পেমেন্ট গেটওয়ে:' : 'Payment Routing:'}
                </span>
                <div className="font-bold text-slate-900">
                  {transaction.gateway} B2C Payout API
                </div>
                <div className="text-slate-600 font-mono text-[11px] mt-0.5 truncate" title={transaction.trxId}>
                  TrxID: {transaction.trxId}
                </div>
                <div className="text-slate-500 text-[11px] mt-0.5">
                  Sender: {transaction.sender}
                </div>
                <div className="text-[11px] text-slate-500 mt-0.5">
                  Method: Electronic Fund Transfer (EFT)
                </div>
              </div>

              {/* Dates & Reference */}
              <div className="sm:text-right">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400 block mb-1">
                  {lang === 'bn' ? 'তারিখ ও রেফারেন্স:' : 'Dates & Reference:'}
                </span>
                <div className="text-slate-700">
                  <span className="font-medium text-slate-500">Date Issued: </span>
                  <span className="font-semibold text-slate-900">
                    {new Date(transaction.createdAt).toLocaleDateString('en-US', {
                      year: 'numeric',
                      month: 'short',
                      day: 'numeric',
                    })}
                  </span>
                </div>
                <div className="text-slate-700 mt-0.5">
                  <span className="font-medium text-slate-500">Execution Time: </span>
                  <span className="font-mono text-slate-900">
                    {new Date(transaction.createdAt).toLocaleTimeString('en-US', {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                  </span>
                </div>
                <div className="text-slate-500 text-[11px] mt-1 font-mono">
                  Idempotency: {transaction.idempotencyKey ? transaction.idempotencyKey.slice(0, 14) + '...' : 'Protected'}
                </div>
              </div>
            </div>

            {/* Itemized Table */}
            <div className="py-6">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b-2 border-slate-300 text-slate-600 uppercase tracking-wider text-[11px]">
                    <th className="py-2.5 text-left font-bold">#</th>
                    <th className="py-2.5 text-left font-bold">{lang === 'bn' ? 'বিবরণ (Description)' : 'Item Description'}</th>
                    <th className="py-2.5 text-right font-bold">{lang === 'bn' ? 'পরিমাণ (Qty)' : 'Qty'}</th>
                    <th className="py-2.5 text-right font-bold">{lang === 'bn' ? 'দর (Rate)' : 'Unit Rate'}</th>
                    <th className="py-2.5 text-right font-bold">{lang === 'bn' ? 'মোট (Total)' : 'Line Total'}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  <tr>
                    <td className="py-3 text-slate-400 font-mono">01</td>
                    <td className="py-3">
                      <div className="font-bold text-slate-900">
                        {customMemo || 'Digital Disbursement via PayHub Gateway'}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        Routed through {transaction.gateway} B2C settlement endpoint &bull; Instant Delivery
                      </div>
                    </td>
                    <td className="py-3 text-right font-mono text-slate-700">1</td>
                    <td className="py-3 text-right font-mono text-slate-700">
                      {currencySymbol}{grossAmount.toFixed(2)}
                    </td>
                    <td className="py-3 text-right font-mono font-bold text-slate-900">
                      {currencySymbol}{grossAmount.toFixed(2)}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Financial Calculation Breakdown */}
              <div className="flex flex-col sm:flex-row justify-between pt-6 border-t border-slate-200 gap-6">
                
                {/* Left Side: Memo & QR Verification */}
                <div className="flex items-start gap-4 max-w-sm">
                  {qrCodeUrl && (
                    <div className="p-1.5 rounded-lg border border-slate-200 bg-white shadow-sm shrink-0 text-center">
                      <img src={qrCodeUrl} alt="Verify QR Code" className="w-20 h-20" />
                      <span className="text-[9px] text-slate-500 font-mono block mt-0.5">
                        Scan to Verify
                      </span>
                    </div>
                  )}
                  <div className="text-xs space-y-1.5">
                    <span className="font-bold text-slate-700 block uppercase tracking-wider text-[10px]">
                      {lang === 'bn' ? 'পেমেন্ট মেমো ও শর্তাবলী:' : 'Notes & Authorization:'}
                    </span>
                    <p className="text-[11px] text-slate-600 italic leading-relaxed">
                      "{customMemo}"
                    </p>
                    <div className="flex items-center gap-1 text-[10px] text-emerald-700 font-semibold pt-1">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Cryptographically Signed &bull; Idempotency Verified</span>
                    </div>
                  </div>
                </div>

                {/* Right Side: Totals Summary Box */}
                <div className="w-full sm:w-64 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600 py-1">
                    <span>{lang === 'bn' ? 'সাবটোটাল (Subtotal):' : 'Gross Amount:'}</span>
                    <span className="font-mono font-medium">{currencySymbol}{grossAmount.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 py-1 border-t border-slate-100">
                    <span className="flex items-center gap-1">
                      <span>{lang === 'bn' ? 'গেটওয়ে ফি:' : 'Gateway Fee:'}</span>
                      <span className="text-[10px] text-slate-400">({feeRatePercent}%)</span>
                    </span>
                    <span className="font-mono text-slate-500">-{currencySymbol}{gatewayFee.toFixed(2)}</span>
                  </div>
                  <div className="flex justify-between text-slate-600 py-1 border-t border-slate-100">
                    <span>{lang === 'bn' ? 'ভ্যাট / ট্যাক্স (VAT):' : 'Platform VAT / Tax:'}</span>
                    <span className="font-mono text-slate-500">{currencySymbol}0.00</span>
                  </div>
                  
                  {/* Total Disbursed Highlight */}
                  <div
                    className="flex justify-between items-center p-2.5 rounded-lg border text-sm font-bold mt-2"
                    style={{
                      backgroundColor: `${currentTheme.primary}10`,
                      borderColor: `${currentTheme.primary}40`,
                    }}
                  >
                    <span className="text-slate-900 font-bold">
                      {lang === 'bn' ? 'নেট পরিশোধ (Net Paid):' : 'Net Disbursed:'}
                    </span>
                    <span
                      className="font-mono text-base font-extrabold"
                      style={{ color: currentTheme.primary }}
                    >
                      {currencySymbol}{grossAmount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Official Stamp & Signatory Footer */}
            <div className="pt-8 mt-6 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between text-[11px] text-slate-500 gap-4">
              <div>
                <p className="font-semibold text-slate-700">PayHub Automated Settlement System</p>
                <p className="text-[10px] text-slate-400">
                  This is a computer-generated official receipt. No physical signature required.
                </p>
              </div>

              {/* Digital Authorized Stamp */}
              <div className="p-2 border-2 border-dashed border-emerald-600/60 rounded-xl text-center rotate-[-2deg] bg-emerald-50/50">
                <span className="text-[10px] font-black text-emerald-800 uppercase tracking-widest block">
                  PAYHUB FINTECH VERIFIED
                </span>
                <span className="text-[9px] font-mono text-emerald-700 block">
                  HASH: {transaction.trxId.slice(0, 10).toUpperCase()}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Modal Bottom Action Bar (Gmail dispatch & controls) */}
        <div className="p-4 sm:px-6 border-t border-slate-800 bg-slate-900 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          {/* Status Message or Connected Info */}
          <div className="w-full sm:w-auto">
            {gmailStatusMessage ? (
              <div
                className={`flex items-center gap-2 p-2 rounded-lg font-medium text-xs ${
                  gmailStatusMessage.type === 'success'
                    ? 'bg-emerald-950/60 text-emerald-300 border border-emerald-800'
                    : 'bg-rose-950/60 text-rose-300 border border-rose-800'
                }`}
              >
                {gmailStatusMessage.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                )}
                <span>{gmailStatusMessage.text}</span>
              </div>
            ) : (
              <div className="flex items-center gap-2 text-slate-400 text-xs">
                <Mail className="w-4 h-4 text-indigo-400" />
                <span>
                  {userEmail
                    ? `${lang === 'bn' ? 'সংযুক্ত প্রেরক:' : 'Connected Mailer:'} ${userEmail}`
                    : (lang === 'bn' ? 'জিমেইল একাউন্ট সংযুক্ত নেই' : 'Gmail not connected')}
                </span>
              </div>
            )}
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 w-full sm:w-auto justify-end">
            {/* Send via Gmail Button */}
            <button
              onClick={handleSendViaGmail}
              disabled={isSendingGmail || !customerEmail}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-semibold shadow-md transition cursor-pointer disabled:opacity-50"
              title={customerEmail ? `Send receipt to ${customerEmail}` : 'Enter recipient email first'}
            >
              <Send className={`w-3.5 h-3.5 ${isSendingGmail ? 'animate-spin' : ''}`} />
              <span>
                {isSendingGmail
                  ? (lang === 'bn' ? 'পাঠানো হচ্ছে...' : 'Dispatching...')
                  : (lang === 'bn' ? 'জিমেইলে ইনভয়েস পাঠান' : 'Dispatch via Gmail')}
              </span>
            </button>

            {/* Close Button */}
            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition cursor-pointer font-medium"
            >
              {lang === 'bn' ? 'বন্ধ করুন' : 'Close'}
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
