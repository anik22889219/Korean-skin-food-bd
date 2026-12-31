import express from 'express';
import { z } from 'zod';
import { verifyAdminAuth } from '../../middleware/auth';
import {
  ALLOWED_MONGO_LOG_COLLECTIONS,
  AllowedMongoLogCollection,
  isAllowedLogCollection,
  isMongoConfigured,
  getMongoDb,
  queryLogsFromMongo,
  writeLogToMongo,
  writeLogsBatchToMongo,
} from '../../config/mongodb';

const router = express.Router();

const singleLogBodySchema = z.object({
  entry: z.record(z.string(), z.unknown()),
});

const batchLogsBodySchema = z.object({
  entries: z
    .array(
      z.object({
        collection: z.enum(ALLOWED_MONGO_LOG_COLLECTIONS),
        entry: z.record(z.string(), z.unknown()),
      })
    )
    .min(1)
    .max(100),
});

router.get('/api/logs/status', verifyAdminAuth, async (_req, res) => {
  const configured = isMongoConfigured();
  const db = configured ? await getMongoDb() : null;
  return res.json({
    success: true,
    mongodbConfigured: configured,
    mongodbConnected: Boolean(db),
    offloadedCollections: ALLOWED_MONGO_LOG_COLLECTIONS,
  });
});

router.get('/api/logs/:collection', verifyAdminAuth, async (req, res) => {
  const rawCollection = String(req.params.collection || '').trim();
  if (!isAllowedLogCollection(rawCollection)) {
    return res.status(400).json({
      success: false,
      error: `Unsupported log collection. Allowed: ${ALLOWED_MONGO_LOG_COLLECTIONS.join(', ')}`,
    });
  }

  const limitParam = Number(req.query.limit || 50);
  const safeLimit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 100) : 50;

  const result = await queryLogsFromMongo(rawCollection, {
    limit: safeLimit,
    before: typeof req.query.before === 'string' ? req.query.before : undefined,
    productId: typeof req.query.productId === 'string' ? req.query.productId : undefined,
    orderId: typeof req.query.orderId === 'string' ? req.query.orderId : undefined,
    entityType: typeof req.query.entityType === 'string' ? req.query.entityType : undefined,
    type: typeof req.query.type === 'string' ? req.query.type : undefined,
    source: typeof req.query.source === 'string' ? req.query.source : undefined,
    agentType: typeof req.query.agentType === 'string' ? req.query.agentType : undefined,
    startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
    endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
  });

  if (!result) {
    return res.json({
      success: true,
      source: 'unavailable',
      items: [],
      nextCursor: null,
    });
  }

  return res.json({
    success: true,
    source: 'mongodb',
    items: result.items,
    nextCursor: result.nextCursor,
  });
});

router.post('/api/logs/batch', verifyAdminAuth, async (req, res) => {
  const parsed = batchLogsBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Invalid log batch payload.',
    });
  }

  const grouped = new Map<AllowedMongoLogCollection, Record<string, any>[]>();
  for (const item of parsed.data.entries) {
    const list = grouped.get(item.collection) || [];
    list.push({
      ...item.entry,
      actorUid: (req as any).user?.uid || item.entry.actorUid,
    });
    grouped.set(item.collection, list);
  }

  let persistedCount = 0;
  let usedMongo = false;

  for (const [colName, docs] of grouped.entries()) {
    const ok = await writeLogsBatchToMongo(colName, docs);
    if (ok) {
      usedMongo = true;
      persistedCount += docs.length;
    }
  }

  return res.json({
    success: true,
    source: usedMongo ? 'mongodb' : 'unavailable',
    persistedCount,
  });
});

router.post('/api/logs/:collection', verifyAdminAuth, async (req, res) => {
  const rawCollection = String(req.params.collection || '').trim();
  if (!isAllowedLogCollection(rawCollection)) {
    return res.status(400).json({
      success: false,
      error: 'Unsupported log collection.',
    });
  }

  const parsed = singleLogBodySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      success: false,
      error: 'Invalid log entry payload.',
    });
  }

  const persisted = await writeLogToMongo(rawCollection, {
    ...parsed.data.entry,
    actorUid: (req as any).user?.uid || parsed.data.entry.actorUid,
  });

  return res.json({
    success: true,
    source: persisted ? 'mongodb' : 'unavailable',
    persisted,
  });
});

export default router;
