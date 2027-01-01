import { Product, InventoryLog, StockMovement, StockReceipt, StockReceiptItem } from '../types';
import { auth, db, handleFirestoreError, OperationType, sanitizeForFirestore } from './firebase';
import { collection, onSnapshot, doc, setDoc, deleteDoc, query, orderBy, limit, startAfter, writeBatch, runTransaction, getDoc, getDocs, where } from 'firebase/firestore';
import { INITIAL_PRODUCTS } from '../data/allProducts';
import { normalizeBarcode, findProductByScannedCode } from '../utils/barcode';
import { getCanonicalBrandName } from '../data/brands';
import { normalizeProductPricing } from '../utils/pricing';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';
import { posOfflineStorage } from './posOfflineStorage';
import { fetchLogsFromMongo, postLogToMongo } from './mongoLogClient';
import {
  bumpCatalogMeta,
  getCatalogMeta,
  isLikelyCrawler,
  isStaffLiveRoute,
  isTimestampNewer,
  loadStaticCatalogSnapshot,
} from './catalogSnapshotClient';

const PRODUCTS_SYNC_TS_KEY = 'ksf_products_synced_at_v1';
const PRODUCTS_CACHE_TTL_MS = 24 * 60 * 60 * 1000;

function normalizeProductDoc(rawData: Product, docId?: string): Product {
  const data = normalizeProductPricing(rawData);
  const normalizedBrand = getCanonicalBrandName(data.brand) || data.brand;
  return {
    ...data,
    id: docId || data.id,
    brand: normalizedBrand,
    barcodeNormalized: data.barcodeNormalized || normalizeBarcode(data.barcode),
  };
}

function readProductsSyncedAt(): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return localStorage.getItem(PRODUCTS_SYNC_TS_KEY);
  } catch {
    return null;
  }
}

function writeProductsSyncedAt(iso: string): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(PRODUCTS_SYNC_TS_KEY, iso);
  } catch {
    // ignore
  }
}

// Ensure products cache starts with INITIAL_PRODUCTS for instant availability
let productsCache: Product[] = INITIAL_PRODUCTS;
let hasHydratedStorefrontProducts = false;
let storefrontHydrationPromise: Promise<Product[]> | null = null;
let productsRealtimeStarted = false;

if (typeof window !== 'undefined') {
  posOfflineStorage.getCachedProducts().then((cached) => {
    if (cached && cached.length > 0 && !hasHydratedStorefrontProducts) {
      productsCache = cached;
      notifySubscribers();
      try {
        queryClient.setQueryData(queryKeys.products.all, cached);
      } catch {}
    }
  }).catch(() => {});
}
let inventoryLogsCache: InventoryLog[] = [];
let stockMovementsCache: StockMovement[] = [];
let stockReceiptsCache: StockReceipt[] = [];

// Subscribers for real-time UI synchronization
const subscribers = new Set<(products: Product[]) => void>();
const receiptSubscribers = new Set<(receipts: StockReceipt[]) => void>();

function notifySubscribers() {
  subscribers.forEach(cb => {
    try {
      cb(productsCache);
    } catch (e) {
      console.error('[ProductService] Subscriber error:', e);
    }
  });
}

function notifyReceiptSubscribers() {
  receiptSubscribers.forEach(cb => {
    try {
      cb(stockReceiptsCache);
    } catch (e) {
      console.error('[ProductService] Receipt subscriber error:', e);
    }
  });
}

// Seeding disabled since demo products were removed
let isSeedingDone = true;
async function seedInitialProductsIfMissing(existingDocsCount: number) {
  isSeedingDone = true;
}

function publishProducts(prods: Product[], syncedAtIso?: string) {
  productsCache = prods;
  notifySubscribers();
  posOfflineStorage.cacheProducts(prods).catch(() => {});
  if (syncedAtIso) {
    writeProductsSyncedAt(syncedAtIso);
  }
  try {
    queryClient.setQueryData(queryKeys.products.all, prods);
    queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
    queryClient.invalidateQueries({ queryKey: queryKeys.brands.all });
    queryClient.invalidateQueries({ queryKey: queryKeys.categories.all });
  } catch {
    // Ignored if queryClient not initialized in testing
  }
}

async function hydrateProductsForStorefront(forceRefresh = false): Promise<Product[]> {
  if (typeof window === 'undefined') return productsCache;
  if (storefrontHydrationPromise && !forceRefresh) return storefrontHydrationPromise;

  storefrontHydrationPromise = (async () => {
    try {
      const [offlineProds, snapshot] = await Promise.all([
        posOfflineStorage.getCachedProducts().catch(() => [] as Product[]),
        loadStaticCatalogSnapshot(),
      ]);

      let effectiveSyncedAt = readProductsSyncedAt();
      let hasLiveLocalCache = offlineProds.length > 0;
      if (offlineProds.length > 0 && !productsRealtimeStarted) {
        productsCache = offlineProds;
      }

      if (snapshot?.products && Array.isArray(snapshot.products) && snapshot.products.length > 0) {
        if (!hasLiveLocalCache || isTimestampNewer(snapshot.generatedAt, effectiveSyncedAt)) {
          const normalizedSnap = snapshot.products.map((raw: any) =>
            normalizeProductDoc(raw as Product, raw?.id)
          );
          publishProducts(normalizedSnap, snapshot.generatedAt);
          effectiveSyncedAt = snapshot.generatedAt;
          hasLiveLocalCache = true;
        }
      }

      if (isLikelyCrawler()) {
        hasHydratedStorefrontProducts = true;
        return productsCache;
      }

      const meta = await getCatalogMeta(forceRefresh);
      const localAgeMs = effectiveSyncedAt ? Date.now() - Date.parse(effectiveSyncedAt) : Infinity;
      const isLocalStale = !hasLiveLocalCache || !Number.isFinite(localAgeMs) || localAgeMs > PRODUCTS_CACHE_TTL_MS;
      const needsRemoteRefresh =
        forceRefresh ||
        isLocalStale ||
        isTimestampNewer(meta?.productsUpdatedAt, effectiveSyncedAt);

      if (!needsRemoteRefresh) {
        hasHydratedStorefrontProducts = true;
        return productsCache;
      }

      const snap = await getDocs(query(collection(db, 'products'), limit(400)));
      const prods: Product[] = [];
      snap.forEach((docSnap) => {
        prods.push(normalizeProductDoc(docSnap.data() as Product, docSnap.id));
      });
      if (prods.length > 0) {
        publishProducts(prods, meta?.productsUpdatedAt || new Date().toISOString());
      }
      hasHydratedStorefrontProducts = true;
      return productsCache;
    } catch (err: any) {
      console.warn('[ProductService] hydrateProductsForStorefront warning, keeping cached products:', err);
      hasHydratedStorefrontProducts = true;
      return productsCache;
    } finally {
      storefrontHydrationPromise = null;
    }
  })();

  return storefrontHydrationPromise;
}

// Lazy auth-gated real-time listener for Admin/POS routes ONLY (avoids 250+ Read Units per public visit)
function startRealtimeProductsListener() {
  if (productsRealtimeStarted || !auth.currentUser) return;
  productsRealtimeStarted = true;
  onSnapshot(query(collection(db, 'products'), limit(400)), (snapshot) => {
    const prods: Product[] = [];
    snapshot.forEach((docSnap) => {
      prods.push(normalizeProductDoc(docSnap.data() as Product, docSnap.id));
    });

    if (snapshot.empty && !isSeedingDone) {
      seedInitialProductsIfMissing(0);
    } else {
      isSeedingDone = true;
      hasHydratedStorefrontProducts = true;
      publishProducts(prods, new Date().toISOString());
    }
  }, (err) => {
    productsRealtimeStarted = false;
    console.warn('[Firebase] products onSnapshot warning:', err);
    if (err?.code === 'permission-denied' || err?.message?.includes('permission') || err?.message?.includes('Permission')) {
      handleFirestoreError(err, OperationType.GET, 'products', false);
    }
  });
}

// Lazy, auth-gated real-time listeners for admin inventory collections (avoids 600+ reads per storefront page load)
let inventoryLogsListenerStarted = false;
let stockMovementsListenerStarted = false;
let stockReceiptsListenerStarted = false;

function ensureInventoryLogsListener() {
  if (inventoryLogsListenerStarted || !auth.currentUser) return;
  inventoryLogsListenerStarted = true;
  onSnapshot(query(collection(db, 'inventory_logs'), orderBy('createdAt', 'desc'), limit(50)), (snapshot) => {
    const logs: InventoryLog[] = [];
    snapshot.forEach((docSnap) => {
      logs.push(docSnap.data() as InventoryLog);
    });
    inventoryLogsCache = logs;
    try {
      queryClient.setQueryData(queryKeys.inventory.logsRecent(), logs);
      queryClient.setQueryData(queryKeys.inventory.logs(), logs);
      queryClient.invalidateQueries({ queryKey: queryKeys.inventory.logsAll() });
    } catch {
      // Safe guard
    }
  }, (err) => {
    inventoryLogsListenerStarted = false;
    console.warn('[Firebase] inventory_logs onSnapshot warning:', err?.code || err?.message || err);
    if (err?.code === 'permission-denied') {
      handleFirestoreError(err, OperationType.GET, 'inventory_logs', false);
    }
  });
}

function ensureStockMovementsListener() {
  if (stockMovementsListenerStarted || !auth.currentUser) return;
  stockMovementsListenerStarted = true;
  onSnapshot(query(collection(db, 'stock_movements'), orderBy('createdAt', 'desc'), limit(50)), (snapshot) => {
    const movements: StockMovement[] = [];
    snapshot.forEach((docSnap) => {
      movements.push(docSnap.data() as StockMovement);
    });
    stockMovementsCache = movements;
    try {
      queryClient.setQueryData(queryKeys.inventory.movementsRecent(), movements);
      queryClient.setQueryData(queryKeys.inventory.movements(), movements);
      queryClient.invalidateQueries({ queryKey: queryKeys.inventory.movementsAll() });
    } catch {
      // Safe guard
    }
  }, (err) => {
    stockMovementsListenerStarted = false;
    console.warn('[Firebase] stock_movements onSnapshot warning:', err?.code || err?.message || err);
  });
}

function ensureStockReceiptsListener() {
  if (stockReceiptsListenerStarted || !auth.currentUser) return;
  stockReceiptsListenerStarted = true;
  onSnapshot(query(collection(db, 'stock_receipts'), orderBy('createdAt', 'desc'), limit(50)), (snapshot) => {
    const receipts: StockReceipt[] = [];
    snapshot.forEach((docSnap) => {
      receipts.push(docSnap.data() as StockReceipt);
    });
    stockReceiptsCache = receipts;
    notifyReceiptSubscribers();
    try {
      queryClient.setQueryData(queryKeys.inventory.receiptsRecent(), receipts);
      queryClient.setQueryData(queryKeys.inventory.receipts(), receipts);
      queryClient.invalidateQueries({ queryKey: queryKeys.inventory.receiptsAll() });
    } catch {
      // Safe guard
    }
  }, (err) => {
    stockReceiptsListenerStarted = false;
    console.warn('[Firebase] stock_receipts onSnapshot warning:', err?.code || err?.message || err);
  });
}

export const productService = {
  enableRealtimeProductsListener(): void {
    startRealtimeProductsListener();
  },

  getProducts(): Product[] {
    if (isStaffLiveRoute() && auth.currentUser) {
      startRealtimeProductsListener();
    }
    return productsCache;
  },

  async fetchProducts(forceRefresh = false): Promise<Product[]> {
    if (!forceRefresh && hasHydratedStorefrontProducts && productsCache.length > 0) {
      return productsCache;
    }
    return hydrateProductsForStorefront(forceRefresh);
  },

  async fetchProductById(idOrSlug: string): Promise<Product | null> {
    const cleanParam = (idOrSlug || '').trim();
    const lowerParam = cleanParam.toLowerCase();
    const findInCache = () =>
      productsCache.find(
        p => p.id === cleanParam || (p.seoSlug && p.seoSlug.toLowerCase() === lowerParam)
      );

    let local = findInCache();
    if (local) return local;

    if (!hasHydratedStorefrontProducts) {
      await hydrateProductsForStorefront();
      local = findInCache();
      if (local) return local;
    }

    if (isLikelyCrawler()) {
      return posOfflineStorage.lookupProductOffline(cleanParam) || null;
    }

    try {
      const docSnap = await getDoc(doc(db, 'products', cleanParam));
      if (docSnap.exists()) {
        const prod = normalizeProductDoc(docSnap.data() as Product, docSnap.id);
        productsCache = [...productsCache.filter(p => p.id !== prod.id), prod];
        try {
          queryClient.setQueryData(queryKeys.products.detail(cleanParam), prod);
        } catch {
          // Safe guard
        }
        return prod;
      }

      // Fallback: resolve by seoSlug (uses indexed products.seoSlug)
      const slugQuery = query(
        collection(db, 'products'),
        where('seoSlug', '==', lowerParam),
        limit(1)
      );
      const slugSnap = await getDocs(slugQuery);
      if (!slugSnap.empty) {
        const matchDoc = slugSnap.docs[0];
        const prod = normalizeProductDoc(matchDoc.data() as Product, matchDoc.id);
        productsCache = [...productsCache.filter(p => p.id !== prod.id), prod];
        try {
          queryClient.setQueryData(queryKeys.products.detail(cleanParam), prod);
        } catch {
          // Safe guard
        }
        return prod;
      }

      const offlineMatch = posOfflineStorage.lookupProductOffline(cleanParam);
      return offlineMatch || null;
    } catch (err) {
      console.warn('[ProductService] fetchProductById error (checking offline storage):', err);
      const offlineMatch = posOfflineStorage.lookupProductOffline(cleanParam);
      return offlineMatch || null;
    }
  },

  subscribe(callback: (products: Product[]) => void): () => void {
    subscribers.add(callback);
    callback(productsCache);
    if (!hasHydratedStorefrontProducts && typeof window !== 'undefined') {
      void hydrateProductsForStorefront();
    }
    return () => {
      subscribers.delete(callback);
    };
  },

  async saveProducts(products: Product[]) {
    const normalized = products.map(p => normalizeProductPricing(p));
    productsCache = normalized;
    notifySubscribers();
    posOfflineStorage.cacheProducts(normalized).catch(() => {});
    try {
      queryClient.setQueryData(queryKeys.products.all, normalized);
      queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
      queryClient.invalidateQueries({ queryKey: queryKeys.brands.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.categories.all });
    } catch {
      // Safe guard
    }
    const BATCH_SIZE = 40;
    for (let i = 0; i < normalized.length; i += BATCH_SIZE) {
      const chunk = normalized.slice(i, i + BATCH_SIZE);
      const batch = writeBatch(db);
      chunk.forEach(p => {
        batch.set(doc(db, 'products', p.id), sanitizeForFirestore(p), { merge: true });
      });
      await batch.commit().catch(console.error);
    }
    void bumpCatalogMeta(['productsUpdatedAt']);
  },

  getProductById(idOrSlug: string): Product | undefined {
    const cleanParam = (idOrSlug || '').trim();
    const lowerParam = cleanParam.toLowerCase();
    const mem = productsCache.find(
      p => p.id === cleanParam || (p.seoSlug && p.seoSlug.toLowerCase() === lowerParam)
    );
    if (mem) return mem;
    return posOfflineStorage.lookupProductOffline(cleanParam);
  },

  getProductByBarcode(barcode: string): Product | undefined {
    const mem = findProductByScannedCode(productsCache, barcode).product;
    if (mem) return mem;
    return posOfflineStorage.lookupProductOffline(barcode);
  },

  createProduct(product: Omit<Product, 'qrCodeUrl'>): Product {
    const normalizedPricing = normalizeProductPricing(product as Product);
    const barcodeNormalized = normalizeBarcode(product.barcode);
    const normalizedBrand = getCanonicalBrandName(product.brand) || product.brand;
    const qrCodeUrl = `https://api.qrserver.com/v1/create-qr-code/?size=150x150&data=${product.id}`;
    const newProduct: Product = { ...normalizedPricing, brand: normalizedBrand, barcodeNormalized, qrCodeUrl };
    
    // Update local cache synchronously
    productsCache = productsCache.filter(p => p.id !== product.id);
    productsCache.push(newProduct);
    notifySubscribers();
    try {
      queryClient.setQueryData(queryKeys.products.detail(newProduct.id), newProduct);
      queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
      queryClient.invalidateQueries({ queryKey: queryKeys.brands.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.categories.all });
    } catch {
      // Safe guard
    }

    // Save to Firestore asynchronously
    setDoc(doc(db, 'products', product.id), sanitizeForFirestore(newProduct))
      .then(() => bumpCatalogMeta(['productsUpdatedAt']))
      .catch(console.error);
    
    // log inventory creation
    this.logInventory(product.id, 'stock_in', product.stock, 0, product.stock, 'Initial creation');
    this.logStockMovement({
      productId: product.id,
      productName: product.name,
      quantity: product.stock,
      type: 'stock_in',
      source: 'MANUAL',
      performedBy: 'Staff Member',
      previousStock: 0,
      newStock: product.stock,
      reason: 'Initial catalog registration'
    });

    if (!newProduct.noindex) {
      Promise.all([import('../utils/productSlug'), import('./indexNowService')])
        .then(([{ getProductPath }, { notifyIndexNowUrls }]) => {
          notifyIndexNowUrls([getProductPath(newProduct)]).catch(() => {});
        })
        .catch(() => {});
    }

    return newProduct;
  },

  updateProduct(product: Product): Product {
    const normalizedPricing = normalizeProductPricing(product);
    const oldProduct = productsCache.find(p => p.id === product.id);
    const barcodeNormalized = normalizeBarcode(product.barcode);
    const normalizedBrand = getCanonicalBrandName(product.brand) || product.brand;
    const updatedProduct: Product = { ...normalizedPricing, brand: normalizedBrand, barcodeNormalized };
    
    // Update local cache synchronously
    productsCache = productsCache.map(p => p.id === product.id ? updatedProduct : p);
    notifySubscribers();
    try {
      queryClient.setQueryData(queryKeys.products.detail(updatedProduct.id), updatedProduct);
      queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
      queryClient.invalidateQueries({ queryKey: queryKeys.brands.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.categories.all });
    } catch {
      // Safe guard
    }

    // Save to Firestore asynchronously
    setDoc(doc(db, 'products', product.id), sanitizeForFirestore(updatedProduct))
      .then(() => bumpCatalogMeta(['productsUpdatedAt']))
      .catch(console.error);

    if (oldProduct && oldProduct.stock !== product.stock) {
      const diff = product.stock - oldProduct.stock;
      this.logInventory(
        product.id,
        'adjustment',
        Math.abs(diff),
        oldProduct.stock,
        product.stock,
        'Manual dashboard adjustment'
      );
      this.logStockMovement({
        productId: product.id,
        productName: product.name,
        quantity: diff,
        type: 'adjustment',
        source: 'MANUAL',
        performedBy: 'Staff Member',
        previousStock: oldProduct.stock,
        newStock: product.stock,
        reason: 'Manual inventory adjustment'
      });

      // Trigger Slack stock alert if low stock or out of stock or inventory updated
      const eventType = product.stock <= 0 
        ? 'out_of_stock' 
        : product.stock <= (product.lowStockThreshold || 5) 
          ? 'low_stock' 
          : 'inventory_updated';

      import('./slackNotificationService').then(({ slackNotificationService }) => {
        slackNotificationService.notifyStockAlert(updatedProduct, eventType, oldProduct.stock).catch(console.warn);
      });
    }

    if (!updatedProduct.noindex && !(updatedProduct as any).isDeleted) {
      Promise.all([import('../utils/productSlug'), import('./indexNowService')])
        .then(([{ getProductPath }, { notifyIndexNowUrls }]) => {
          notifyIndexNowUrls([getProductPath(updatedProduct)]).catch(() => {});
        })
        .catch(() => {});
    }

    return product;
  },

  async deleteProduct(id: string): Promise<boolean> {
    productsCache = productsCache.filter(p => p.id !== id);
    notifySubscribers();
    try {
      queryClient.removeQueries({ queryKey: queryKeys.products.detail(id) });
      queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
      queryClient.invalidateQueries({ queryKey: queryKeys.brands.all });
      queryClient.invalidateQueries({ queryKey: queryKeys.categories.all });
    } catch {
      // Safe guard
    }
    try {
      await deleteDoc(doc(db, 'products', id));
      void bumpCatalogMeta(['productsUpdatedAt']);
      return true;
    } catch (err: any) {
      console.error("Failed to delete product from Firestore:", err);
      if (err?.code === 'permission-denied' || err?.message?.includes('permission') || err?.message?.includes('Permission')) {
        handleFirestoreError(err, OperationType.DELETE, `products/${id}`, false);
      }
      return false;
    }
  },

  getInventoryLogs(): InventoryLog[] {
    ensureInventoryLogsListener();
    return inventoryLogsCache;
  },

  async fetchHistoricalInventoryLogs(options: {
    limitCount?: number;
    startAfterCreatedAt?: string;
    productId?: string;
    startDate?: string;
    endDate?: string;
  } = {}): Promise<InventoryLog[]> {
    const { limitCount = 50, startAfterCreatedAt, productId, startDate, endDate } = options;
    const safeLimit = Math.min(Math.max(limitCount, 1), 100);

    // 1. Prefer MongoDB log store (zero Firestore reads)
    const mongoRes = await fetchLogsFromMongo<InventoryLog>('inventory_logs', {
      limit: safeLimit,
      before: startAfterCreatedAt,
      productId,
      startDate,
      endDate,
    });
    if (mongoRes) {
      return mongoRes.items;
    }

    // 2. Bounded Firestore fallback (uses composite index on productId + createdAt when filtered)
    try {
      let q = productId
        ? query(
            collection(db, 'inventory_logs'),
            where('productId', '==', productId),
            orderBy('createdAt', 'desc')
          )
        : query(collection(db, 'inventory_logs'), orderBy('createdAt', 'desc'));
      if (startAfterCreatedAt) {
        q = query(q, startAfter(startAfterCreatedAt));
      }
      q = query(q, limit(safeLimit));
      const snap = await getDocs(q);
      const logs: InventoryLog[] = [];
      snap.forEach((d) => {
        const item = d.data() as InventoryLog;
        let match = true;
        if (startDate && new Date(item.createdAt).getTime() < new Date(startDate).getTime()) match = false;
        if (endDate && new Date(item.createdAt).getTime() > new Date(endDate).getTime()) match = false;
        if (match) {
          logs.push(item);
        }
      });
      return logs;
    } catch (err) {
      console.warn('[ProductService] fetchHistoricalInventoryLogs error:', err);
      return [];
    }
  },

  async fetchHistoricalStockMovements(options?: {
    productId?: string;
    type?: string;
    source?: string;
    limitCount?: number;
    startAfterCreatedAt?: string;
    startDate?: string;
    endDate?: string;
  }): Promise<StockMovement[]> {
    const safeLimit = Math.min(Math.max(options?.limitCount || 50, 1), 100);

    // 1. Prefer MongoDB log store (zero Firestore reads)
    const mongoRes = await fetchLogsFromMongo<StockMovement>('stock_movements', {
      limit: safeLimit,
      before: options?.startAfterCreatedAt,
      productId: options?.productId,
      type: options?.type,
      source: options?.source,
      startDate: options?.startDate,
      endDate: options?.endDate,
    });
    if (mongoRes) {
      return mongoRes.items;
    }

    // 2. Bounded Firestore fallback
    try {
      let q = options?.productId
        ? query(
            collection(db, 'stock_movements'),
            where('productId', '==', options.productId),
            orderBy('createdAt', 'desc')
          )
        : query(collection(db, 'stock_movements'), orderBy('createdAt', 'desc'));
      if (options?.startAfterCreatedAt) {
        q = query(q, startAfter(options.startAfterCreatedAt));
      }
      q = query(q, limit(safeLimit));
      const snap = await getDocs(q);
      const movements: StockMovement[] = [];
      snap.forEach((d) => {
        const item = d.data() as StockMovement;
        let match = true;
        if (options?.type && item.type !== options.type) match = false;
        if (options?.source && item.source !== options.source) match = false;
        if (options?.startDate && new Date(item.createdAt).getTime() < new Date(options.startDate).getTime()) match = false;
        if (options?.endDate && new Date(item.createdAt).getTime() > new Date(options.endDate).getTime()) match = false;
        if (match) movements.push(item);
      });
      return movements;
    } catch (err) {
      console.warn('[ProductService] fetchHistoricalStockMovements error:', err);
      return stockMovementsCache;
    }
  },

  async fetchHistoricalStockReceipts(options?: {
    supplier?: string;
    limitCount?: number;
    startDate?: string;
    endDate?: string;
  }): Promise<StockReceipt[]> {
    try {
      const q = query(
        collection(db, 'stock_receipts'),
        orderBy('createdAt', 'desc'),
        limit(options?.limitCount || 200)
      );
      const snap = await getDocs(q);
      const receipts: StockReceipt[] = [];
      snap.forEach((d) => {
        const item = d.data() as StockReceipt;
        let match = true;
        if (options?.supplier && item.supplier?.toLowerCase() !== options.supplier.toLowerCase()) match = false;
        if (options?.startDate && new Date(item.createdAt).getTime() < new Date(options.startDate).getTime()) match = false;
        if (options?.endDate && new Date(item.createdAt).getTime() > new Date(options.endDate).getTime()) match = false;
        if (match) receipts.push(item);
      });
      return receipts;
    } catch (err) {
      console.warn('[ProductService] fetchHistoricalStockReceipts error:', err);
      return stockReceiptsCache;
    }
  },

  getStockMovements(): StockMovement[] {
    ensureStockMovementsListener();
    return stockMovementsCache;
  },

  logStockMovement(movement: Omit<StockMovement, 'id' | 'createdAt'>): StockMovement {
    const id = 'sm-' + Math.random().toString(36).substring(2, 11);
    const newMovement: StockMovement = {
      ...movement,
      id,
      createdAt: new Date().toISOString()
    };
    stockMovementsCache = [newMovement, ...stockMovementsCache].slice(0, 100);
    // Offload write to MongoDB first; fallback to Firestore only if MongoDB is unavailable
    postLogToMongo('stock_movements', sanitizeForFirestore(newMovement))
      .then((saved) => {
        if (!saved) {
          return setDoc(doc(db, 'stock_movements', id), sanitizeForFirestore(newMovement));
        }
      })
      .catch(console.error);
    return newMovement;
  },

  restockProduct(productId: string, addQuantity: number, reason: string = 'Manual Restock', performedBy: string = 'Staff Member'): { success: boolean; message: string; newStock?: number } {
    const prod = this.getProductById(productId);
    if (!prod) {
      return { success: false, message: 'Product not found' };
    }
    if (addQuantity <= 0) {
      return { success: false, message: 'Restock quantity must be greater than zero' };
    }

    const prevStock = prod.stock;
    const newStock = prevStock + addQuantity;
    const updatedProduct = { ...prod, stock: newStock };
    this.updateProduct(updatedProduct);

    this.logInventory(productId, 'stock_in', addQuantity, prevStock, newStock, reason);
    this.logStockMovement({
      productId,
      productName: prod.name,
      quantity: addQuantity,
      type: 'restock',
      source: 'MANUAL',
      performedBy,
      previousStock: prevStock,
      newStock,
      reason
    });

    return { success: true, message: `Successfully restocked ${addQuantity} units of ${prod.name}. New stock: ${newStock}`, newStock };
  },

  logInventory(
    productId: string,
    type: 'stock_in' | 'sale' | 'adjustment',
    quantity: number,
    previousStock: number,
    newStock: number,
    reason: string
  ) {
    const prod = this.getProductById(productId);
    const logId = 'log-' + Math.random().toString(36).substring(2, 11);
    const newLog: InventoryLog = {
      id: logId,
      productId,
      productName: prod ? prod.name : 'Unknown Product',
      type,
      quantity,
      previousStock,
      newStock,
      reason,
      performedBy: 'Staff Member',
      createdAt: new Date().toISOString()
    };
    
    // Update local cache synchronously (bounded in-memory ring)
    inventoryLogsCache = [newLog, ...inventoryLogsCache].slice(0, 100);

    // Offload write to MongoDB first; fallback to Firestore only if MongoDB is unavailable
    postLogToMongo('inventory_logs', sanitizeForFirestore(newLog))
      .then((saved) => {
        if (!saved) {
          return setDoc(doc(db, 'inventory_logs', logId), sanitizeForFirestore(newLog));
        }
      })
      .catch(console.error);
  },

  getStockReceipts(): StockReceipt[] {
    ensureStockReceiptsListener();
    return stockReceiptsCache;
  },

  subscribeStockReceipts(callback: (receipts: StockReceipt[]) => void): () => void {
    ensureStockReceiptsListener();
    receiptSubscribers.add(callback);
    callback(stockReceiptsCache);
    return () => {
      receiptSubscribers.delete(callback);
    };
  },

  async processStockInBatch(payload: {
    items: { productId: string; quantity: number; importCost?: number; expiryDate?: string }[];
    supplier?: string;
    batchNumber?: string;
    notes?: string;
    receivedBy: string;
    invoiceImageUrl?: string;
    receiptId?: string;
  }): Promise<{ success: boolean; message: string; receipt?: StockReceipt }> {
    if (!payload.items || !Array.isArray(payload.items) || payload.items.length === 0) {
      return { success: false, message: 'No items in stock-in queue.' };
    }

    // Strict validation of incoming items
    const validItems: { productId: string; canonicalId: string; quantity: number; importCost?: number; expiryDate?: string }[] = [];
    for (const rawItem of payload.items) {
      if (!rawItem || !rawItem.productId) continue;
      const rawQty = rawItem.quantity;
      const quantity = Number(rawQty);
      if (!Number.isFinite(quantity) || quantity <= 0) {
        return {
          success: false,
          message: `Invalid quantity "${rawQty}" for product ID "${rawItem.productId}". Quantity must be a positive number.`
        };
      }

      // Resolve canonical product ID
      const resolved = this.getProductById(rawItem.productId) || this.getProductByBarcode(rawItem.productId);
      const canonicalId = resolved ? resolved.id : rawItem.productId.trim();

      const importCost = rawItem.importCost !== undefined && Number.isFinite(Number(rawItem.importCost)) && Number(rawItem.importCost) > 0
        ? Number(rawItem.importCost)
        : undefined;

      const expiryDate = rawItem.expiryDate && typeof rawItem.expiryDate === 'string' && rawItem.expiryDate.trim()
        ? rawItem.expiryDate.trim()
        : undefined;

      validItems.push({
        productId: rawItem.productId.trim(),
        canonicalId,
        quantity: Math.round(quantity),
        importCost,
        expiryDate
      });
    }

    if (validItems.length === 0) {
      return { success: false, message: 'All items must have quantity greater than zero.' };
    }

    const receiptId = payload.receiptId || ('rcpt-' + Date.now().toString(36) + '-' + Math.random().toString(36).substring(2, 7));
    const receiptNumber = 'SR-' + Math.floor(100000 + Math.random() * 900000);
    const nowIso = new Date().toISOString();

    try {
      const committedReceipt = await runTransaction(db, async (transaction) => {
        // Idempotency check: if receipt already exists, return existing receipt
        const receiptRef = doc(db, 'stock_receipts', receiptId);
        const existingReceiptDoc = await transaction.get(receiptRef);
        if (existingReceiptDoc.exists()) {
          return existingReceiptDoc.data() as StockReceipt;
        }

        // ================= 1. READ PHASE (All reads must precede writes) =================
        const readResults: {
          item: typeof validItems[0];
          prodRef: any;
          prodData: Product;
          currentStock: number;
          newStock: number;
          itemCost?: number;
        }[] = [];

        for (const item of validItems) {
          const prodRef = doc(db, 'products', item.canonicalId);
          const prodDoc = await transaction.get(prodRef);

          if (!prodDoc.exists()) {
            throw new Error(`Product ID "${item.canonicalId}" not found in database.`);
          }

          const rawData = prodDoc.data() as Product;
          const prodData = normalizeProductPricing(rawData);
          const currentStock = typeof prodData.stock === 'number' && Number.isFinite(prodData.stock) ? prodData.stock : 0;
          const newStock = currentStock + item.quantity;
          const itemCost = item.importCost !== undefined ? item.importCost : (prodData.importPrice || 0);

          readResults.push({
            item,
            prodRef,
            prodData,
            currentStock,
            newStock,
            itemCost: itemCost > 0 ? itemCost : undefined
          });
        }

        // ================= 2. WRITE PHASE =================
        const cleanSupplier = payload.supplier?.trim() ? payload.supplier.trim().slice(0, 200) : undefined;
        const cleanBatchNumber = payload.batchNumber?.trim() ? payload.batchNumber.trim().slice(0, 120) : undefined;
        const cleanNotes = payload.notes?.trim() ? payload.notes.trim().slice(0, 1000) : undefined;
        const cleanReceivedBy = (payload.receivedBy?.trim() || 'Staff Member').slice(0, 120);

        let safeInvoiceUrl = payload.invoiceImageUrl?.trim() || undefined;
        if (safeInvoiceUrl && safeInvoiceUrl.startsWith('data:')) {
          // If a base64 string exceeds 350KB, strip it to avoid exceeding Firestore's 1,048,576 byte document limit
          if (safeInvoiceUrl.length > 350000) {
            console.warn('[ProductService] Invoice data URL exceeds 350KB safety limit; omitting raw payload to prevent document size error.');
            safeInvoiceUrl = undefined;
          }
        }
        // Only store concise hosted URLs (<= 1200 chars) on the Product document to keep product docs lightweight
        const productInvoiceUrl =
          safeInvoiceUrl && !safeInvoiceUrl.startsWith('data:') && safeInvoiceUrl.length <= 1200
            ? safeInvoiceUrl
            : undefined;

        const receiptItems: StockReceiptItem[] = [];
        let totalQuantity = 0;
        let totalCost = 0;

        for (const entry of readResults) {
          const { item, prodRef, prodData, currentStock, newStock, itemCost } = entry;
          totalQuantity += item.quantity;
          if (itemCost && itemCost > 0) {
            totalCost += itemCost * item.quantity;
          }

          receiptItems.push({
            productId: prodData.id || item.canonicalId,
            productName: prodData.name || 'Product',
            barcode: prodData.barcode,
            brand: prodData.brand,
            quantity: item.quantity,
            previousStock: currentStock,
            newStock,
            importCost: itemCost,
            expiryDate: item.expiryDate
          });

          // 1. Update Product Document with latest stock & POS Stock-In metadata
          const productUpdate: Record<string, any> = {
            stock: newStock,
            updated_at: nowIso,
            lastRestockedAt: nowIso,
            lastStockInReceiptNumber: receiptNumber,
            lastReceivedBy: cleanReceivedBy
          };
          if (item.importCost !== undefined && item.importCost > 0) {
            productUpdate.importPrice = item.importCost;
          }
          if (item.expiryDate) {
            productUpdate.expiryDate = item.expiryDate.slice(0, 32);
          }
          if (cleanSupplier) {
            productUpdate.supplier = cleanSupplier;
          }
          if (cleanBatchNumber) {
            productUpdate.batchNumber = cleanBatchNumber;
          }
          if (cleanNotes) {
            productUpdate.stockInNotes = cleanNotes;
          }
          if (productInvoiceUrl) {
            productUpdate.lastInvoiceImageUrl = productInvoiceUrl;
          }
          transaction.update(prodRef, productUpdate);

          // 2. Write Inventory Log
          const logRef = doc(collection(db, 'inventory_logs'));
          const newLog: InventoryLog = {
            id: logRef.id,
            productId: prodData.id || item.canonicalId,
            productName: prodData.name || 'Product',
            type: 'stock_in',
            quantity: item.quantity,
            previousStock: currentStock,
            newStock,
            reason: `Stock In Receipt #${receiptNumber} - ${cleanSupplier || 'Warehouse Intake'}`,
            performedBy: cleanReceivedBy,
            createdAt: nowIso
          };
          transaction.set(logRef, sanitizeForFirestore(newLog));

          // 3. Write Stock Movement
          const movementRef = doc(collection(db, 'stock_movements'));
          const newMovement: StockMovement = {
            id: movementRef.id,
            productId: prodData.id || item.canonicalId,
            productName: prodData.name || 'Product',
            quantity: item.quantity, // POSITIVE for stock additions
            type: 'stock_in',
            source: 'MANUAL',
            performedBy: cleanReceivedBy,
            previousStock: currentStock,
            newStock,
            reason: `Stock In #${receiptNumber} (${cleanSupplier || 'Receiving'})`,
            createdAt: nowIso
          };
          transaction.set(movementRef, sanitizeForFirestore(newMovement));
        }

        // 4. Write Stock Receipt Voucher
        const receiptData: StockReceipt = {
          id: receiptId,
          receiptNumber,
          receivedBy: cleanReceivedBy,
          supplier: cleanSupplier,
          batchNumber: cleanBatchNumber,
          notes: cleanNotes,
          totalQuantity,
          totalItemsCount: receiptItems.length,
          totalCost: totalCost > 0 ? totalCost : undefined,
          items: receiptItems,
          invoiceImageUrl: safeInvoiceUrl,
          createdAt: nowIso,
          status: 'completed'
        };
        transaction.set(receiptRef, sanitizeForFirestore(receiptData));

        return receiptData;
      });

      // Synchronize local memory cache & TanStack Query cache after successful commit
      committedReceipt.items.forEach(ri => {
        const cached = productsCache.find(p => p.id === ri.productId);
        if (cached) {
          cached.stock = ri.newStock;
          cached.lastRestockedAt = committedReceipt.createdAt;
          cached.lastStockInReceiptNumber = committedReceipt.receiptNumber;
          if (committedReceipt.receivedBy) cached.lastReceivedBy = committedReceipt.receivedBy;
          if (ri.importCost) cached.importPrice = ri.importCost;
          if (ri.expiryDate) cached.expiryDate = ri.expiryDate;
          if (committedReceipt.supplier) cached.supplier = committedReceipt.supplier;
          if (committedReceipt.batchNumber) cached.batchNumber = committedReceipt.batchNumber;
          if (committedReceipt.notes) cached.stockInNotes = committedReceipt.notes;
          if (
            committedReceipt.invoiceImageUrl &&
            !committedReceipt.invoiceImageUrl.startsWith('data:') &&
            committedReceipt.invoiceImageUrl.length <= 1200
          ) {
            cached.lastInvoiceImageUrl = committedReceipt.invoiceImageUrl;
          }
          try {
            queryClient.setQueryData(queryKeys.products.detail(cached.id), { ...cached });
          } catch {
            // Safe guard
          }
        }
      });
      try {
        queryClient.invalidateQueries({ queryKey: queryKeys.products.lists() });
      } catch {
        // Safe guard
      }
      stockReceiptsCache = [committedReceipt, ...stockReceiptsCache.filter(r => r.id !== committedReceipt.id)];
      notifySubscribers();
      notifyReceiptSubscribers();
      void bumpCatalogMeta(['productsUpdatedAt']);

      // Trigger Slack notification asynchronously
      import('./slackNotificationService').then(({ slackNotificationService }) => {
        committedReceipt.items.forEach(ri => {
          const prod = this.getProductById(ri.productId);
          if (prod) {
            slackNotificationService.notifyStockAlert(prod, 'inventory_updated', ri.previousStock).catch(console.warn);
          }
        });
      }).catch(console.warn);

      return {
        success: true,
        message: `Successfully received ${committedReceipt.totalQuantity} units across ${committedReceipt.totalItemsCount} products (Receipt #${committedReceipt.receiptNumber}).`,
        receipt: committedReceipt
      };
    } catch (err: any) {
      console.error('[ProductService] Failed to commit stock-in transaction:', err);
      return {
        success: false,
        message: err?.message || 'Failed to save stock-in to database.'
      };
    }
  }
};
