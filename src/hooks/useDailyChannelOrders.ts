import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../services/firebase';
import { useAuth } from '../context/AuthContext';
import { queryKeys } from '../lib/queryKeys';

export type DailyOrdersRange = 7 | 14 | 30;
export type OrderChannelKey = 'wholesale' | 'pos' | 'website';

export interface DailyChannelBucket {
  dateKey: string;
  shortLabel: string;
  weekdayShort: string;
  fullDateLabel: string;
  wholesaleCount: number;
  wholesaleAmount: number;
  posCount: number;
  posAmount: number;
  websiteCount: number;
  websiteAmount: number;
  totalCount: number;
  totalAmount: number;
}

export interface ChannelPeriodTotals {
  wholesaleCount: number;
  wholesaleAmount: number;
  posCount: number;
  posAmount: number;
  websiteCount: number;
  websiteAmount: number;
  totalCount: number;
  totalAmount: number;
}

interface NormalizedChannelOrder {
  id: string;
  channel: OrderChannelKey;
  amount: number;
  createdAt: Date;
}

const STAFF_ROLES = new Set([
  'admin',
  'super_admin',
  'inventory_manager',
  'customer_support',
  'hr',
]);

function parseOrderDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw === 'object' && raw !== null) {
    const maybeTs = raw as { toDate?: () => Date; seconds?: number };
    if (typeof maybeTs.toDate === 'function') {
      const d = maybeTs.toDate();
      return Number.isNaN(d.getTime()) ? null : d;
    }
    if (typeof maybeTs.seconds === 'number') {
      const d = new Date(maybeTs.seconds * 1000);
      return Number.isNaN(d.getTime()) ? null : d;
    }
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    const d = new Date(raw);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function toLocalDateKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function createEmptyDayBuckets(rangeDays: DailyOrdersRange): DailyChannelBucket[] {
  const today = new Date();
  today.setHours(0, 0, 0, 0);

  const buckets: DailyChannelBucket[] = [];
  for (let offset = rangeDays - 1; offset >= 0; offset -= 1) {
    const d = new Date(today);
    d.setDate(today.getDate() - offset);

    const shortLabel = d.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'short',
    });
    const weekdayShort = d.toLocaleDateString('en-US', {
      weekday: 'short',
    });
    const fullDateLabel = d.toLocaleDateString('en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    });

    buckets.push({
      dateKey: toLocalDateKey(d),
      shortLabel,
      weekdayShort,
      fullDateLabel,
      wholesaleCount: 0,
      wholesaleAmount: 0,
      posCount: 0,
      posAmount: 0,
      websiteCount: 0,
      websiteAmount: 0,
      totalCount: 0,
      totalAmount: 0,
    });
  }

  return buckets;
}

function isCancelledStatus(status: unknown): boolean {
  return String(status || '').trim().toLowerCase() === 'cancelled';
}

function resolveRetailOrPosChannel(raw: Record<string, any>): OrderChannelKey {
  const source = String(raw.order_source || '').trim().toUpperCase();
  const sessionType = String(raw.sessionType || '').trim().toUpperCase();
  if (source === 'WHOLESALE') return 'wholesale';
  if (source === 'POS' || sessionType === 'POS') return 'pos';
  return 'website';
}

function resolveSafeAmount(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

async function fetchOrdersForRange(rangeDays: DailyOrdersRange): Promise<NormalizedChannelOrder[]> {
  // Add a 1-day UTC buffer so timezone differences never clip local-midnight orders
  const bufferStart = new Date();
  bufferStart.setHours(0, 0, 0, 0);
  bufferStart.setDate(bufferStart.getDate() - rangeDays);
  const bufferStartIso = bufferStart.toISOString();

  const ordersLimit = rangeDays <= 7 ? 300 : rangeDays <= 14 ? 450 : 650;
  const wholesaleLimit = rangeDays <= 7 ? 200 : rangeDays <= 14 ? 300 : 450;

  let retailSnap;
  try {
    const ordersQuery = query(
      collection(db, 'orders'),
      where('createdAt', '>=', bufferStartIso),
      orderBy('createdAt', 'desc'),
      limit(ordersLimit)
    );
    retailSnap = await getDocs(ordersQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'orders', true);
    throw err;
  }

  let wholesaleSnap;
  try {
    const wholesaleQuery = query(
      collection(db, 'wholesale_orders'),
      where('createdAt', '>=', bufferStartIso),
      orderBy('createdAt', 'desc'),
      limit(wholesaleLimit)
    );
    wholesaleSnap = await getDocs(wholesaleQuery);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'wholesale_orders', true);
    throw err;
  }

  const seenIds = new Set<string>();
  const normalized: NormalizedChannelOrder[] = [];

  wholesaleSnap.forEach((docSnap) => {
    const raw = docSnap.data() as Record<string, any>;
    if (isCancelledStatus(raw.status)) return;

    const createdAt = parseOrderDate(raw.createdAt);
    if (!createdAt) return;

    const docId = docSnap.id || String(raw.id || raw.orderNumber || '');
    const dedupeKey = `ws:${docId}`;
    if (seenIds.has(dedupeKey)) return;
    seenIds.add(dedupeKey);
    if (docId) seenIds.add(docId);

    const fallbackTotal =
      resolveSafeAmount(raw.totalWholesaleCost) + resolveSafeAmount(raw.deliveryCharge);
    const amount =
      raw.finalAmount !== undefined && raw.finalAmount !== null
        ? resolveSafeAmount(raw.finalAmount)
        : fallbackTotal;

    normalized.push({
      id: docId,
      channel: 'wholesale',
      amount,
      createdAt,
    });
  });

  retailSnap.forEach((docSnap) => {
    const raw = docSnap.data() as Record<string, any>;
    if (isCancelledStatus(raw.status)) return;

    const createdAt = parseOrderDate(raw.createdAt);
    if (!createdAt) return;

    const docId = docSnap.id || String(raw.id || '');
    const channel = resolveRetailOrPosChannel(raw);

    // Avoid double-counting if a wholesale order was mirrored in orders
    if (channel === 'wholesale' && docId && seenIds.has(docId)) {
      return;
    }

    const amount = resolveSafeAmount(raw.totalAmount ?? raw.finalAmount);

    normalized.push({
      id: docId,
      channel,
      amount,
      createdAt,
    });
  });

  return normalized;
}

export function useDailyChannelOrders(rangeDays: DailyOrdersRange) {
  const { user, profile, loading: authLoading } = useAuth();
  const isStaff = Boolean(
    user && (profile?.role ? STAFF_ROLES.has(profile.role) : false)
  );

  const queryResult = useQuery({
    queryKey: [...queryKeys.orders.lists(), 'daily-channel-summary', rangeDays] as const,
    queryFn: () => fetchOrdersForRange(rangeDays),
    enabled: !authLoading && isStaff,
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });

  const { dailyData, totals } = useMemo(() => {
    const buckets = createEmptyDayBuckets(rangeDays);
    const bucketByKey = new Map<string, DailyChannelBucket>();
    buckets.forEach((b) => bucketByKey.set(b.dateKey, b));

    const records = queryResult.data || [];
    for (const order of records) {
      const dateKey = toLocalDateKey(order.createdAt);
      const bucket = bucketByKey.get(dateKey);
      if (!bucket) continue;

      if (order.channel === 'wholesale') {
        bucket.wholesaleCount += 1;
        bucket.wholesaleAmount += order.amount;
      } else if (order.channel === 'pos') {
        bucket.posCount += 1;
        bucket.posAmount += order.amount;
      } else {
        bucket.websiteCount += 1;
        bucket.websiteAmount += order.amount;
      }

      bucket.totalCount += 1;
      bucket.totalAmount += order.amount;
    }

    const computedTotals = buckets.reduce<ChannelPeriodTotals>(
      (acc, day) => {
        acc.wholesaleCount += day.wholesaleCount;
        acc.wholesaleAmount += day.wholesaleAmount;
        acc.posCount += day.posCount;
        acc.posAmount += day.posAmount;
        acc.websiteCount += day.websiteCount;
        acc.websiteAmount += day.websiteAmount;
        acc.totalCount += day.totalCount;
        acc.totalAmount += day.totalAmount;
        return acc;
      },
      {
        wholesaleCount: 0,
        wholesaleAmount: 0,
        posCount: 0,
        posAmount: 0,
        websiteCount: 0,
        websiteAmount: 0,
        totalCount: 0,
        totalAmount: 0,
      }
    );

    return { dailyData: buckets, totals: computedTotals };
  }, [queryResult.data, rangeDays]);

  const errorMessage = useMemo(() => {
    if (!queryResult.error) return null;
    const raw = queryResult.error instanceof Error ? queryResult.error.message : String(queryResult.error);
    try {
      const parsed = JSON.parse(raw);
      if (parsed?.error) return String(parsed.error);
    } catch {
      // Plain error message
    }
    return raw || 'Unable to load daily order data from Firestore.';
  }, [queryResult.error]);

  return {
    dailyData,
    totals,
    isLoading: authLoading || queryResult.isLoading,
    isFetching: queryResult.isFetching,
    isError: queryResult.isError,
    errorMessage,
    refetch: queryResult.refetch,
  };
}
