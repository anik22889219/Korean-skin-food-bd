import { UserProfile } from '../types';
import { auth, db, sanitizeForFirestore } from './firebase';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  DocumentSnapshot,
  QueryDocumentSnapshot,
} from 'firebase/firestore';
import { onAuthStateChanged } from 'firebase/auth';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';

const USERS_PAGE_DEFAULT_LIMIT = 100;
const USERS_CACHE_TTL_MS = 5 * 60 * 1000;

let usersCache: UserProfile[] = [];
let lastUsersFetchedAt = 0;
let usersInFlight: Promise<UserProfile[]> | null = null;

function mapUserDoc(docSnap: DocumentSnapshot | QueryDocumentSnapshot): UserProfile {
  const data = (docSnap.data() || {}) as Partial<UserProfile>;
  return {
    uid: docSnap.id || data.uid || '',
    name: data.name || 'Unnamed User',
    email: data.email || '',
    phone: data.phone || '',
    role: data.role || 'customer',
    loyaltyPoints: data.loyaltyPoints || 0,
    photoURL: data.photoURL || '',
    address: data.address || '',
    createdAt: data.createdAt,
    department: data.department || '',
    status: data.status || 'active',
    wholesaleAccess: data.wholesaleAccess === true,
    ...data,
    id: docSnap.id,
  } as UserProfile;
}

// Clear cached user directory on sign-out (never attach an eager unbounded users listener for all users)
onAuthStateChanged(auth, (currentUser) => {
  if (!currentUser) {
    usersCache = [];
    lastUsersFetchedAt = 0;
    usersInFlight = null;
  }
});

export interface UsersPageResult {
  items: UserProfile[];
  lastDoc: QueryDocumentSnapshot | null;
  hasMore: boolean;
}

export const userService = {
  getUsers(): UserProfile[] {
    return usersCache;
  },

  /**
   * Lazily fetches a bounded page of users (admin/staff use) with 5-min in-memory cache.
   */
  async fetchUsers(forceRefresh = false, maxDocs = USERS_PAGE_DEFAULT_LIMIT): Promise<UserProfile[]> {
    if (!auth.currentUser) {
      return [];
    }

    const now = Date.now();
    if (!forceRefresh && usersCache.length > 0 && now - lastUsersFetchedAt < USERS_CACHE_TTL_MS) {
      return usersCache;
    }

    if (usersInFlight && !forceRefresh) {
      return usersInFlight;
    }

    usersInFlight = (async () => {
      try {
        const q = query(collection(db, 'users'), limit(Math.min(Math.max(1, maxDocs), 200)));
        const snap = await getDocs(q);
        const list = snap.docs.map(mapUserDoc);
        usersCache = list;
        lastUsersFetchedAt = Date.now();
        try {
          queryClient.setQueryData(queryKeys.users.all, list);
        } catch {
          // ignore
        }
        return list;
      } catch (err: any) {
        if (err?.code !== 'permission-denied') {
          console.warn('[Firebase] users lazy fetch notice:', err?.message || err);
        }
        return usersCache;
      } finally {
        usersInFlight = null;
      }
    })();

    return usersInFlight;
  },

  /**
   * Cursor-paginated users fetcher for admin tables.
   */
  async fetchUsersPage(options: {
    pageSize?: number;
    startAfterDoc?: QueryDocumentSnapshot | null;
  } = {}): Promise<UsersPageResult> {
    if (!auth.currentUser) {
      return { items: [], lastDoc: null, hasMore: false };
    }
    const pageSize = Math.min(Math.max(1, options.pageSize || 50), 100);
    const constraints: any[] = [orderBy('createdAt', 'desc'), limit(pageSize + 1)];
    if (options.startAfterDoc) {
      constraints.push(startAfter(options.startAfterDoc));
    }

    try {
      const snap = await getDocs(query(collection(db, 'users'), ...constraints));
      const hasMore = snap.docs.length > pageSize;
      const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
      const items = docs.map(mapUserDoc);
      // Merge into cache without duplicates
      const mergedMap = new Map(usersCache.map((u) => [u.uid, u]));
      items.forEach((u) => mergedMap.set(u.uid, u));
      usersCache = Array.from(mergedMap.values());
      lastUsersFetchedAt = Date.now();
      return {
        items,
        lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
        hasMore,
      };
    } catch {
      // Fallback without orderBy if legacy docs lack createdAt
      const snap = await getDocs(query(collection(db, 'users'), limit(pageSize)));
      const items = snap.docs.map(mapUserDoc);
      return {
        items,
        lastDoc: snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null,
        hasMore: false,
      };
    }
  },

  getUserById(uid: string): UserProfile | undefined {
    return usersCache.find((u) => u.uid === uid);
  },

  /**
   * Single-document lookup by UID (reads only 1 document instead of the whole collection).
   */
  async fetchUserById(uid: string): Promise<UserProfile | null> {
    if (!uid) return null;
    const cached = usersCache.find((u) => u.uid === uid);
    if (cached && Date.now() - lastUsersFetchedAt < USERS_CACHE_TTL_MS) {
      return cached;
    }
    try {
      const snap = await getDoc(doc(db, 'users', uid));
      if (!snap.exists()) return null;
      const profile = mapUserDoc(snap);
      usersCache = [...usersCache.filter((u) => u.uid !== uid), profile];
      return profile;
    } catch (err: any) {
      if (err?.code !== 'permission-denied') {
        console.warn('[Firebase] fetchUserById notice:', err?.message || err);
      }
      return cached || null;
    }
  },

  async createUser(user: UserProfile): Promise<void> {
    usersCache = [...usersCache.filter((u) => u.uid !== user.uid), user];
    await setDoc(doc(db, 'users', user.uid), sanitizeForFirestore(user), { merge: true });
  },

  async updateUser(user: UserProfile): Promise<void> {
    usersCache = usersCache.map((u) => (u.uid === user.uid ? user : u));
    await setDoc(doc(db, 'users', user.uid), sanitizeForFirestore(user), { merge: true });
  },
};
