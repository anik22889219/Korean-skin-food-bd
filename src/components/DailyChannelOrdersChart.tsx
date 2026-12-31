import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertCircle,
  RefreshCw,
  Store,
  X,
} from 'lucide-react';
import {
  DailyChannelBucket,
  DailyOrdersRange,
  OrderChannelKey,
  useDailyChannelOrders,
} from '../hooks/useDailyChannelOrders';

type MetricMode = 'count' | 'amount';

interface ChannelMeta {
  key: OrderChannelKey;
  label: string;
  shortLabel: string;
  color: string;
  dotClass: string;
  textClass: string;
}

const CHANNELS: ChannelMeta[] = [
  {
    key: 'wholesale',
    label: 'Wholesale',
    shortLabel: 'B2B',
    color: '#4F46E5',
    dotClass: 'bg-indigo-600',
    textClass: 'text-indigo-700',
  },
  {
    key: 'pos',
    label: 'POS',
    shortLabel: 'In-Store',
    color: '#0D9488',
    dotClass: 'bg-teal-600',
    textClass: 'text-teal-700',
  },
  {
    key: 'website',
    label: 'Website',
    shortLabel: 'Online',
    color: '#E11D48',
    dotClass: 'bg-rose-600',
    textClass: 'text-rose-700',
  },
];

const RANGE_OPTIONS: { value: DailyOrdersRange; label: string }[] = [
  { value: 7, label: '7D' },
  { value: 14, label: '14D' },
  { value: 30, label: '30D' },
];

function formatBDT(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.round(amount) : 0;
  return `৳${safe.toLocaleString('en-IN')}`;
}

function formatCompactBDT(value: number): string {
  if (!Number.isFinite(value) || value === 0) return '৳0';
  if (value >= 100_000) {
    const lakhs = value / 100_000;
    return `৳${lakhs >= 10 ? Math.round(lakhs) : lakhs.toFixed(1)}L`;
  }
  if (value >= 1_000) {
    const thousands = value / 1_000;
    return `৳${thousands >= 10 ? Math.round(thousands) : thousands.toFixed(1)}k`;
  }
  return `৳${Math.round(value)}`;
}

function formatOrderLabel(count: number): string {
  return `${count} ${count === 1 ? 'order' : 'orders'}`;
}

interface CustomTooltipProps {
  active?: boolean;
  payload?: Array<{ payload?: DailyChannelBucket }>;
  visibleChannels: Record<OrderChannelKey, boolean>;
}

const DailyOrdersTooltip: React.FC<CustomTooltipProps> = ({
  active,
  payload,
  visibleChannels,
}) => {
  if (!active || !payload || payload.length === 0) return null;
  const bucket = payload[0]?.payload;
  if (!bucket) return null;

  const activeTotalCount =
    (visibleChannels.wholesale ? bucket.wholesaleCount : 0) +
    (visibleChannels.pos ? bucket.posCount : 0) +
    (visibleChannels.website ? bucket.websiteCount : 0);

  const activeTotalAmount =
    (visibleChannels.wholesale ? bucket.wholesaleAmount : 0) +
    (visibleChannels.pos ? bucket.posAmount : 0) +
    (visibleChannels.website ? bucket.websiteAmount : 0);

  const allChannelsVisible =
    visibleChannels.wholesale && visibleChannels.pos && visibleChannels.website;

  const rows = [
    {
      key: 'wholesale' as OrderChannelKey,
      label: 'Wholesale',
      dotClass: 'bg-indigo-600',
      count: bucket.wholesaleCount,
      amount: bucket.wholesaleAmount,
      visible: visibleChannels.wholesale,
    },
    {
      key: 'pos' as OrderChannelKey,
      label: 'POS',
      dotClass: 'bg-teal-600',
      count: bucket.posCount,
      amount: bucket.posAmount,
      visible: visibleChannels.pos,
    },
    {
      key: 'website' as OrderChannelKey,
      label: 'Website',
      dotClass: 'bg-rose-600',
      count: bucket.websiteCount,
      amount: bucket.websiteAmount,
      visible: visibleChannels.website,
    },
  ];

  return (
    <div className="min-w-[232px] max-w-[280px] rounded-2xl border border-slate-200 bg-white/98 p-3.5 shadow-xl shadow-slate-900/10 backdrop-blur-sm">
      <div className="mb-2.5 flex items-center justify-between gap-3 border-b border-slate-100 pb-2">
        <span className="text-xs font-bold text-slate-900">{bucket.fullDateLabel}</span>
      </div>

      <div className="space-y-2">
        {rows.map((row) => (
          <div
            key={row.key}
            className={`flex items-center justify-between gap-3 text-xs ${
              row.visible ? 'text-slate-800' : 'text-slate-400 opacity-55'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${row.dotClass}`} />
              <span className="font-semibold truncate">{row.label}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0 tabular-nums">
              <span className="text-[11px] font-medium text-slate-500">
                {formatOrderLabel(row.count)}
              </span>
              <span className="text-slate-300" aria-hidden="true">·</span>
              <span className="font-bold text-slate-900">{formatBDT(row.amount)}</span>
            </div>
          </div>
        ))}
      </div>

      <div className="mt-2.5 flex items-center justify-between gap-3 border-t border-slate-200/80 pt-2.5 text-xs tabular-nums">
        <span className="font-bold text-slate-900">
          {allChannelsVisible ? 'Daily Total' : 'Selected Total'}
        </span>
        <div className="flex items-center gap-2">
          <span className="font-semibold text-slate-600">
            {formatOrderLabel(activeTotalCount)}
          </span>
          <span className="text-slate-300" aria-hidden="true">·</span>
          <span className="font-extrabold text-slate-950">{formatBDT(activeTotalAmount)}</span>
        </div>
      </div>
    </div>
  );
};

export const DailyChannelOrdersChart: React.FC = () => {
  const navigate = useNavigate();
  const [rangeDays, setRangeDays] = useState<DailyOrdersRange>(7);
  const [metricMode, setMetricMode] = useState<MetricMode>('count');
  const [visibleChannels, setVisibleChannels] = useState<Record<OrderChannelKey, boolean>>({
    wholesale: true,
    pos: true,
    website: true,
  });
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);

  const {
    dailyData,
    totals,
    isLoading,
    isFetching,
    isError,
    errorMessage,
    refetch,
  } = useDailyChannelOrders(rangeDays);

  // Clear pinned mobile day when date range changes
  useEffect(() => {
    setSelectedDayKey(null);
  }, [rangeDays]);

  const toggleChannel = (key: OrderChannelKey) => {
    setVisibleChannels((prev) => {
      const enabledCount = Object.values(prev).filter(Boolean).length;
      if (prev[key] && enabledCount <= 1) {
        // Keep at least one channel visible
        return prev;
      }
      return { ...prev, [key]: !prev[key] };
    });
  };

  const allChannelsVisible =
    visibleChannels.wholesale && visibleChannels.pos && visibleChannels.website;

  const activePeriodCount =
    (visibleChannels.wholesale ? totals.wholesaleCount : 0) +
    (visibleChannels.pos ? totals.posCount : 0) +
    (visibleChannels.website ? totals.websiteCount : 0);

  const activePeriodAmount =
    (visibleChannels.wholesale ? totals.wholesaleAmount : 0) +
    (visibleChannels.pos ? totals.posAmount : 0) +
    (visibleChannels.website ? totals.websiteAmount : 0);

  const hasAnyOrdersInPeriod = totals.totalCount > 0;

  // Determine topmost visible bar in stack so rounded corners only apply to the top cap
  const topVisibleChannel: OrderChannelKey = useMemo(() => {
    if (visibleChannels.website) return 'website';
    if (visibleChannels.pos) return 'pos';
    return 'wholesale';
  }, [visibleChannels]);

  const selectedDayBucket = useMemo(() => {
    if (!selectedDayKey) return null;
    return dailyData.find((d) => d.dateKey === selectedDayKey) || null;
  }, [dailyData, selectedDayKey]);

  const handleBarSelect = (data: any) => {
    const key = data?.dateKey || data?.payload?.dateKey;
    if (typeof key === 'string') {
      setSelectedDayKey((prev) => (prev === key ? null : key));
    }
  };

  const channelSummaryItems = [
    {
      ...CHANNELS[0],
      count: totals.wholesaleCount,
      amount: totals.wholesaleAmount,
      enabled: visibleChannels.wholesale,
    },
    {
      ...CHANNELS[1],
      count: totals.posCount,
      amount: totals.posAmount,
      enabled: visibleChannels.pos,
    },
    {
      ...CHANNELS[2],
      count: totals.websiteCount,
      amount: totals.websiteAmount,
      enabled: visibleChannels.website,
    },
  ];

  return (
    <section
      aria-label="Daily orders by channel"
      className="rounded-3xl border border-slate-200/90 bg-white p-4 sm:p-6"
    >
      {/* Top Header & Controls */}
      <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
            Daily Orders Overview
          </h1>
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
            <span>Last {rangeDays} days</span>
            <span aria-hidden="true">·</span>
            <span>Wholesale, POS &amp; Website</span>
            <span aria-hidden="true">·</span>
            <span>Cancelled excluded</span>
          </div>
        </div>

        {/* Interactive Controls Toolbar */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          {/* Date Range Segmented Control */}
          <div
            role="group"
            aria-label="Date range"
            className="inline-flex items-center rounded-xl bg-slate-100 p-1"
          >
            {RANGE_OPTIONS.map((opt) => {
              const active = rangeDays === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => setRangeDays(opt.value)}
                  className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                    active
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {/* Metric Segmented Control */}
          <div
            role="group"
            aria-label="Chart metric"
            className="inline-flex items-center rounded-xl bg-slate-100 p-1"
          >
            <button
              type="button"
              onClick={() => setMetricMode('count')}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                metricMode === 'count'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Orders
            </button>
            <button
              type="button"
              onClick={() => setMetricMode('amount')}
              className={`min-h-[32px] rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
                metricMode === 'amount'
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Amount ৳
            </button>
          </div>

          {/* Refresh Button */}
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching}
            aria-label="Refresh daily orders"
            title="Refresh daily orders"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 disabled:opacity-60 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <RefreshCw size={15} className={isFetching ? 'animate-spin' : ''} />
          </button>

          {/* Compact Storefront Utility Action */}
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 text-xs font-semibold text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900 whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900"
          >
            <Store size={14} className="text-rose-600" />
            <span>Storefront</span>
          </button>
        </div>
      </div>

      {/* Period Summary KPI Strip (Flat hairline dividers, clickable channel toggles) */}
      <div className="mt-4 grid grid-cols-2 border-y border-slate-100 py-3.5 sm:mt-5 md:grid-cols-4 md:divide-x md:divide-slate-100">
        {/* Combined Total */}
        <div className="pb-3 pr-3 md:pb-0 md:pr-5">
          <div className="text-xs font-medium text-slate-500">
            {allChannelsVisible ? `Total (${rangeDays}d)` : `Filtered (${rangeDays}d)`}
          </div>
          {isLoading ? (
            <div className="mt-1.5 space-y-1.5">
              <div className="h-6 w-20 animate-pulse rounded bg-slate-100" />
              <div className="h-3.5 w-24 animate-pulse rounded bg-slate-100" />
            </div>
          ) : (
            <>
              <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-xl font-extrabold tracking-tight text-slate-950 sm:text-2xl">
                  {activePeriodCount.toLocaleString('en-IN')}
                </span>
                <span className="text-xs font-medium text-slate-500">
                  {activePeriodCount === 1 ? 'order' : 'orders'}
                </span>
              </div>
              <div className="mt-0.5 text-xs font-semibold text-slate-600 tabular-nums">
                {formatBDT(activePeriodAmount)}
              </div>
            </>
          )}
        </div>

        {/* Channel Breakdown Filter Controls */}
        {channelSummaryItems.map((ch, idx) => (
          <button
            key={ch.key}
            type="button"
            onClick={() => toggleChannel(ch.key)}
            aria-pressed={ch.enabled}
            className={`group text-left transition-opacity focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900 ${
              idx === 0 ? 'pb-3 pl-3 md:pb-0 md:px-5' : ''
            } ${idx === 1 ? 'border-t border-slate-100 pt-3 pr-3 md:border-t-0 md:pt-0 md:px-5' : ''} ${
              idx === 2 ? 'border-t border-slate-100 pt-3 pl-3 md:border-t-0 md:pt-0 md:pl-5' : ''
            } ${ch.enabled ? 'opacity-100' : 'opacity-40 hover:opacity-65'}`}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-2 text-xs font-semibold text-slate-700 group-hover:text-slate-950">
                <span className={`h-2.5 w-2.5 shrink-0 rounded-[3px] ${ch.dotClass}`} />
                <span>{ch.label}</span>
                <span className="hidden text-[11px] font-normal text-slate-400 xl:inline">
                  · {ch.shortLabel}
                </span>
              </span>
              <span className="text-[11px] font-medium text-slate-400">
                {ch.enabled ? 'On' : 'Off'}
              </span>
            </div>

            {isLoading ? (
              <div className="mt-1.5 space-y-1.5">
                <div className="h-6 w-16 animate-pulse rounded bg-slate-100" />
                <div className="h-3.5 w-20 animate-pulse rounded bg-slate-100" />
              </div>
            ) : (
              <>
                <div className="mt-1 flex items-baseline gap-1.5 tabular-nums">
                  <span className="text-lg font-extrabold tracking-tight text-slate-900 sm:text-xl">
                    {ch.count.toLocaleString('en-IN')}
                  </span>
                  <span className="text-xs font-medium text-slate-500">
                    {ch.count === 1 ? 'order' : 'orders'}
                  </span>
                </div>
                <div className="mt-0.5 text-xs font-semibold text-slate-600 tabular-nums">
                  {formatBDT(ch.amount)}
                </div>
              </>
            )}
          </button>
        ))}
      </div>

      {/* Main Chart Viewport */}
      <div className="relative mt-4 sm:mt-5">
        {isError ? (
          <div className="flex h-[240px] flex-col items-center justify-center rounded-2xl border border-rose-100 bg-rose-50/40 px-4 text-center sm:h-[280px]">
            <AlertCircle size={22} className="text-rose-600" />
            <p className="mt-2 text-sm font-bold text-slate-900">
              Could not load daily orders
            </p>
            <p className="mt-1 max-w-md text-xs text-slate-600">
              {errorMessage || 'Please check your connection or permissions and try again.'}
            </p>
            <button
              type="button"
              onClick={() => refetch()}
              className="mt-3.5 inline-flex min-h-[40px] items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
            >
              <RefreshCw size={13} />
              <span>Retry</span>
            </button>
          </div>
        ) : isLoading ? (
          <div
            aria-label="Loading daily orders chart"
            className="flex h-[240px] items-end justify-between gap-2 px-2 pb-6 pt-8 sm:h-[280px] sm:gap-3"
          >
            {Array.from({ length: rangeDays === 7 ? 7 : 10 }).map((_, i) => (
              <div key={i} className="flex h-full flex-1 flex-col justify-end gap-1.5">
                <div
                  className="w-full animate-pulse rounded-t-md bg-slate-100"
                  style={{ height: `${28 + ((i * 23) % 58)}%` }}
                />
                <div className="mx-auto h-2.5 w-8 animate-pulse rounded bg-slate-100" />
              </div>
            ))}
          </div>
        ) : (
          <div className="relative">
            <div className={rangeDays === 30 ? 'overflow-x-auto pb-1 -mx-1 px-1' : ''}>
              <div
                className={
                  rangeDays === 30
                    ? 'h-[240px] min-w-[680px] sm:h-[280px] sm:min-w-0'
                    : 'h-[240px] w-full sm:h-[280px]'
                }
              >
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={dailyData}
                    margin={{ top: 10, right: 8, left: metricMode === 'amount' ? 0 : -14, bottom: 2 }}
                    barCategoryGap={rangeDays === 7 ? '28%' : rangeDays === 14 ? '22%' : '18%'}
                  >
                    <CartesianGrid
                      stroke="#E2E8F0"
                      strokeDasharray="3 3"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="shortLabel"
                      axisLine={false}
                      tickLine={false}
                      tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                      dy={6}
                      interval={rangeDays === 14 ? 'preserveStartEnd' : 0}
                      minTickGap={rangeDays === 30 ? 12 : 6}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      allowDecimals={false}
                      width={metricMode === 'amount' ? 54 : 38}
                      tick={{ fill: '#64748B', fontSize: 11, fontWeight: 500 }}
                      tickFormatter={(val: number) =>
                        metricMode === 'amount' ? formatCompactBDT(val) : String(val)
                      }
                    />
                    <Tooltip
                      cursor={{ fill: 'rgba(15, 23, 42, 0.045)', radius: 8 }}
                      content={<DailyOrdersTooltip visibleChannels={visibleChannels} />}
                      wrapperStyle={{ zIndex: 30, outline: 'none' }}
                    />

                    {visibleChannels.wholesale && (
                      <Bar
                        dataKey={metricMode === 'count' ? 'wholesaleCount' : 'wholesaleAmount'}
                        name="Wholesale"
                        stackId="orders"
                        fill="#4F46E5"
                        maxBarSize={rangeDays === 7 ? 44 : rangeDays === 14 ? 32 : 22}
                        radius={topVisibleChannel === 'wholesale' ? [5, 5, 0, 0] : [0, 0, 0, 0]}
                        onClick={handleBarSelect}
                        cursor="pointer"
                      />
                    )}
                    {visibleChannels.pos && (
                      <Bar
                        dataKey={metricMode === 'count' ? 'posCount' : 'posAmount'}
                        name="POS"
                        stackId="orders"
                        fill="#0D9488"
                        maxBarSize={rangeDays === 7 ? 44 : rangeDays === 14 ? 32 : 22}
                        radius={topVisibleChannel === 'pos' ? [5, 5, 0, 0] : [0, 0, 0, 0]}
                        onClick={handleBarSelect}
                        cursor="pointer"
                      />
                    )}
                    {visibleChannels.website && (
                      <Bar
                        dataKey={metricMode === 'count' ? 'websiteCount' : 'websiteAmount'}
                        name="Website"
                        stackId="orders"
                        fill="#E11D48"
                        maxBarSize={rangeDays === 7 ? 44 : rangeDays === 14 ? 32 : 22}
                        radius={topVisibleChannel === 'website' ? [5, 5, 0, 0] : [0, 0, 0, 0]}
                        onClick={handleBarSelect}
                        cursor="pointer"
                      />
                    )}
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Empty State Overlay when 0 orders exist in selected window */}
            {!hasAnyOrdersInPeriod && (
              <div className="pointer-events-auto absolute inset-0 flex flex-col items-center justify-center rounded-2xl bg-white/85 px-4 text-center backdrop-blur-[1px]">
                <p className="text-sm font-bold text-slate-800">
                  No active orders in the last {rangeDays} days
                </p>
                <p className="mt-1 max-w-sm text-xs text-slate-500">
                  Daily Wholesale, POS, and Website order counts and BDT amounts will appear here automatically as orders arrive.
                </p>
                <div className="mt-3.5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => navigate('/admin/pos')}
                    className="inline-flex min-h-[38px] items-center rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-slate-800 whitespace-nowrap"
                  >
                    Open POS Register
                  </button>
                  <button
                    type="button"
                    onClick={() => navigate('/admin/orders')}
                    className="inline-flex min-h-[38px] items-center rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap"
                  >
                    View Orders
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Mobile Tap-to-Inspect Day Breakdown Bar (ensures effortless touch reading on narrow screens) */}
        {selectedDayBucket && !isLoading && !isError && (
          <div className="mt-3 rounded-2xl border border-slate-200 bg-slate-50/80 p-3.5 sm:hidden">
            <div className="flex items-center justify-between gap-2 border-b border-slate-200/70 pb-2">
              <span className="text-xs font-bold text-slate-900">
                {selectedDayBucket.fullDateLabel}
              </span>
              <button
                type="button"
                onClick={() => setSelectedDayKey(null)}
                aria-label="Close day breakdown"
                className="inline-flex h-7 w-7 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-200/70 hover:text-slate-900"
              >
                <X size={14} />
              </button>
            </div>
            <div className="mt-2 space-y-1.5 text-xs tabular-nums">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-indigo-600" />
                  Wholesale
                </span>
                <span>
                  <span className="text-slate-500">{formatOrderLabel(selectedDayBucket.wholesaleCount)}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="font-bold text-slate-900">{formatBDT(selectedDayBucket.wholesaleAmount)}</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-teal-600" />
                  POS
                </span>
                <span>
                  <span className="text-slate-500">{formatOrderLabel(selectedDayBucket.posCount)}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="font-bold text-slate-900">{formatBDT(selectedDayBucket.posAmount)}</span>
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 font-semibold text-slate-700">
                  <span className="h-2.5 w-2.5 rounded-[3px] bg-rose-600" />
                  Website
                </span>
                <span>
                  <span className="text-slate-500">{formatOrderLabel(selectedDayBucket.websiteCount)}</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span className="font-bold text-slate-900">{formatBDT(selectedDayBucket.websiteAmount)}</span>
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200/80 pt-2 font-bold text-slate-950">
                <span>Daily Total</span>
                <span>
                  {formatOrderLabel(selectedDayBucket.totalCount)} · {formatBDT(selectedDayBucket.totalAmount)}
                </span>
              </div>
            </div>
          </div>
        )}

        {/* Quiet Footer Hint */}
        {!isLoading && !isError && hasAnyOrdersInPeriod && (
          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
            <span>
              <span className="hidden sm:inline">Hover any bar</span>
              <span className="sm:hidden">Tap any bar</span> for daily Wholesale, POS &amp; Website counts and ৳ totals
            </span>
            {rangeDays === 30 && (
              <span className="sm:hidden">Swipe chart horizontally to view all 30 days</span>
            )}
          </div>
        )}
      </div>
    </section>
  );
};
