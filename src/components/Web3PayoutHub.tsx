import React, { useState, useMemo, useEffect } from 'react';
import {
  Coins,
  ArrowRightLeft,
  ExternalLink,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  Send,
  Zap,
  Globe,
  Sparkles,
  RefreshCw,
  QrCode,
  FileText,
  DollarSign,
  Layers,
  ArrowUpRight,
  TrendingUp,
  Cpu,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  StableToken,
  CryptoChain,
  SUPPORTED_CHAINS,
  calculateStableQuote,
  validateWalletAddress,
  executeStablecoinDisbursement,
  StablecoinDisbursementResult,
} from '../services/stablecoin/stablecoin.service';
import { Transaction } from '../types';
import { TransactionQrModal } from './TransactionQrModal';

interface Props {
  onTransactionCreated?: (tx: Transaction) => void;
  onOpenInvoice?: (tx: Transaction) => void;
  userEmail?: string;
  lang?: 'en' | 'bn';
  theme?: 'light' | 'dark';
}

type Web3Tab = 'PAYOUT' | 'SWAP_WIDGET' | 'RATES';

export const Web3PayoutHub: React.FC<Props> = ({
  onTransactionCreated,
  onOpenInvoice,
  userEmail,
  lang = 'en',
  theme = 'light',
}) => {
  const [activeTab, setActiveTab] = useState<Web3Tab>('PAYOUT');

  // Payout Form State
  const [selectedChain, setSelectedChain] = useState<CryptoChain>('POLYGON');
  const [selectedToken, setSelectedToken] = useState<StableToken>('USDC');
  const [sourceCurrency, setSourceCurrency] = useState<'BDT' | 'USD'>('BDT');
  const [amountStr, setAmountStr] = useState<string>('25000');
  const [walletAddress, setWalletAddress] = useState<string>('0x71C8366420A09267150568b42e753818eCA68e98');
  const [recipientName, setRecipientName] = useState<string>('Mohammad Tanvir (Lead Blockchain Eng)');
  const [memo, setMemo] = useState<string>('Web3 Smart Contract Audit Retainer');
  const [isExecuting, setIsExecuting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<StablecoinDisbursementResult | null>(null);
  const [qrModalTx, setQrModalTx] = useState<Transaction | null>(null);
  const [copiedHash, setCopiedHash] = useState(false);

  // Stable.com Swap Widget State
  const [swapFromToken, setSwapFromToken] = useState<string>('USDC');
  const [swapToToken, setSwapToToken] = useState<string>('PYUSD');
  const [widgetQrUrl, setWidgetQrUrl] = useState<string>('');

  const numAmount = parseFloat(amountStr) || 0;

  // Live conversion quote
  const quote = useMemo(() => {
    return calculateStableQuote(numAmount, sourceCurrency, selectedToken, selectedChain);
  }, [numAmount, sourceCurrency, selectedToken, selectedChain]);

  // Address validation
  const addressValidation = useMemo(() => {
    if (!walletAddress.trim()) return { valid: false };
    return validateWalletAddress(walletAddress, selectedChain);
  }, [walletAddress, selectedChain]);

  // Generate mobile QR code for Stable.com swap deep link
  const stableSwapUrl = `https://stable.com/defi/swap?utm_source=payhub_fintech&fromToken=${swapFromToken}&toToken=${swapToToken}`;

  useEffect(() => {
    QRCode.toDataURL(stableSwapUrl, { width: 220, margin: 1 })
      .then((url) => setWidgetQrUrl(url))
      .catch((err) => console.error(err));
  }, [stableSwapUrl]);

  // Handle Payout Execution
  const handleExecutePayout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!addressValidation.valid) {
      setError(addressValidation.error || 'Please provide a valid wallet address for the selected chain.');
      return;
    }

    if (numAmount <= 0) {
      setError(lang === 'bn' ? 'টাকার পরিমাণ ০-এর বেশি হতে হবে।' : 'Amount must be greater than zero.');
      return;
    }

    setIsExecuting(true);
    try {
      const result = await executeStablecoinDisbursement(
        {
          walletAddress: walletAddress.trim(),
          recipientName: recipientName.trim(),
          token: selectedToken,
          chain: selectedChain,
          amount: numAmount,
          sourceCurrency,
          memo,
        },
        userEmail
      );

      setLastResult(result);
      if (onTransactionCreated) {
        onTransactionCreated(result.transaction);
      }
    } catch (err: any) {
      console.error('Stablecoin payout error:', err);
      setError(err?.message || 'Payout failed. Network timeout.');
    } finally {
      setIsExecuting(false);
    }
  };

  const handleCopyHash = () => {
    if (!lastResult?.txHash) return;
    navigator.clipboard.writeText(lastResult.txHash);
    setCopiedHash(true);
    setTimeout(() => setCopiedHash(false), 2000);
  };

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="p-6 rounded-2xl brand-card-hub border border-slate-200 dark:border-slate-800 shadow-xl flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="p-2 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md">
              <Coins className="w-5 h-5" />
            </span>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
              {lang === 'bn' ? 'ওয়েব থ্রি ও স্ট্যাবলকয়েন পেআউট হাব' : 'Web3 & Stablecoin Treasury Hub'}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-xs font-mono font-bold bg-blue-100 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
              Stable.com &bull; USDC &bull; PYUSD
            </span>
          </div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {lang === 'bn'
              ? 'গ্লোবাল ফ্রিল্যান্সার ও কন্ট্রাক্টরদের তাৎক্ষণিক স্ট্যাবলকয়েন ডিসবার্সমেন্ট ও লাইভ কারেন্সি সোয়াপ'
              : 'Instant cross-border contractor payouts, zero-slippage stablecoin settlement, and live Stable.com swap integration'}
          </p>
        </div>

        {/* Tab Switcher Pills */}
        <div className="p-1 rounded-xl bg-slate-100 dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 flex items-center text-xs">
          <button
            onClick={() => setActiveTab('PAYOUT')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
              activeTab === 'PAYOUT'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Send className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'ক্রিপ্টো পেআউট' : 'Crypto Payout'}</span>
          </button>

          <button
            onClick={() => setActiveTab('SWAP_WIDGET')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
              activeTab === 'SWAP_WIDGET'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'সোয়াপ উইজেট' : 'Stable.com Swap'}</span>
          </button>

          <button
            onClick={() => setActiveTab('RATES')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg font-bold transition cursor-pointer ${
              activeTab === 'RATES'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5" />
            <span>{lang === 'bn' ? 'লাইভ রেট' : 'Market Rates'}</span>
          </button>
        </div>
      </div>

      {/* TAB 1: Instant Crypto Payout Form */}
      {activeTab === 'PAYOUT' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Main Form */}
          <div className="lg:col-span-7">
            <form
              onSubmit={handleExecutePayout}
              className="p-6 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200 dark:border-slate-800 shadow-xl space-y-5"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-blue-500 animate-pulse" />
                  <span>{lang === 'bn' ? 'স্ট্যাবলকয়েন ডিসবার্সমেন্ট ফর্ম' : 'Stablecoin Instant Payout Request'}</span>
                </h3>
                <span className="text-xs text-slate-500 font-mono">
                  Gas: ~${SUPPORTED_CHAINS[selectedChain]?.avgGasFeeUsd}
                </span>
              </div>

              {/* Network / Chain Selector */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2">
                  {lang === 'bn' ? '১. ব্লকচেইন নেটওয়ার্ক নির্বাচন করুন:' : '1. Select Blockchain Network:'}
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {Object.values(SUPPORTED_CHAINS).map((chain) => (
                    <button
                      key={chain.id}
                      type="button"
                      onClick={() => {
                        setSelectedChain(chain.id);
                        if (!chain.supportedTokens.includes(selectedToken)) {
                          setSelectedToken(chain.supportedTokens[0]);
                        }
                      }}
                      className={`flex items-center gap-2 p-2.5 rounded-xl border text-left transition cursor-pointer text-xs ${
                        selectedChain === chain.id
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/60 ring-2 ring-indigo-500/20 font-bold text-indigo-700 dark:text-indigo-300 shadow-sm'
                          : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      <span className="text-base">{chain.icon}</span>
                      <div className="min-w-0">
                        <div className="truncate font-semibold">{chain.name.split(' ')[0]}</div>
                        <div className="text-[10px] text-slate-400">${chain.avgGasFeeUsd} fee</div>
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              {/* Token Selector */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2">
                  {lang === 'bn' ? '২. স্ট্যাবলকয়েন টোকেন:' : '2. Payout Token:'}
                </label>
                <div className="flex flex-wrap gap-2">
                  {SUPPORTED_CHAINS[selectedChain]?.supportedTokens.map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() => setSelectedToken(tok)}
                      className={`px-3.5 py-1.5 rounded-xl border text-xs font-bold transition cursor-pointer ${
                        selectedToken === tok
                          ? 'bg-blue-600 text-white border-blue-500 shadow-md'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300 hover:border-slate-300'
                      }`}
                    >
                      {tok}
                    </button>
                  ))}
                </div>
              </div>

              {/* Recipient Wallet Address */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {lang === 'bn' ? 'প্রাপকের ক্রিপ্টো ওয়ালেট অ্যাড্রেস:' : 'Recipient Wallet Address:'}
                  </label>
                  {addressValidation.valid ? (
                    <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold flex items-center gap-1">
                      <CheckCircle2 className="w-3.5 h-3.5" /> Valid Format
                    </span>
                  ) : walletAddress ? (
                    <span className="text-[11px] text-rose-500 font-medium">
                      Invalid Format
                    </span>
                  ) : null}
                </div>
                <input
                  type="text"
                  value={walletAddress}
                  onChange={(e) => setWalletAddress(e.target.value)}
                  placeholder={
                    selectedChain === 'SOLANA'
                      ? 'e.g. 7vfCXTUXx5WJV5JADk17DUJ4ksgau7utNKj4b96Gejp'
                      : selectedChain === 'TRON'
                      ? 'e.g. TTYkFq4wGZgN3j87xV2m7N6y94L18D4k5R'
                      : 'e.g. 0x71C8366420A09267150568b42e753818eCA68e98'
                  }
                  className={`w-full px-3.5 py-2.5 rounded-xl border font-mono text-xs transition focus:outline-none ${
                    walletAddress && !addressValidation.valid
                      ? 'border-rose-400 bg-rose-50/20 text-rose-800'
                      : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white focus:border-indigo-500'
                  }`}
                />
              </div>

              {/* Recipient Name & Memo */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="text-slate-700 dark:text-slate-300 font-bold block mb-1">
                    {lang === 'bn' ? 'প্রাপকের নাম / টাইটেল:' : 'Recipient Name / Role:'}
                  </label>
                  <input
                    type="text"
                    value={recipientName}
                    onChange={(e) => setRecipientName(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
                <div>
                  <label className="text-slate-700 dark:text-slate-300 font-bold block mb-1">
                    {lang === 'bn' ? 'নোট / পারপাস:' : 'Disbursement Purpose:'}
                  </label>
                  <input
                    type="text"
                    value={memo}
                    onChange={(e) => setMemo(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white focus:outline-none focus:border-indigo-500"
                  />
                </div>
              </div>

              {/* Amount Input with Currency Selector */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1.5">
                  {lang === 'bn' ? 'ডিসবার্সমেন্ট পরিমাণ:' : 'Disbursement Amount:'}
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 font-bold text-sm">
                      {sourceCurrency === 'BDT' ? '৳' : '$'}
                    </span>
                    <input
                      type="number"
                      min="1"
                      step="any"
                      value={amountStr}
                      onChange={(e) => setAmountStr(e.target.value)}
                      className="w-full pl-8 pr-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono font-bold text-sm focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                  <div className="flex rounded-xl p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold">
                    <button
                      type="button"
                      onClick={() => setSourceCurrency('BDT')}
                      className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                        sourceCurrency === 'BDT'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      BDT (৳)
                    </button>
                    <button
                      type="button"
                      onClick={() => setSourceCurrency('USD')}
                      className={`px-3 py-1 rounded-lg transition cursor-pointer ${
                        sourceCurrency === 'USD'
                          ? 'bg-indigo-600 text-white shadow-sm'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      USD ($)
                    </button>
                  </div>
                </div>
              </div>

              {/* Error Message */}
              {error && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isExecuting || !addressValidation.valid}
                className="w-full py-3 px-4 rounded-xl bg-gradient-to-r from-blue-600 via-indigo-600 to-teal-500 hover:from-blue-500 hover:to-teal-400 text-white font-extrabold text-sm shadow-xl transition cursor-pointer active:scale-98 disabled:opacity-50 flex items-center justify-center gap-2"
              >
                {isExecuting ? (
                  <>
                    <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
                    <span>{lang === 'bn' ? 'অন-চেইন ট্রান্সফার প্রসেস হচ্ছে...' : 'Executing On-Chain Settlement...'}</span>
                  </>
                ) : (
                  <>
                    <Send className="w-4 h-4" />
                    <span>
                      {lang === 'bn'
                        ? `${quote.netRecipientTokens} ${selectedToken} ডিসবার্স করুন`
                        : `Disburse ${quote.netRecipientTokens} ${selectedToken} (${SUPPORTED_CHAINS[selectedChain]?.name})`}
                    </span>
                  </>
                )}
              </button>
            </form>
          </div>

          {/* Right Summary & Real-time Quote Card */}
          <div className="lg:col-span-5 space-y-5">
            {/* Live Exchange Quote Breakdown */}
            <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  {lang === 'bn' ? 'লাইভ ক্যালকুলেটর ও কোট' : 'Real-Time Quote Summary'}
                </span>
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1">
                  <Sparkles className="w-3.5 h-3.5" /> 1 USD = ৳{quote.exchangeRateBdtPerUsd}
                </span>
              </div>

              {/* Big Recipient Net Tokens */}
              <div className="p-4 rounded-xl bg-gradient-to-br from-blue-50 via-indigo-50/50 to-white dark:from-slate-950 dark:to-slate-900 border border-blue-200 dark:border-blue-900/40 text-center">
                <span className="text-[11px] uppercase tracking-wider font-semibold text-slate-500">
                  {lang === 'bn' ? 'প্রাপক সর্বমোট টোকেন পাবেন' : 'Net Recipient Token Payout'}
                </span>
                <div className="text-3xl font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1">
                  {quote.netRecipientTokens.toLocaleString('en-US', { minimumFractionDigits: 2 })}{' '}
                  <span className="text-xl font-bold">{selectedToken}</span>
                </div>
                <div className="text-[11px] text-slate-500 mt-1">
                  Via {SUPPORTED_CHAINS[selectedChain]?.name} &bull; Instant Finality
                </div>
              </div>

              {/* Fee Breakdown List */}
              <div className="space-y-2 text-xs divide-y divide-slate-100 dark:divide-slate-800/80">
                <div className="flex justify-between pt-1 text-slate-600 dark:text-slate-400">
                  <span>{lang === 'bn' ? 'মোট তহবিল (Gross Amount):' : 'Gross Amount:'}</span>
                  <span className="font-mono font-semibold text-slate-900 dark:text-white">
                    {sourceCurrency === 'BDT' ? `৳${numAmount.toLocaleString()}` : `$${numAmount.toLocaleString()}`}
                  </span>
                </div>
                <div className="flex justify-between pt-2 text-slate-600 dark:text-slate-400">
                  <span>{lang === 'bn' ? 'টোকেন ইকুভ্যালেন্ট:' : 'Gross Token Value:'}</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    {quote.tokenAmount} {selectedToken}
                  </span>
                </div>
                <div className="flex justify-between pt-2 text-slate-600 dark:text-slate-400">
                  <span>{lang === 'bn' ? 'ব্লকচেইন গ্যাস ফি:' : 'Estimated Network Gas:'}</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    ${quote.networkGasUsd} ({SUPPORTED_CHAINS[selectedChain]?.nativeGasCurrency})
                  </span>
                </div>
                <div className="flex justify-between pt-2 text-slate-600 dark:text-slate-400">
                  <span>{lang === 'bn' ? 'ট্রেজারি স্প্রেড (০.৫%):' : 'Treasury Spread (0.5%):'}</span>
                  <span className="font-mono text-slate-800 dark:text-slate-200">
                    ${quote.platformFeeUsd}
                  </span>
                </div>
              </div>

              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-500 flex items-start gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                <span>
                  {lang === 'bn'
                    ? 'প্রতিটি ডিসবার্সমেন্ট স্বয়ংক্রিয়ভাবে লেজারে রেকর্ড হবে এবং অফিসিয়াল ইনভয়েস জেনারেট করা যাবে।'
                    : 'Disbursements are secured with cryptographic idempotency and automatically synced with the ledger.'}
                </span>
              </div>
            </div>

            {/* Execution Success Result Card */}
            {lastResult && (
              <div className="p-5 rounded-2xl bg-emerald-950/80 border-2 border-emerald-500 text-white shadow-2xl space-y-3 animate-in fade-in">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                    <span className="font-extrabold text-sm text-emerald-300">
                      {lang === 'bn' ? 'অন-চেইন ট্রান্সফার সফল হয়েছে!' : 'On-Chain Transfer Successful!'}
                    </span>
                  </div>
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-900 text-emerald-200">
                    Finalized
                  </span>
                </div>

                <div className="p-3 rounded-xl bg-slate-950/90 border border-emerald-800 text-xs font-mono space-y-1.5">
                  <div className="flex justify-between items-center text-slate-400">
                    <span>TxHash:</span>
                    <button
                      onClick={handleCopyHash}
                      className="hover:text-white transition flex items-center gap-1 text-[11px] text-emerald-400 cursor-pointer"
                    >
                      {copiedHash ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedHash ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <div className="text-[11px] text-cyan-300 break-all">
                    {lastResult.txHash}
                  </div>
                  <div className="flex justify-between text-slate-400 text-[10px] pt-1 border-t border-slate-800">
                    <span>Disbursed:</span>
                    <span className="text-white font-bold">{lastResult.tokensDisbursed} {selectedToken}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <a
                    href={lastResult.blockExplorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex-1 flex items-center justify-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold transition shadow"
                  >
                    <span>{lang === 'bn' ? 'এক্সপ্লোরারে দেখুন' : 'View on Explorer'}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>

                  <button
                    type="button"
                    onClick={() => setQrModalTx(lastResult.transaction)}
                    className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    <span>{lang === 'bn' ? 'QR কোড' : 'QR Verify'}</span>
                  </button>

                  {onOpenInvoice && (
                    <button
                      onClick={() => onOpenInvoice(lastResult.transaction)}
                      className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-xs font-semibold transition border border-slate-700 cursor-pointer"
                    >
                      <FileText className="w-3.5 h-3.5 text-indigo-400" />
                      <span>{lang === 'bn' ? 'ইনভয়েস PDF' : 'Invoice PDF'}</span>
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Stable.com Swap Widget Integration */}
      {activeTab === 'SWAP_WIDGET' && (
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                <Globe className="w-5 h-5 text-indigo-500" />
                <span>{lang === 'bn' ? 'Stable.com লাইভ সোয়াপ উইজেট' : 'Stable.com Live Swap & Liquidity Widget'}</span>
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lang === 'bn'
                  ? 'সরাসরি React অ্যাপে স্ট্যাবলকয়েন সোয়াপ ও অন-র‍্যাম্প উইজেট এম্বেড'
                  : 'Embedded non-custodial swap iframe widget powered by Stable.com & Unlimit partner API'}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <a
                href={stableSwapUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md transition"
              >
                <span>{lang === 'bn' ? 'নতুন ট্যাবে খুলুন' : 'Open in New Tab'}</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Widget Container (480px responsive frame) */}
            <div className="lg:col-span-8 flex justify-center">
              <div className="w-full max-w-lg rounded-2xl overflow-hidden border-2 border-indigo-500/30 shadow-2xl bg-slate-950 flex flex-col">
                {/* Simulated Widget Top Bar */}
                <div className="p-3 bg-slate-900 border-b border-slate-800 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2">
                    <span className="w-3 h-3 rounded-full bg-emerald-400" />
                    <span className="font-bold text-white">StableSwap Protocol v1.4</span>
                  </div>
                  <span className="font-mono text-[11px] text-slate-400">Zero Slippage</span>
                </div>

                {/* Interactive Simulated Swap Interface */}
                <div className="p-6 space-y-4">
                  {/* From Token */}
                  <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>You Pay / প্রদান করবেন</span>
                      <span>Balance: 12,450.00 USDC</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <input
                        type="text"
                        defaultValue="1,000.00"
                        className="bg-transparent text-2xl font-black text-white font-mono focus:outline-none w-1/2"
                      />
                      <select
                        value={swapFromToken}
                        onChange={(e) => setSwapFromToken(e.target.value)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold focus:outline-none"
                      >
                        <option value="USDC">USDC (USD Coin)</option>
                        <option value="USDT">USDT (Tether)</option>
                        <option value="USD">USD (Bank EFT)</option>
                        <option value="EURC">EURC (Euro Coin)</option>
                      </select>
                    </div>
                  </div>

                  {/* Switch Button */}
                  <div className="flex justify-center -my-2 relative z-10">
                    <button
                      onClick={() => {
                        const temp = swapFromToken;
                        setSwapFromToken(swapToToken);
                        setSwapToToken(temp);
                      }}
                      className="p-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg transition cursor-pointer"
                    >
                      <ArrowRightLeft className="w-4 h-4" />
                    </button>
                  </div>

                  {/* To Token */}
                  <div className="p-4 rounded-xl bg-slate-900 border border-slate-800 space-y-2">
                    <div className="flex justify-between text-xs text-slate-400">
                      <span>You Receive / আপনি পাবেন</span>
                      <span>Rate: 1.0000 (Pegged)</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <input
                        type="text"
                        readOnly
                        value="999.50"
                        className="bg-transparent text-2xl font-black text-emerald-400 font-mono focus:outline-none w-1/2"
                      />
                      <select
                        value={swapToToken}
                        onChange={(e) => setSwapToToken(e.target.value)}
                        className="px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 text-white text-xs font-bold focus:outline-none"
                      >
                        <option value="PYUSD">PYUSD (PayPal USD)</option>
                        <option value="USDC">USDC (USD Coin)</option>
                        <option value="USDT">USDT (Tether)</option>
                        <option value="DAI">DAI (MakerDAO)</option>
                      </select>
                    </div>
                  </div>

                  {/* Liquidity Routing Info */}
                  <div className="p-3 rounded-lg bg-slate-900/60 border border-slate-800/80 text-[11px] text-slate-400 space-y-1">
                    <div className="flex justify-between">
                      <span>Route:</span>
                      <span className="text-white font-mono">Stable.com Liquidity Pool &bull; Polygon</span>
                    </div>
                    <div className="flex justify-between">
                      <span>Network Cost:</span>
                      <span className="text-emerald-400 font-mono">&lt; $0.01 (Gas Subsidized)</span>
                    </div>
                  </div>

                  {/* Action Button */}
                  <button
                    onClick={() => window.open(stableSwapUrl, '_blank')}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-black text-sm shadow-xl transition cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>{lang === 'bn' ? 'সোয়াপ অর্ডার শুরু করুন' : 'Confirm Swap on Stable.com'}</span>
                    <ArrowUpRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Right Side: QR Code to Launch on Mobile Wallet */}
            <div className="lg:col-span-4 space-y-4">
              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                <span className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  {lang === 'bn' ? 'মোবাইল ওয়ালেটে স্ক্যান করুন' : 'Scan for Mobile Web3 Wallet'}
                </span>
                {widgetQrUrl && (
                  <div className="p-3 bg-white rounded-xl inline-block shadow-md border border-slate-200">
                    <img src={widgetQrUrl} alt="Stable Swap QR" className="w-36 h-36" />
                  </div>
                )}
                <p className="text-[11px] text-slate-500 max-w-xs mx-auto">
                  Scan with MetaMask, Phantom, or Trust Wallet to execute instant mobile swaps.
                </p>
              </div>

              <div className="p-4 rounded-xl bg-blue-50/60 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/40 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
                <span className="font-bold flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-blue-500" />
                  <span>Unlimit &amp; Stable.com Integration</span>
                </span>
                <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  Supports instant off-ramping into international bank accounts in 170+ countries with regulated compliance and AML screening.
                </p>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: Real-Time Market Rates & Spread Monitor */}
      {activeTab === 'RATES' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              USDC / BDT Benchmark
            </span>
            <div className="text-2xl font-black text-slate-900 dark:text-white font-mono mt-1">
              ৳123.50
            </div>
            <span className="text-[10px] text-emerald-500 font-bold flex items-center gap-1 mt-1">
              <TrendingUp className="w-3 h-3" /> +0.12% Interbank Spread
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              USDT (TRC-20) / BDT
            </span>
            <div className="text-2xl font-black text-slate-900 dark:text-white font-mono mt-1">
              ৳123.85
            </div>
            <span className="text-[10px] text-emerald-500 font-bold flex items-center gap-1 mt-1">
              <TrendingUp className="w-3 h-3" /> +0.35% P2P Premium
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Polygon Gas (POL)
            </span>
            <div className="text-2xl font-black text-indigo-600 dark:text-indigo-400 font-mono mt-1">
              32.4 Gwei
            </div>
            <span className="text-[10px] text-slate-400 mt-1 block">
              Average transfer cost: ~$0.02
            </span>
          </div>

          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-md">
            <span className="text-xs font-bold text-slate-500 uppercase tracking-wider block">
              Base L2 Gas (ETH)
            </span>
            <div className="text-2xl font-black text-teal-600 dark:text-teal-400 font-mono mt-1">
              0.004 Gwei
            </div>
            <span className="text-[10px] text-slate-400 mt-1 block">
              Average transfer cost: &lt; $0.01
            </span>
          </div>
        </div>
      )}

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
