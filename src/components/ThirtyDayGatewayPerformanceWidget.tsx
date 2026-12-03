import React, { useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  ComposedChart,
  LineChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ReferenceLine,
} from 'recharts';
import { TrendingUp, ArrowRight } from 'lucide-react';
import { PaymentGateway, Transaction } from '../types';

interface Props {
  transactions: Transaction[];
  lang?: 'en' | 'bn';
  theme?: 'light' | 'dark';
  onNavigateTab?: (tab: string) => void;
}

type WidgetViewMode = 'COMBINED' | 'SUCCESS_RATES';
type GatewayScope = 'ALL' | PaymentGateway;

interface GatewayDayMetrics {
  volumeBdt: number;
  rawUsd: number;
  total: number;
  completed: number;
  failed: number;
  pending: number;
}

interface DailyPerformancePoint {
  dateKey: string;
  label: string;
  bkashVolume: number;
  nagadVolume: number;
  stripeVolume: number;
  totalVolume: number;
  totalCount: number;
  completedCount: number;
  failedCount: number;
  pendingCount: number;
  overallSuccessRate: number | null;
  bkashSuccessRate: number | null;
  nagadSuccessRate: number | null;
  stripeSuccessRate: number | null;
}

interface GatewaySummaryStats {
  gateway: PaymentGateway;
  label: string;
  color: string;
  volumeBdt: number;
  rawUsd: number;
  totalCount: number;
  completedCount: number;
  failedCount: number;
  pendingCount: number;
  successRate: number | null;
}

function toBdtEquivalent(tx: Transaction): number {
  if (tx.currency === 'USD') return tx.amount * 120;
  if (tx.currency === 'EUR') return tx.amount * 130;
  if (tx.currency === 'GBP') return tx.amount * 155;
  return tx.amount;
}

function computeSuccessRate(completed: number, failed: number, pending: number): number | null {
  const terminal = completed + failed;
  if (terminal > 0) {
    return Math.round((completed / terminal) * 1000) / 10;
  }
  if (pending > 0) {
    return 0;
  }
  return null;
}

export const ThirtyDayGatewayPerformanceWidget: React.FC<Props> = ({
  transactions,
  lang = 'en',
  theme = 'light',
  onNavigateTab,
}) => {
  const isLight = theme === 'light';
  const [viewMode, setViewMode] = useState<WidgetViewMode>('COMBINED');
  const [gatewayScope, setGatewayScope] = useState<GatewayScope>('ALL');

  const { dailySeries, gatewaySummaries, overallSummary, hasAny30DayTxns } = useMemo(() => {
    const now = new Date();
    const dayBuckets = new Map<
      string,
      {
        BKASH: GatewayDayMetrics;
        NAGAD: GatewayDayMetrics;
        STRIPE: GatewayDayMetrics;
      }
    >();

    const emptyMetric = (): GatewayDayMetrics => ({
      volumeBdt: 0,
      rawUsd: 0,
      total: 0,
      completed: 0,
      failed: 0,
      pending: 0,
    });

    for (let i = 29; i >= 0; i--) {
      const d = new Date(now);
      d.setDate(d.getDate() - i);
      const dateKey = d.toISOString().slice(0, 10);
      dayBuckets.set(dateKey, {
        BKASH: emptyMetric(),
        NAGAD: emptyMetric(),
        STRIPE: emptyMetric(),
      });
    }

    const totalsByGateway: Record<PaymentGateway, GatewayDayMetrics> = {
      BKASH: emptyMetric(),
      NAGAD: emptyMetric(),
      STRIPE: emptyMetric(),
    };

    let any30d = false;

    transactions.forEach((tx) => {
      const txKey = new Date(tx.createdAt).toISOString().slice(0, 10);
      const bucket = dayBuckets.get(txKey);
      if (!bucket) return;

      any30d = true;
      const dayGw = bucket[tx.gateway];
      const totGw = totalsByGateway[tx.gateway];
      const bdtVal = toBdtEquivalent(tx);

      dayGw.total += 1;
      totGw.total += 1;

      if (tx.status === 'COMPLETED') {
        dayGw.completed += 1;
        totGw.completed += 1;
      } else if (tx.status === 'FAILED' || tx.status === 'REVERSED') {
        dayGw.failed += 1;
        totGw.failed += 1;
      } else {
        dayGw.pending += 1;
        totGw.pending += 1;
      }

      if (tx.status !== 'FAILED' && tx.status !== 'REVERSED') {
        dayGw.volumeBdt += bdtVal;
        totGw.volumeBdt += bdtVal;
        if (tx.currency === 'USD') {
          dayGw.rawUsd += tx.amount;
          totGw.rawUsd += tx.amount;
        }
      }
    });

    const series: DailyPerformancePoint[] = [];

    dayBuckets.forEach((bucket, dateKey) => {
      const d = new Date(`${dateKey}T00:00:00`);
      const label = d.toLocaleDateString(lang === 'bn' ? 'bn-BD' : 'en-US', {
        month: 'short',
        day: 'numeric',
      });

      const bk = bucket.BKASH;
      const ng = bucket.NAGAD;
      const st = bucket.STRIPE;

      const scopedCompleted =
        gatewayScope === 'ALL'
          ? bk.completed + ng.completed + st.completed
          : bucket[gatewayScope].completed;
      const scopedFailed =
        gatewayScope === 'ALL'
          ? bk.failed + ng.failed + st.failed
          : bucket[gatewayScope].failed;
      const scopedPending =
        gatewayScope === 'ALL'
          ? bk.pending + ng.pending + st.pending
          : bucket[gatewayScope].pending;
      const scopedTotal =
        gatewayScope === 'ALL'
          ? bk.total + ng.total + st.total
          : bucket[gatewayScope].total;

      const scopedVolume =
        gatewayScope === 'ALL'
          ? bk.volumeBdt + ng.volumeBdt + st.volumeBdt
          : bucket[gatewayScope].volumeBdt;

      series.push({
        dateKey,
        label,
        bkashVolume: Math.round(bk.volumeBdt),
        nagadVolume: Math.round(ng.volumeBdt),
        stripeVolume: Math.round(st.volumeBdt),
        totalVolume: Math.round(scopedVolume),
        totalCount: scopedTotal,
        completedCount: scopedCompleted,
        failedCount: scopedFailed,
        pendingCount: scopedPending,
        overallSuccessRate: computeSuccessRate(scopedCompleted, scopedFailed, scopedPending),
        bkashSuccessRate: computeSuccessRate(bk.completed, bk.failed, bk.pending),
        nagadSuccessRate: computeSuccessRate(ng.completed, ng.failed, ng.pending),
        stripeSuccessRate: computeSuccessRate(st.completed, st.failed, st.pending),
      });
    });

    const summaries: GatewaySummaryStats[] = [
      {
        gateway: 'BKASH',
        label: 'bKash',
        color: '#e11d48',
        volumeBdt: Math.round(totalsByGateway.BKASH.volumeBdt),
        rawUsd: 0,
        totalCount: totalsByGateway.BKASH.total,
        completedCount: totalsByGateway.BKASH.completed,
        failedCount: totalsByGateway.BKASH.failed,
        pendingCount: totalsByGateway.BKASH.pending,
        successRate: computeSuccessRate(
          totalsByGateway.BKASH.completed,
          totalsByGateway.BKASH.failed,
          totalsByGateway.BKASH.pending
        ),
      },
      {
        gateway: 'NAGAD',
        label: 'Nagad',
        color: '#f97316',
        volumeBdt: Math.round(totalsByGateway.NAGAD.volumeBdt),
        rawUsd: 0,
        totalCount: totalsByGateway.NAGAD.total,
        completedCount: totalsByGateway.NAGAD.completed,
        failedCount: totalsByGateway.NAGAD.failed,
        pendingCount: totalsByGateway.NAGAD.pending,
        successRate: computeSuccessRate(
          totalsByGateway.NAGAD.completed,
          totalsByGateway.NAGAD.failed,
          totalsByGateway.NAGAD.pending
        ),
      },
      {
        gateway: 'STRIPE',
        label: 'Stripe',
        color: '#6366f1',
        volumeBdt: Math.round(totalsByGateway.STRIPE.volumeBdt),
        rawUsd: Math.round(totalsByGateway.STRIPE.rawUsd * 100) / 100,
        totalCount: totalsByGateway.STRIPE.total,
        completedCount: totalsByGateway.STRIPE.completed,
        failedCount: totalsByGateway.STRIPE.failed,
        pendingCount: totalsByGateway.STRIPE.pending,
        successRate: computeSuccessRate(
          totalsByGateway.STRIPE.completed,
          totalsByGateway.STRIPE.failed,
          totalsByGateway.STRIPE.pending
        ),
      },
    ];

    const totalCompleted =
      totalsByGateway.BKASH.completed +
      totalsByGateway.NAGAD.completed +
      totalsByGateway.STRIPE.completed;
    const totalFailed =
      totalsByGateway.BKASH.failed + totalsByGateway.NAGAD.failed + totalsByGateway.STRIPE.failed;
    const totalPending =
      totalsByGateway.BKASH.pending + totalsByGateway.NAGAD.pending + totalsByGateway.STRIPE.pending;
    const totalVolumeBdt =
      totalsByGateway.BKASH.volumeBdt +
      totalsByGateway.NAGAD.volumeBdt +
      totalsByGateway.STRIPE.volumeBdt;

    return {
      dailySeries: series,
      gatewaySummaries: summaries,
      overallSummary: {
        totalVolumeBdt: Math.round(totalVolumeBdt),
        totalCount:
          totalsByGateway.BKASH.total + totalsByGateway.NAGAD.total + totalsByGateway.STRIPE.total,
        completedCount: totalCompleted,
        failedCount: totalFailed,
        pendingCount: totalPending,
        successRate: computeSuccessRate(totalCompleted, totalFailed, totalPending),
      },
      hasAny30DayTxns: any30d,
    };
  }, [transactions, gatewayScope, lang]);

  const activeScopeColor =
    gatewayScope === 'BKASH'
      ? '#e11d48'
      : gatewayScope === 'NAGAD'
      ? '#f97316'
      : gatewayScope === 'STRIPE'
      ? '#6366f1'
      : '#10b981';

  const CustomTooltip = ({ active, payload }: any) => {
    if (!active || !payload || !payload.length) return null;
    const point = payload[0]?.payload as DailyPerformancePoint | undefined;
    if (!point) return null;

    return (
      <div
        className={`p-3.5 rounded-xl border shadow-xl text-xs min-w-[235px] space-y-2 ${
          isLight
            ? 'bg-white border-slate-200 text-slate-900'
            : 'bg-slate-950 border-slate-700 text-slate-100'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-1.5">
          <span className="font-semibold">{point.label}</span>
          <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
            {point.dateKey}
          </span>
        </div>

        <div className="space-y-1">
          {(gatewayScope === 'ALL' || gatewayScope === 'BKASH') && (
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2 h-2 rounded-xs bg-rose-600" />
                bKash
              </span>
              <span className="font-mono tabular-nums font-semibold">
                ৳{point.bkashVolume.toLocaleString('en-US')}
                {point.bkashSuccessRate !== null ? ` · ${point.bkashSuccessRate.toFixed(1)}%` : ''}
              </span>
            </div>
          )}

          {(gatewayScope === 'ALL' || gatewayScope === 'NAGAD') && (
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2 h-2 rounded-xs bg-orange-500" />
                Nagad
              </span>
              <span className="font-mono tabular-nums font-semibold">
                ৳{point.nagadVolume.toLocaleString('en-US')}
                {point.nagadSuccessRate !== null ? ` · ${point.nagadSuccessRate.toFixed(1)}%` : ''}
              </span>
            </div>
          )}

          {(gatewayScope === 'ALL' || gatewayScope === 'STRIPE') && (
            <div className="flex items-center justify-between gap-4">
              <span className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                <span className="w-2 h-2 rounded-xs bg-indigo-500" />
                Stripe
              </span>
              <span className="font-mono tabular-nums font-semibold">
                ৳{point.stripeVolume.toLocaleString('en-US')}
                {point.stripeSuccessRate !== null ? ` · ${point.stripeSuccessRate.toFixed(1)}%` : ''}
              </span>
            </div>
          )}
        </div>

        <div className="border-t border-slate-200 dark:border-slate-800 pt-1.5 space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'দৈনিক মোট ভলিউম' : 'Day Volume'}
            </span>
            <span className="font-mono tabular-nums font-bold">
              ৳{point.totalVolume.toLocaleString('en-US')}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-slate-500 dark:text-slate-400">
              {lang === 'bn' ? 'সফলতার হার' : 'Success Rate'}
            </span>
            <span
              className={`font-mono tabular-nums font-bold ${
                point.overallSuccessRate === null
                  ? 'text-slate-400'
                  : point.overallSuccessRate >= 95
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : point.overallSuccessRate >= 80
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {point.overallSuccessRate !== null
                ? `${point.overallSuccessRate.toFixed(1)}%`
                : lang === 'bn'
                ? 'লেনদেন নেই'
                : 'No traffic'}
            </span>
          </div>
          {point.totalCount > 0 && (
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center justify-between">
              <span>{point.totalCount} txns</span>
              <span>
                {point.completedCount} ok · {point.pendingCount} pending · {point.failedCount} failed
              </span>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <section
      aria-label="30-Day Transaction Volume and Gateway Success Rates"
      className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-6"
    >
      {/* Header & Controls */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <div className="flex items-center gap-2.5">
            <TrendingUp className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
            <h3 className="text-base font-bold text-slate-900 dark:text-white tracking-tight">
              {lang === 'bn'
                ? '৩০ দিনের লেনদেন ভলিউম ও গেটওয়ে সফলতার হার'
                : '30-Day Transaction Volume & Gateway Success Rates'}
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-1.5">
            <span>{lang === 'bn' ? 'গত ৩০ দিনের সময়কাল' : 'Rolling 30-day window'}</span>
            <span aria-hidden="true">·</span>
            <span>{lang === 'bn' ? 'বিকাশ, নগদ ও স্ট্রাইপ' : 'bKash, Nagad & Stripe'}</span>
            <span aria-hidden="true">·</span>
            <span>{lang === 'bn' ? 'BDT সমতুল্য স্কেলে' : 'Normalized to BDT'}</span>
          </p>
        </div>

        {/* Interactive Controls */}
        <div className="flex flex-wrap items-center gap-2">
          {/* View Mode Segmented Control */}
          <div
            role="group"
            aria-label="Chart metric view"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
          >
            <button
              type="button"
              onClick={() => setViewMode('COMBINED')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'COMBINED'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'bn' ? 'ভলিউম ও সফলতা' : 'Volume & Success'}
            </button>
            <button
              type="button"
              onClick={() => setViewMode('SUCCESS_RATES')}
              className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                viewMode === 'SUCCESS_RATES'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {lang === 'bn' ? 'গেটওয়ে তুলনা (%)' : 'Gateway Success (%)'}
            </button>
          </div>

          {/* Gateway Filter Segmented Control */}
          <div
            role="group"
            aria-label="Filter by payment gateway"
            className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
          >
            {(
              [
                { id: 'ALL', label: lang === 'bn' ? 'সব' : 'All' },
                { id: 'BKASH', label: 'bKash' },
                { id: 'NAGAD', label: 'Nagad' },
                { id: 'STRIPE', label: 'Stripe' },
              ] as { id: GatewayScope; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setGatewayScope(opt.id)}
                className={`px-2.5 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  gatewayScope === opt.id
                    ? 'bg-indigo-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 30-Day Overall & Per-Gateway Summary Strip (Flat, no nested card borders) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-1">
          <div className="text-xs font-medium text-slate-500 dark:text-slate-400">
            {lang === 'bn' ? '৩০ দিনের মোট ভলিউম' : '30-Day Volume'}
          </div>
          <div className="text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-white">
            ৳{overallSummary.totalVolumeBdt.toLocaleString('en-US')}
          </div>
          <div className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {overallSummary.successRate !== null
              ? `${overallSummary.successRate.toFixed(1)}% overall success · ${overallSummary.totalCount} txns`
              : `${overallSummary.totalCount} txns`}
          </div>
        </div>

        {gatewaySummaries.map((gw) => (
          <div key={gw.gateway} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <span
                  className="w-2 h-2 rounded-xs inline-block"
                  style={{ backgroundColor: gw.color }}
                />
                {gw.label}
              </span>
              <span
                className={`font-mono tabular-nums font-bold ${
                  gw.successRate === null
                    ? 'text-slate-400'
                    : gw.successRate >= 95
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : gw.successRate >= 80
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {gw.successRate !== null ? `${gw.successRate.toFixed(1)}%` : '—'}
              </span>
            </div>
            <div className="text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-white">
              ৳{gw.volumeBdt.toLocaleString('en-US')}
              {gw.gateway === 'STRIPE' && gw.rawUsd > 0 && (
                <span className="text-xs font-normal text-slate-500 dark:text-slate-400 ml-1.5">
                  (${gw.rawUsd.toLocaleString('en-US')})
                </span>
              )}
            </div>
            <div className="w-full h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${gw.successRate ?? 0}%`,
                  backgroundColor: gw.color,
                }}
              />
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {gw.completedCount} ok · {gw.pendingCount} pending · {gw.failedCount} failed
            </div>
          </div>
        ))}
      </div>

      {/* Main Chart Viewport or Empty State */}
      {!hasAny30DayTxns ? (
        <div className="py-12 text-center space-y-3">
          <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
            {lang === 'bn'
              ? 'গত ৩০ দিনে কোনো লেনদেন রেকর্ড করা হয়নি।'
              : 'No transactions recorded in the last 30 days.'}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {lang === 'bn'
              ? 'নতুন ডিসবার্সমেন্ট পাঠালে এখানে ভলিউম এবং গেটওয়ে সফলতার হার প্রদর্শিত হবে।'
              : 'Transaction volume bars and gateway success curves will appear here once payouts run.'}
          </p>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('disbursement')}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold transition cursor-pointer"
            >
              <span>{lang === 'bn' ? 'প্রথম পেআউট পাঠান' : 'Create Disbursement'}</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Clean Inline Chart Key */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              {(gatewayScope === 'ALL' || gatewayScope === 'BKASH') && (
                <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-rose-600 inline-block" />
                  bKash
                </span>
              )}
              {(gatewayScope === 'ALL' || gatewayScope === 'NAGAD') && (
                <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-orange-500 inline-block" />
                  Nagad
                </span>
              )}
              {(gatewayScope === 'ALL' || gatewayScope === 'STRIPE') && (
                <span className="flex items-center gap-1.5 font-medium text-slate-700 dark:text-slate-300">
                  <span className="w-2.5 h-2.5 rounded-xs bg-indigo-500 inline-block" />
                  Stripe
                </span>
              )}
              {viewMode === 'COMBINED' && (
                <span className="flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-400">
                  <span
                    className="w-3 h-0.5 inline-block"
                    style={{ backgroundColor: activeScopeColor }}
                  />
                  {lang === 'bn' ? 'সফলতার হার (%)' : 'Success Rate (%)'}
                </span>
              )}
              <span className="font-mono text-[11px]">95% Target SLA</span>
            </div>

            <div className="text-[11px] font-mono tabular-nums">
              {viewMode === 'COMBINED'
                ? lang === 'bn'
                  ? 'বামে ভলিউম (৳) · ডানে সফলতা (%)'
                  : 'Left: Volume (৳) · Right: Success (%)'
                : lang === 'bn'
                ? 'দৈনিক গেটওয়ে সফলতার হার (%)'
                : 'Daily Gateway Success Rate (%)'}
            </div>
          </div>

          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              {viewMode === 'COMBINED' ? (
                <ComposedChart
                  data={dailySeries}
                  margin={{ top: 10, right: 8, left: 0, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isLight ? '#e2e8f0' : '#1e293b'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    stroke={isLight ? '#64748b' : '#94a3b8'}
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: isLight ? '#cbd5e1' : '#334155' }}
                    minTickGap={18}
                  />
                  <YAxis
                    yAxisId="volume"
                    orientation="left"
                    stroke={isLight ? '#64748b' : '#94a3b8'}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    tickFormatter={(val) =>
                      val >= 1000 ? `৳${(val / 1000).toFixed(0)}k` : `৳${val}`
                    }
                  />
                  <YAxis
                    yAxisId="rate"
                    orientation="right"
                    stroke="#10b981"
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 95, 100]}
                    tickFormatter={(val) => `${val}%`}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <ReferenceLine
                    yAxisId="rate"
                    y={95}
                    stroke="#059669"
                    strokeDasharray="4 4"
                    strokeWidth={1}
                  />

                  {(gatewayScope === 'ALL' || gatewayScope === 'BKASH') && (
                    <Bar
                      yAxisId="volume"
                      dataKey="bkashVolume"
                      name="bKash"
                      stackId="vol"
                      fill="#e11d48"
                      radius={gatewayScope === 'BKASH' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      maxBarSize={24}
                    />
                  )}
                  {(gatewayScope === 'ALL' || gatewayScope === 'NAGAD') && (
                    <Bar
                      yAxisId="volume"
                      dataKey="nagadVolume"
                      name="Nagad"
                      stackId="vol"
                      fill="#f97316"
                      radius={gatewayScope === 'NAGAD' ? [4, 4, 0, 0] : [0, 0, 0, 0]}
                      maxBarSize={24}
                    />
                  )}
                  {(gatewayScope === 'ALL' || gatewayScope === 'STRIPE') && (
                    <Bar
                      yAxisId="volume"
                      dataKey="stripeVolume"
                      name="Stripe"
                      stackId="vol"
                      fill="#6366f1"
                      radius={[4, 4, 0, 0]}
                      maxBarSize={24}
                    />
                  )}

                  <Line
                    yAxisId="rate"
                    type="monotone"
                    dataKey="overallSuccessRate"
                    name="Success Rate (%)"
                    stroke={activeScopeColor}
                    strokeWidth={2.5}
                    connectNulls={true}
                    dot={{ r: 3, fill: activeScopeColor, strokeWidth: 0 }}
                    activeDot={{ r: 5, stroke: '#ffffff', strokeWidth: 2 }}
                  />
                </ComposedChart>
              ) : (
                <LineChart
                  data={dailySeries}
                  margin={{ top: 10, right: 12, left: 0, bottom: 4 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    stroke={isLight ? '#e2e8f0' : '#1e293b'}
                    vertical={false}
                  />
                  <XAxis
                    dataKey="label"
                    stroke={isLight ? '#64748b' : '#94a3b8'}
                    fontSize={11}
                    tickLine={false}
                    axisLine={{ stroke: isLight ? '#cbd5e1' : '#334155' }}
                    minTickGap={18}
                  />
                  <YAxis
                    stroke={isLight ? '#64748b' : '#94a3b8'}
                    fontSize={11}
                    tickLine={false}
                    axisLine={false}
                    domain={[0, 100]}
                    ticks={[0, 25, 50, 75, 95, 100]}
                    tickFormatter={(val) => `${val}%`}
                  />
                  <Tooltip content={<CustomTooltip />} />
                  <ReferenceLine
                    y={95}
                    stroke="#059669"
                    strokeDasharray="4 4"
                    strokeWidth={1}
                  />

                  {(gatewayScope === 'ALL' || gatewayScope === 'BKASH') && (
                    <Line
                      type="monotone"
                      dataKey="bkashSuccessRate"
                      name="bKash Success %"
                      stroke="#e11d48"
                      strokeWidth={2.5}
                      connectNulls={true}
                      dot={{ r: 3, fill: '#e11d48', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                  {(gatewayScope === 'ALL' || gatewayScope === 'NAGAD') && (
                    <Line
                      type="monotone"
                      dataKey="nagadSuccessRate"
                      name="Nagad Success %"
                      stroke="#f97316"
                      strokeWidth={2.5}
                      connectNulls={true}
                      dot={{ r: 3, fill: '#f97316', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                  {(gatewayScope === 'ALL' || gatewayScope === 'STRIPE') && (
                    <Line
                      type="monotone"
                      dataKey="stripeSuccessRate"
                      name="Stripe Success %"
                      stroke="#6366f1"
                      strokeWidth={2.5}
                      connectNulls={true}
                      dot={{ r: 3, fill: '#6366f1', strokeWidth: 0 }}
                      activeDot={{ r: 5 }}
                    />
                  )}
                </LineChart>
              )}
            </ResponsiveContainer>
          </div>
        </div>
      )}
    </section>
  );
};
