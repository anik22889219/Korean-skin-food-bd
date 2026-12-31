import express from 'express';
import { z } from 'zod';
import { verifyUserOrStaffAuth } from '../../middleware/auth';
import {
  getIdTokenFromRequest,
  getFirestoreDocWithToken,
  setFirestoreDocWithToken,
} from '../../config/firebase';
import {
  getMongoCollection,
  NOTIFICATION_STATE_COLLECTION,
} from '../../config/mongodb';
import { logger } from '../../utils/logger';

const router = express.Router();

const MAX_STORED_VIEWED_IDS = 300;
const NOTIFICATION_ID_REGEX = /^[a-zA-Z0-9_:\-]{2,160}$/;

const markViewedSchema = z.object({
  notificationIds: z
    .array(z.string().trim().regex(NOTIFICATION_ID_REGEX, 'Invalid notification ID'))
    .min(1)
    .max(100),
});

/**
 * Returns the authenticated user's permanently viewed/dismissed notification IDs.
 * Reads from MongoDB first (zero Firestore reads); falls back to the user's own
 * compact Firestore doc users/{uid}/notification_state/inbox when MONGODB_URI is unset.
 */
router.get('/api/notifications/state', verifyUserOrStaffAuth, async (req, res) => {
  const uid = String((req as any).user?.uid || '').trim();
  if (!uid) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  // 1. Prefer MongoDB (0 Firestore reads)
  const mongoCol = await getMongoCollection<{
    userId: string;
    notificationId: string;
    viewedAt: string;
  }>(NOTIFICATION_STATE_COLLECTION);

  if (mongoCol) {
    try {
      const docs = await mongoCol
        .find({ userId: uid }, { projection: { _id: 0, notificationId: 1 } })
        .sort({ viewedAt: -1 })
        .limit(MAX_STORED_VIEWED_IDS)
        .toArray();

      return res.json({
        success: true,
        source: 'mongodb',
        viewedIds: docs.map((d) => d.notificationId).filter(Boolean),
      });
    } catch (err: any) {
      logger.warn('notifications', 'MongoDB state read warning; falling back to Firestore', {
        error: err?.message,
      });
    }
  }

  // 2. Fallback to caller-scoped Firestore doc: users/{uid}/notification_state/inbox
  try {
    const idToken = getIdTokenFromRequest(req);
    const stateDoc = await getFirestoreDocWithToken(
      `users/${encodeURIComponent(uid)}/notification_state`,
      'inbox',
      idToken
    );
    const viewedIds = Array.isArray(stateDoc?.viewedIds)
      ? stateDoc.viewedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    return res.json({
      success: true,
      source: 'firestore',
      viewedIds,
    });
  } catch (err: any) {
    logger.warn('notifications', 'Firestore fallback state read warning', {
      error: err?.message,
    });
    return res.json({
      success: true,
      source: 'none',
      viewedIds: [],
    });
  }
});

/**
 * Permanently marks one or more notification IDs as viewed for the authenticated user
 * so they will never be shown again to this user across reloads or devices.
 */
router.post('/api/notifications/state/view', verifyUserOrStaffAuth, async (req, res) => {
  const uid = String((req as any).user?.uid || '').trim();
  if (!uid) {
    return res.status(401).json({ success: false, error: 'Unauthorized' });
  }

  const parsed = markViewedSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Invalid notificationIds payload.',
    });
  }

  const uniqueIds = Array.from(new Set(parsed.data.notificationIds));
  const nowIso = new Date().toISOString();

  // 1. Prefer MongoDB bulk upsert (0 Firestore writes)
  const mongoCol = await getMongoCollection(NOTIFICATION_STATE_COLLECTION);
  if (mongoCol) {
    try {
      await mongoCol.bulkWrite(
        uniqueIds.map((notificationId) => ({
          updateOne: {
            filter: { userId: uid, notificationId },
            update: {
              $setOnInsert: {
                userId: uid,
                notificationId,
                viewedAt: nowIso,
              },
            },
            upsert: true,
          },
        })),
        { ordered: false }
      );

      return res.json({
        success: true,
        source: 'mongodb',
        recorded: uniqueIds.length,
      });
    } catch (err: any) {
      logger.warn('notifications', 'MongoDB state write warning; falling back to Firestore', {
        error: err?.message,
      });
    }
  }

  // 2. Fallback to caller's single compact Firestore doc: users/{uid}/notification_state/inbox
  try {
    const idToken = getIdTokenFromRequest(req);
    const existingDoc = await getFirestoreDocWithToken(
      `users/${encodeURIComponent(uid)}/notification_state`,
      'inbox',
      idToken
    );
    const prevIds: string[] = Array.isArray(existingDoc?.viewedIds)
      ? existingDoc.viewedIds.filter((id: unknown): id is string => typeof id === 'string')
      : [];

    const merged = Array.from(new Set([...uniqueIds, ...prevIds])).slice(0, MAX_STORED_VIEWED_IDS);
    await setFirestoreDocWithToken(
      `users/${encodeURIComponent(uid)}/notification_state`,
      'inbox',
      {
        userId: uid,
        viewedIds: merged,
        updatedAt: nowIso,
      },
      idToken,
      false
    );

    return res.json({
      success: true,
      source: 'firestore',
      recorded: uniqueIds.length,
    });
  } catch (err: any) {
    logger.warn('notifications', 'Firestore fallback state write warning', {
      error: err?.message,
    });
    return res.status(500).json({
      success: false,
      error: 'Could not persist notification state.',
    });
  }
});

export default router;
