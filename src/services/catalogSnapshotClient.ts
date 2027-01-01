import { doc, getDoc, setDoc } from 'firebase/firestore';
import { auth, db } from './firebase';

export interface CatalogMetaDoc {
  productsUpdatedAt?: string;
  taxonomiesUpdatedAt?: string;
  seoPagesUpdatedAt?: string;
  themeHomeUpdatedAt?: string;
  themeGlobalUpdatedAt?: string;
  themeShopUpdatedAt?: string;
  themePagesUpdatedAt?: string;
  youtubeShortsUpdatedAt?: string;
  deliveryMapUpdatedAt?: string;
  trackingUpdatedAt?: string;
  gmbUpdatedAt?: string;
  articlesUpdatedAt?: string;
  updatedAt?: string;
}

export interface StaticCatalogSnapshot {
  version: number;
  generatedAt: string;
  products?: any[];
  taxonomies?: any[];
  seoPages?: any[];
  articles?: any[];
  youtubeShorts?: any[];
  youtubeShortsSettings?: Record<string, any> | null;
  themes?: {
    home?: Record<string, any> | null;
    global?: Record<string, any> | null;
    shop?: Record<string, any> | null;
    pages?: Record<string, any> | null;
  };
  deliveryMapSummary?: Record<string, any> | null;
  trackingSettings?: Record<string, any> | null;
  googleBusinessProfile?: Record<string, any> | null;
}

const CATALOG_META_STORAGE_KEY = 'ksf_catalog_meta_v1';
const CATALOG_META_TS_KEY = 'ksf_catalog_meta_v1_ts';
const CATALOG_META_TTL_MS = 60 * 60 * 1000;

const CRAWLER_UA_REGEX =
  /bot|crawl|spider|slurp|mediapartners|facebookexternalhit|facebot|pinterest|whatsapp|telegrambot|twitterbot|linkedinbot|discordbot|applebot|bingbot|googlebot|yandex|baiduspider|duckduckbot|ahrefs|semrush|mj12bot|dotbot|bytespider|gptbot|claudebot|lighthouse|pagespeed|headlesschrome/i;

let snapshotPromise: Promise<StaticCatalogSnapshot | null> | null = null;
let snapshotLoaded = false;
let cachedSnapshot: StaticCatalogSnapshot | null = null;

let metaInFlight: Promise<CatalogMetaDoc | null> | null = null;
let memoryMeta: CatalogMetaDoc | null = null;
let memoryMetaFetchedAt = 0;

export function isLikelyCrawler(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  if (!ua) return false;
  return CRAWLER_UA_REGEX.test(ua);
}

export function isStaffLiveRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const p = window.location.pathname || '';
  return p.startsWith('/admin') || p.startsWith('/pos');
}

export function isTimestampNewer(remoteIso?: string | null, localIso?: string | null): boolean {
  if (!remoteIso || typeof remoteIso !== 'string') return false;
  const remoteMs = Date.parse(remoteIso);
  if (Number.isNaN(remoteMs)) return false;
  if (!localIso || typeof localIso !== 'string') return true;
  const localMs = Date.parse(localIso);
  if (Number.isNaN(localMs)) return true;
  return remoteMs > localMs;
}

export async function loadStaticCatalogSnapshot(): Promise<StaticCatalogSnapshot | null> {
  if (typeof window === 'undefined') return null;
  if (snapshotLoaded) return cachedSnapshot;
  if (snapshotPromise) return snapshotPromise;

  snapshotPromise = (async () => {
    try {
      const res = await fetch('/catalog-snapshot.json', {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        snapshotLoaded = true;
        cachedSnapshot = null;
        return null;
      }
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        snapshotLoaded = true;
        cachedSnapshot = null;
        return null;
      }
      const parsed = (await res.json()) as StaticCatalogSnapshot;
      if (parsed && typeof parsed === 'object' && typeof parsed.generatedAt === 'string') {
        cachedSnapshot = parsed;
      } else {
        cachedSnapshot = null;
      }
      snapshotLoaded = true;
      return cachedSnapshot;
    } catch {
      snapshotLoaded = true;
      cachedSnapshot = null;
      return null;
    } finally {
      snapshotPromise = null;
    }
  })();

  return snapshotPromise;
}

function readLocalCatalogMeta(): { meta: CatalogMetaDoc | null; fetchedAt: number } {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { meta: memoryMeta, fetchedAt: memoryMetaFetchedAt };
  }
  try {
    const raw = localStorage.getItem(CATALOG_META_STORAGE_KEY);
    const ts = Number(localStorage.getItem(CATALOG_META_TS_KEY) || '0');
    if (raw && ts > 0) {
      const parsed = JSON.parse(raw) as CatalogMetaDoc;
      if (parsed && typeof parsed === 'object') {
        return { meta: parsed, fetchedAt: ts };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { meta: memoryMeta, fetchedAt: memoryMetaFetchedAt };
}

function saveLocalCatalogMeta(meta: CatalogMetaDoc, fetchedAt = Date.now()): void {
  memoryMeta = meta;
  memoryMetaFetchedAt = fetchedAt;
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(CATALOG_META_STORAGE_KEY, JSON.stringify(meta));
    localStorage.setItem(CATALOG_META_TS_KEY, String(fetchedAt));
  } catch {
    // ignore storage errors
  }
}

export async function getCatalogMeta(forceRefresh = false): Promise<CatalogMetaDoc | null> {
  if (typeof window === 'undefined') return null;
  if (isLikelyCrawler()) return null;

  const shouldBypassTtl = forceRefresh || isStaffLiveRoute();
  if (!shouldBypassTtl) {
    if (memoryMeta && memoryMetaFetchedAt > 0 && Date.now() - memoryMetaFetchedAt < CATALOG_META_TTL_MS) {
      return memoryMeta;
    }
    const stored = readLocalCatalogMeta();
    if (stored.meta && stored.fetchedAt > 0 && Date.now() - stored.fetchedAt < CATALOG_META_TTL_MS) {
      memoryMeta = stored.meta;
      memoryMetaFetchedAt = stored.fetchedAt;
      return stored.meta;
    }
  }

  if (metaInFlight && !forceRefresh) return metaInFlight;

  metaInFlight = (async () => {
    try {
      const snap = await getDoc(doc(db, 'site_settings', 'catalog_meta'));
      const data: CatalogMetaDoc = snap.exists() ? (snap.data() as CatalogMetaDoc) : {};
      saveLocalCatalogMeta(data, Date.now());
      return data;
    } catch {
      const fallback = readLocalCatalogMeta().meta;
      if (!fallback) {
        saveLocalCatalogMeta({}, Date.now());
      }
      return fallback;
    } finally {
      metaInFlight = null;
    }
  })();

  return metaInFlight;
}

export async function bumpCatalogMeta(keys: Array<keyof CatalogMetaDoc>): Promise<void> {
  if (typeof window === 'undefined' || !auth.currentUser || keys.length === 0) return;
  const nowIso = new Date().toISOString();
  const patch: Record<string, string> = { updatedAt: nowIso };
  for (const key of keys) {
    patch[key] = nowIso;
  }

  const prev = readLocalCatalogMeta().meta || {};
  saveLocalCatalogMeta({ ...prev, ...patch }, Date.now());

  try {
    await setDoc(doc(db, 'site_settings', 'catalog_meta'), patch, { merge: true });
  } catch {
    // Non-blocking best-effort cache-invalidation stamp
  }
}
