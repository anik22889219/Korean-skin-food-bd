import { doc, getDoc } from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './firebase';
import { authFetch } from './apiClient';
import {
  getCatalogMeta,
  isLikelyCrawler,
  isStaffLiveRoute,
  isTimestampNewer,
  loadStaticCatalogSnapshot,
} from './catalogSnapshotClient';

export interface DeliveryAreaPin {
  id: string;
  areaName: string;
  district: string;
  zone: 'inside_dhaka' | 'outside_dhaka';
  lat: number;
  lng: number;
  orderCount: number;
  lastOrderAt?: string;
  geocodedAt?: string;
  source?: 'auto' | 'manual';
}

export interface DeliveryMapSummary {
  updatedAt: string;
  totalOrdersMapped: number;
  areas: DeliveryAreaPin[];
}

export interface ResolvedShopLocation {
  businessName?: string;
  address: string;
  formattedAddress?: string;
  latitude: number;
  longitude: number;
  placeId?: string;
  googleMapsUrl?: string;
  phoneNumber?: string;
  rating?: number;
  userRatingCount?: number;
}

const CACHE_KEY = 'ksf_delivery_map_summary_v1';
const CACHE_TS_KEY = 'ksf_delivery_map_summary_v1_ts';
const DELIVERY_MAP_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

const EMPTY_SUMMARY: DeliveryMapSummary = {
  updatedAt: '',
  totalOrdersMapped: 0,
  areas: [],
};

function dispatchGmpQuotaIfExhausted(status: number, body?: any) {
  if (typeof window === 'undefined') return;
  const code = String(body?.code || '').toUpperCase();
  const errText = String(body?.error || '').toUpperCase();
  if (status === 429 || code === 'RESOURCE_EXHAUSTED' || errText.includes('QUOTA')) {
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
}

function sanitizeSummary(raw: any): DeliveryMapSummary {
  if (!raw || typeof raw !== 'object') return EMPTY_SUMMARY;
  const areas: DeliveryAreaPin[] = Array.isArray(raw.areas)
    ? raw.areas
        .filter(
          (a: any) =>
            a &&
            typeof a.areaName === 'string' &&
            typeof a.lat === 'number' &&
            Number.isFinite(a.lat) &&
            typeof a.lng === 'number' &&
            Number.isFinite(a.lng)
        )
        .map((a: any) => ({
          id: String(a.id || a.areaName).toLowerCase(),
          areaName: String(a.areaName),
          district: String(a.district || a.areaName),
          zone: a.zone === 'inside_dhaka' ? 'inside_dhaka' : 'outside_dhaka',
          lat: Number(a.lat),
          lng: Number(a.lng),
          orderCount: Math.max(1, Number(a.orderCount) || 1),
          lastOrderAt: typeof a.lastOrderAt === 'string' ? a.lastOrderAt : undefined,
          geocodedAt: typeof a.geocodedAt === 'string' ? a.geocodedAt : undefined,
          source: 'auto' as const,
        }))
    : [];

  return {
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
    totalOrdersMapped: Math.max(0, Number(raw.totalOrdersMapped) || 0),
    areas,
  };
}

class DeliveryMapService {
  private currentSummary: DeliveryMapSummary = EMPTY_SUMMARY;
  private listeners: Array<(summary: DeliveryMapSummary) => void> = [];
  private snapshotStarted = false;

  constructor() {
    this.loadFromCache();
  }

  private loadFromCache() {
    try {
      if (typeof localStorage !== 'undefined') {
        const saved = localStorage.getItem(CACHE_KEY);
        if (saved) {
          this.currentSummary = sanitizeSummary(JSON.parse(saved));
        }
      }
    } catch {
      // ignore storage errors
    }
  }

  private saveToCache(summary: DeliveryMapSummary, ts = Date.now()) {
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(CACHE_KEY, JSON.stringify(summary));
        localStorage.setItem(CACHE_TS_KEY, String(ts));
      }
    } catch {
      // ignore storage errors
    }
  }

  private getCacheTimestamp(): number {
    try {
      if (typeof localStorage !== 'undefined') {
        return Number(localStorage.getItem(CACHE_TS_KEY) || '0');
      }
    } catch {
      // ignore storage errors
    }
    return 0;
  }

  private startRealtimeListener() {
    if (this.snapshotStarted || !db || typeof window === 'undefined') return;
    this.snapshotStarted = true;

    void (async () => {
      try {
        const snapshot = await loadStaticCatalogSnapshot();
        let localTs = this.getCacheTimestamp();
        if (snapshot?.deliveryMapSummary && typeof snapshot.deliveryMapSummary === 'object') {
          const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
          if (!this.currentSummary.updatedAt || isTimestampNewer(snapshot.generatedAt, localIso)) {
            const next = sanitizeSummary(snapshot.deliveryMapSummary);
            this.currentSummary = next;
            localTs = Date.parse(snapshot.generatedAt) || Date.now();
            this.saveToCache(next, localTs);
            this.notify();
          }
        }

        if (isLikelyCrawler()) return;

        const meta = await getCatalogMeta();
        const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
        const isFresh = localTs > 0 && Date.now() - localTs < DELIVERY_MAP_CACHE_TTL_MS;
        const hasSnapDoc = Boolean(snapshot && 'deliveryMapSummary' in snapshot);
        const needsFetch =
          isStaffLiveRoute() ||
          (!hasSnapDoc && !isFresh) ||
          isTimestampNewer(meta?.deliveryMapUpdatedAt, localIso);

        if (!needsFetch) return;

        const docRef = doc(db, 'site_settings', 'delivery_map_summary');
        const snap = await getDoc(docRef);
        if (snap.exists()) {
          const next = sanitizeSummary(snap.data());
          this.currentSummary = next;
          this.saveToCache(next);
          this.notify();
        } else {
          this.saveToCache(this.currentSummary);
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.GET, 'site_settings/delivery_map_summary', false);
      }
    })();
  }

  private notify() {
    this.listeners.forEach((cb) => cb(this.currentSummary));
  }

  public getSummary(): DeliveryMapSummary {
    return this.currentSummary;
  }

  public subscribe(listener: (summary: DeliveryMapSummary) => void): () => void {
    this.startRealtimeListener();
    this.listeners.push(listener);
    listener(this.currentSummary);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  public async syncOrdersToDeliveryMap(): Promise<{
    success: boolean;
    data?: DeliveryMapSummary;
    message?: string;
    error?: string;
  }> {
    const response = await authFetch('/api/store-map/sync-orders', {
      method: 'POST',
    });
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      return {
        success: false,
        error: 'Order map sync endpoint is unavailable on static hosting.',
      };
    }
    const json = await response.json().catch(() => ({}));
    dispatchGmpQuotaIfExhausted(response.status, json);

    if (!response.ok || !json.success) {
      return {
        success: false,
        error: json.error || `Failed to sync orders (HTTP ${response.status}).`,
      };
    }

    const next = sanitizeSummary(json.data);
    this.currentSummary = next;
    this.saveToCache(next);
    this.notify();

    return {
      success: true,
      data: next,
      message: json.message,
    };
  }

  public async resolveShopLocation(params: {
    address?: string;
    placeId?: string;
    query?: string;
  }): Promise<{
    success: boolean;
    data?: ResolvedShopLocation;
    error?: string;
  }> {
    const response = await authFetch('/api/store-map/resolve-shop', {
      method: 'POST',
      body: JSON.stringify(params),
    });
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      return {
        success: false,
        error: 'Shop location resolver endpoint is unavailable on static hosting.',
      };
    }
    const json = await response.json().catch(() => ({}));
    dispatchGmpQuotaIfExhausted(response.status, json);

    if (!response.ok || !json.success || !json.data) {
      return {
        success: false,
        error: json.error || `Could not resolve shop location (HTTP ${response.status}).`,
      };
    }

    return {
      success: true,
      data: json.data as ResolvedShopLocation,
    };
  }

  public async geocodeBangladeshArea(areaName: string): Promise<{
    success: boolean;
    data?: {
      id: string;
      areaName: string;
      district: string;
      zone: 'inside_dhaka' | 'outside_dhaka';
      lat: number;
      lng: number;
    };
    error?: string;
  }> {
    const response = await authFetch('/api/store-map/geocode-area', {
      method: 'POST',
      body: JSON.stringify({ areaName }),
    });
    const contentType = response.headers.get('content-type') || '';
    if (contentType.includes('text/html')) {
      return {
        success: false,
        error: 'Area geocoding endpoint is unavailable on static hosting.',
      };
    }
    const json = await response.json().catch(() => ({}));
    dispatchGmpQuotaIfExhausted(response.status, json);

    if (!response.ok || !json.success || !json.data) {
      return {
        success: false,
        error: json.error || `Could not find "${areaName}" in Bangladesh.`,
      };
    }

    return {
      success: true,
      data: json.data,
    };
  }

  /**
   * Non-blocking incremental update for authenticated staff orders.
   */
  public async recordOrderDeliveryArea(address?: string, area?: string): Promise<void> {
    if (!address && !area) return;
    if (!auth.currentUser) return;
    try {
      const response = await authFetch('/api/store-map/record-order', {
        method: 'POST',
        body: JSON.stringify({ address: address || '', area: area || '' }),
      });
      const contentType = response.headers.get('content-type') || '';
      if (contentType.includes('text/html')) return;
      const json = await response.json().catch(() => ({}));
      dispatchGmpQuotaIfExhausted(response.status, json);
    } catch {
      // Non-blocking best-effort
    }
  }
}

export const deliveryMapService = new DeliveryMapService();
