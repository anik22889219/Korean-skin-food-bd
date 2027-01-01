import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  limit,
  updateDoc,
  deleteDoc,
  setDoc,
  writeBatch,
  getDoc,
  getDocs,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import { authFetch, resolveApiUrl } from './apiClient';
import {
  bumpCatalogMeta,
  getCatalogMeta,
  isLikelyCrawler,
  isStaffLiveRoute,
  isTimestampNewer,
  loadStaticCatalogSnapshot,
} from './catalogSnapshotClient';
import {
  YouTubeShortItem,
  YouTubeShortsDisplaySettings,
  YouTubeSyncResult,
} from '../types';

export const DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS: YouTubeShortsDisplaySettings = {
  enabled: true,
  title: 'Community Live — YouTube Shorts',
  subtitle: 'SHORTS & SKINCARE IN ACTION',
  viewAllLinkText: 'View Channel',
  viewAllLinkUrl: 'https://www.youtube.com',
  maxDisplayCount: 12,
  autoPlayCarousel: true,
  carouselSlideIntervalSeconds: 6,
  autoSyncEnabled: true,
  autoSyncIntervalMinutes: 60,
  maxShortDurationSeconds: 180,
  lastSyncedAt: null,
  lastSyncCount: 0,
  lastSyncedChannelId: null,
  lastSyncedChannelTitle: null,
};

export function sortYouTubeShorts(items: YouTubeShortItem[]): YouTubeShortItem[] {
  return [...items].sort((a, b) => {
    const pinDiff = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
    if (pinDiff !== 0) return pinDiff;

    const aOrder = Number(a.displayOrder || 0);
    const bOrder = Number(b.displayOrder || 0);
    if (aOrder !== bOrder) {
      return aOrder - bOrder;
    }

    const aTime = a.publishedAt ? new Date(a.publishedAt).getTime() : 0;
    const bTime = b.publishedAt ? new Date(b.publishedAt).getTime() : 0;
    return bTime - aTime;
  });
}

function normalizeDocToShort(raw: any, docId?: string): YouTubeShortItem {
  const videoId = String(raw?.videoId || docId || '');
  return {
    videoId,
    title: String(raw?.title || 'YouTube Short'),
    customTitle: raw?.customTitle || undefined,
    description: raw?.description || undefined,
    thumbnailUrl: raw?.thumbnailUrl || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    videoUrl: raw?.videoUrl || `https://www.youtube.com/shorts/${videoId}`,
    embedUrl: raw?.embedUrl || `https://www.youtube.com/embed/${videoId}`,
    channelId: String(raw?.channelId || ''),
    channelTitle: raw?.channelTitle || undefined,
    publishedAt: String(raw?.publishedAt || raw?.createdAt || new Date().toISOString()),
    durationSeconds: Number(raw?.durationSeconds || 0),
    viewsCount: Number(raw?.viewsCount || 0),
    likesCount: Number(raw?.likesCount || 0),
    commentsCount: Number(raw?.commentsCount || 0),
    privacyStatus: raw?.privacyStatus || 'public',
    isVisible: typeof raw?.isVisible === 'boolean' ? raw.isVisible : true,
    isPinned: Boolean(raw?.isPinned),
    displayOrder: Number(raw?.displayOrder || 0),
    taggedProductIds: Array.isArray(raw?.taggedProductIds) ? raw.taggedProductIds : [],
    metricsSyncedAt: String(raw?.metricsSyncedAt || raw?.updatedAt || new Date().toISOString()),
    createdAt: raw?.createdAt,
    updatedAt: raw?.updatedAt,
  };
}

const YT_SHORTS_CACHE_KEY = 'ksf_yt_shorts_cache_v1';
const YT_SHORTS_CACHE_TS_KEY = 'ksf_yt_shorts_cache_v1_ts';
const YT_SHORTS_SETTINGS_CACHE_KEY = 'ksf_yt_shorts_settings_v1';
const YT_SHORTS_SETTINGS_CACHE_TS_KEY = 'ksf_yt_shorts_settings_v1_ts';
const YT_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function readJsonCache<T>(key: string, tsKey: string): { value: T | null; ts: number } {
  if (typeof window === 'undefined' || !window.localStorage) return { value: null, ts: 0 };
  try {
    const raw = localStorage.getItem(key);
    const ts = Number(localStorage.getItem(tsKey) || '0');
    if (raw) {
      return { value: JSON.parse(raw) as T, ts };
    }
  } catch {
    // ignore
  }
  return { value: null, ts: 0 };
}

function writeJsonCache(key: string, tsKey: string, value: unknown, ts = Date.now()): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
    localStorage.setItem(tsKey, String(ts));
  } catch {
    // ignore
  }
}

/**
 * Cached loader for public storefront Community Live section.
 * Uses build-time snapshot + 6h localStorage cache + catalog_meta check instead of a permanent onSnapshot.
 */
export function subscribeVisibleYouTubeShorts(
  onUpdate: (shorts: YouTubeShortItem[]) => void,
  onError?: (err: any) => void
): () => void {
  let cancelled = false;

  const cached = readJsonCache<YouTubeShortItem[]>(YT_SHORTS_CACHE_KEY, YT_SHORTS_CACHE_TS_KEY);
  let currentList: YouTubeShortItem[] = Array.isArray(cached.value) ? cached.value : [];
  let localTs = cached.ts;

  if (currentList.length > 0) {
    onUpdate(sortYouTubeShorts(currentList));
  }

  void (async () => {
    try {
      const snapshot = await loadStaticCatalogSnapshot();
      if (cancelled) return;
      if (snapshot?.youtubeShorts && Array.isArray(snapshot.youtubeShorts)) {
        const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
        if (currentList.length === 0 || isTimestampNewer(snapshot.generatedAt, localIso)) {
          const snapList = snapshot.youtubeShorts
            .map((raw: any) => normalizeDocToShort(raw, raw?.videoId || raw?.id))
            .filter((item) => item.isVisible !== false && item.privacyStatus !== 'private');
          currentList = sortYouTubeShorts(snapList);
          localTs = Date.parse(snapshot.generatedAt) || Date.now();
          writeJsonCache(YT_SHORTS_CACHE_KEY, YT_SHORTS_CACHE_TS_KEY, currentList, localTs);
          onUpdate(currentList);
        }
      }

      if (isLikelyCrawler()) {
        if (currentList.length === 0) onUpdate([]);
        return;
      }

      const meta = await getCatalogMeta();
      if (cancelled) return;
      const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
      const isFresh = localTs > 0 && Date.now() - localTs < YT_CACHE_TTL_MS;
      const hasSnapshotArray = Array.isArray(snapshot?.youtubeShorts);
      const needsFetch =
        isStaffLiveRoute() ||
        (!hasSnapshotArray && !isFresh) ||
        isTimestampNewer(meta?.youtubeShortsUpdatedAt, localIso);

      if (!needsFetch) {
        if (currentList.length === 0) onUpdate([]);
        return;
      }

      const q = query(collection(db, 'youtube_shorts'), where('isVisible', '==', true), limit(30));
      const snap = await getDocs(q);
      if (cancelled) return;
      const list: YouTubeShortItem[] = [];
      snap.forEach((docSnap) => {
        const item = normalizeDocToShort(docSnap.data(), docSnap.id);
        if (item.privacyStatus !== 'private') {
          list.push(item);
        }
      });
      const sorted = sortYouTubeShorts(list);
      writeJsonCache(YT_SHORTS_CACHE_KEY, YT_SHORTS_CACHE_TS_KEY, sorted);
      onUpdate(sorted);
    } catch (error) {
      console.warn('[YouTubeShortsService] Visible shorts fetch note:', error);
      onError?.(error);
    }
  })();

  return () => {
    cancelled = true;
  };
}

/**
 * Real-time subscription for Admin Creators "YouTube Shorts & Storefront" tab.
 */
export function subscribeAllYouTubeShortsForAdmin(
  onUpdate: (shorts: YouTubeShortItem[]) => void,
  onError?: (err: any) => void
): () => void {
  if (!db) {
    onUpdate([]);
    return () => {};
  }

  return onSnapshot(
    collection(db, 'youtube_shorts'),
    (snapshot) => {
      const list: YouTubeShortItem[] = [];
      snapshot.forEach((docSnap) => {
        list.push(normalizeDocToShort(docSnap.data(), docSnap.id));
      });
      onUpdate(sortYouTubeShorts(list));
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, 'youtube_shorts', false);
      onError?.(error);
    }
  );
}

/**
 * Cached loader for Homepage Section Display & Auto-Sync settings.
 * Uses build-time snapshot + 6h localStorage cache + catalog_meta check instead of a permanent onSnapshot.
 */
export function subscribeYouTubeShortsDisplaySettings(
  onUpdate: (settings: YouTubeShortsDisplaySettings) => void
): () => void {
  let cancelled = false;
  const cached = readJsonCache<YouTubeShortsDisplaySettings>(
    YT_SHORTS_SETTINGS_CACHE_KEY,
    YT_SHORTS_SETTINGS_CACHE_TS_KEY
  );
  let currentSettings: YouTubeShortsDisplaySettings | null = cached.value
    ? { ...DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS, ...cached.value }
    : null;
  let localTs = cached.ts;

  onUpdate(currentSettings || DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS);

  void (async () => {
    try {
      const snapshot = await loadStaticCatalogSnapshot();
      if (cancelled) return;
      if (snapshot?.youtubeShortsSettings && typeof snapshot.youtubeShortsSettings === 'object') {
        const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
        if (!currentSettings || isTimestampNewer(snapshot.generatedAt, localIso)) {
          currentSettings = {
            ...DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS,
            ...(snapshot.youtubeShortsSettings as Partial<YouTubeShortsDisplaySettings>),
          };
          localTs = Date.parse(snapshot.generatedAt) || Date.now();
          writeJsonCache(YT_SHORTS_SETTINGS_CACHE_KEY, YT_SHORTS_SETTINGS_CACHE_TS_KEY, currentSettings, localTs);
          onUpdate(currentSettings);
        }
      }

      if (isLikelyCrawler()) return;

      const meta = await getCatalogMeta();
      if (cancelled) return;
      const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
      const isFresh = localTs > 0 && Date.now() - localTs < YT_CACHE_TTL_MS;
      const hasSnapSettings = Boolean(snapshot && 'youtubeShortsSettings' in snapshot);
      const needsFetch =
        isStaffLiveRoute() ||
        (!hasSnapSettings && !isFresh) ||
        isTimestampNewer(meta?.youtubeShortsUpdatedAt, localIso);

      if (!needsFetch) return;

      const snap = await getDoc(doc(db, 'settings', 'youtube_shorts_display'));
      if (cancelled) return;
      if (snap.exists()) {
        const nextSettings = {
          ...DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS,
          ...(snap.data() as Partial<YouTubeShortsDisplaySettings>),
        };
        writeJsonCache(YT_SHORTS_SETTINGS_CACHE_KEY, YT_SHORTS_SETTINGS_CACHE_TS_KEY, nextSettings);
        onUpdate(nextSettings);
      } else {
        writeJsonCache(
          YT_SHORTS_SETTINGS_CACHE_KEY,
          YT_SHORTS_SETTINGS_CACHE_TS_KEY,
          DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS
        );
      }
    } catch (error) {
      console.warn('[YouTubeShortsService] Display settings fetch note:', error);
    }
  })();

  return () => {
    cancelled = true;
  };
}

export async function getYouTubeShortsDisplaySettings(): Promise<YouTubeShortsDisplaySettings> {
  if (!db) return DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS;
  try {
    const snap = await getDoc(doc(db, 'settings', 'youtube_shorts_display'));
    if (snap.exists()) {
      return {
        ...DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS,
        ...(snap.data() as Partial<YouTubeShortsDisplaySettings>),
      };
    }
  } catch (err) {
    console.warn('[YouTubeShortsService] Failed to read display settings:', err);
  }
  return DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS;
}

export async function saveYouTubeShortsDisplaySettings(
  settings: Partial<YouTubeShortsDisplaySettings>
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const now = new Date().toISOString();
  const cleanPayload: Record<string, any> = { updatedAt: now };
  for (const [k, v] of Object.entries(settings)) {
    if (v !== undefined) {
      cleanPayload[k] = v;
    }
  }
  if (cleanPayload.carouselSlideIntervalSeconds !== undefined) {
    cleanPayload.carouselSlideIntervalSeconds = Math.max(
      2,
      Math.min(120, Math.round(Number(cleanPayload.carouselSlideIntervalSeconds) || 6))
    );
  }
  await setDoc(doc(db, 'settings', 'youtube_shorts_display'), cleanPayload, { merge: true });
  void bumpCatalogMeta(['youtubeShortsUpdatedAt']);
}

export async function updateYouTubeShortAdminFields(
  videoId: string,
  patch: Partial<Pick<YouTubeShortItem, 'isVisible' | 'isPinned' | 'displayOrder' | 'customTitle' | 'taggedProductIds'>>
): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  const now = new Date().toISOString();
  const cleanPatch: Record<string, any> = {
    updatedAt: now,
  };
  if (typeof patch.isVisible === 'boolean') cleanPatch.isVisible = patch.isVisible;
  if (typeof patch.isPinned === 'boolean') cleanPatch.isPinned = patch.isPinned;
  if (typeof patch.displayOrder === 'number') cleanPatch.displayOrder = patch.displayOrder;
  if (patch.customTitle !== undefined) {
    cleanPatch.customTitle = patch.customTitle ? patch.customTitle.trim().slice(0, 295) : null;
  }
  if (Array.isArray(patch.taggedProductIds)) {
    cleanPatch.taggedProductIds = patch.taggedProductIds.slice(0, 6);
  }

  await updateDoc(doc(db, 'youtube_shorts', videoId), cleanPatch);
  void bumpCatalogMeta(['youtubeShortsUpdatedAt']);
}

export async function reorderYouTubeShortsList(orderedVideoIds: string[]): Promise<void> {
  if (!db || orderedVideoIds.length === 0) return;
  const batch = writeBatch(db);
  const now = new Date().toISOString();

  orderedVideoIds.forEach((videoId, idx) => {
    const ref = doc(db, 'youtube_shorts', videoId);
    batch.update(ref, {
      displayOrder: idx + 1,
      updatedAt: now,
    });
  });

  await batch.commit();
  void bumpCatalogMeta(['youtubeShortsUpdatedAt']);
}

export async function deleteYouTubeShortRecord(videoId: string): Promise<void> {
  if (!db) throw new Error('Firestore not initialized');
  await deleteDoc(doc(db, 'youtube_shorts', videoId));
  void bumpCatalogMeta(['youtubeShortsUpdatedAt']);
}

export async function syncYouTubeChannelShortsApi(options?: {
  channelId?: string;
  maxDurationSeconds?: number;
}): Promise<YouTubeSyncResult> {
  const res = await authFetch('/api/admin/youtube/sync-shorts', {
    method: 'POST',
    body: JSON.stringify(options || {}),
  });

  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('text/html')) {
    throw new Error('Server sync endpoint unavailable.');
  }

  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || `YouTube Shorts sync failed (${res.status})`);
  }

  return data as YouTubeSyncResult;
}

let lastClientAutoSyncCheckMs = 0;

export async function triggerAutoSyncIfDue(): Promise<{
  synced: boolean;
  shorts?: YouTubeShortItem[];
}> {
  const now = Date.now();
  if (now - lastClientAutoSyncCheckMs < 60 * 1000) {
    return { synced: false };
  }
  lastClientAutoSyncCheckMs = now;

  try {
    const res = await authFetch('/api/youtube/shorts/auto-sync-check', {
      method: 'POST',
      body: JSON.stringify({}),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!res.ok || contentType.includes('text/html')) {
      return { synced: false };
    }
    const data = await res.json();
    if (data?.success && data?.synced) {
      return {
        synced: true,
        shorts: Array.isArray(data.shorts) ? sortYouTubeShorts(data.shorts) : undefined,
      };
    }
  } catch {
    // Non-blocking background auto-sync
  }
  return { synced: false };
}

export async function fetchCachedYouTubeShortsFallback(): Promise<YouTubeShortItem[]> {
  try {
    const res = await fetch(resolveApiUrl('/api/youtube/shorts/cached'));
    if (!res.ok) return [];
    const data = await res.json();
    if (data?.success && Array.isArray(data.shorts)) {
      return sortYouTubeShorts(data.shorts);
    }
  } catch {}
  return [];
}
