import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { db } from './firebase';
import { ProductReview } from '../types';
import { cloudinaryService } from './cloudinaryService';
import { authFetch, resolveApiUrl } from './apiClient';
import { auth } from './firebase';
import { isLikelyCrawler } from './catalogSnapshotClient';

let reviewsCache: ProductReview[] = [];
const REVIEW_FETCH_TTL_MS = 30 * 60 * 1000;
const reviewFetchedAtByKey = new Map<string, number>();

const sortByLatest = (list: ProductReview[]) =>
  [...list].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

export const reviewService = {
  // Get cached approved reviews for a product
  getProductReviews(productId: string, currentUserId?: string): ProductReview[] {
    return reviewsCache.filter((r) => {
      if (r.productId !== productId) return false;
      const status = r.status || 'approved';
      if (status === 'approved') return true;
      if (currentUserId && r.userId === currentUserId) return true;
      return false;
    });
  },

  // Load approved product reviews (+ user's own pending/rejected reviews if signed in)
  // Uses a 5-min per-product TTL cache + one-time getDocs instead of permanent onSnapshot streams
  subscribeReviews(
    productId: string,
    callback: (reviews: ProductReview[]) => void,
    currentUserId?: string
  ) {
    let cancelled = false;
    callback(this.getProductReviews(productId, currentUserId));

    if (!productId || isLikelyCrawler()) {
      return () => {};
    }

    const cacheKey = `${productId}::${currentUserId || 'anon'}`;
    const lastFetched = reviewFetchedAtByKey.get(cacheKey) || 0;
    if (lastFetched > 0 && Date.now() - lastFetched < REVIEW_FETCH_TTL_MS) {
      return () => {};
    }

    reviewFetchedAtByKey.set(cacheKey, Date.now());

    const approvedQuery = query(
      collection(db, 'product_reviews'),
      where('productId', '==', productId),
      where('status', '==', 'approved'),
      orderBy('createdAt', 'desc'),
      limit(30)
    );

    const ownQuery = currentUserId
      ? query(
          collection(db, 'product_reviews'),
          where('productId', '==', productId),
          where('userId', '==', currentUserId),
          orderBy('createdAt', 'desc'),
          limit(30)
        )
      : null;

    void Promise.all([
      getDocs(approvedQuery).catch((err) => {
        console.warn('[ReviewService] Approved reviews fetch warning:', err?.message || err);
        return null;
      }),
      ownQuery
        ? getDocs(ownQuery).catch((err) => {
            console.warn('[ReviewService] Own reviews fetch warning:', err?.message || err);
            return null;
          })
        : Promise.resolve(null),
    ]).then(([approvedSnap, ownSnap]) => {
      if (cancelled) return;
      const mergedMap = new Map<string, ProductReview>();

      if (approvedSnap) {
        approvedSnap.forEach((docSnap) => {
          const data = { id: docSnap.id, ...docSnap.data() } as ProductReview;
          if (!data.status || data.status === 'approved') {
            mergedMap.set(data.id, data);
          }
        });
      }

      if (ownSnap && currentUserId) {
        ownSnap.forEach((docSnap) => {
          const data = { id: docSnap.id, ...docSnap.data() } as ProductReview;
          if (data.userId === currentUserId) {
            mergedMap.set(data.id, data);
          }
        });
      }

      if (approvedSnap || ownSnap) {
        const merged = sortByLatest(Array.from(mergedMap.values()));
        reviewsCache = sortByLatest([
          ...reviewsCache.filter((r) => r.productId !== productId),
          ...merged,
        ]);
        callback(merged);
      } else {
        reviewFetchedAtByKey.delete(cacheKey);
        callback(this.getProductReviews(productId, currentUserId));
      }
    });

    return () => {
      cancelled = true;
    };
  },

  // Submit a new review through the server-verified moderation endpoint
  async addReview(reviewData: {
    productId: string;
    userId?: string;
    userName: string;
    userEmail?: string;
    rating: number;
    title?: string;
    comment: string;
    photos?: string[];
    isVerifiedPurchaser: boolean;
  }): Promise<{ review: ProductReview; message: string }> {
    const processedPhotos: string[] = [];
    if (reviewData.photos && reviewData.photos.length > 0) {
      for (const [idx, photoStr] of reviewData.photos.slice(0, 3).entries()) {
        if (photoStr.startsWith('data:image')) {
          try {
            const uploaded = await cloudinaryService.uploadImage(
              `Review photo ${idx + 1} for ${reviewData.productId}`,
              photoStr
            );
            processedPhotos.push(uploaded.url);
          } catch (err) {
            console.warn('[ReviewService] Photo upload fallback:', err);
            processedPhotos.push(photoStr);
          }
        } else {
          processedPhotos.push(photoStr);
        }
      }
    }

    const res = await authFetch('/api/reviews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: reviewData.productId,
        rating: reviewData.rating,
        title: reviewData.title || '',
        comment: reviewData.comment,
        userName: reviewData.userName,
        photos: processedPhotos,
      }),
    });

    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success || !json.review) {
      throw new Error(json.error || 'Could not submit your review. Please sign in and try again.');
    }

    const created: ProductReview = json.review;
    reviewsCache = sortByLatest([created, ...reviewsCache.filter((r) => r.id !== created.id)]);
    for (const key of Array.from(reviewFetchedAtByKey.keys())) {
      if (key.startsWith(`${reviewData.productId}::`)) {
        reviewFetchedAtByKey.delete(key);
      }
    }

    return {
      review: created,
      message: json.message || 'Review submitted and awaiting moderation.',
    };
  },

  // Toggle helpful vote via server endpoint
  async toggleHelpful(reviewId: string): Promise<{ helpfulCount: number; voted: boolean } | null> {
    try {
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      const res = auth.currentUser
        ? await authFetch(`/api/reviews/${encodeURIComponent(reviewId)}/helpful`, {
            method: 'POST',
            headers,
          })
        : await fetch(resolveApiUrl(`/api/reviews/${encodeURIComponent(reviewId)}/helpful`), {
            method: 'POST',
            headers,
          });

      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.success) {
        return null;
      }

      const idx = reviewsCache.findIndex((r) => r.id === reviewId);
      if (idx !== -1) {
        reviewsCache[idx] = {
          ...reviewsCache[idx],
          helpfulCount: json.helpfulCount,
        };
      }
      return { helpfulCount: json.helpfulCount, voted: Boolean(json.voted) };
    } catch (err) {
      console.warn('[ReviewService] Update helpful vote error:', err);
      return null;
    }
  },

  // Admin: fetch all product reviews (pending, approved, rejected)
  async getAdminReviews(): Promise<ProductReview[]> {
    const res = await authFetch('/api/admin/reviews');
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Failed to fetch product reviews for moderation.');
    }
    return Array.isArray(json.reviews) ? json.reviews : [];
  },

  // Admin: approve or reject a review (server recomputes product rating/reviewsCount)
  async moderateReview(
    reviewId: string,
    status: 'approved' | 'rejected' | 'pending',
    moderationNote?: string
  ): Promise<{ review: ProductReview; aggregate?: { rating: number; reviewsCount: number } }> {
    const res = await authFetch(`/api/admin/reviews/${encodeURIComponent(reviewId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status, moderationNote: moderationNote || '' }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.success) {
      throw new Error(json.error || 'Failed to update review moderation status.');
    }
    return { review: json.review, aggregate: json.aggregate };
  },
};
