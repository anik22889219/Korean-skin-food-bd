import { authFetch } from './apiClient';
import { auth } from './firebase';

export type OffloadedLogCollection =
  | 'audit_logs'
  | 'inventory_logs'
  | 'stock_movements'
  | 'ai_agent_runs'
  | 'slack_error_logs'
  | 'reel_metric_audits';

let mongoAvailableCache: { checkedAt: number; available: boolean } | null = null;
const CACHE_TTL_MS = 20_000;

export async function postLogToMongo(
  collectionName: OffloadedLogCollection,
  entry: Record<string, any>
): Promise<boolean> {
  if (typeof window === 'undefined' || !auth.currentUser) return false;
  if (mongoAvailableCache && !mongoAvailableCache.available && Date.now() - mongoAvailableCache.checkedAt < CACHE_TTL_MS) {
    return false;
  }

  try {
    const res = await authFetch(`/api/logs/${encodeURIComponent(collectionName)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entry }),
    });
    if (!res.ok || !(res.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
      mongoAvailableCache = { checkedAt: Date.now(), available: false };
      return false;
    }
    const data = await res.json();
    const usedMongo = Boolean(data?.success && data.source === 'mongodb');
    mongoAvailableCache = { checkedAt: Date.now(), available: usedMongo };
    return usedMongo;
  } catch {
    mongoAvailableCache = { checkedAt: Date.now(), available: false };
    return false;
  }
}

export async function postLogBatchToMongo(
  entries: Array<{ collection: OffloadedLogCollection; entry: Record<string, any> }>
): Promise<boolean> {
  if (typeof window === 'undefined' || !auth.currentUser || entries.length === 0) return false;
  if (mongoAvailableCache && !mongoAvailableCache.available && Date.now() - mongoAvailableCache.checkedAt < CACHE_TTL_MS) {
    return false;
  }

  try {
    const res = await authFetch('/api/logs/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: entries.slice(0, 100) }),
    });
    if (!res.ok || !(res.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
      mongoAvailableCache = { checkedAt: Date.now(), available: false };
      return false;
    }
    const data = await res.json();
    const usedMongo = Boolean(data?.success && data.source === 'mongodb');
    mongoAvailableCache = { checkedAt: Date.now(), available: usedMongo };
    return usedMongo;
  } catch {
    mongoAvailableCache = { checkedAt: Date.now(), available: false };
    return false;
  }
}

export async function fetchLogsFromMongo<T = Record<string, any>>(
  collectionName: OffloadedLogCollection,
  params: {
    limit?: number;
    before?: string;
    productId?: string;
    orderId?: string;
    entityType?: string;
    type?: string;
    source?: string;
    startDate?: string;
    endDate?: string;
  } = {}
): Promise<{ items: T[]; nextCursor: string | null } | null> {
  if (typeof window === 'undefined' || !auth.currentUser) return null;
  if (mongoAvailableCache && !mongoAvailableCache.available && Date.now() - mongoAvailableCache.checkedAt < CACHE_TTL_MS) {
    return null;
  }

  try {
    const qs = new URLSearchParams();
    if (params.limit) qs.set('limit', String(Math.min(Math.max(params.limit, 1), 100)));
    if (params.before) qs.set('before', params.before);
    if (params.productId) qs.set('productId', params.productId);
    if (params.orderId) qs.set('orderId', params.orderId);
    if (params.entityType) qs.set('entityType', params.entityType);
    if (params.type) qs.set('type', params.type);
    if (params.source) qs.set('source', params.source);
    if (params.startDate) qs.set('startDate', params.startDate);
    if (params.endDate) qs.set('endDate', params.endDate);

    const res = await authFetch(`/api/logs/${encodeURIComponent(collectionName)}?${qs.toString()}`);
    if (!res.ok || !(res.headers.get('content-type') || '').toLowerCase().includes('application/json')) {
      mongoAvailableCache = { checkedAt: Date.now(), available: false };
      return null;
    }
    const data = await res.json();
    if (data?.success && data.source === 'mongodb' && Array.isArray(data.items)) {
      mongoAvailableCache = { checkedAt: Date.now(), available: true };
      return { items: data.items as T[], nextCursor: data.nextCursor || null };
    }
    mongoAvailableCache = { checkedAt: Date.now(), available: false };
    return null;
  } catch {
    return null;
  }
}
