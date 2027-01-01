import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType, auth } from './firebase';
import { authFetch } from './apiClient';
import {
  bumpCatalogMeta,
  getCatalogMeta,
  isLikelyCrawler,
  isStaffLiveRoute,
  isTimestampNewer,
  loadStaticCatalogSnapshot,
} from './catalogSnapshotClient';

export interface TrackingSettings {
  gtm: {
    enabled: boolean;
    containerId: string;
  };
  ga4: {
    enabled: boolean;
    measurementId: string;
  };
  metaPixel: {
    enabled: boolean;
    pixelId: string;
  };
  metaCapi: {
    enabled: boolean;
    accessToken?: string;
    testEventCode?: string;
  };
  facebookSdk?: {
    enabled: boolean;
    appId: string;
    apiVersion: string;
  };
  customScripts?: {
    headerScript?: string;
    bodyScript?: string;
  };
  updatedAt?: string;
  updatedBy?: string;
}

const SETTINGS_STORAGE_KEY = 'ksf_tracking_settings_cache_v2';
const SETTINGS_STORAGE_TS_KEY = 'ksf_tracking_settings_cache_v2_ts';
const SETTINGS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

export const DEFAULT_TRACKING_SETTINGS: TrackingSettings = {
  gtm: {
    enabled: true,
    containerId: 'GTM-T2SWSLZ8',
  },
  ga4: {
    enabled: true,
    measurementId: 'G-8DXKFYM3YQ',
  },
  metaPixel: {
    enabled: true,
    pixelId: '1181966467366737',
  },
  metaCapi: {
    enabled: true,
    accessToken: '',
    testEventCode: '',
  },
  facebookSdk: {
    enabled: true,
    appId: (typeof import.meta !== 'undefined' && (import.meta as any)?.env?.VITE_FACEBOOK_APP_ID) || '',
    apiVersion: (typeof import.meta !== 'undefined' && (import.meta as any)?.env?.VITE_FACEBOOK_API_VERSION) || 'v21.0',
  },
  customScripts: {
    headerScript: '',
    bodyScript: '',
  },
  updatedAt: new Date().toISOString(),
  updatedBy: 'system_default',
};

// Format Validators
export function validateGtmId(id: string): { isValid: boolean; message?: string } {
  const trimmed = id.trim().toUpperCase();
  if (!trimmed) {
    return { isValid: false, message: 'GTM Container ID is required' };
  }
  if (!/^GTM-[A-Z0-9]{5,12}$/.test(trimmed)) {
    return { isValid: false, message: 'Invalid format. Expected format: GTM-XXXXXXX' };
  }
  return { isValid: true };
}

export function validateGa4Id(id: string): { isValid: boolean; message?: string } {
  const trimmed = id.trim().toUpperCase();
  if (!trimmed) {
    return { isValid: false, message: 'GA4 Measurement ID is required' };
  }
  if (!/^G-[A-Z0-9]{6,14}$/.test(trimmed)) {
    return { isValid: false, message: 'Invalid format. Expected format: G-XXXXXXXXXX' };
  }
  return { isValid: true };
}

export function validatePixelId(id: string): { isValid: boolean; message?: string } {
  const trimmed = id.trim();
  if (!trimmed) {
    return { isValid: false, message: 'Meta Pixel ID is required' };
  }
  if (!/^\d{12,20}$/.test(trimmed)) {
    return { isValid: false, message: 'Invalid format. Pixel ID must be 12-20 numeric digits' };
  }
  return { isValid: true };
}

export function validateFacebookAppId(id: string): { isValid: boolean; message?: string } {
  const trimmed = id.trim();
  if (!trimmed) {
    return { isValid: true }; // Optional unless explicitly entered
  }
  if (!/^\d{10,22}$/.test(trimmed)) {
    return { isValid: false, message: 'Invalid format. Facebook App ID must be 10-22 numeric digits' };
  }
  return { isValid: true };
}

export function validateFacebookApiVersion(version: string): { isValid: boolean; message?: string } {
  const trimmed = version.trim();
  if (!trimmed) {
    return { isValid: false, message: 'Graph API version is required (e.g. v21.0)' };
  }
  if (!/^v\d+\.\d+$/.test(trimmed)) {
    return { isValid: false, message: 'Invalid format. Expected format like v21.0' };
  }
  return { isValid: true };
}

class TrackingSettingsService {
  private currentSettings: TrackingSettings = { ...DEFAULT_TRACKING_SETTINGS };
  private listeners: Set<(settings: TrackingSettings) => void> = new Set();
  private hasHydrated = false;

  constructor() {
    this.loadFromLocalStorage();
    void this.initFirestoreListener();
  }

  private loadFromLocalStorage() {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        this.currentSettings = this.mergeWithDefaults(parsed);
      }
    } catch {
      // ignore
    }
  }

  private saveToLocalStorage(settings: TrackingSettings, ts = Date.now()) {
    if (typeof window === 'undefined' || !window.localStorage) return;
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
      localStorage.setItem(SETTINGS_STORAGE_TS_KEY, String(ts));
    } catch {
      // ignore
    }
  }

  private getLocalCacheTimestamp(): number {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    try {
      return Number(localStorage.getItem(SETTINGS_STORAGE_TS_KEY) || '0');
    } catch {
      return 0;
    }
  }

  private isLocalCacheFresh(): boolean {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    try {
      const hasData = Boolean(localStorage.getItem(SETTINGS_STORAGE_KEY));
      const ts = Number(localStorage.getItem(SETTINGS_STORAGE_TS_KEY) || '0');
      return hasData && ts > 0 && Date.now() - ts < SETTINGS_CACHE_TTL_MS;
    } catch {
      return false;
    }
  }

  private mergeWithDefaults(incoming: Partial<TrackingSettings>): TrackingSettings {
    return {
      gtm: {
        enabled: incoming.gtm?.enabled ?? DEFAULT_TRACKING_SETTINGS.gtm.enabled,
        containerId: (incoming.gtm?.containerId || DEFAULT_TRACKING_SETTINGS.gtm.containerId).trim().toUpperCase(),
      },
      ga4: {
        enabled: incoming.ga4?.enabled ?? DEFAULT_TRACKING_SETTINGS.ga4.enabled,
        measurementId: (incoming.ga4?.measurementId || DEFAULT_TRACKING_SETTINGS.ga4.measurementId).trim().toUpperCase(),
      },
      metaPixel: {
        enabled: incoming.metaPixel?.enabled ?? DEFAULT_TRACKING_SETTINGS.metaPixel.enabled,
        pixelId: (incoming.metaPixel?.pixelId?.trim() === '1181966473667367' ? DEFAULT_TRACKING_SETTINGS.metaPixel.pixelId : (incoming.metaPixel?.pixelId || DEFAULT_TRACKING_SETTINGS.metaPixel.pixelId).trim()),
      },
      metaCapi: {
        enabled: incoming.metaCapi?.enabled ?? DEFAULT_TRACKING_SETTINGS.metaCapi.enabled,
        accessToken: incoming.metaCapi?.accessToken?.trim() || '',
        testEventCode: incoming.metaCapi?.testEventCode?.trim().toUpperCase() || '',
      },
      facebookSdk: {
        enabled: incoming.facebookSdk?.enabled ?? DEFAULT_TRACKING_SETTINGS.facebookSdk?.enabled ?? true,
        appId: (incoming.facebookSdk?.appId || DEFAULT_TRACKING_SETTINGS.facebookSdk?.appId || '').trim(),
        apiVersion: (incoming.facebookSdk?.apiVersion || DEFAULT_TRACKING_SETTINGS.facebookSdk?.apiVersion || 'v21.0').trim(),
      },
      customScripts: {
        headerScript: incoming.customScripts?.headerScript || '',
        bodyScript: incoming.customScripts?.bodyScript || '',
      },
      updatedAt: incoming.updatedAt || new Date().toISOString(),
      updatedBy: incoming.updatedBy || 'admin',
    };
  }

  public async initFirestoreListener(forceRefresh = false): Promise<void> {
    if (typeof window === 'undefined') return;
    if (!forceRefresh && this.hasHydrated) return;
    this.hasHydrated = true;

    try {
      const snapshot = await loadStaticCatalogSnapshot();
      let localTs = this.getLocalCacheTimestamp();
      if (snapshot?.trackingSettings && typeof snapshot.trackingSettings === 'object') {
        const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
        if (!this.isLocalCacheFresh() || isTimestampNewer(snapshot.generatedAt, localIso)) {
          const merged = this.mergeWithDefaults(snapshot.trackingSettings as Partial<TrackingSettings>);
          this.currentSettings = merged;
          localTs = Date.parse(snapshot.generatedAt) || Date.now();
          this.saveToLocalStorage(merged, localTs);
          this.notifyListeners();
        }
      }

      if (isLikelyCrawler()) return;

      if (!forceRefresh) {
        const meta = await getCatalogMeta();
        const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
        const isFresh = localTs > 0 && Date.now() - localTs < SETTINGS_CACHE_TTL_MS;
        const hasSnap = Boolean(snapshot?.trackingSettings);
        const needsFetch =
          isStaffLiveRoute() ||
          (!hasSnap && !isFresh) ||
          isTimestampNewer(meta?.trackingUpdatedAt, localIso);
        if (!needsFetch) return;
      }

      const snap = await getDoc(doc(db, 'settings', 'tracking'));
      if (snap.exists()) {
        const merged = this.mergeWithDefaults(snap.data() as Partial<TrackingSettings>);
        this.currentSettings = merged;
        this.saveToLocalStorage(merged);
        this.notifyListeners();
      } else {
        this.saveToLocalStorage(this.currentSettings);
      }
    } catch (error: any) {
      console.warn('[TrackingSettingsService] Firestore fetch notice (using local cache):', error?.message || error);
    }
  }

  private notifyListeners() {
    const copy = { ...this.currentSettings };
    this.listeners.forEach((fn) => {
      try {
        fn(copy);
      } catch (err) {
        console.error('[TrackingSettingsService] Listener exception:', err);
      }
    });
  }

  public subscribe(callback: (settings: TrackingSettings) => void): () => void {
    this.listeners.add(callback);
    callback({ ...this.currentSettings });
    return () => {
      this.listeners.delete(callback);
    };
  }

  public getCurrentSettings(): TrackingSettings {
    return { ...this.currentSettings };
  }

  public async getSettings(): Promise<TrackingSettings> {
    try {
      const docRef = doc(db, 'settings', 'tracking');
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        const merged = this.mergeWithDefaults(snap.data() as Partial<TrackingSettings>);
        this.currentSettings = merged;
        this.saveToLocalStorage(merged);
        return merged;
      }
    } catch (error) {
      console.warn('[TrackingSettingsService] Remote fetch failed, using local/cached values:', error);
    }
    return { ...this.currentSettings };
  }

  public async saveSettings(newSettings: Partial<TrackingSettings>): Promise<TrackingSettings> {
    const updatedBy = auth.currentUser?.email || auth.currentUser?.uid || 'admin';
    const merged = this.mergeWithDefaults({
      ...this.currentSettings,
      ...newSettings,
      updatedAt: new Date().toISOString(),
      updatedBy,
    });

    const docPath = 'settings/tracking';
    try {
      const docRef = doc(db, 'settings', 'tracking');
      await setDoc(docRef, merged, { merge: true });
      this.currentSettings = merged;
      this.saveToLocalStorage(merged);
      this.notifyListeners();
      void bumpCatalogMeta(['trackingUpdatedAt']);

      // Notify the server runtime proxy to update its CAPI credentials immediately
      if (auth.currentUser) {
        try {
          await authFetch('/api/tracking/settings', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(merged),
          });
        } catch (syncErr) {
          console.warn('[TrackingSettingsService] Server proxy sync notification warning:', syncErr);
        }
      }

      return merged;
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, docPath);
      throw error;
    }
  }
}

export const trackingSettingsService = new TrackingSettingsService();
