import { MongoClient, Db, Collection, Document } from 'mongodb';
import { logger } from '../utils/logger';

export const ALLOWED_MONGO_LOG_COLLECTIONS = [
  'audit_logs',
  'inventory_logs',
  'stock_movements',
  'ai_agent_runs',
  'slack_error_logs',
  'reel_metric_audits',
] as const;

export type AllowedMongoLogCollection = (typeof ALLOWED_MONGO_LOG_COLLECTIONS)[number];

export const NOTIFICATION_STATE_COLLECTION = 'user_notification_states';

const ALLOWED_LOG_COLLECTION_SET = new Set<string>(ALLOWED_MONGO_LOG_COLLECTIONS);

let clientPromise: Promise<MongoClient | null> | null = null;
let cachedDb: Db | null = null;
let cachedDbName: string | null = null;
let indexesEnsured = false;
let indexesInFlight: Promise<void> | null = null;
let mongoDisabled = false;
let missingUriLogged = false;

export function isAllowedLogCollection(name: string): name is AllowedMongoLogCollection {
  return ALLOWED_LOG_COLLECTION_SET.has(name);
}

function resolveMongoUri(): string {
  const raw = (process.env.MONGODB_URI || process.env.MONGO_URI || '').trim();
  return raw.replace(/^['"]|['"]$/g, '').trim();
}

export function isMongoConfigured(): boolean {
  if (mongoDisabled) return false;
  const uri = resolveMongoUri();
  return uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://');
}

/**
 * Recursively strips any key starting with "$" or containing "." to prevent
 * MongoDB operator injection on untrusted payloads.
 */
export function sanitizeForMongo<T>(input: T, depth = 0): T {
  if (depth > 8 || input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.slice(0, 200).map((item) => sanitizeForMongo(item, depth + 1)) as unknown as T;
  }
  if (input instanceof Date) return input;
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v === undefined) continue;
      if (k.startsWith('$') || k.includes('.')) continue;
      out[k] = sanitizeForMongo(v, depth + 1);
    }
    return out as T;
  }
  return input;
}

const DEFAULT_MONGODB_DB_NAME = 'korean_skinfood_logs';
const SYSTEM_MONGO_DB_NAMES = new Set(['admin', 'local', 'config']);
// Keep database names <= 32 bytes so multi-tenant/Atlas prefixes (e.g. "<project>#<dbName>")
// stay strictly under MongoDB's 63-byte server namespace limit and reject pasted secrets/tokens.
const MAX_MONGO_DB_NAME_BYTES = 32;
const VALID_MONGO_DB_NAME_REGEX = /^[a-zA-Z0-9_-]{1,32}$/;

function isInvalidDbNameError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '').toLowerCase();
  return msg.includes('invalid database name');
}

async function runIndexDefinitions(db: Db): Promise<void> {
  await Promise.all([
    db.collection('audit_logs').createIndex({ createdAt: -1 }),
    db.collection('audit_logs').createIndex({ entityType: 1, createdAt: -1 }),
    db.collection('inventory_logs').createIndex({ createdAt: -1 }),
    db.collection('inventory_logs').createIndex({ productId: 1, createdAt: -1 }),
    db.collection('inventory_logs').createIndex({ orderId: 1 }),
    db.collection('stock_movements').createIndex({ createdAt: -1 }),
    db.collection('stock_movements').createIndex({ productId: 1, createdAt: -1 }),
    db.collection('stock_movements').createIndex({ orderId: 1 }),
    db.collection('ai_agent_runs').createIndex({ timestamp: -1 }),
    db.collection('ai_agent_runs').createIndex({ agentType: 1, timestamp: -1 }),
    db.collection('slack_error_logs').createIndex({ timestamp: -1 }),
    db.collection('slack_error_logs').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('reel_metric_audits').createIndex({ createdAt: -1 }),
    db.collection('reel_metric_audits').createIndex({ creatorReelId: 1, createdAt: -1 }),
    db.collection(NOTIFICATION_STATE_COLLECTION).createIndex(
      { userId: 1, notificationId: 1 },
      { unique: true }
    ),
    db.collection(NOTIFICATION_STATE_COLLECTION).createIndex({ userId: 1, viewedAt: -1 }),
  ]);
}

async function ensureIndexes(client: MongoClient, db: Db, dbName: string): Promise<void> {
  if (indexesEnsured) return;
  if (indexesInFlight) return indexesInFlight;

  indexesInFlight = (async () => {
    try {
      await runIndexDefinitions(db);
      indexesEnsured = true;
    } catch (err: any) {
      if (isInvalidDbNameError(err) && dbName !== DEFAULT_MONGODB_DB_NAME) {
        logger.info(
          'mongodb',
          `Database name "${dbName}" rejected by server; switching to fallback "${DEFAULT_MONGODB_DB_NAME}"`
        );
        const fallbackDb = client.db(DEFAULT_MONGODB_DB_NAME);
        cachedDb = fallbackDb;
        cachedDbName = DEFAULT_MONGODB_DB_NAME;
        try {
          await runIndexDefinitions(fallbackDb);
          indexesEnsured = true;
          return;
        } catch (fallbackErr: any) {
          if (isInvalidDbNameError(fallbackErr)) {
            mongoDisabled = true;
            cachedDb = null;
            cachedDbName = null;
          }
          logger.warn('mongodb', 'Index initialization warning', { error: fallbackErr?.message });
          return;
        }
      }

      if (isInvalidDbNameError(err)) {
        mongoDisabled = true;
        cachedDb = null;
        cachedDbName = null;
      }
      logger.warn('mongodb', 'Index initialization warning', { error: err?.message });
    } finally {
      indexesInFlight = null;
    }
  })();

  return indexesInFlight;
}

export function isValidMongoDbName(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (Buffer.byteLength(trimmed, 'utf8') > MAX_MONGO_DB_NAME_BYTES) return false;
  return VALID_MONGO_DB_NAME_REGEX.test(trimmed);
}

function resolveMongoDbName(client: MongoClient): string {
  const rawEnvDbName = (process.env.MONGODB_DB_NAME || '').trim();
  if (rawEnvDbName) {
    if (
      isValidMongoDbName(rawEnvDbName) &&
      !SYSTEM_MONGO_DB_NAMES.has(rawEnvDbName.toLowerCase())
    ) {
      return rawEnvDbName;
    }
    logger.info(
      'mongodb',
      'Ignoring invalid or oversized MONGODB_DB_NAME environment value; using fallback database name'
    );
  }

  const uriDbName = String(client.options?.dbName || '').trim();
  if (
    uriDbName &&
    uriDbName.toLowerCase() !== 'test' &&
    isValidMongoDbName(uriDbName) &&
    !SYSTEM_MONGO_DB_NAMES.has(uriDbName.toLowerCase())
  ) {
    return uriDbName;
  }

  return DEFAULT_MONGODB_DB_NAME;
}

export async function getMongoDb(): Promise<Db | null> {
  if (mongoDisabled) return null;
  if (cachedDb) return cachedDb;
  if (!isMongoConfigured()) {
    if (!missingUriLogged) {
      missingUriLogged = true;
      logger.info('mongodb', 'MONGODB_URI not configured; using Firestore fallback for logs and notification state');
    }
    return null;
  }

  if (!clientPromise) {
    const uri = resolveMongoUri();
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 10000,
      connectTimeoutMS: 10000,
    });

    clientPromise = client
      .connect()
      .then((connected) => {
        logger.info('mongodb', 'Connected to MongoDB for log offloading & notification state');
        return connected;
      })
      .catch((err) => {
        logger.warn('mongodb', 'MongoDB connection failed; falling back to Firestore', {
          error: err?.message,
        });
        clientPromise = null;
        return null;
      });
  }

  const client = await clientPromise;
  if (!client) return null;

  const dbName = cachedDbName || resolveMongoDbName(client);
  cachedDbName = dbName;
  cachedDb = client.db(dbName);
  await ensureIndexes(client, cachedDb, dbName);
  return cachedDb;
}

export async function getMongoCollection<T extends Document = Document>(
  name: string
): Promise<Collection<T> | null> {
  const db = await getMongoDb();
  if (!db) return null;
  return db.collection<T>(name);
}

/**
 * Inserts a single log entry into MongoDB. Returns true if persisted to MongoDB,
 * false if MongoDB is unavailable so the caller can optionally fallback to Firestore.
 */
export async function writeLogToMongo(
  collectionName: AllowedMongoLogCollection,
  entry: Record<string, any>
): Promise<boolean> {
  const col = await getMongoCollection(collectionName);
  if (!col) return false;
  try {
    const nowIso = new Date().toISOString();
    const sanitized = sanitizeForMongo({
      ...entry,
      createdAt: entry.createdAt || entry.timestamp || nowIso,
      ...(collectionName === 'slack_error_logs'
        ? { expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000) }
        : {}),
    });
    await col.insertOne(sanitized);
    return true;
  } catch (err: any) {
    logger.warn('mongodb', `Failed to insert into ${collectionName}`, { error: err?.message });
    return false;
  }
}

/**
 * Inserts a batch of log entries into MongoDB in one round-trip.
 */
export async function writeLogsBatchToMongo(
  collectionName: AllowedMongoLogCollection,
  entries: Record<string, any>[]
): Promise<boolean> {
  if (!entries.length) return true;
  const col = await getMongoCollection(collectionName);
  if (!col) return false;
  try {
    const nowIso = new Date().toISOString();
    const docs = entries.slice(0, 100).map((entry) =>
      sanitizeForMongo({
        ...entry,
        createdAt: entry.createdAt || entry.timestamp || nowIso,
        ...(collectionName === 'slack_error_logs'
          ? { expiresAt: new Date(Date.now() + 90 * 24 * 60 * 60 * 1000) }
          : {}),
      })
    );
    await col.insertMany(docs, { ordered: false });
    return true;
  } catch (err: any) {
    logger.warn('mongodb', `Batch insert failed for ${collectionName}`, { error: err?.message });
    return false;
  }
}

export interface MongoLogQueryOptions {
  limit?: number;
  before?: string;
  productId?: string;
  orderId?: string;
  entityType?: string;
  type?: string;
  source?: string;
  agentType?: string;
  startDate?: string;
  endDate?: string;
}

/**
 * Cursor-paginated query against a MongoDB log collection.
 */
export async function queryLogsFromMongo(
  collectionName: AllowedMongoLogCollection,
  options: MongoLogQueryOptions = {}
): Promise<{ items: Record<string, any>[]; nextCursor: string | null } | null> {
  const col = await getMongoCollection(collectionName);
  if (!col) return null;

  const sortField =
    collectionName === 'ai_agent_runs' || collectionName === 'slack_error_logs'
      ? 'timestamp'
      : 'createdAt';
  const safeLimit = Math.min(Math.max(Number(options.limit) || 50, 1), 100);

  const filter: Record<string, any> = {};
  if (typeof options.productId === 'string' && options.productId.trim()) {
    filter.productId = options.productId.trim();
  }
  if (typeof options.orderId === 'string' && options.orderId.trim()) {
    filter.orderId = options.orderId.trim();
  }
  if (typeof options.entityType === 'string' && options.entityType.trim()) {
    filter.entityType = options.entityType.trim();
  }
  if (typeof options.type === 'string' && options.type.trim()) {
    filter.type = options.type.trim();
  }
  if (typeof options.source === 'string' && options.source.trim()) {
    filter.source = options.source.trim();
  }
  if (typeof options.agentType === 'string' && options.agentType.trim()) {
    filter.agentType = options.agentType.trim();
  }

  const timeRange: Record<string, string> = {};
  if (typeof options.before === 'string' && options.before.trim()) {
    timeRange.$lt = options.before.trim();
  }
  if (typeof options.startDate === 'string' && options.startDate.trim()) {
    timeRange.$gte = options.startDate.trim();
  }
  if (typeof options.endDate === 'string' && options.endDate.trim()) {
    timeRange.$lte = options.endDate.trim();
  }
  if (Object.keys(timeRange).length > 0) {
    filter[sortField] = timeRange;
  }

  try {
    const rows = await col
      .find(filter, { projection: { _id: 0 } })
      .sort({ [sortField]: -1 })
      .limit(safeLimit + 1)
      .toArray();

    const hasMore = rows.length > safeLimit;
    const items = hasMore ? rows.slice(0, safeLimit) : rows;
    const lastItem = items[items.length - 1];
    const nextCursor = hasMore && lastItem ? String(lastItem[sortField] || '') || null : null;

    return { items, nextCursor };
  } catch (err: any) {
    logger.warn('mongodb', `Failed to query ${collectionName}`, { error: err?.message });
    return null;
  }
}
