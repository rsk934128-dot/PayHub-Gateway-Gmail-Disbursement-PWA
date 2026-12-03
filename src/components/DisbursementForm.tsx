import React, { useState } from 'react';
import {
  Send,
  CreditCard,
  Lock,
  Mail,
  CheckCircle2,
  RefreshCw,
  Sparkles,
  Shield,
  Key,
  HelpCircle,
  FileText,
  AlertTriangle,
  Zap,
  Users,
  ChevronRight,
  Coins,
  QrCode,
} from 'lucide-react';
import { executeBkashDisbursement, validateBangladeshiMsisdn } from '../services/bkash/bkash.service';
import { executeNagadDisbursement, generateNagadSignature, encryptNagadPayload, NAGAD_DEFAULT_CREDENTIALS } from '../services/nagad/nagad.service';
import { executeStripeCharge } from '../services/stripe/stripe.service';
import { saveTransaction } from '../services/ledger/ledger.service';
import { getMappedLabelForGateway } from '../services/gmail/labelManager.service';
import { Transaction, PaymentGateway, GmailReceiptRequest } from '../types';
import { SmartRetryPrompt } from './SmartRetryPrompt';
import { TransactionQrModal } from './TransactionQrModal';
import {
  classifyFailure,
  RetryDisbursementContext,
} from '../services/retry/smartRetry.service';

interface Props {
  onTransactionCreated: (trx: Transaction) => void;
  onRequestGmailReceipt: (receiptReq: GmailReceiptRequest) => void;
  userEmail?: string;
  isGmailConnected: boolean;
  lang?: 'en' | 'bn';
  onOpenInvoice?: (tx: Transaction) => void;
  onNavigateToBulk?: () => void;
  onNavigateToWeb3?: () => void;
}

export const DisbursementForm: React.FC<Props> = ({
  onTransactionCreated,
  onRequestGmailReceipt,
  userEmail,
  isGmailConnected,
  lang = 'en',
  onOpenInvoice,
  onNavigateToBulk,
  onNavigateToWeb3,
}) => {
  const [activeGateway, setActiveGateway] = useState<PaymentGateway>('BKASH');
  const [isProcessing, setIsProcessing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successTrx, setSuccessTrx] = useState<Transaction | null>(null);
  const [qrModalTx, setQrModalTx] = useState<Transaction | null>(null);

  // Smart Retry State
  const [retryContext, setRetryContext] = useState<RetryDisbursementContext | null>(null);
  const [isRetrying, setIsRetrying] = useState<boolean>(false);
  const [simulateTimeout, setSimulateTimeout] = useState<boolean>(false);

  // Common fields
  const [amount, setAmount] = useState<string>('1500');
  const [invoiceNo, setInvoiceNo] = useState<string>(() => `INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
  const [sendGmailReceipt, setSendGmailReceipt] = useState<boolean>(true);
  const [customerEmail, setCustomerEmail] = useState<string>(userEmail || 'customer@example.com');

  // bKash & Nagad specific
  const [receiverPhone, setReceiverPhone] = useState<string>('01712345678');
  const [note, setNote] = useState<string>('Affiliate Commission Payout');

  // Stripe specific
  const [currency, setCurrency] = useState<'USD' | 'EUR' | 'GBP' | 'BDT'>('USD');
  const [customerName, setCustomerName] = useState<string>('Rahim Ahmed');
  const [cardNumber, setCardNumber] = useState<string>('4242 •••• •••• 4242');
  const [expMonth, setExpMonth] = useState<string>('12');
  const [expYear, setExpYear] = useState<string>('28');
  const [cvc, setCvc] = useState<string>('123');

  // Live Nagad Cryptography Preview State
  const [nagadPreviewSig, setNagadPreviewSig] = useState<string>('');
  const [nagadEncryptedPreview, setNagadEncryptedPreview] = useState<string>('');

  React.useEffect(() => {
    if (activeGateway === 'NAGAD') {
      const numAmt = parseFloat(amount) || 0;
      generateNagadSignature(
        NAGAD_DEFAULT_CREDENTIALS.merchantId,
        numAmt.toFixed(2),
        invoiceNo,
        NAGAD_DEFAULT_CREDENTIALS.secretKey
      ).then(setNagadPreviewSig);

      encryptNagadPayload({
        account: NAGAD_DEFAULT_CREDENTIALS.merchantAccount,
        amount: numAmt.toFixed(2),
        receiverMSISDN: receiverPhone,
        merchantInvoice: invoiceNo,
        date: new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14),
      }).then(setNagadEncryptedPreview);
    }
  }, [activeGateway, amount, invoiceNo, receiverPhone]);

  const handleRegenerateInvoice = () => {
    setInvoiceNo(`INV-${new Date().getFullYear()}-${Math.floor(1000 + Math.random() * 9000)}`);
  };

  /**
   * Core disbursement API executor with preserved parameters
   */
  const executeDisbursementCall = async (params: {
    gateway: PaymentGateway;
    amount: number;
    currency: 'BDT' | 'USD' | 'EUR' | 'GBP';
    invoiceNo: string;
    receiverPhone: string;
    customerEmail: string;
    customerName?: string;
    note: string;
    cardNumber?: string;
    expMonth?: string;
    expYear?: string;
    cvc?: string;
    idempotencyKey: string;
    sendGmailReceipt: boolean;
  }): Promise<Transaction> => {
    // If simulation mode is active, simulate upstream API timeout / network drop
    if (simulateTimeout) {
      await new Promise((r) => setTimeout(r, 900));
      throw new Error(
        `504 Gateway Timeout: ${params.gateway} upstream payment cluster failed to respond within 15000ms. Socket disconnected.`
      );
    }

    let createdTrx: Transaction;

    if (params.gateway === 'BKASH') {
      const res = await executeBkashDisbursement({
        receiverMsisdn: params.receiverPhone,
        amount: params.amount,
        currency: 'BDT',
        merchantInvoiceNumber: params.invoiceNo,
        note: params.note,
        idempotencyKey: params.idempotencyKey,
      });

      createdTrx = {
        id: 'tx_' + Date.now(),
        trxId: res.trxID,
        invoiceNo: res.merchantInvoiceNumber,
        gateway: 'BKASH',
        type: 'DISBURSEMENT',
        amount: params.amount,
        currency: 'BDT',
        receiver: res.receiverMSISDN,
        sender: 'bKash Merchant Pool (01700000000)',
        status: 'COMPLETED',
        createdAt: res.completedTime,
        idempotencyKey: params.idempotencyKey,
        note: params.note.trim() || undefined,
        gmailReceiptSent: false,
        gmailRecipient: params.customerEmail,
        metadata: { note: params.note.trim() || undefined, paymentID: res.paymentID },
      };
    } else if (params.gateway === 'NAGAD') {
      const res = await executeNagadDisbursement({
        receiverMsisdn: params.receiverPhone,
        amount: params.amount,
        currency: 'BDT',
        merchantInvoiceNumber: params.invoiceNo,
        idempotencyKey: params.idempotencyKey,
      });

      createdTrx = {
        id: 'tx_' + Date.now(),
        trxId: res.response.trxID,
        invoiceNo: res.response.merchantInvoice,
        gateway: 'NAGAD',
        type: 'DISBURSEMENT',
        amount: params.amount,
        currency: 'BDT',
        receiver: res.response.receiverMSISDN,
        sender: 'Nagad Merchant Pool (01899990001)',
        status: 'COMPLETED',
        createdAt: new Date().toISOString(),
        idempotencyKey: params.idempotencyKey,
        note: params.note.trim() || undefined,
        gmailReceiptSent: false,
        gmailRecipient: params.customerEmail,
        metadata: {
          note: params.note.trim() || undefined,
          signature: res.signature,
          issuerRef: res.response.issuerPaymentRefNo,
        },
      };
    } else {
      const stripeRes = await executeStripeCharge({
        amount: params.amount,
        currency: params.currency as any,
        customerEmail: params.customerEmail,
        customerName: params.customerName || 'Customer',
        cardNumber: (params.cardNumber || '4242424242424242').replace(/[^\d]/g, ''),
        expMonth: params.expMonth || '12',
        expYear: params.expYear || '28',
        cvc: params.cvc || '123',
        idempotencyKey: params.idempotencyKey,
      });

      createdTrx = {
        id: 'tx_' + Date.now(),
        trxId: stripeRes.id,
        invoiceNo: params.invoiceNo,
        gateway: 'STRIPE',
        type: 'PAYMENT_RECEIVED',
        amount: params.amount,
        currency: params.currency,
        receiver: 'PayHub Global Merchant Account',
        sender: `${params.customerName || 'Customer'} (${params.customerEmail})`,
        status: 'COMPLETED',
        createdAt: new Date(stripeRes.created * 1000).toISOString(),
        idempotencyKey: params.idempotencyKey,
        note: params.note.trim() || undefined,
        gmailReceiptSent: false,
        gmailRecipient: params.customerEmail,
        metadata: {
          note: params.note.trim() || undefined,
          cardBrand: stripeRes.cardBrand,
          last4: stripeRes.last4,
          receiptUrl: stripeRes.receiptUrl,
        },
      };
    }

    return createdTrx;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccessTrx(null);
    setIsProcessing(true);

    const numAmount = parseFloat(amount);
    if (isNaN(numAmount) || numAmount <= 0) {
      setError(lang === 'bn' ? 'সঠিক টাকার পরিমাণ দিন।' : 'Please enter a valid amount.');
      setIsProcessing(false);
      return;
    }

    const idempotencyKey = `idemp_${activeGateway.toLowerCase()}_${Date.now()}`;
    const paramsSnapshot = {
      gateway: activeGateway,
      amount: numAmount,
      currency,
      invoiceNo,
      receiverPhone,
      customerEmail,
      customerName,
      note,
      cardNumber,
      expMonth,
      expYear,
      cvc,
      idempotencyKey,
      sendGmailReceipt,
    };

    try {
      const createdTrx = await executeDisbursementCall(paramsSnapshot);
      saveTransaction(createdTrx);
      onTransactionCreated(createdTrx);
      setSuccessTrx(createdTrx);
      setRetryContext(null);

      // Trigger Gmail receipt confirmation flow if checked
      if (sendGmailReceipt && customerEmail) {
        onRequestGmailReceipt({
          toEmail: customerEmail,
          amount: createdTrx.amount,
          currency: createdTrx.currency,
          trxId: createdTrx.trxId,
          invoiceNo: createdTrx.invoiceNo,
          gateway: createdTrx.gateway,
          type: createdTrx.type,
          completedAt: createdTrx.createdAt,
          label: getMappedLabelForGateway(createdTrx.gateway, createdTrx.type),
          note: createdTrx.note,
        });
      }

      // Reset invoice number for next transaction
      handleRegenerateInvoice();
    } catch (err: any) {
      const failure = classifyFailure(err);

      if (failure.isRetryable) {
        // Record failed transaction in ledger for auditability
        const failedTrx: Transaction = {
          id: 'tx_fail_' + Date.now(),
          trxId: 'FAIL_' + Date.now().toString(36).toUpperCase(),
          invoiceNo,
          gateway: activeGateway,
          type: activeGateway === 'STRIPE' ? 'PAYMENT_RECEIVED' : 'DISBURSEMENT',
          amount: numAmount,
          currency: activeGateway === 'STRIPE' ? currency : 'BDT',
          receiver: activeGateway === 'STRIPE' ? 'PayHub Global' : receiverPhone,
          sender: activeGateway === 'STRIPE' ? customerEmail : `${activeGateway} Merchant Pool`,
          status: 'FAILED',
          createdAt: new Date().toISOString(),
          idempotencyKey,
          note: note.trim() || undefined,
          gmailReceiptSent: false,
          gmailRecipient: customerEmail,
          metadata: {
            failureType: failure.type,
            failureReason: failure.description,
          },
        };
        saveTransaction(failedTrx);
        onTransactionCreated(failedTrx);

        // Store snapshot of exact parameters for automated Smart Retry
        setRetryContext({
          id: failedTrx.id,
          gateway: activeGateway,
          amount: numAmount,
          currency: activeGateway === 'STRIPE' ? currency : 'BDT',
          invoiceNo,
          receiverPhone,
          customerEmail,
          customerName,
          note,
          cardNumber,
          expMonth,
          expYear,
          cvc,
          sendGmailReceipt,
          idempotencyKey,
          failureType: failure.type,
          failureReason: err.message || failure.description,
          failedAt: new Date(),
          attemptCount: 1,
          maxAttempts: 3,
        });
      }

      setError(err.message || 'Payment execution failed');
    } finally {
      setIsProcessing(false);
    }
  };

  /**
   * Smart Retry handler: Re-submits using the exact preserved parameters
   */
  const handleSmartRetry = async () => {
    if (!retryContext) return;
    setIsRetrying(true);
    setError(null);

    // If it was a simulated timeout, auto-disable it so the retry succeeds!
    if (simulateTimeout) {
      setSimulateTimeout(false);
    }

    try {
      const createdTrx = await executeDisbursementCall({
        gateway: retryContext.gateway,
        amount: retryContext.amount,
        currency: retryContext.currency,
        invoiceNo: retryContext.invoiceNo,
        receiverPhone: retryContext.receiverPhone,
        customerEmail: retryContext.customerEmail,
        customerName: retryContext.customerName,
        note: retryContext.note,
        cardNumber: retryContext.cardNumber,
        expMonth: retryContext.expMonth,
        expYear: retryContext.expYear,
        cvc: retryContext.cvc,
        idempotencyKey: retryContext.idempotencyKey,
        sendGmailReceipt: retryContext.sendGmailReceipt,
      });

      createdTrx.metadata = {
        ...createdTrx.metadata,
        smartRetried: true,
        retryAttempt: retryContext.attemptCount + 1,
      };

      saveTransaction(createdTrx);
      onTransactionCreated(createdTrx);
      setSuccessTrx(createdTrx);
      setRetryContext(null);

      if (retryContext.sendGmailReceipt && retryContext.customerEmail) {
        onRequestGmailReceipt({
          toEmail: retryContext.customerEmail,
          amount: createdTrx.amount,
          currency: createdTrx.currency,
          trxId: createdTrx.trxId,
          invoiceNo: createdTrx.invoiceNo,
          gateway: createdTrx.gateway,
          type: createdTrx.type,
          completedAt: createdTrx.createdAt,
          label: getMappedLabelForGateway(createdTrx.gateway, createdTrx.type),
          note: createdTrx.note,
        });
      }

      handleRegenerateInvoice();
    } catch (err: any) {
      const failure = classifyFailure(err);
      setRetryContext((prev) => {
        if (!prev) return null;
        return {
          ...prev,
          attemptCount: prev.attemptCount + 1,
          failureReason: err.message || failure.description,
          failedAt: new Date(),
        };
      });
      setError(err.message || 'Retry failed');
    } finally {
      setIsRetrying(false);
    }
  };

  /**
   * Populates form inputs with the original parameters from the retry context
   */
  const handleEditParametersFromRetry = () => {
    if (!retryContext) return;
    setActiveGateway(retryContext.gateway);
    setAmount(retryContext.amount.toString());
    setInvoiceNo(retryContext.invoiceNo);
    setReceiverPhone(retryContext.receiverPhone);
    setCustomerEmail(retryContext.customerEmail);
    if (retryContext.customerName) setCustomerName(retryContext.customerName);
    setNote(retryContext.note);
    if (retryContext.currency) setCurrency(retryContext.currency as any);
    setSendGmailReceipt(retryContext.sendGmailReceipt);
    setRetryContext(null);
    setError(null);
  };

  return (
    <div className="space-y-6">
      {/* Bulk Payroll Shortcut Banner */}
      {onNavigateToBulk && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-indigo-50/80 dark:bg-indigo-950/40 border border-indigo-200 dark:border-indigo-800/60 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Users className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 dark:text-white text-xs block">
                {lang === 'bn' ? 'একসাথে একাধিক কর্মী বা ভেন্ডরকে পেআউট করতে চান?' : 'Need to disburse payments to multiple recipients at once?'}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'সিএসভি ফাইল আপলোড করে শত শত বিকাশ, নগদ ও স্ট্রাইপ পেমেন্ট একসাথে চালান'
                  : 'Upload a CSV spreadsheet to disburse hundreds of salaries or vendor payments in one batch'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateToBulk}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition shadow-sm cursor-pointer text-xs shrink-0"
          >
            <span>{lang === 'bn' ? 'বাল্ক পেরোল (CSV) চালু করুন' : 'Launch Bulk Payroll'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Web3 Stablecoin Shortcut Banner */}
      {onNavigateToWeb3 && (
        <div className="p-3.5 sm:p-4 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/50 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shrink-0 shadow-sm">
              <Coins className="w-4 h-4" />
            </div>
            <div>
              <span className="font-bold text-slate-900 dark:text-white text-xs block">
                {lang === 'bn' ? 'আন্তর্জাতিক কনট্রাক্টর বা ক্রিপ্টো ওয়ালেটে পেআউট করতে চান?' : 'Need to disburse in USDC/USDT to global crypto wallets?'}
              </span>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {lang === 'bn'
                  ? 'Polygon, Ethereum বা Arbitrum নেটওয়ার্কে ইন্সট্যান্ট স্টেবলকয়েন ট্রান্সফার ও সোয়াপ উইজেট'
                  : 'Zero-slippage stablecoin settlement and embedded Stable.com swap widget'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onNavigateToWeb3}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold transition shadow-sm cursor-pointer text-xs shrink-0"
          >
            <span>{lang === 'bn' ? 'ওয়েব৩ পেআউট হাব' : 'Launch Web3 Payout'}</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Gateway Selector Cards with Brand-Specific Gradients */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* bKash Card */}
        <button
          type="button"
          onClick={() => setActiveGateway('BKASH')}
          className={`flex items-start gap-4 p-4 rounded-2xl border text-left transition relative cursor-pointer ${
            activeGateway === 'BKASH'
              ? 'brand-card-bkash border-rose-500 ring-2 ring-rose-500/30 shadow-xl'
              : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-rose-300 text-slate-700 dark:text-slate-300 shadow-sm'
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-rose-600 text-white flex items-center justify-center font-extrabold text-base shrink-0 shadow-md">
            bK
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-white text-sm">bKash B2C</span>
              <span className="text-[10px] bg-rose-100 dark:bg-pink-500/20 text-rose-700 dark:text-pink-300 border border-rose-200 dark:border-pink-500/30 px-2 py-0.5 rounded-full font-mono font-semibold">
                Disbursement
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {lang === 'bn' ? 'অফিশিয়াল বিটুসি পেআউট এপিআই' : 'Official B2C instant payout'}
            </p>
          </div>
        </button>

        {/* Nagad Card */}
        <button
          type="button"
          onClick={() => setActiveGateway('NAGAD')}
          className={`flex items-start gap-4 p-4 rounded-2xl border text-left transition relative cursor-pointer ${
            activeGateway === 'NAGAD'
              ? 'brand-card-nagad border-orange-500 ring-2 ring-orange-500/30 shadow-xl'
              : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-orange-300 text-slate-700 dark:text-slate-300 shadow-sm'
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-orange-600 text-white flex items-center justify-center font-extrabold text-base shrink-0 shadow-md">
            NG
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-white text-sm">Nagad B2C</span>
              <span className="text-[10px] bg-orange-100 dark:bg-orange-500/20 text-orange-700 dark:text-orange-300 border border-orange-200 dark:border-orange-500/30 px-2 py-0.5 rounded-full font-mono font-semibold">
                RSA &bull; HMAC
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {lang === 'bn' ? 'পাবলিক কি এনক্রিপশন ও সিগনেচার' : 'Encrypted OAEP payout'}
            </p>
          </div>
        </button>

        {/* Stripe Card */}
        <button
          type="button"
          onClick={() => setActiveGateway('STRIPE')}
          className={`flex items-start gap-4 p-4 rounded-2xl border text-left transition relative cursor-pointer ${
            activeGateway === 'STRIPE'
              ? 'brand-card-stripe border-indigo-500 ring-2 ring-indigo-500/30 shadow-xl'
              : 'bg-white dark:bg-slate-900/60 border-slate-200 dark:border-slate-800 hover:border-indigo-300 text-slate-700 dark:text-slate-300 shadow-sm'
          }`}
        >
          <div className="w-12 h-12 rounded-xl bg-indigo-600 text-white flex items-center justify-center font-extrabold text-base shrink-0 shadow-md">
            <CreditCard className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900 dark:text-white text-sm">Stripe Global</span>
              <span className="text-[10px] bg-indigo-100 dark:bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-500/30 px-2 py-0.5 rounded-full font-mono font-semibold">
                Cards / USD
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {lang === 'bn' ? 'আন্তর্জাতিক ক্রেডিট/ডেবিট কার্ড' : 'Global card collection'}
            </p>
          </div>
        </button>
      </div>

      {/* Main Execution Form */}
      <form
        onSubmit={handleSubmit}
        className="bg-slate-900/80 rounded-2xl border border-slate-800 p-6 shadow-xl backdrop-blur-sm"
      >
        <div className="flex items-center justify-between pb-4 mb-6 border-b border-slate-800">
          <div>
            <h3 className="text-base font-bold text-white flex items-center gap-2">
              {activeGateway === 'BKASH' && (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-pink-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'বিকাশ বিটুসি ডিসবার্সমেন্ট ফর্ম' : 'bKash B2C Disbursement Request'}</span>
                </>
              )}
              {activeGateway === 'NAGAD' && (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-orange-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'নগদ বিটুসি ডিসবার্সমেন্ট ও RSA এনক্রিপশন' : 'Nagad B2C Disbursement & Signature'}</span>
                </>
              )}
              {activeGateway === 'STRIPE' && (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'স্ট্রাইপ গ্লোবাল কার্ড চার্জ' : 'Stripe Card Payment Charge'}</span>
                </>
              )}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {activeGateway === 'STRIPE'
                ? lang === 'bn'
                  ? 'আন্তর্জাতিক ক্লায়েন্টের কাছ থেকে কার্ড পেমেন্ট গ্রহণ করুন'
                  : 'Receive international card payments directly into ledger'
                : lang === 'bn'
                ? 'মার্চেন্ট অ্যাকাউন্ট থেকে ক্লায়েন্ট/ভেন্ডরের অ্যাকাউন্টে তাৎক্ষণিক ফান্ড ট্রান্সফার'
                : 'Direct payout from merchant wallet to customer account'}
            </p>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-xs text-slate-400">
              {lang === 'bn' ? 'ইনভয়েস:' : 'Invoice:'}
            </span>
            <span className="font-mono text-xs text-indigo-300 font-semibold bg-slate-950 px-2.5 py-1 rounded-lg border border-slate-800">
              {invoiceNo}
            </span>
            <button
              type="button"
              onClick={handleRegenerateInvoice}
              className="text-slate-500 hover:text-slate-300 transition cursor-pointer p-1"
              title="Generate new invoice number"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Input Fields */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {/* Amount field */}
          <div>
            <label className="block text-xs font-semibold text-slate-300 mb-2">
              {lang === 'bn' ? 'টাকার পরিমাণ (Amount)' : 'Disbursement Amount'}
            </label>
            <div className="relative">
              <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-bold text-slate-400">
                {activeGateway === 'STRIPE' ? (currency === 'BDT' ? '৳' : currency) : '৳'}
              </span>
              <input
                type="number"
                step="any"
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="1000.00"
                className="w-full bg-slate-950 border border-slate-700 rounded-xl pl-12 pr-4 py-2.5 text-white font-mono text-base focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
              />
            </div>
          </div>

          {/* Conditional Gateway Fields */}
          {activeGateway !== 'STRIPE' ? (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                {activeGateway === 'BKASH' ? 'bKash Receiver Number' : 'Nagad Receiver Number'}
              </label>
              <div className="relative">
                <input
                  type="text"
                  required
                  value={receiverPhone}
                  onChange={(e) => setReceiverPhone(e.target.value)}
                  placeholder="01712345678"
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                />
                {validateBangladeshiMsisdn(receiverPhone) && (
                  <CheckCircle2 className="absolute right-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-emerald-400" />
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                {lang === 'bn' ? '১১ ডিজিটের বাংলাদেশি মোবাইল নম্বর (013-019)' : 'Valid 11-digit BD MSISDN (013-019)'}
              </p>
            </div>
          ) : (
            <div>
              <label className="block text-xs font-semibold text-slate-300 mb-2">
                {lang === 'bn' ? 'কারেন্সি নির্বাচন' : 'Currency'}
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value as any)}
                className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
              >
                <option value="USD">USD ($) - US Dollar</option>
                <option value="EUR">EUR (€) - Euro</option>
                <option value="GBP">GBP (£) - British Pound</option>
                <option value="BDT">BDT (৳) - Bangladeshi Taka</option>
              </select>
            </div>
          )}

          {/* Stripe Details */}
          {activeGateway === 'STRIPE' && (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Customer Full Name
                </label>
                <input
                  type="text"
                  required
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-white text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-300 mb-2">
                  Test Card Number
                </label>
                <input
                  type="text"
                  required
                  value={cardNumber}
                  onChange={(e) => setCardNumber(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-2">Exp Month</label>
                  <input
                    type="text"
                    value={expMonth}
                    onChange={(e) => setExpMonth(e.target.value)}
                    maxLength={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-center text-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-2">Exp Year</label>
                  <input
                    type="text"
                    value={expYear}
                    onChange={(e) => setExpYear(e.target.value)}
                    maxLength={2}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-center text-white text-xs font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-300 mb-2">CVC</label>
                  <input
                    type="text"
                    value={cvc}
                    onChange={(e) => setCvc(e.target.value)}
                    maxLength={4}
                    className="w-full bg-slate-950 border border-slate-700 rounded-xl px-3 py-2 text-center text-white text-xs font-mono"
                  />
                </div>
              </div>
            </>
          )}

          {/* Note / Memo Field (Optional) */}
          <div className="md:col-span-2">
            <label className="block text-xs font-semibold text-slate-300 mb-2 flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <FileText className="w-3.5 h-3.5 text-indigo-400" />
                {lang === 'bn' ? 'নোট / মেমো (ঐচ্ছিক)' : 'Note / Memo (Optional)'}
              </span>
              <span className="text-[10px] text-slate-400 font-normal">
                {lang === 'bn' ? 'লেনদেনের বিবরণ ও অডিট ট্রেইল' : 'Disbursement reference & purpose'}
              </span>
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={
                lang === 'bn'
                  ? 'যেমন: রিফান্ড #১০৪২, এফিলিয়েট কমিশন, বেতন...'
                  : 'e.g., Refund for Order #1042, Affiliate commission, Vendor payment...'
              }
              className="w-full bg-slate-950 border border-slate-700 rounded-xl px-4 py-2.5 text-white text-sm placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
            />
          </div>

          {/* Email Notification & Receipt Dispatch */}
          <div className="md:col-span-2 p-4 rounded-xl bg-slate-950/60 border border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={sendGmailReceipt}
                  onChange={(e) => setSendGmailReceipt(e.target.checked)}
                  className="w-4 h-4 rounded text-indigo-600 focus:ring-indigo-500 bg-slate-900 border-slate-700"
                />
                <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
                  <Mail className="w-4 h-4 text-indigo-400" />
                  {lang === 'bn'
                    ? 'জিমেইল এপিআই দিয়ে স্বয়ংক্রিয় রসিদ পাঠান'
                    : 'Dispatch Automated Receipt via Gmail API'}
                </span>
              </label>

              {isGmailConnected ? (
                <span className="text-[11px] text-emerald-400 flex items-center gap-1 bg-emerald-950/60 px-2 py-0.5 rounded-full border border-emerald-800">
                  <CheckCircle2 className="w-3 h-3" />
                  {lang === 'bn' ? 'জিমেইল সক্রিয়' : 'Gmail Connected'}
                </span>
              ) : (
                <span className="text-[11px] text-amber-400 bg-amber-950/60 px-2 py-0.5 rounded-full border border-amber-800">
                  {lang === 'bn' ? 'সাইন-ইন প্রয়োজন' : 'Sign in to Send'}
                </span>
              )}
            </div>

            {sendGmailReceipt && (
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">
                  {lang === 'bn' ? 'গ্রাহকের ইমেইল ঠিকানা (রসিদ পাঠাতে):' : 'Recipient Email Address:'}
                </label>
                <input
                  type="email"
                  required={sendGmailReceipt}
                  value={customerEmail}
                  onChange={(e) => setCustomerEmail(e.target.value)}
                  placeholder="recipient@example.com"
                  className="w-full bg-slate-900 border border-slate-700 rounded-lg px-3.5 py-2 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <p className="text-[10px] text-slate-400 mt-1">
                  {lang === 'bn'
                    ? 'স্বয়ংক্রিয়ভাবে Payments/Disbursed লেবেলে সংরক্ষিত হবে।'
                    : 'Disbursement receipt will be organized automatically into the Payments/Disbursed label.'}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Nagad Cryptography Preview Box */}
        {activeGateway === 'NAGAD' && (
          <div className="mt-5 p-4 rounded-xl bg-slate-950 border border-orange-900/30 text-xs space-y-2.5">
            <div className="flex items-center justify-between text-orange-400 font-semibold">
              <span className="flex items-center gap-1.5">
                <Lock className="w-3.5 h-3.5" />
                Live Cryptographic Preview (RSA OAEP + HMAC-SHA256)
              </span>
              <span className="text-[10px] text-slate-400 font-mono">Payload Security</span>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 mb-1 flex items-center justify-between">
                <span>Computed HMAC-SHA256 Signature:</span>
                <span className="text-orange-300 font-mono">f"&#123;merchantId&#125;&#123;amount&#125;&#123;invoiceNo&#125;"</span>
              </div>
              <div className="p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[11px] text-orange-300 truncate">
                {nagadPreviewSig || 'Generating...'}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-slate-400 mb-1">
                Encrypted sensitiveData (RSA Public Key / Base64):
              </div>
              <div className="p-2 rounded bg-slate-900 border border-slate-800 font-mono text-[10px] text-slate-400 truncate">
                {nagadEncryptedPreview || 'Generating...'}
              </div>
            </div>
          </div>
        )}

        {/* Smart Retry Prompt for Failed Transactions (Timeout / Network Drop) */}
        {retryContext && (
          <div className="mt-4">
            <SmartRetryPrompt
              context={retryContext}
              onRetry={handleSmartRetry}
              onDismiss={() => {
                setRetryContext(null);
                setError(null);
              }}
              onEditParameters={handleEditParametersFromRetry}
              isRetrying={isRetrying}
              lang={lang}
            />
          </div>
        )}

        {/* Standard Error Notification (Only when no retryContext is active) */}
        {error && !retryContext && (
          <div className="mt-4 p-3 rounded-xl bg-rose-950/60 border border-rose-800 text-rose-300 text-xs flex items-center gap-2">
            <span>{error}</span>
          </div>
        )}

        {/* Success Banner & Instant Invoice Actions */}
        {successTrx && (
          <div className="mt-4 p-4 rounded-xl bg-emerald-950/70 border border-emerald-800 text-emerald-200 text-xs space-y-2.5 animate-in fade-in">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2 font-bold text-emerald-300">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  {lang === 'bn' ? 'ডিসবার্সমেন্ট সফলভাবে সম্পন্ন হয়েছে!' : 'Transaction Disbursed Successfully!'}
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQrModalTx(successTrx)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold transition shadow cursor-pointer text-xs"
                >
                  <QrCode className="w-3.5 h-3.5" />
                  <span>{lang === 'bn' ? 'QR ভেরিফিকেশন কোড' : 'QR Verify Code'}</span>
                </button>

                {onOpenInvoice && (
                  <button
                    type="button"
                    onClick={() => onOpenInvoice(successTrx)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold transition shadow cursor-pointer text-xs"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'অফিসিয়াল ইনভয়েস ও PDF' : 'Download Invoice PDF'}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="font-mono text-[11px] text-emerald-400/90 pt-1 border-t border-emerald-900/60 flex flex-wrap items-center gap-x-4 gap-y-1">
              <span>TrxID: <strong className="text-white">{successTrx.trxId}</strong></span>
              <span>Invoice: <strong className="text-white">{successTrx.invoiceNo}</strong></span>
              <span>Amount: <strong className="text-emerald-300">{successTrx.currency === 'BDT' ? '৳' : successTrx.currency} {successTrx.amount.toLocaleString()}</strong></span>
            </div>
          </div>
        )}

        {/* Submit & Security Controls Footer */}
        <div className="mt-6 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
            <div className="flex items-center gap-1.5">
              <Shield className="w-3.5 h-3.5 text-indigo-400" />
              <span>Idempotency-Key Protected</span>
            </div>

            {/* Smart Retry Simulation Test Toggle */}
            <button
              type="button"
              onClick={() => setSimulateTimeout(!simulateTimeout)}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-mono transition cursor-pointer border ${
                simulateTimeout
                  ? 'bg-amber-950/80 border-amber-600 text-amber-300 ring-1 ring-amber-500/50'
                  : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-300'
              }`}
              title={
                simulateTimeout
                  ? 'Click to turn off timeout simulation'
                  : 'Click to simulate a 504 Gateway Timeout to test Smart Retry'
              }
            >
              <Zap className={`w-3 h-3 ${simulateTimeout ? 'text-amber-400 animate-pulse' : 'text-slate-500'}`} />
              <span>{simulateTimeout ? 'Simulate Timeout: ON' : 'Simulate Timeout'}</span>
            </button>
          </div>

          <button
            type="submit"
            disabled={isProcessing}
            className={`flex items-center gap-2 px-6 py-3 rounded-xl text-xs font-bold text-white transition shadow-lg cursor-pointer active:scale-95 disabled:opacity-50 ${
              activeGateway === 'BKASH'
                ? 'bg-pink-600 hover:bg-pink-500'
                : activeGateway === 'NAGAD'
                ? 'bg-orange-600 hover:bg-orange-500'
                : 'bg-indigo-600 hover:bg-indigo-500'
            }`}
          >
            {isProcessing ? (
              <>
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                <span>{lang === 'bn' ? 'প্রসেসিং হচ্ছে...' : 'Executing API Call...'}</span>
              </>
            ) : (
              <>
                <Send className="w-4 h-4" />
                <span>
                  {activeGateway === 'STRIPE'
                    ? lang === 'bn'
                      ? 'পেমেন্ট সম্পন্ন করুন'
                      : 'Charge Payment'
                    : lang === 'bn'
                    ? 'ডিসবার্সমেন্ট পাঠান'
                    : 'Dispatch Disbursement'}
                </span>
              </>
            )}
          </button>
        </div>
      </form>

      {/* Scannable QR Code Verification Modal */}
      <TransactionQrModal
        isOpen={!!qrModalTx}
        onClose={() => setQrModalTx(null)}
        transaction={qrModalTx}
        lang={lang}
      />
    </div>
  );
};
