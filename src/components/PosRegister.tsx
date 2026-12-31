import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams, useLocation } from 'react-router-dom';
import { collection, doc, setDoc, updateDoc, onSnapshot, query, deleteDoc, writeBatch, getDoc } from 'firebase/firestore';
import { db, sanitizeForFirestore } from '../services/firebase';
import { productService } from '../services/productService';
import { addProductToSession } from '../services/posService';
import { posDiscoveryService } from '../services/posDiscoveryService';
import { useAuth } from '../context/AuthContext';
import { Product, Order, StockReceipt, PaymentMethodType } from '../types';
import { InvoiceDocument } from './InvoiceDocument';
import { downloadInvoicePDF, printInvoice } from '../utils/invoicePdf';
import { playSuccessBeep } from './PosScan';
import { getProductUnitPrice, getComboEffectiveStock } from '../utils/pricing';

// Modular POS subcomponents
import { PosTab, PricingMode, DeliveryArea, CartItem, StockInQueueItem, ScannerConnectionInfo } from './pos/types';
import { PosMobileNav } from './pos/PosMobileNav';
import { PosCart } from './pos/PosCart';
import { PosProductSearch } from './pos/PosProductSearch';
import { PosStockIn } from './pos/PosStockIn';
import { PosHistory } from './pos/PosHistory';
import { PosPairingModal } from './pos/PosPairingModal';
import { PosScannerNotification } from './pos/PosScannerNotification';
import { PosScannerStatusBadge } from './pos/PosScannerStatusBadge';
import PosScan from './PosScan';
import { posService, isAllowedPosRole, detectDeviceType } from '../services/posService';
import { posOfflineStorage, OfflineScanRecord } from '../services/posOfflineStorage';
import { PWAInstallButton } from './PWAInstallButton';
import { PosSession } from '../types';
import { logPosPerf, markPosPerfAnchor } from '../utils/posPerf';

import { 
  Tv, 
  Smartphone, 
  Printer, 
  Download, 
  ArrowLeft, 
  CheckCircle,
  QrCode,
  PackagePlus,
  ShoppingBag,
  History,
  ScanLine,
  Search,
  Volume2,
  VolumeX,
  Layers,
  Check,
  ShieldAlert,
  UserCheck,
  Monitor,
  Tablet,
  Loader2,
  Wifi,
  WifiOff,
  RefreshCw,
  CloudOff
} from 'lucide-react';

interface PosRegisterProps {
  onBack: () => void;
  products: Product[];
}

export default function PosRegister({ onBack, products }: PosRegisterProps) {
  const { profile, user } = useAuth();
  const operatorName = profile?.name || user?.displayName || user?.email || 'Store Staff';
  const operatorEmail = profile?.email || user?.email || 'staff@koreanskinfoodbd.com';
  const userRole = profile?.role;
  const isAuthorized = isAllowedPosRole(userRole);

  const [currentSession, setCurrentSession] = useState<PosSession | null>(null);
  const [sessionId, setSessionId] = useState<string>('');
  const [isLoadingSession, setIsLoadingSession] = useState<boolean>(true);
  const [sessionError, setSessionError] = useState<string | null>(null);

  const sessionIdRef = useRef<string>('');
  sessionIdRef.current = sessionId;
  const sessionInitPromiseRef = useRef<Promise<PosSession | null> | null>(null);

  useEffect(() => {
    markPosPerfAnchor('pos_register_mount');
    logPosPerf('pos_register_mount', { role: userRole || 'unknown' });
  }, []);

  const [scans, setScans] = useState<any[]>([]);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [isPairingModalOpen, setIsPairingModalOpen] = useState<boolean>(false);
  
  // Mobile scanner connection state
  const [scannerInfo, setScannerInfo] = useState<ScannerConnectionInfo>({
    isConnected: false,
    scannerId: null,
    scannerName: null,
    connectedAt: null,
    lastSeenAt: null,
    pendingRequest: null
  });

  // Notification toast state for desktop
  const [notificationOpen, setNotificationOpen] = useState(false);
  const prevConnectedRef = useRef<boolean>(false);
  const prevScannerIdRef = useRef<string | null>(null);

  // Navigation tabs: 'sale' | 'scan' | 'search' | 'stock_in' | 'history'
  const [activeTab, setActiveTab] = useState<PosTab>('sale');
  const [scannerContext, setScannerContext] = useState<'SALE' | 'STOCK_IN'>('SALE');

  const handleTabChange = (tab: PosTab) => {
    setActiveTab(tab);
    if (tab === 'stock_in') {
      setScannerContext('STOCK_IN');
    } else if (tab === 'sale' || tab === 'search') {
      setScannerContext('SALE');
    }
  };

  // React Router search params & location for direct "View Live POS" deep-links
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const [targetLiveSessionId, setTargetLiveSessionId] = useState<string | null>(null);
  const [liveSessionsCount, setLiveSessionsCount] = useState<number>(0);

  const isAdminOrSuperAdmin = userRole === 'admin' || userRole === 'super_admin';

  // Handle URL deep-link to view a specific live POS session (?session=XYZ or router state)
  useEffect(() => {
    const sessionParam = searchParams.get('session') || (location.state as any)?.targetSessionId;
    if (sessionParam && isAdminOrSuperAdmin) {
      setTargetLiveSessionId(sessionParam);
      setActiveTab('history');
    }
  }, [searchParams, location.state, isAdminOrSuperAdmin]);

  // Subscribe to real-time active sessions count for Admins
  useEffect(() => {
    if (!isAdminOrSuperAdmin) return;
    const unsub = posService.subscribeActiveSessions((sessions) => {
      setLiveSessionsCount(sessions.length);
    });
    return () => unsub();
  }, [isAdminOrSuperAdmin]);

  // Pricing Mode: Retail vs Wholesale
  const [pricingMode, setPricingMode] = useState<PricingMode>('retail');

  // Customer Form fields
  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [deliveryArea, setDeliveryArea] = useState<DeliveryArea>('none');
  
  // Payment Tender & Method state
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>('CASH');
  const [paidAmount, setPaidAmount] = useState<string>('');
  const [paymentNotes, setPaymentNotes] = useState<string>('');
  
  // Completed Invoice State
  const [invoiceOrder, setInvoiceOrder] = useState<Order | null>(null);

  // Orders list for History tab
  const [orders, setOrders] = useState<Order[]>([]);

  // Stock In Receiving Queue
  const [stockInQueue, setStockInQueue] = useState<StockInQueueItem[]>([]);

  // Direct quantity typing buffer
  const [editingQty, setEditingQty] = useState<{ [productId: string]: string }>({});

  // Custom Unit Price overrides per product ID
  const [customUnitPrices, setCustomUnitPrices] = useState<{ [productId: string]: number | undefined }>({});

  const handleUpdateCustomPrice = (productId: string, customPrice: number | undefined) => {
    setCustomUnitPrices((prev) => {
      if (customPrice === undefined || isNaN(customPrice)) {
        const next = { ...prev };
        delete next[productId];
        return next;
      }
      return { ...prev, [productId]: customPrice };
    });
  };

  // Online / Offline Connectivity & Offline Queue State
  const [isOnline, setIsOnline] = useState<boolean>(() => posOfflineStorage.isOnline());
  const [pendingOfflineScans, setPendingOfflineScans] = useState<OfflineScanRecord[]>([]);
  const [isSyncingOffline, setIsSyncingOffline] = useState<boolean>(false);

  useEffect(() => {
    const unsubConn = posOfflineStorage.subscribeConnection((online) => {
      setIsOnline(online);
    });
    const unsubScans = posOfflineStorage.subscribeScans((pending) => {
      setPendingOfflineScans(pending);
    });
    return () => {
      unsubConn();
      unsubScans();
    };
  }, []);

  const handleManualSyncOfflineScans = async () => {
    if (isSyncingOffline || !sessionId) return;
    setIsSyncingOffline(true);
    try {
      const res = await posOfflineStorage.syncPendingScans(sessionId);
      if (res.synced > 0) {
        if (soundEnabled) playSuccessBeep(0.3);
      }
    } catch (err) {
      console.warn('[PosRegister] Manual sync error:', err);
    } finally {
      setIsSyncingOffline(false);
    }
  };

  // Sound toggle (persisted)
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pos_sound_enabled') !== 'false';
    } catch {
      return true;
    }
  });

  const toggleSound = () => {
    const next = !soundEnabled;
    setSoundEnabled(next);
    try {
      localStorage.setItem('pos_sound_enabled', String(next));
    } catch {}
    if (next) playSuccessBeep(0.2);
  };

  const soundEnabledRef = useRef<boolean>(soundEnabled);
  soundEnabledRef.current = soundEnabled;

  // 1. Initialize & Maintain User-based POS session in Firestore (single owner, non-blocking UI)
  useEffect(() => {
    if (!user?.uid || !userRole) {
      setIsLoadingSession(false);
      return;
    }

    if (!isAllowedPosRole(userRole)) {
      setIsLoadingSession(false);
      return;
    }

    let isMounted = true;

    const initUserSession = async (): Promise<PosSession | null> => {
      const initStartMs = performance.now();
      logPosPerf('session_init_start', { owner: 'PosRegister' });
      try {
        setIsLoadingSession(true);
        setSessionError(null);
        const session = await posService.getOrCreateUserPosSession({
          userId: user.uid,
          userName: operatorName,
          userRole: userRole,
          operatorEmail
        });
        logPosPerf('session_init_complete', {
          owner: 'PosRegister',
          durationMs: performance.now() - initStartMs,
          offlineFallback: false
        });
        if (isMounted) {
          setCurrentSession(session);
          setSessionId(session.id);
        }
        return session;
      } catch (err: any) {
        console.warn('[PosRegister] Network error initializing session, restoring from offline cache:', err);
        const cached = await posOfflineStorage.getCachedActiveSession(user.uid);
        const fallbackSid = cached?.sessionId || `pos-offline-${user.uid.slice(0, 6)}-${Date.now()}`;
        const fallbackSession: PosSession = {
          id: fallbackSid,
          sessionId: fallbackSid,
          userId: user.uid,
          userName: operatorName,
          userRole: userRole,
          deviceType: detectDeviceType(),
          status: 'active',
          startedAt: new Date().toISOString(),
          lastSeenAt: new Date().toISOString(),
          name: `${operatorName}'s POS Session (Offline)`,
          items: []
        };
        posOfflineStorage.cacheActiveSession(fallbackSession).catch(() => {});
        logPosPerf('session_init_complete', {
          owner: 'PosRegister',
          durationMs: performance.now() - initStartMs,
          offlineFallback: true
        });
        if (isMounted) {
          setCurrentSession(fallbackSession);
          setSessionId(fallbackSid);
        }
        return fallbackSession;
      } finally {
        if (isMounted) {
          setIsLoadingSession(false);
        }
      }
    };

    const p = initUserSession();
    sessionInitPromiseRef.current = p;

    return () => {
      isMounted = false;
    };
  }, [user?.uid, userRole, operatorName, operatorEmail]);

  // Enable real-time product listener on POS Register
  useEffect(() => {
    if (isAuthorized) {
      productService.enableRealtimeProductsListener();
    }
  }, [isAuthorized]);

  // Periodic heartbeat for the active user session (60s, paused while tab is hidden)
  useEffect(() => {
    if (!sessionId || !isAuthorized) return;

    const heartbeatTimer = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      try {
        const sessionRef = doc(db, 'pos_sessions', sessionId);
        const nowIso = new Date().toISOString();
        const currentDevice = detectDeviceType();
        updateDoc(sessionRef, {
          lastSeenAt: nowIso,
          updated_at: nowIso,
          deviceType: currentDevice,
          status: 'active'
        }).catch(() => {});
      } catch {}
    }, 60000);

    return () => {
      clearInterval(heartbeatTimer);
    };
  }, [sessionId, isAuthorized]);

  // 2. Real-time subscription to POS session doc for status and mobile scanner
  useEffect(() => {
    if (!sessionId) return;
    const sessionRef = doc(db, 'pos_sessions', sessionId);

    const unsub = onSnapshot(sessionRef, (docSnap) => {
      if (!docSnap.exists()) return;
      const data = docSnap.data() as PosSession;
      setCurrentSession({
        ...data,
        id: docSnap.id,
        sessionId: data.sessionId || docSnap.id
      });
      
      const isConnected = Boolean(data.scannerConnected);
      const scannerId = data.mobileScannerId || null;
      const scannerName = data.mobileScannerName || null;
      const connectedAt = data.scannerConnectedAt || null;
      const lastSeenAt = data.scannerLastSeenAt || null;
      const pendingRequest = data.pendingScannerRequest || null;

      // Check if newly connected (transitioned from false to true OR new scanner device connected)
      const isNewlyConnected = (isConnected && !prevConnectedRef.current) || 
                               (isConnected && scannerId && scannerId !== prevScannerIdRef.current);

      if (isNewlyConnected) {
        setNotificationOpen(true);
        if (soundEnabledRef.current) {
          playSuccessBeep(0.25);
        }
      }

      if (pendingRequest) {
        setNotificationOpen(true);
      }

      prevConnectedRef.current = isConnected;
      prevScannerIdRef.current = scannerId;

      setScannerInfo({
        isConnected,
        scannerId,
        scannerName,
        connectedAt,
        lastSeenAt,
        pendingRequest
      });
    }, (err) => {
      console.warn('[PosRegister] Session listener error:', err);
    });

    return () => unsub();
  }, [sessionId]);

  // 3. Real-time subscription to scans subcollection (single owner)
  const prevScanCountRef = useRef<number>(0);
  useEffect(() => {
    if (!sessionId) return;
    const q = query(collection(db, 'pos_sessions', sessionId, 'scans'));
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const list: any[] = [];
        snapshot.forEach((docSnap) => {
          list.push({ id: docSnap.id, ...docSnap.data() });
        });
        if (list.length > prevScanCountRef.current && prevScanCountRef.current > 0 && soundEnabledRef.current) {
          playSuccessBeep(0.2);
        }
        prevScanCountRef.current = list.length;
        setScans(list);
      },
      (err) => {
        console.error('Error listening to session scans:', err);
      }
    );
    return () => unsubscribe();
  }, [sessionId]);

  // 4. Subscribe to bounded shared orders cache from posService (avoids unbounded full-collection orders listener)
  useEffect(() => {
    const unsub = posService.subscribe((ords) => {
      const sorted = [...ords].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      );
      setOrders(sorted);
    });
    return () => unsub();
  }, []);

  // 5. Map scans to product details & quantities (merges server scans with persistent offline queue)
  const cartItems: CartItem[] = useMemo(() => {
    const counts: { [pId: string]: { count: number; docIds: string[] } } = {};
    scans.forEach((s) => {
      if (s.product_id) {
        if (!counts[s.product_id]) {
          counts[s.product_id] = { count: 0, docIds: [] };
        }
        counts[s.product_id].count += 1;
        counts[s.product_id].docIds.push(s.id);
      }
    });

    // Merge pending offline scans if not already present in scans via opt_
    pendingOfflineScans.forEach((offScan) => {
      if (offScan.productId) {
        const hasOpt = scans.some((s) => s.id?.startsWith('opt_') && s.product_id === offScan.productId);
        if (!hasOpt) {
          if (!counts[offScan.productId]) {
            counts[offScan.productId] = { count: 0, docIds: [] };
          }
          counts[offScan.productId].count += offScan.quantity || 1;
          counts[offScan.productId].docIds.push(offScan.id);
        }
      }
    });

    return Object.keys(counts).map((pId) => {
      const prod = productService.getProductByBarcode(pId) || productService.getProductById(pId);
      return {
        product:
          prod ||
          ({
            id: pId,
            name: 'Unknown Product',
            nameBN: 'অজানা পণ্য',
            brand: 'Generic',
            price: 1000,
            stock: 0,
            image: 'https://images.unsplash.com/photo-1608248597481-496100c8c836?w=150&auto=format&fit=crop'
          } as Product),
        quantity: counts[pId].count,
        docIds: counts[pId].docIds,
        customUnitPrice: customUnitPrices[pId]
      };
    });
  }, [scans, products, pendingOfflineScans, customUnitPrices]);

  // Sync live cart items & scan count to pos_sessions Firestore doc for live admin monitoring
  useEffect(() => {
    if (!sessionId || sessionId.startsWith('pos-offline-')) return;
    const itemsPayload = cartItems.map((it) => ({
      productId: it.product.id,
      name: it.product.name,
      price: it.product.discountPrice || it.product.price,
      quantity: it.quantity
    }));
    const nowIso = new Date().toISOString();
    updateDoc(doc(db, 'pos_sessions', sessionId), sanitizeForFirestore({
      items: itemsPayload,
      totalScannedItems: scans.length,
      lastSeenAt: nowIso,
      updated_at: nowIso
    })).catch(() => {});
  }, [sessionId, cartItems, scans.length]);

  const cartQuantitiesMap = useMemo(() => {
    const map: Record<string, number> = {};
    cartItems.forEach((it) => {
      map[it.product.id] = it.quantity;
    });
    return map;
  }, [cartItems]);

  const stockInQuantitiesMap = useMemo(() => {
    const map: Record<string, number> = {};
    stockInQueue.forEach((it) => {
      map[it.product.id] = it.quantity;
    });
    return map;
  }, [stockInQueue]);

  // Mobile Handover / Scanner Actions
  const handleAcceptPendingScanner = async () => {
    if (!sessionId || !scannerInfo.pendingRequest) return;
    await posDiscoveryService.desktopAcceptScannerRequest(
      sessionId,
      scannerInfo.pendingRequest.mobileScannerId,
      scannerInfo.pendingRequest.mobileScannerName
    );
    setNotificationOpen(false);
  };

  const handleRejectPendingScanner = async () => {
    if (!sessionId) return;
    await posDiscoveryService.desktopRejectScannerRequest(sessionId);
    setNotificationOpen(false);
  };

  const handleDisconnectScanner = async () => {
    if (!sessionId) return;
    await posDiscoveryService.desktopDisconnectScanner(sessionId);
  };

  // Cart Adjustments
  const handleAddToCart = async (product: Product, quantityToAdd: number = 1) => {
    const currentCartQty = cartQuantitiesMap[product.id] || 0;
    const effectiveStock = product.isCombo ? getComboEffectiveStock(product, products) : Number(product.stock ?? 0);
    if (effectiveStock <= 0) {
      alert(`"${product.name}" is out of stock!`);
      return;
    }
    if (currentCartQty + quantityToAdd > effectiveStock) {
      alert(`Cannot add more. Available warehouse stock is ${effectiveStock}.`);
      return;
    }

    // Instant optimistic update in local state
    const tempDocs = Array.from({ length: quantityToAdd }, (_, i) => ({
      id: `opt_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
      product_id: product.id,
      scanned_at: new Date().toISOString()
    }));
    setScans(prev => [...prev, ...tempDocs]);

    // Ensure session ID is resolved if a rapid scan occurred during background session init
    let activeSid = sessionIdRef.current;
    if (!activeSid && sessionInitPromiseRef.current) {
      const resolved = await sessionInitPromiseRef.current;
      activeSid = resolved?.id || sessionIdRef.current;
    }
    if (!activeSid) return;

    // Atomic sync to Firestore or record to persistent offline storage
    addProductToSession(activeSid, product.id, currentCartQty, quantityToAdd).then((res: any) => {
      if (res.isOffline) {
        // Saved in persistent offline queue, retain optimistic item in cart
        return;
      }
      if (!res.success) {
        alert(res.message);
        setScans(prev => prev.filter(s => !tempDocs.some(t => t.id === s.id)));
      }
    }).catch(err => {
      console.warn('Session sync network error, saving to offline storage queue:', err);
      posOfflineStorage.recordOfflineScan({
        sessionId: activeSid,
        productId: product.id,
        productName: product.name,
        barcode: product.barcode,
        price: product.discountPrice || product.price,
        quantity: quantityToAdd
      }).catch(() => {});
    });
  };

  const handleAddToStockIn = (product: Product) => {
    setStockInQueue((prev) => {
      const existing = prev.find((it) => it.product.id === product.id);
      if (existing) {
        return prev.map((it) =>
          it.product.id === product.id ? { ...it, quantity: it.quantity + 1 } : it
        );
      }
      return [{ product, quantity: 1 }, ...prev];
    });
    if (soundEnabled) playSuccessBeep(0.2);
  };

  const handleIncrement = async (productId: string) => {
    if (!sessionId) return;
    const currentQty = cartQuantitiesMap[productId] || 0;
    const prod = productService.getProductById(productId) || productService.getProductByBarcode(productId);
    const effectiveStock = prod?.isCombo ? getComboEffectiveStock(prod, products) : Number(prod?.stock ?? 0);
    if (prod && currentQty >= effectiveStock) {
      alert(`Cannot add more. Available warehouse stock is ${effectiveStock}.`);
      return;
    }
    const tempDoc = {
      id: `opt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      product_id: productId,
      scanned_at: new Date().toISOString()
    };
    setScans(prev => [...prev, tempDoc]);

    addProductToSession(sessionId, productId, currentQty, 1).then((res) => {
      if (!res.success) {
        alert(res.message);
        setScans(prev => prev.filter(s => s.id !== tempDoc.id));
      }
    }).catch(err => {
      console.error('Error incrementing scan:', err);
      setScans(prev => prev.filter(s => s.id !== tempDoc.id));
    });
  };

  const handleDecrement = async (productId: string, docIds: string[]) => {
    if (!sessionId || docIds.length === 0) return;
    try {
      const lastDocId = docIds[docIds.length - 1];
      await deleteDoc(doc(db, 'pos_sessions', sessionId, 'scans', lastDocId));
    } catch (err) {
      console.error('Error decrementing scan:', err);
    }
  };

  const handleSetQuantity = async (
    productId: string,
    docIds: string[],
    maxStock: number,
    rawValue: string
  ) => {
    if (!sessionId) return;
    setEditingQty((prev) => {
      const next = { ...prev };
      delete next[productId];
      return next;
    });

    const parsed = parseInt(rawValue.trim(), 10);
    if (isNaN(parsed) || parsed < 0) return;

    if (parsed === 0) {
      await handleRemove(productId, docIds);
      return;
    }

    let targetQty = parsed;
    if (targetQty > maxStock) {
      alert(`Available stock for this product is ${maxStock}. Setting quantity to ${maxStock}.`);
      targetQty = maxStock;
    }

    const currentQty = docIds.length;
    if (targetQty === currentQty) return;

    try {
      const batch = writeBatch(db);
      if (targetQty > currentQty) {
        const diff = targetQty - currentQty;
        const scansColRef = collection(db, 'pos_sessions', sessionId, 'scans');
        for (let i = 0; i < diff; i++) {
          const newDocRef = doc(scansColRef);
          batch.set(newDocRef, {
            product_id: productId,
            scanned_at: new Date().toISOString()
          });
        }
      } else {
        const diff = currentQty - targetQty;
        const docsToDelete = docIds.slice(docIds.length - diff);
        for (const dId of docsToDelete) {
          batch.delete(doc(db, 'pos_sessions', sessionId, 'scans', dId));
        }
      }
      await batch.commit();
    } catch (err) {
      console.error('Error updating quantity:', err);
    }
  };

  const handleRemove = async (productId: string, docIds: string[]) => {
    if (!sessionId || docIds.length === 0) return;
    try {
      const batch = writeBatch(db);
      for (const id of docIds) {
        batch.delete(doc(db, 'pos_sessions', sessionId, 'scans', id));
      }
      await batch.commit();
    } catch (err) {
      console.error('Error removing scans:', err);
    }
  };

  const handleClearCart = async () => {
    if (scans.length === 0) return;
    const scansToDelete = [...scans];
    
    // Instant optimistic clearing on single click
    setScans([]);
    setEditingQty({});
    setCustomUnitPrices({});

    if (!sessionId) return;

    try {
      // Delete in chunks of 400 to respect Firestore batch limit (500 max)
      const batchSize = 400;
      for (let i = 0; i < scansToDelete.length; i += batchSize) {
        const chunk = scansToDelete.slice(i, i + batchSize);
        const batch = writeBatch(db);
        for (const s of chunk) {
          batch.delete(doc(db, 'pos_sessions', sessionId, 'scans', s.id));
        }
        await batch.commit();
      }

      // Synchronize empty items to pos_sessions session document
      await updateDoc(doc(db, 'pos_sessions', sessionId), sanitizeForFirestore({
        items: [],
        totalScannedItems: 0,
        updated_at: new Date().toISOString()
      })).catch(() => {});
    } catch (err) {
      console.error('Error clearing cart:', err);
    }
  };

  // Checkout Handler (Atomic Firestore Transaction with Stock & Idempotency Guards)
  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cartItems.length === 0) {
      alert('Cart is empty! Scan or add products to proceed.');
      return;
    }

    if (!user?.uid || !sessionId) {
      alert('Active POS session not found or user not authenticated. Please restart the session.');
      return;
    }

    // Pre-flight client stock check (for immediate UI UX, while server/transaction strictly re-validates from Firestore)
    for (const item of cartItems) {
      if (item.product.stock < item.quantity) {
        alert(`Insufficient stock for "${item.product.name}". Available: ${item.product.stock}, In Cart: ${item.quantity}`);
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const checkoutItems = cartItems.map((item) => {
        const standardPrice = getProductUnitPrice(item.product, pricingMode, item.quantity);
        const effectivePrice = item.customUnitPrice !== undefined && Number.isFinite(item.customUnitPrice) && item.customUnitPrice >= 0
          ? item.customUnitPrice
          : standardPrice;
        const importCost = item.product.importPrice || item.product.costPrice || 0;
        const isBelowCost = importCost > 0 && effectivePrice < importCost;

        return {
          productId: item.product.id,
          quantity: item.quantity,
          barcode: item.product.barcode,
          name: item.product.name,
          price: effectivePrice,
          customUnitPrice: item.customUnitPrice,
          originalUnitPrice: standardPrice,
          isBelowCostAlert: isBelowCost
        };
      });

      const result = await posService.processPosCheckout({
        sessionId,
        userId: user.uid,
        userRole: userRole || undefined,
        operatorName,
        customerName: customerName.trim(),
        customerPhone: customerPhone.trim(),
        customerAddress: customerAddress.trim(),
        deliveryArea,
        pricingMode,
        items: checkoutItems,
        paidAmount: paidAmount !== '' ? Number(paidAmount) : undefined,
        paymentMethod,
        notes: paymentNotes
      });

      if (!result.success || !result.order) {
        alert(result.message || 'Checkout failed. Please try again.');
        return;
      }

      setInvoiceOrder(result.order);
      if (soundEnabled) playSuccessBeep(0.3);
    } catch (err: any) {
      console.error('Error during POS checkout:', err);
      alert(err?.message || 'Checkout failed. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleStartNewSession = async () => {
    setInvoiceOrder(null);
    setCustomerName('');
    setCustomerPhone('');
    setCustomerAddress('');
    setPaidAmount('');
    setPaymentNotes('');
    setPaymentMethod('CASH');
    setScans([]);
    setEditingQty({});
    setCustomUnitPrices({});
  };

  const totalCartCount = cartItems.reduce((sum, it) => sum + it.quantity, 0);

  if (!isAuthorized) {
    return (
      <div className="max-w-md mx-auto my-16 bg-white border border-rose-200 p-8 rounded-3xl shadow-sm text-center space-y-4 animate-fadeIn">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto border border-rose-100">
          <ShieldAlert size={32} />
        </div>
        <div>
          <h2 className="text-xl font-extrabold text-gray-900">POS Access Restricted</h2>
          <p className="text-xs text-gray-600 mt-1">
            POS terminal is restricted to authorized store staff. Only <strong>admin</strong>, <strong>super_admin</strong>, and <strong>inventory_manager</strong> accounts can access POS sessions.
          </p>
        </div>
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs text-left text-slate-700">
          <p><span className="font-semibold">Current Account:</span> {operatorName}</p>
          <p><span className="font-semibold">Assigned Role:</span> <span className="font-mono text-rose-600 uppercase font-bold">{userRole || 'No role'}</span></p>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="w-full py-3 bg-gray-900 hover:bg-gray-800 text-white rounded-2xl font-bold text-xs transition cursor-pointer shadow-xs"
        >
          Return to Dashboard
        </button>
      </div>
    );
  }

  // Do not block POS UI or camera startup behind isLoadingSession

  if (sessionError) {
    return (
      <div className="max-w-md mx-auto my-16 bg-white border border-rose-200 p-8 rounded-3xl shadow-sm text-center space-y-4 animate-fadeIn">
        <div className="w-16 h-16 bg-rose-50 text-rose-600 rounded-2xl flex items-center justify-center mx-auto">
          <ShieldAlert size={32} />
        </div>
        <h2 className="text-lg font-bold text-gray-900">Session Initialization Error</h2>
        <p className="text-xs text-gray-600">{sessionError}</p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="w-full py-3 bg-[#E91E8C] text-white rounded-2xl font-bold text-xs hover:bg-[#FF4B91] transition cursor-pointer"
        >
          Retry Connection
        </button>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6 pb-24 lg:pb-12 print:p-0 print:pb-0">
      {/* ================= IN-APP SCANNER NOTIFICATION TOAST ================= */}
      <PosScannerNotification
        connectionInfo={scannerInfo}
        isOpen={notificationOpen}
        onDismiss={() => setNotificationOpen(false)}
        onOpenScanner={() => {
          setActiveTab('scan');
          setNotificationOpen(false);
        }}
        onAcceptPendingRequest={handleAcceptPendingScanner}
        onRejectPendingRequest={handleRejectPendingScanner}
      />

      {/* ================= TOP NAVIGATION & WORKSTATION HEADER ================= */}
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-pink-100 pb-5 print:hidden">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="p-2.5 bg-white border border-pink-200 hover:bg-pink-50 text-pink-700 rounded-2xl cursor-pointer transition shadow-2xs"
            title="Exit POS"
          >
            <ArrowLeft size={16} />
          </button>
          <div>
            <h2 className="text-xl sm:text-2xl font-extrabold text-gray-900 tracking-tight flex items-center gap-2">
              <Tv className="text-[#E91E8C]" size={22} />
              <span>Korean Skin Food BD &bull; POS</span>
            </h2>
            <div className="flex flex-wrap items-center gap-2 mt-1">
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-gray-800 bg-pink-50 border border-pink-200 px-2.5 py-0.5 rounded-lg">
                <UserCheck size={12} className="text-[#E91E8C]" />
                <span>{operatorName}</span>
              </span>
              <span className="inline-flex items-center text-[10px] font-mono uppercase font-bold text-pink-700 bg-pink-100 px-2 py-0.5 rounded-md">
                {userRole}
              </span>
              {currentSession?.deviceType && (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-slate-600 bg-slate-100 border border-slate-200 px-2 py-0.5 rounded-md">
                  {currentSession.deviceType === 'desktop' ? <Monitor size={11} /> : <Smartphone size={11} />}
                  <span className="capitalize">{currentSession.deviceType}</span>
                </span>
              )}
              {sessionId ? (
                <span className="hidden sm:inline font-mono text-[11px] text-gray-400">
                  ({sessionId})
                </span>
              ) : isLoadingSession ? (
                <span className="inline-flex items-center gap-1 text-[10px] font-medium text-pink-600 bg-pink-50 border border-pink-100 px-2 py-0.5 rounded-md">
                  <Loader2 size={10} className="animate-spin" />
                  <span>Connecting session...</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {/* Desktop Mode Switcher & Status Controls */}
        <div className="hidden lg:flex items-center gap-2">
          <div className="bg-gray-100 p-1 rounded-2xl border border-gray-200 text-xs font-bold flex items-center">
            <button
              type="button"
              onClick={() => handleTabChange('sale')}
              className={`px-3.5 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'sale' || activeTab === 'search' || (activeTab === 'scan' && scannerContext === 'SALE')
                  ? 'bg-[#E91E8C] text-white shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <ShoppingBag size={14} />
              <span>Sale Register</span>
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('stock_in')}
              className={`px-3.5 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'stock_in' || (activeTab === 'scan' && scannerContext === 'STOCK_IN')
                  ? 'bg-[#1E293B] text-white shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <PackagePlus size={14} />
              <span>Stock Receiving</span>
              {stockInQueue.length > 0 && (
                <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono">
                  {stockInQueue.length}
                </span>
              )}
            </button>
            <button
              type="button"
              id="btn-pos-tab-records"
              onClick={() => handleTabChange('history')}
              className={`px-3.5 py-1.5 rounded-xl transition flex items-center gap-1.5 cursor-pointer ${
                activeTab === 'history'
                  ? 'bg-purple-600 text-white shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <History size={14} />
              <span>Records</span>
              {isAdminOrSuperAdmin && liveSessionsCount > 0 && (
                <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-white animate-pulse"></span>
                  <span>{liveSessionsCount} LIVE</span>
                </span>
              )}
            </button>
          </div>

          {/* Online / Offline Connectivity Badge */}
          <div className={`px-2.5 py-1.5 rounded-2xl border text-xs font-bold flex items-center gap-1.5 ${
            isOnline
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-amber-50 border-amber-300 text-amber-900 animate-pulse'
          }`}>
            <span className={`w-2 h-2 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-ping'}`} />
            <span className="hidden sm:inline">{isOnline ? 'Online' : 'Offline Mode'}</span>
          </div>

          {/* Pending Offline Scans Sync Button */}
          {pendingOfflineScans.length > 0 && (
            <button
              type="button"
              onClick={handleManualSyncOfflineScans}
              disabled={isSyncingOffline || !isOnline}
              className="px-3 py-1.5 bg-amber-500 hover:bg-amber-600 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer disabled:opacity-60"
              title="Sync offline scans with server"
            >
              <RefreshCw size={13} className={isSyncingOffline ? 'animate-spin' : ''} />
              <span>Sync Queue ({pendingOfflineScans.reduce((s, it) => s + (it.quantity || 1), 0)})</span>
            </button>
          )}

          {/* PWA Home Screen Install Button */}
          <PWAInstallButton />

          {/* Sound Toggle */}
          <button
            type="button"
            onClick={toggleSound}
            className={`p-2.5 rounded-2xl border transition cursor-pointer ${
              soundEnabled
                ? 'bg-pink-50 border-pink-200 text-pink-700'
                : 'bg-gray-100 border-gray-200 text-gray-400'
            }`}
            title={soundEnabled ? 'Mute scanner chime' : 'Enable scanner chime'}
          >
            {soundEnabled ? <Volume2 size={16} /> : <VolumeX size={16} />}
          </button>

          {/* Mobile Scanner Real-time Status Badge */}
          <PosScannerStatusBadge
            connectionInfo={scannerInfo}
            onOpenScanner={() => setActiveTab('scan')}
            onOpenQrModal={() => setIsPairingModalOpen(true)}
            onDisconnectScanner={handleDisconnectScanner}
          />
        </div>

        {/* Mobile Header Controls */}
        <div className="flex items-center gap-1.5 lg:hidden">
          {/* Status Dot */}
          <span className={`w-2.5 h-2.5 rounded-full ${isOnline ? 'bg-emerald-500' : 'bg-amber-500 animate-ping'}`} title={isOnline ? 'Online' : 'Offline'} />

          {pendingOfflineScans.length > 0 && isOnline && (
            <button
              type="button"
              onClick={handleManualSyncOfflineScans}
              disabled={isSyncingOffline}
              className="px-2 py-1 bg-amber-500 text-white rounded-xl text-[10px] font-bold flex items-center gap-1"
            >
              <RefreshCw size={11} className={isSyncingOffline ? 'animate-spin' : ''} />
              <span>{pendingOfflineScans.length}</span>
            </button>
          )}

          <PWAInstallButton />

          <button
            type="button"
            onClick={toggleSound}
            className={`p-2 rounded-xl border transition ${
              soundEnabled
                ? 'bg-pink-50 border-pink-200 text-pink-700'
                : 'bg-gray-100 border-gray-200 text-gray-400'
            }`}
          >
            {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>

          <PosScannerStatusBadge
            connectionInfo={scannerInfo}
            onOpenScanner={() => setActiveTab('scan')}
            onOpenQrModal={() => setIsPairingModalOpen(true)}
            onDisconnectScanner={handleDisconnectScanner}
          />
        </div>
      </header>

      {/* OFFLINE RESILIENCE BANNER */}
      {(!isOnline || pendingOfflineScans.length > 0) && (
        <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 bg-amber-50/90 border border-amber-300 rounded-3xl text-xs text-amber-900 shadow-xs animate-scaleIn">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-amber-100 flex items-center justify-center text-amber-700 shrink-0">
              <WifiOff size={16} />
            </div>
            <div>
              <p className="font-extrabold text-amber-950">
                {!isOnline ? '⚡ Internet Outage Mode Active' : '🔄 Offline Scans Saved in Browser'}
              </p>
              <p className="text-[11px] text-amber-800 mt-0.5">
                Store staff can continue scanning products and updating the register cart seamlessly.
                {pendingOfflineScans.length > 0 && ` (${pendingOfflineScans.reduce((s, it) => s + (it.quantity || 1), 0)} items pending automatic sync)`}
              </p>
            </div>
          </div>
          {pendingOfflineScans.length > 0 && isOnline && (
            <button
              type="button"
              onClick={handleManualSyncOfflineScans}
              disabled={isSyncingOffline}
              className="px-3.5 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 shadow-xs transition cursor-pointer shrink-0 disabled:opacity-50"
            >
              <RefreshCw size={13} className={isSyncingOffline ? 'animate-spin' : ''} />
              <span>{isSyncingOffline ? 'Syncing...' : 'Sync Items Now'}</span>
            </button>
          )}
        </div>
      )}

      {/* QR PAIRING MODAL (FALLBACK) */}
      <PosPairingModal
        isOpen={isPairingModalOpen}
        onClose={() => setIsPairingModalOpen(false)}
        sessionId={sessionId}
      />

      {/* ================= SCREEN CONTENT ROUTING ================= */}
      {invoiceOrder ? (
        // INVOICE / RECEIPT SCREEN
        <div className="max-w-2xl mx-auto space-y-6 animate-fadeIn">
          <div className="bg-emerald-50 border border-emerald-200/80 p-6 rounded-[28px] text-center space-y-3 print:hidden shadow-xs">
            <div className="w-14 h-14 bg-white rounded-full border-2 border-emerald-400 flex items-center justify-center mx-auto text-emerald-600 shadow-xs">
              <CheckCircle size={28} />
            </div>
            <div>
              <h3 className="text-lg font-bold text-gray-900">POS Checkout Success!</h3>
              <p className="text-xs text-gray-600 mt-0.5">
                Cash invoice #{invoiceOrder.id} generated and warehouse inventory decremented safely.
              </p>
            </div>
          </div>

          <InvoiceDocument order={invoiceOrder} />

          <div className="flex flex-wrap gap-3 pt-2 print:hidden">
            <button
              type="button"
              onClick={() => printInvoice(invoiceOrder)}
              className="flex-1 bg-white border border-pink-200 hover:bg-pink-50 text-pink-700 py-3 rounded-2xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Printer size={15} />
              <span>Print Invoice</span>
            </button>

            <button
              type="button"
              onClick={() => downloadInvoicePDF(invoiceOrder)}
              className="flex-1 bg-pink-50 border border-pink-100 hover:bg-pink-100 text-pink-700 py-3 rounded-2xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
            >
              <Download size={15} />
              <span>Download PDF</span>
            </button>

            <button
              type="button"
              onClick={handleStartNewSession}
              className="w-full sm:w-auto bg-[#E91E8C] hover:bg-[#FF4B91] text-white px-8 py-3 rounded-2xl text-xs font-bold transition cursor-pointer text-center shadow-md shadow-pink-200"
            >
              Start New POS Order
            </button>
          </div>
        </div>
      ) : activeTab === 'scan' ? (
        /* SINGLE SHARED POS SCANNER INSTANCE (prevents dual camera contention & duplicate listeners) */
        <div className="max-w-2xl mx-auto space-y-4">
          <div className="hidden lg:flex items-center justify-between bg-pink-50/50 p-4 rounded-2xl border border-pink-100">
            <div>
              <h3 className="font-bold text-gray-900 text-sm flex items-center gap-2">
                <ScanLine size={16} className="text-[#E91E8C]" />
                <span>
                  {scannerContext === 'STOCK_IN' ? 'Stock Receiving Barcode Scanner' : 'Desktop Barcode Scanner & Camera View'}
                </span>
              </h3>
              <p className="text-xs text-gray-500">
                {scannerContext === 'STOCK_IN' 
                  ? 'Scan products to quickly add quantities to the stock-in receiving queue.'
                  : 'Use connected webcam or wireless mobile phone to scan products directly into cart.'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab(scannerContext === 'STOCK_IN' ? 'stock_in' : 'sale')}
              className="bg-[#E91E8C] text-white px-3 py-1.5 rounded-xl text-xs font-bold hover:bg-[#FF4B91] transition cursor-pointer shadow-xs"
            >
              {scannerContext === 'STOCK_IN' ? `View Stock Queue (${stockInQueue.length})` : `View Cart (${totalCartCount})`}
            </button>
          </div>

          <PosScan
            sessionId={sessionId}
            isRegisterManaged={true}
            isSessionLoading={isLoadingSession}
            sharedCartItems={cartItems}
            onDecrementCartItem={handleDecrement}
            onRemoveCartItem={handleRemove}
            onBack={() => setActiveTab(scannerContext === 'STOCK_IN' ? 'stock_in' : 'sale')}
            currentUser={{
              uid: user?.uid || 'staff-pos',
              email: operatorEmail,
              role: (userRole as any) || 'admin',
              name: operatorName
            }}
            onLoginStaff={() => {}}
            context={scannerContext}
            onAddToCart={handleAddToCart}
            onAddToStockIn={handleAddToStockIn}
            stockInQueue={stockInQueue}
            onRemoveFromStockIn={(pId) => setStockInQueue(prev => prev.filter(it => it.product.id !== pId))}
            onUpdateStockInQty={(pId, qty) => setStockInQueue(prev => prev.map(it => it.product.id === pId ? { ...it, quantity: qty } : it))}
          />
        </div>
      ) : (
        <>
          {/* DESKTOP SPLIT VIEW (On Large Screens) */}
          <div className="hidden lg:block">
            {activeTab === 'stock_in' ? (
              <PosStockIn
                products={products}
                queue={stockInQueue}
                setQueue={setStockInQueue}
                onOpenScanner={() => {
                  setScannerContext('STOCK_IN');
                  setActiveTab('scan');
                }}
                onOpenSearch={() => setActiveTab('search')}
                staffName={operatorName}
              />
            ) : activeTab === 'history' ? (
              <PosHistory
                orders={orders}
                userRole={userRole}
                initialSelectedLiveSessionId={targetLiveSessionId}
                onClearSelectedLiveSession={() => {
                  setTargetLiveSessionId(null);
                  if (searchParams.has('session')) {
                    const next = new URLSearchParams(searchParams);
                    next.delete('session');
                    setSearchParams(next, { replace: true });
                  }
                }}
              />
            ) : (
              <div className="grid grid-cols-12 gap-8 items-start">
                {/* Left Column: Product Search & Catalog */}
                <div className="col-span-5 space-y-6">
                  <PosProductSearch
                    products={products}
                    onAddToCart={handleAddToCart}
                    onAddToStockIn={handleAddToStockIn}
                    onOpenScanner={() => {
                      setScannerContext('SALE');
                      setActiveTab('scan');
                    }}
                    mode={scannerContext === 'STOCK_IN' || activeTab === 'stock_in' ? 'stock_in' : 'sale'}
                    pricingMode={pricingMode}
                    cartQuantities={cartQuantitiesMap}
                    stockInQuantities={stockInQuantitiesMap}
                  />
                </div>

                {/* Right Column: Live Synchronized Cart & Checkout */}
                <div className="col-span-7 space-y-6">
                  <PosCart
                    cartItems={cartItems}
                    pricingMode={pricingMode}
                    onPricingModeChange={setPricingMode}
                    onIncrement={handleIncrement}
                    onDecrement={handleDecrement}
                    onSetQuantity={handleSetQuantity}
                    onRemove={handleRemove}
                    onClearCart={handleClearCart}
                    onOpenScanner={() => {
                      setScannerContext('SALE');
                      setActiveTab('scan');
                    }}
                    editingQty={editingQty}
                    setEditingQty={setEditingQty}
                    onUpdateCustomPrice={handleUpdateCustomPrice}
                    customerName={customerName}
                    setCustomerName={setCustomerName}
                    customerPhone={customerPhone}
                    setCustomerPhone={setCustomerPhone}
                    customerAddress={customerAddress}
                    setCustomerAddress={setCustomerAddress}
                    deliveryArea={deliveryArea}
                    setDeliveryArea={setDeliveryArea}
                    paymentMethod={paymentMethod}
                    setPaymentMethod={setPaymentMethod}
                    paidAmount={paidAmount}
                    setPaidAmount={setPaidAmount}
                    notes={paymentNotes}
                    setNotes={setPaymentNotes}
                    onCheckout={handleCheckout}
                    isSubmitting={isSubmitting}
                  />
                </div>
              </div>
            )}
          </div>

          {/* MOBILE / TABLET VIEW (Responsive Tab Switching) */}
          <div className="block lg:hidden">
            {activeTab === 'sale' && (
              <PosCart
                cartItems={cartItems}
                pricingMode={pricingMode}
                onPricingModeChange={setPricingMode}
                onIncrement={handleIncrement}
                onDecrement={handleDecrement}
                onSetQuantity={handleSetQuantity}
                onRemove={handleRemove}
                onClearCart={handleClearCart}
                onOpenScanner={() => {
                  setScannerContext('SALE');
                  setActiveTab('scan');
                }}
                editingQty={editingQty}
                setEditingQty={setEditingQty}
                onUpdateCustomPrice={handleUpdateCustomPrice}
                customerName={customerName}
                setCustomerName={setCustomerName}
                customerPhone={customerPhone}
                setCustomerPhone={setCustomerPhone}
                customerAddress={customerAddress}
                setCustomerAddress={setCustomerAddress}
                deliveryArea={deliveryArea}
                setDeliveryArea={setDeliveryArea}
                paymentMethod={paymentMethod}
                setPaymentMethod={setPaymentMethod}
                paidAmount={paidAmount}
                setPaidAmount={setPaidAmount}
                notes={paymentNotes}
                setNotes={setPaymentNotes}
                onCheckout={handleCheckout}
                isSubmitting={isSubmitting}
              />
            )}

            {activeTab === 'search' && (
              <PosProductSearch
                products={products}
                onAddToCart={(p) => {
                  handleAddToCart(p);
                  setActiveTab('sale');
                }}
                onAddToStockIn={(p) => {
                  handleAddToStockIn(p);
                  setActiveTab('stock_in');
                }}
                mode={scannerContext === 'STOCK_IN' || activeTab === 'stock_in' ? 'stock_in' : 'sale'}
                pricingMode={pricingMode}
                cartQuantities={cartQuantitiesMap}
                stockInQuantities={stockInQuantitiesMap}
              />
            )}

            {activeTab === 'stock_in' && (
              <PosStockIn
                products={products}
                queue={stockInQueue}
                setQueue={setStockInQueue}
                onOpenScanner={() => {
                  setScannerContext('STOCK_IN');
                  setActiveTab('scan');
                }}
                onOpenSearch={() => setActiveTab('search')}
                staffName={operatorName}
              />
            )}

            {activeTab === 'history' && (
              <PosHistory
                orders={orders}
                userRole={userRole}
                initialSelectedLiveSessionId={targetLiveSessionId}
                onClearSelectedLiveSession={() => {
                  setTargetLiveSessionId(null);
                  if (searchParams.has('session')) {
                    const next = new URLSearchParams(searchParams);
                    next.delete('session');
                    setSearchParams(next, { replace: true });
                  }
                }}
              />
            )}
          </div>
        </>
      )}

      {/* ================= MOBILE BOTTOM NAVIGATION ================= */}
      <PosMobileNav
        activeTab={activeTab}
        onTabChange={handleTabChange}
        cartCount={totalCartCount}
        stockInCount={stockInQueue.length}
        liveCount={isAdminOrSuperAdmin ? liveSessionsCount : 0}
      />
    </div>
  );
}

