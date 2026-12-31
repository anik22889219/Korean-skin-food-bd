import {
  WholesaleOrder,
  WholesaleOrderStatus,
  WholesaleOrderProduct,
  WholesaleOrderCustomer,
  WholesaleOrderCheckoutInfo
} from '../types';
import { auth, db, handleFirestoreError, OperationType, sanitizeForFirestore } from './firebase';
import { authFetch } from './apiClient';
import { bumpCatalogMeta } from './catalogSnapshotClient';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  onSnapshot,
  setDoc,
  updateDoc,
  QueryDocumentSnapshot
} from 'firebase/firestore';

export interface CreateWholesaleOrderItemInput {
  productId: string;
  quantity: number;
  unitPrice?: number;
  customCodPrice?: number;
  CODUnitPrice?: number;
  codPrice?: number;
  barcode?: string;
  name?: string;
  productName?: string;
  sku?: string;
  image?: string;
}

export interface CreateAdminWholesaleOrderParams {
  customerId: string;
  orderDate?: string;
  customerName?: string;
  businessName?: string;
  phone?: string;
  items: CreateWholesaleOrderItemInput[];
  shippingAddress: {
    deliveryName: string;
    deliveryPhone: string;
    deliveryAddress: string;
    courier?: string;
    orderNote?: string;
  };
  checkoutInfo?: {
    checkoutType: 'COD' | 'PARCEL' | 'COD_DIRECT' | 'PARCEL_COURIER';
    deliveryName?: string;
    deliveryPhone?: string;
    deliveryAddress?: string;
    courier?: string;
    parcelId?: string;
    velouriaId?: string;
    codPrice?: number;
    orderNote?: string;
  };
  deliveryCharge?: number;
  discount?: number;
  paidAmount?: number;
  paymentMethod?: string;
  paymentReference?: string;
  status?: WholesaleOrderStatus;
  notes?: string;
  createdBy?: string;
}

export interface CreateWholesaleOrderParams {
  userId: string;
  customer?: Partial<WholesaleOrderCustomer>;
  items: CreateWholesaleOrderItemInput[];
  checkoutInfo: {
    checkoutType: 'COD' | 'PARCEL' | 'COD_DIRECT' | 'PARCEL_COURIER';
    deliveryName?: string;
    deliveryPhone?: string;
    deliveryAddress?: string;
    courier?: string;
    parcelId?: string;
    velouriaId?: string;
    codPrice?: number | string;
    orderNote?: string;
  };
  deliveryCharge?: number;
  idempotencyKey?: string;
  notes?: string;
  orderSource?: string;
}

export interface CreateWholesaleOrderResult {
  success: boolean;
  order?: WholesaleOrder;
  orderId?: string;
  orderNumber?: string;
  message?: string;
  error?: string;
}

type ApiAttemptResult<T> =
  | { available: false }
  | { available: true; ok: boolean; status: number; data: T };

function isJsonResponse(response: Response): boolean {
  const contentType = response.headers.get('content-type') || '';
  return contentType.toLowerCase().includes('application/json');
}

async function tryApiJson<T>(url: string, init?: RequestInit): Promise<ApiAttemptResult<T>> {
  try {
    const response = await authFetch(url, init);
    if (!isJsonResponse(response)) {
      return { available: false };
    }
    const data = (await response.json()) as T;
    return { available: true, ok: response.ok, status: response.status, data };
  } catch {
    return { available: false };
  }
}

function generateWholesaleOrderNumber(): string {
  const dateStr = new Date().toISOString().slice(2, 10).replace(/-/g, '');
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `WS-${dateStr}-${rand}`;
}

function sortOrdersByCreatedAtDesc(orders: WholesaleOrder[]): WholesaleOrder[] {
  return orders.sort(
    (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
  );
}

const STAFF_ROLES = new Set(['admin', 'super_admin', 'inventory_manager', 'hr', 'customer_support']);

async function createAdminWholesaleOrderDirect(
  params: CreateAdminWholesaleOrderParams
): Promise<WholesaleOrder> {
  const cleanCustomerId = String(params.customerId || '').trim();
  if (!cleanCustomerId) {
    throw new Error('Customer ID is required to create a wholesale order.');
  }
  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Please select at least one product for the order.');
  }

  const now = new Date();
  const nowIso = now.toISOString();
  let orderDateIso = nowIso;
  if (params.orderDate && typeof params.orderDate === 'string' && params.orderDate.trim()) {
    try {
      const timeStr = now.toTimeString().split(' ')[0] || '12:00:00';
      const parsed = new Date(`${params.orderDate.trim()}T${timeStr}`);
      if (!isNaN(parsed.getTime())) {
        orderDateIso = parsed.toISOString();
      }
    } catch {
      orderDateIso = nowIso;
    }
  }
  const orderDateStr =
    params.orderDate && typeof params.orderDate === 'string' && params.orderDate.trim()
      ? params.orderDate.trim()
      : nowIso.split('T')[0];

  // Fetch wholesale customer record if present
  let wsCustData: any = null;
  try {
    const wsCustSnap = await getDoc(doc(db, 'wholesale_customers', cleanCustomerId));
    if (wsCustSnap.exists()) {
      wsCustData = wsCustSnap.data();
    }
  } catch (err) {
    console.warn('[WholesaleOrderService] Could not fetch wholesale_customers doc:', err);
  }

  const ownerUserId = wsCustData?.userId || cleanCustomerId;
  const customerDetails: WholesaleOrderCustomer = {
    wholesaleCustomerId: cleanCustomerId,
    userId: ownerUserId,
    customerName: params.customerName || wsCustData?.name || 'Wholesale Partner',
    businessName: params.businessName || wsCustData?.businessName || wsCustData?.storeName || '',
    pageName: wsCustData?.pageName || '',
    contactNumber: params.phone || wsCustData?.phone || ''
  };

  // Aggregate product quantities
  const aggregatedQuantities: Record<string, number> = {};
  for (const item of params.items) {
    if (!item.productId) {
      throw new Error('Each item must have a valid productId.');
    }
    const pId = String(item.productId).trim();
    const qty = Number(item.quantity);
    if (isNaN(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for product ${pId}.`);
    }
    aggregatedQuantities[pId] = (aggregatedQuantities[pId] || 0) + qty;
  }

  // Fetch all product documents & validate stock
  const productDocMap = new Map<string, any>();
  for (const pId of Object.keys(aggregatedQuantities)) {
    const pSnap = await getDoc(doc(db, 'products', pId));
    if (!pSnap.exists()) {
      throw new Error(`Product with ID "${pId}" does not exist in inventory.`);
    }
    productDocMap.set(pId, { id: pSnap.id, ...pSnap.data() });
  }

  for (const [pId, totalQty] of Object.entries(aggregatedQuantities)) {
    const prod = productDocMap.get(pId);
    const currentStock = Number(prod.stock ?? 0);
    if (currentStock < totalQty) {
      throw new Error(
        `Insufficient stock for "${prod.name}". Available: ${currentStock}, Requested: ${totalQty}.`
      );
    }
  }

  // Recalculate items and totals
  const processedItems: WholesaleOrderProduct[] = [];
  let totalWholesaleCost = 0;
  let calculatedTotalCOD = 0;
  let calculatedTotalProfit = 0;
  let totalUnits = 0;

  for (const item of params.items) {
    const pId = String(item.productId).trim();
    const prod = productDocMap.get(pId);
    const itemQty = Number(item.quantity);
    totalUnits += itemQty;

    let unitPrice = 0;
    if (
      item.unitPrice !== undefined &&
      item.unitPrice !== null &&
      !isNaN(Number(item.unitPrice)) &&
      Number(item.unitPrice) >= 0
    ) {
      unitPrice = Number(item.unitPrice);
    } else if (itemQty >= 50 && prod.wholesalePrice50Plus && Number(prod.wholesalePrice50Plus) > 0) {
      unitPrice = Number(prod.wholesalePrice50Plus);
    } else if (prod.wholesalePrice && Number(prod.wholesalePrice) > 0) {
      unitPrice = Number(prod.wholesalePrice);
    } else {
      unitPrice = Number(prod.retailPrice ?? prod.price ?? 0);
    }

    const itemTotal = Math.round(unitPrice * itemQty * 100) / 100;
    totalWholesaleCost += itemTotal;

    const codUnitPrice =
      item.customCodPrice !== undefined && item.customCodPrice !== null && !isNaN(Number(item.customCodPrice))
        ? Number(item.customCodPrice)
        : item.CODUnitPrice !== undefined && item.CODUnitPrice !== null && !isNaN(Number(item.CODUnitPrice))
        ? Number(item.CODUnitPrice)
        : Number(prod.retailPrice ?? prod.price ?? unitPrice);

    const itemCodValue = Math.round(codUnitPrice * itemQty * 100) / 100;
    const itemProfit = Math.round((codUnitPrice - unitPrice) * itemQty * 100) / 100;
    calculatedTotalCOD += itemCodValue;
    calculatedTotalProfit += itemProfit;

    processedItems.push({
      productId: prod.id,
      productName: prod.name || item.productName || item.name || '',
      sku: prod.barcode || prod.sku || item.sku || '',
      barcode: prod.barcode || item.barcode || '',
      image: prod.image || item.image || '',
      quantity: itemQty,
      wholesaleTier: itemQty >= 50 ? 'tier50_plus' : 'tier1_49',
      wholesaleUnitPrice: unitPrice,
      CODUnitPrice: codUnitPrice,
      wholesaleCost: itemTotal,
      CODValue: itemCodValue,
      profit: itemProfit
    });
  }

  totalWholesaleCost = Math.round(totalWholesaleCost * 100) / 100;
  const validDeliveryCharge = Math.max(0, Number(params.deliveryCharge) || 0);
  const validDiscount = Math.max(0, Number(params.discount) || 0);
  const finalAmount = Math.max(
    0,
    Math.round((totalWholesaleCost + validDeliveryCharge - validDiscount) * 100) / 100
  );
  const validPaidAmount = Math.max(0, Math.min(finalAmount, Number(params.paidAmount) || 0));
  const dueAmount = Math.max(0, Math.round((finalAmount - validPaidAmount) * 100) / 100);

  const orderNumber = generateWholesaleOrderNumber();
  const orderId = `ws-ord-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
  const orderPaymentStatus =
    dueAmount === 0 && finalAmount > 0 ? 'paid' : validPaidAmount > 0 ? 'partial' : 'unpaid';

  const incomingCheckoutInfo = params.checkoutInfo || ({} as any);
  const resolvedCheckoutType =
    incomingCheckoutInfo.checkoutType === 'PARCEL_COURIER' ||
    incomingCheckoutInfo.checkoutType === 'PARCEL'
      ? 'PARCEL'
      : 'COD';

  const hasExplicitCodPrice =
    incomingCheckoutInfo.codPrice !== undefined &&
    incomingCheckoutInfo.codPrice !== null &&
    incomingCheckoutInfo.codPrice !== '' &&
    !isNaN(Number(incomingCheckoutInfo.codPrice)) &&
    Number(incomingCheckoutInfo.codPrice) >= 0;

  const finalCODValue = hasExplicitCodPrice
    ? Math.round(Number(incomingCheckoutInfo.codPrice) * 100) / 100
    : Math.round(calculatedTotalCOD * 100) / 100;

  const finalTotalProfit = hasExplicitCodPrice
    ? Math.round((finalCODValue - totalWholesaleCost) * 100) / 100
    : Math.round(calculatedTotalProfit * 100) / 100;

  const shippingAddress = params.shippingAddress;
  const resolvedCheckoutInfo: any =
    resolvedCheckoutType === 'PARCEL'
      ? {
          checkoutType: 'PARCEL' as const,
          parcelId: String(incomingCheckoutInfo.parcelId || '').trim(),
          velouriaId: String(incomingCheckoutInfo.velouriaId || '').trim(),
          deliveryName: String(
            incomingCheckoutInfo.deliveryName ||
              shippingAddress?.deliveryName ||
              customerDetails.customerName
          ).trim(),
          deliveryPhone: String(
            incomingCheckoutInfo.deliveryPhone || shippingAddress?.deliveryPhone || ''
          ).trim(),
          deliveryAddress: String(incomingCheckoutInfo.deliveryAddress || '').trim(),
          courier: String(
            incomingCheckoutInfo.courier || shippingAddress?.courier || 'Steadfast'
          ).trim(),
          orderNote: String(
            incomingCheckoutInfo.orderNote || shippingAddress?.orderNote || params.notes || ''
          ).trim(),
          codPrice: finalCODValue
        }
      : {
          checkoutType: 'COD' as const,
          deliveryName: String(
            incomingCheckoutInfo.deliveryName ||
              shippingAddress?.deliveryName ||
              customerDetails.customerName
          ).trim(),
          deliveryPhone: String(
            incomingCheckoutInfo.deliveryPhone ||
              shippingAddress?.deliveryPhone ||
              customerDetails.contactNumber
          ).trim(),
          deliveryAddress: String(
            incomingCheckoutInfo.deliveryAddress ||
              shippingAddress?.deliveryAddress ||
              wsCustData?.businessAddress ||
              wsCustData?.location ||
              ''
          ).trim(),
          courier: String(
            incomingCheckoutInfo.courier || shippingAddress?.courier || 'Steadfast'
          ).trim(),
          parcelId: '',
          velouriaId: '',
          orderNote: String(
            incomingCheckoutInfo.orderNote || shippingAddress?.orderNote || params.notes || ''
          ).trim(),
          codPrice: finalCODValue
        };

  const createdBy = String(params.createdBy || 'Super Admin');
  const wholesaleOrderDoc: any = sanitizeForFirestore({
    id: orderId,
    orderNumber,
    userId: ownerUserId,
    customerId: cleanCustomerId,
    wholesaleCustomerId: cleanCustomerId,
    customer: customerDetails,
    items: processedItems,
    totalUnits,
    totalWholesaleCost,
    totalCODValue: finalCODValue,
    totalProfit: finalTotalProfit,
    deliveryCharge: validDeliveryCharge,
    discount: validDiscount,
    finalAmount,
    paidAmount: validPaidAmount,
    dueAmount,
    checkoutInfo: resolvedCheckoutInfo,
    status: params.status || 'confirmed',
    paymentStatus: orderPaymentStatus,
    stock_deducted: true,
    stockDeducted: true,
    stock_restored: false,
    stockRestored: false,
    ledgerSynced: true,
    orderSource: 'admin_dashboard',
    createdBy,
    notes: params.notes ? String(params.notes).trim() : '',
    orderDate: orderDateStr,
    createdAt: orderDateIso,
    updatedAt: nowIso
  });

  // 1. Persist order document
  await setDoc(doc(db, 'wholesale_orders', orderId), wholesaleOrderDoc);

  // 2. Sync customer ledger & statistics
  if (wsCustData) {
    const curOrders = Number(wsCustData.totalOrders || 0);
    const curPurchase = Number(wsCustData.totalWholesalePurchase || 0);
    const curPaid = Number(wsCustData.totalPaid || 0);
    const curDue = Number(wsCustData.totalDue ?? wsCustData.currentDue ?? 0);

    const newPurchase = curPurchase + finalAmount;
    const newPaid = curPaid + validPaidAmount;
    const newDue = curDue + dueAmount;

    await setDoc(
      doc(db, 'wholesale_customers', cleanCustomerId),
      sanitizeForFirestore({
        totalOrders: curOrders + 1,
        totalWholesalePurchase: newPurchase,
        totalPaid: newPaid,
        totalDue: newDue,
        currentDue: newDue,
        updatedAt: nowIso
      }),
      { merge: true }
    ).catch((err) => console.warn('[WholesaleOrderService] Customer ledger sync warning:', err));
  }

  // 3. Record advance payment if paidAmount > 0
  if (validPaidAmount > 0) {
    const paymentId = `wp-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
    const prevDue = Number(wsCustData?.totalDue ?? wsCustData?.currentDue ?? 0);
    await setDoc(
      doc(db, 'wholesale_payments', paymentId),
      sanitizeForFirestore({
        id: paymentId,
        wholesaleCustomerId: cleanCustomerId,
        userId: ownerUserId,
        amount: validPaidAmount,
        paymentMethod: params.paymentMethod || 'Cash',
        reference: params.paymentReference || `Advance for Order #${orderNumber}`,
        note: `Admin order advance payment for Order #${orderNumber}`,
        createdBy,
        orderId,
        orderNumber,
        paymentDate: orderDateStr,
        previousDue: prevDue,
        remainingDue: Math.max(0, prevDue + dueAmount),
        createdAt: orderDateIso
      })
    ).catch((err) => console.warn('[WholesaleOrderService] Advance payment record warning:', err));
  }

  // 4. Deduct stock and record inventory logs / stock movements
  for (const [pId, totalQty] of Object.entries(aggregatedQuantities)) {
    const prod = productDocMap.get(pId);
    const prevStock = Number(prod.stock ?? 0);
    const newStock = Math.max(0, prevStock - totalQty);

    await updateDoc(doc(db, 'products', pId), {
      stock: newStock,
      updated_at: nowIso
    }).catch((err) => console.warn('[WholesaleOrderService] Product stock deduction warning:', err));

    const logId = `inv-adm-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    await setDoc(
      doc(db, 'inventory_logs', logId),
      sanitizeForFirestore({
        id: logId,
        productId: pId,
        productName: prod.name || '',
        type: 'sale',
        quantity: newStock,
        change: -totalQty,
        previousStock: prevStock,
        newStock,
        prevStock,
        reason: `Super Admin Wholesale Order #${orderNumber} (${customerDetails.customerName})`,
        source: 'WHOLESALE_ADMIN',
        orderId,
        orderNumber,
        orderType: 'wholesale',
        customer: customerDetails.customerName,
        userId: cleanCustomerId,
        performedBy: createdBy,
        createdAt: orderDateIso,
        timestamp: orderDateIso
      })
    ).catch(() => {});

    const movId = `mov-adm-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
    await setDoc(
      doc(db, 'stock_movements', movId),
      sanitizeForFirestore({
        id: movId,
        productId: pId,
        productName: prod.name || '',
        orderId,
        wholesaleOrderId: orderId,
        orderType: 'wholesale',
        quantity: -totalQty,
        type: 'sale',
        source: 'WHOLESALE_ADMIN',
        performedBy: createdBy,
        previousStock: prevStock,
        newStock,
        reason: `Super Admin Wholesale Order #${orderNumber}`,
        customer: customerDetails.customerName,
        userId: cleanCustomerId,
        createdAt: orderDateIso,
        timestamp: orderDateIso
      })
    ).catch(() => {});
  }

  void bumpCatalogMeta(['productsUpdatedAt']);
  return wholesaleOrderDoc as WholesaleOrder;
}

async function createWholesaleOrderDirect(
  params: CreateWholesaleOrderParams
): Promise<WholesaleOrder> {
  const currentAuthUid = auth.currentUser?.uid;
  const cleanUserId = String(currentAuthUid || params.userId || '').trim();
  if (!cleanUserId) {
    throw new Error('User authentication required. Please log in to submit a wholesale order.');
  }

  if (!Array.isArray(params.items) || params.items.length === 0) {
    throw new Error('Cannot submit an empty wholesale cart.');
  }

  if (!params.checkoutInfo || typeof params.checkoutInfo !== 'object') {
    throw new Error('Checkout information is required.');
  }

  const normalizedType = String(params.checkoutInfo.checkoutType || '').toUpperCase().trim();
  const isCOD = normalizedType === 'COD' || normalizedType === 'COD_DIRECT';
  const isParcel = normalizedType === 'PARCEL' || normalizedType === 'PARCEL_COURIER';

  if (!isCOD && !isParcel) {
    throw new Error("Invalid checkoutType. Must be 'COD' or 'PARCEL'.");
  }

  if (isCOD) {
    if (!params.checkoutInfo.deliveryName?.trim()) {
      throw new Error('Recipient name is required for COD orders.');
    }
    if (!params.checkoutInfo.deliveryPhone?.trim()) {
      throw new Error('Recipient phone number is required for COD orders.');
    }
    if (!params.checkoutInfo.deliveryAddress?.trim()) {
      throw new Error('Delivery address is required for COD orders.');
    }
  } else {
    if (!params.checkoutInfo.parcelId?.trim()) {
      throw new Error('Parcel ID is required for Parcel / Courier orders.');
    }
    if (!params.checkoutInfo.velouriaId?.trim()) {
      throw new Error('Velouria ID is required for Parcel / Courier orders.');
    }
    if (!params.checkoutInfo.deliveryName?.trim()) {
      throw new Error('Receiver / Customer name is required for Parcel orders.');
    }
  }

  // Fetch user & wholesale_customers profiles to verify access and populate customer info
  let userData: any = null;
  let wsCustomerData: any = null;
  let resolvedWholesaleCustomerId = cleanUserId;

  try {
    const userSnap = await getDoc(doc(db, 'users', cleanUserId));
    if (userSnap.exists()) userData = userSnap.data();
  } catch (err) {
    console.warn('[WholesaleOrderService] Could not fetch user profile:', err);
  }

  try {
    const wsSnap = await getDoc(doc(db, 'wholesale_customers', cleanUserId));
    if (wsSnap.exists()) {
      wsCustomerData = wsSnap.data();
    } else {
      const wsQuerySnap = await getDocs(
        query(collection(db, 'wholesale_customers'), where('userId', '==', cleanUserId))
      ).catch(() => null);
      if (wsQuerySnap && !wsQuerySnap.empty) {
        const firstDoc = wsQuerySnap.docs[0];
        wsCustomerData = firstDoc.data();
        resolvedWholesaleCustomerId = firstDoc.id;
      }
    }
  } catch (err) {
    console.warn('[WholesaleOrderService] Could not fetch wholesale_customers profile:', err);
  }

  const isStaffUser = Boolean(
    (userData?.role && STAFF_ROLES.has(String(userData.role))) ||
      ['koreanskinfood.bd@gmail.com', 'admin@koreanskinfood.bd', 'inventory@koreanskinfood.bd'].includes(
        String(auth.currentUser?.email || '').toLowerCase()
      )
  );

  const hasWholesaleAccess = Boolean(
    isStaffUser ||
      userData?.wholesaleAccess === true ||
      wsCustomerData?.wholesaleAccess === true ||
      wsCustomerData?.status === 'active'
  );

  if (!hasWholesaleAccess) {
    throw new Error('Wholesale ordering access denied. Verified wholesale account required.');
  }

  const customerDetails: WholesaleOrderCustomer = {
    wholesaleCustomerId: resolvedWholesaleCustomerId,
    userId: cleanUserId,
    customerName:
      wsCustomerData?.name ||
      userData?.name ||
      params.customer?.customerName ||
      auth.currentUser?.displayName ||
      'Wholesale Partner',
    businessName:
      wsCustomerData?.businessName ||
      wsCustomerData?.storeName ||
      userData?.businessName ||
      params.customer?.businessName ||
      '',
    pageName: wsCustomerData?.pageName || userData?.pageName || params.customer?.pageName || '',
    contactNumber:
      wsCustomerData?.phone || userData?.phone || params.customer?.contactNumber || ''
  };

  // Aggregate quantities by productId
  const aggregatedQuantities: Record<string, number> = {};
  for (const item of params.items) {
    if (!item.productId) {
      throw new Error('Item is missing productId.');
    }
    const pId = String(item.productId).trim();
    const qty = Number(item.quantity);
    if (isNaN(qty) || qty <= 0) {
      throw new Error(`Invalid quantity for product ID ${pId}.`);
    }
    aggregatedQuantities[pId] = (aggregatedQuantities[pId] || 0) + qty;
  }

  // Fetch products and validate stock
  const productDocMap = new Map<string, any>();
  for (const pId of Object.keys(aggregatedQuantities)) {
    const pSnap = await getDoc(doc(db, 'products', pId));
    if (!pSnap.exists()) {
      throw new Error(`Product with ID "${pId}" does not exist in store catalog.`);
    }
    productDocMap.set(pId, { id: pSnap.id, ...pSnap.data() });
  }

  for (const [pId, totalQty] of Object.entries(aggregatedQuantities)) {
    const prod = productDocMap.get(pId);
    const currentStock = Number(prod.stock ?? 0);
    if (currentStock < totalQty) {
      throw new Error(
        `Insufficient stock for "${prod.name}". Available: ${currentStock}, Requested: ${totalQty}.`
      );
    }
  }

  // Authoritative tiered wholesale pricing recalculation
  const recalculatedItems: WholesaleOrderProduct[] = [];
  let totalWholesaleCost = 0;
  let totalCalculatedCodValue = 0;

  for (const item of params.items) {
    const pId = String(item.productId).trim();
    const prod = productDocMap.get(pId);
    const itemQty = Number(item.quantity);
    const totalProductQty = aggregatedQuantities[pId];
    const wholesaleTier = totalProductQty >= 50 ? 'tier50_plus' : 'tier1_49';

    let authoritativeUnitPrice = 0;
    if (
      totalProductQty >= 50 &&
      prod.wholesalePrice50Plus !== undefined &&
      !isNaN(Number(prod.wholesalePrice50Plus)) &&
      Number(prod.wholesalePrice50Plus) > 0
    ) {
      authoritativeUnitPrice = Number(prod.wholesalePrice50Plus);
    } else if (
      prod.wholesalePrice !== undefined &&
      !isNaN(Number(prod.wholesalePrice)) &&
      Number(prod.wholesalePrice) > 0
    ) {
      authoritativeUnitPrice = Number(prod.wholesalePrice);
    } else if (
      prod.discountRetailPrice !== undefined &&
      !isNaN(Number(prod.discountRetailPrice)) &&
      Number(prod.discountRetailPrice) > 0
    ) {
      authoritativeUnitPrice = Number(prod.discountRetailPrice);
    } else {
      authoritativeUnitPrice = Number(prod.retailPrice ?? prod.price ?? 0);
    }

    let itemCodUnitPrice = 0;
    if (
      item.customCodPrice !== undefined &&
      item.customCodPrice !== null &&
      !isNaN(Number(item.customCodPrice))
    ) {
      itemCodUnitPrice = Math.max(0, Number(item.customCodPrice));
    } else if (
      item.CODUnitPrice !== undefined &&
      item.CODUnitPrice !== null &&
      !isNaN(Number(item.CODUnitPrice))
    ) {
      itemCodUnitPrice = Math.max(0, Number(item.CODUnitPrice));
    } else if (item.codPrice !== undefined && item.codPrice !== null && !isNaN(Number(item.codPrice))) {
      itemCodUnitPrice = Math.max(0, Number(item.codPrice));
    } else {
      itemCodUnitPrice = Number(prod.retailPrice ?? prod.price ?? authoritativeUnitPrice);
    }

    const wholesaleCost = Math.round(authoritativeUnitPrice * itemQty * 100) / 100;
    const codValue = Math.round(itemCodUnitPrice * itemQty * 100) / 100;
    const profit = Math.round((codValue - wholesaleCost) * 100) / 100;

    totalWholesaleCost += wholesaleCost;
    totalCalculatedCodValue += codValue;

    recalculatedItems.push({
      productId: prod.id,
      productName: prod.name || '',
      sku: prod.barcode || prod.sku || '',
      barcode: prod.barcode || '',
      image: prod.image || '',
      quantity: itemQty,
      wholesaleTier,
      wholesaleUnitPrice: authoritativeUnitPrice,
      CODUnitPrice: itemCodUnitPrice,
      wholesaleCost,
      CODValue: codValue,
      profit
    });
  }

  const overallCodPrice =
    params.checkoutInfo.codPrice !== undefined &&
    params.checkoutInfo.codPrice !== null &&
    params.checkoutInfo.codPrice !== ''
      ? Math.max(0, Number(params.checkoutInfo.codPrice) || 0)
      : 0;

  totalWholesaleCost = Math.round(totalWholesaleCost * 100) / 100;
  const finalCODValue =
    overallCodPrice > 0 ? overallCodPrice : Math.round(totalCalculatedCodValue * 100) / 100;
  const totalProfit = Math.round((finalCODValue - totalWholesaleCost) * 100) / 100;
  const validDeliveryCharge = Math.max(0, Number(params.deliveryCharge) || 0);
  const finalAmount = Math.round((totalWholesaleCost + validDeliveryCharge) * 100) / 100;
  const paidAmount = 0;
  const dueAmount = finalAmount;

  const nowIso = new Date().toISOString();
  const orderNumber = generateWholesaleOrderNumber();
  const orderId = `ws-ord-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;

  const sanitizedCheckoutInfo: WholesaleOrderCheckoutInfo = isCOD
    ? {
        checkoutType: 'COD',
        deliveryName: String(params.checkoutInfo.deliveryName || '').trim(),
        deliveryPhone: String(params.checkoutInfo.deliveryPhone || '').trim(),
        deliveryAddress: String(params.checkoutInfo.deliveryAddress || '').trim(),
        ...(params.checkoutInfo.courier ? { courier: String(params.checkoutInfo.courier).trim() } : {}),
        codPrice: finalCODValue,
        orderNote: params.checkoutInfo.orderNote ? String(params.checkoutInfo.orderNote).trim() : ''
      }
    : {
        checkoutType: 'PARCEL',
        parcelId: String(params.checkoutInfo.parcelId || '').trim(),
        velouriaId: String(params.checkoutInfo.velouriaId || '').trim(),
        deliveryName: String(params.checkoutInfo.deliveryName || '').trim(),
        ...(params.checkoutInfo.courier ? { courier: String(params.checkoutInfo.courier).trim() } : {}),
        codPrice: finalCODValue,
        orderNote: params.checkoutInfo.orderNote ? String(params.checkoutInfo.orderNote).trim() : ''
      };

  const effectiveIdempotencyKey = params.idempotencyKey
    ? String(params.idempotencyKey).trim().replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120)
    : `ws-idem-${cleanUserId}-${Date.now()}`;

  // Matches firestore.rules isValidWholesalerOrderCreate exactly:
  // status == 'pending', paymentStatus == 'unpaid', paidAmount == 0, userId == request.auth.uid
  const wholesaleOrderDoc: any = sanitizeForFirestore({
    id: orderId,
    orderNumber,
    userId: cleanUserId,
    customerId: resolvedWholesaleCustomerId,
    wholesaleCustomerId: resolvedWholesaleCustomerId,
    customer: customerDetails,
    items: recalculatedItems,
    totalUnits: recalculatedItems.reduce((acc, it) => acc + it.quantity, 0),
    totalWholesaleCost,
    totalCODValue: finalCODValue,
    totalProfit,
    deliveryCharge: validDeliveryCharge,
    finalAmount,
    paidAmount,
    dueAmount,
    checkoutInfo: sanitizedCheckoutInfo,
    status: 'pending',
    paymentStatus: 'unpaid',
    stock_deducted: false,
    stockDeducted: false,
    stock_restored: false,
    stockRestored: false,
    ledgerSynced: false,
    idempotencyKey: effectiveIdempotencyKey,
    orderSource: String(params.orderSource || 'wholesale_portal'),
    notes: params.notes ? String(params.notes).trim() : '',
    createdAt: nowIso,
    updatedAt: nowIso
  });

  await setDoc(doc(db, 'wholesale_orders', orderId), wholesaleOrderDoc);

  return wholesaleOrderDoc as WholesaleOrder;
}

export const wholesaleOrderService = {
  /**
   * Super Admin / Staff manual wholesale order creation.
   * Supports custom wholesale unit prices, immediate advance payments, automatic ledger sync, and stock decrement.
   * Automatically falls back to direct Firestore persistence when deployed on static Firebase Hosting.
   */
  async createAdminWholesaleOrder(params: CreateAdminWholesaleOrderParams): Promise<WholesaleOrder> {
    if (!params.customerId) {
      throw new Error('Customer ID is required to create a wholesale order.');
    }

    if (!params.items || params.items.length === 0) {
      throw new Error('Please select at least one product for the order.');
    }

    const apiResult = await tryApiJson<CreateWholesaleOrderResult>(
      '/api/wholesale/orders/admin-create',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(params)
      }
    );

    if (apiResult.available) {
      if (!apiResult.ok || !apiResult.data?.success || !apiResult.data?.order) {
        const errorMsg =
          apiResult.data?.error ||
          apiResult.data?.message ||
          `Server responded with status ${apiResult.status}`;
        throw new Error(errorMsg);
      }
      return apiResult.data.order;
    }

    console.warn(
      '[WholesaleOrderService] Admin order API unavailable, using direct Firestore persistence.'
    );
    return createAdminWholesaleOrderDirect(params);
  },

  /**
   * Wholesaler self-service order creation (used by Wholesale Checkout & Wholesale Profile quick order).
   * Invokes /api/wholesale/orders/create when backend is available, or persists directly to Firestore.
   */
  async createWholesaleOrder(params: CreateWholesaleOrderParams): Promise<WholesaleOrder> {
    if (!params.userId && !auth.currentUser?.uid) {
      throw new Error('User ID is required to create a wholesale order.');
    }

    if (!params.items || params.items.length === 0) {
      throw new Error('Cannot submit an empty wholesale cart.');
    }

    const payload = {
      userId: params.userId || auth.currentUser?.uid || '',
      customer: params.customer,
      items: params.items.map((item) => ({
        productId: item.productId,
        quantity: item.quantity,
        customCodPrice:
          item.customCodPrice !== undefined ? Number(item.customCodPrice) : undefined,
        CODUnitPrice: item.CODUnitPrice !== undefined ? Number(item.CODUnitPrice) : undefined,
        codPrice: item.codPrice !== undefined ? Number(item.codPrice) : undefined
      })),
      checkoutInfo: {
        ...params.checkoutInfo,
        checkoutType:
          params.checkoutInfo.checkoutType === 'COD_DIRECT'
            ? ('COD' as const)
            : params.checkoutInfo.checkoutType === 'PARCEL_COURIER'
            ? ('PARCEL' as const)
            : params.checkoutInfo.checkoutType,
        codPrice:
          params.checkoutInfo.codPrice !== undefined && params.checkoutInfo.codPrice !== ''
            ? Number(params.checkoutInfo.codPrice)
            : 0
      },
      deliveryCharge: params.deliveryCharge || 0,
      idempotencyKey:
        params.idempotencyKey || `ws-idem-${params.userId || auth.currentUser?.uid}-${Date.now()}`,
      notes: params.notes,
      orderSource: params.orderSource || 'wholesale_portal'
    };

    const apiResult = await tryApiJson<CreateWholesaleOrderResult>('/api/wholesale/orders/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    if (apiResult.available) {
      if (!apiResult.ok || !apiResult.data?.success || !apiResult.data?.order) {
        const errorMsg =
          apiResult.data?.error ||
          apiResult.data?.message ||
          `Server responded with status ${apiResult.status}`;
        throw new Error(errorMsg);
      }
      return apiResult.data.order;
    }

    console.warn(
      '[WholesaleOrderService] Wholesale order API unavailable, using direct Firestore persistence.'
    );
    return createWholesaleOrderDirect(params);
  },

  /**
   * Fetch wholesale orders for a customer (across all linked IDs) or all orders for staff
   */
  async getWholesaleOrders(userId?: string, extraCustomerIds?: string[]): Promise<WholesaleOrder[]> {
    const normalizeIso = (val: any): string => {
      if (!val) return '';
      if (typeof val === 'string') return val;
      if (val instanceof Date) return Number.isNaN(val.getTime()) ? '' : val.toISOString();
      if (typeof val === 'number') {
        const d = new Date(val);
        return Number.isNaN(d.getTime()) ? '' : d.toISOString();
      }
      if (typeof val?.toDate === 'function') {
        try {
          return val.toDate().toISOString();
        } catch {
          return '';
        }
      }
      if (typeof val?.seconds === 'number') {
        return new Date(val.seconds * 1000).toISOString();
      }
      return '';
    };

    const normalizeOrder = (id: string, raw: any): WholesaleOrder => {
      const createdAt = normalizeIso(raw?.createdAt) || normalizeIso(raw?.orderDate) || new Date().toISOString();
      const updatedAt = normalizeIso(raw?.updatedAt) || createdAt;
      return {
        ...raw,
        id,
        orderNumber: raw?.orderNumber || id.slice(0, 8),
        items: Array.isArray(raw?.items) ? raw.items : [],
        checkoutInfo: raw?.checkoutInfo || {
          checkoutType: 'COD',
          deliveryName: raw?.customer?.customerName || '',
          deliveryPhone: raw?.customer?.contactNumber || '',
          deliveryAddress: '',
          codPrice: Number(raw?.totalCODValue || 0)
        },
        status: raw?.status || 'pending',
        createdAt,
        updatedAt
      } as WholesaleOrder;
    };

    // 1. Prefer direct authenticated Firestore queries (bounded & avoiding 5x redundant queries)
    try {
      const ordersCol = collection(db, 'wholesale_orders');
      if (!userId) {
        const snap = await getDocs(query(ordersCol, orderBy('createdAt', 'desc'), limit(50)));
        const orders: WholesaleOrder[] = [];
        snap.forEach((docSnap) => {
          orders.push(normalizeOrder(docSnap.id, docSnap.data()));
        });
        if (orders.length > 0) {
          return sortOrdersByCreatedAtDesc(orders);
        }
      } else {
        const merged = new Map<string, WholesaleOrder>();
        const distinctExtraIds = Array.from(
          new Set((extraCustomerIds || []).filter((v): v is string => Boolean(v && v.trim() && v !== userId)))
        );

        const queriesToRun = [
          getDocs(query(ordersCol, where('userId', '==', userId), orderBy('createdAt', 'desc'), limit(50))).catch(() =>
            getDocs(query(ordersCol, where('userId', '==', userId), limit(50))).catch(() => null)
          ),
          ...distinctExtraIds.map((wsId) =>
            getDocs(query(ordersCol, where('wholesaleCustomerId', '==', wsId), orderBy('createdAt', 'desc'), limit(50))).catch(() =>
              getDocs(query(ordersCol, where('wholesaleCustomerId', '==', wsId), limit(50))).catch(() => null)
            )
          ),
        ];

        const snaps = await Promise.all(queriesToRun);
        snaps.forEach((snap) => {
          snap?.forEach((docSnap) => {
            merged.set(docSnap.id, normalizeOrder(docSnap.id, docSnap.data()));
          });
        });

        if (merged.size > 0) {
          return sortOrdersByCreatedAtDesc(Array.from(merged.values()));
        }
      }
    } catch (firestoreErr) {
      console.warn('[WholesaleOrderService] Direct Firestore query notice:', firestoreErr);
      handleFirestoreError(firestoreErr, OperationType.GET, 'wholesale_orders', false);
    }

    // 2. Fallback to backend API if direct Firestore returned empty or encountered permission constraints
    const url = userId
      ? `/api/wholesale/orders?userId=${encodeURIComponent(userId)}`
      : '/api/wholesale/orders';

    const apiResult = await tryApiJson<{ success: boolean; orders?: WholesaleOrder[] }>(url);
    if (apiResult.available && apiResult.ok && apiResult.data?.success && Array.isArray(apiResult.data.orders)) {
      return sortOrdersByCreatedAtDesc(
        apiResult.data.orders.map((o) => normalizeOrder(o.id, o))
      );
    }

    return [];
  },

  /**
   * Fetch single wholesale order detail
   */
  async getWholesaleOrder(orderId: string): Promise<WholesaleOrder | null> {
    if (!orderId) return null;

    const apiResult = await tryApiJson<{ success: boolean; order?: WholesaleOrder }>(
      `/api/wholesale/orders/${encodeURIComponent(orderId)}`
    );
    if (apiResult.available && apiResult.ok && apiResult.data?.success && apiResult.data.order) {
      return apiResult.data.order;
    }

    try {
      const docRef = doc(db, 'wholesale_orders', orderId);
      const snap = await getDoc(docRef);
      if (snap.exists()) {
        return { id: snap.id, ...snap.data() } as WholesaleOrder;
      }
      return null;
    } catch (err) {
      console.error('[WholesaleOrderService] Error fetching wholesale order document:', err);
      handleFirestoreError(err, OperationType.GET, `wholesale_orders/${orderId}`, false);
      return null;
    }
  },

  /**
   * Cursor-paginated wholesale orders fetcher.
   */
  async fetchWholesaleOrdersPage(options: {
    userId?: string;
    pageSize?: number;
    startAfterDoc?: QueryDocumentSnapshot | null;
  } = {}): Promise<{
    items: WholesaleOrder[];
    lastDoc: QueryDocumentSnapshot | null;
    hasMore: boolean;
  }> {
    const pageSize = Math.min(Math.max(1, options.pageSize || 50), 100);
    const constraints: any[] = [];
    if (options.userId) {
      constraints.push(where('userId', '==', options.userId));
    }
    constraints.push(orderBy('createdAt', 'desc'), limit(pageSize + 1));
    if (options.startAfterDoc) {
      constraints.push(startAfter(options.startAfterDoc));
    }

    const snap = await getDocs(query(collection(db, 'wholesale_orders'), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: docs.map((d) => ({ id: d.id, ...d.data() } as WholesaleOrder)),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  },

  /**
   * Live real-time subscription to bounded recent wholesale orders
   */
  subscribeWholesaleOrders(
    userId?: string,
    callback?: (orders: WholesaleOrder[]) => void,
    maxDocs = 50
  ): () => void {
    if (!callback) return () => {};

    try {
      const ordersCol = collection(db, 'wholesale_orders');
      const boundedLimit = Math.min(Math.max(1, maxDocs), 100);
      const q = userId
        ? query(ordersCol, where('userId', '==', userId), orderBy('createdAt', 'desc'), limit(boundedLimit))
        : query(ordersCol, orderBy('createdAt', 'desc'), limit(boundedLimit));

      return onSnapshot(
        q,
        (snap) => {
          const orders: WholesaleOrder[] = [];
          snap.forEach((docSnap) => {
            orders.push({ id: docSnap.id, ...docSnap.data() } as WholesaleOrder);
          });
          callback(orders);
        },
        (err) => {
          console.warn('[WholesaleOrderService] onSnapshot subscription warning:', err);
          handleFirestoreError(err, OperationType.GET, 'wholesale_orders', false);
        }
      );
    } catch (err) {
      console.warn('[WholesaleOrderService] Subscription setup error:', err);
      return () => {};
    }
  },

  /**
   * Update wholesale order status with administrative notes.
   * Handles stock deduction on confirmation and stock restoration on cancellation when falling back to Firestore.
   */
  async updateOrderStatus(
    orderId: string,
    status: WholesaleOrderStatus,
    notes?: string,
    updatedBy?: string
  ): Promise<void> {
    if (!orderId) throw new Error('Order ID is required.');

    const apiResult = await tryApiJson<{ success: boolean; error?: string }>(
      `/api/wholesale/orders/${encodeURIComponent(orderId)}/status`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status, notes, updatedBy })
      }
    );

    if (apiResult.available) {
      if (apiResult.ok && apiResult.data?.success) {
        return;
      }
      throw new Error(
        apiResult.data?.error || `Failed to update status (HTTP ${apiResult.status})`
      );
    }

    // Direct Firestore update fallback
    const docRef = doc(db, 'wholesale_orders', orderId);
    const snap = await getDoc(docRef);
    const nowIso = new Date().toISOString();
    const staffActor = updatedBy || 'Staff';

    const updates: any = {
      status,
      updatedAt: nowIso
    };
    if (notes) updates.notes = notes;
    if (updatedBy) updates.lastUpdatedBy = updatedBy;

    if (snap.exists()) {
      const orderData: any = snap.data();

      // If cancelling an order whose stock was already deducted, restore stock & reverse ledger
      const needsStockRestoration =
        status === 'cancelled' &&
        orderData.status !== 'cancelled' &&
        (orderData.stock_deducted === true || orderData.stockDeducted === true) &&
        orderData.stock_restored !== true &&
        orderData.stockRestored !== true;

      if (needsStockRestoration && Array.isArray(orderData.items)) {
        for (const item of orderData.items) {
          if (item.productId && item.quantity > 0) {
            const pRef = doc(db, 'products', String(item.productId).trim());
            const pSnap = await getDoc(pRef).catch(() => null);
            if (pSnap && pSnap.exists()) {
              const curStock = Number(pSnap.data().stock ?? 0);
              await updateDoc(pRef, {
                stock: curStock + Number(item.quantity),
                updated_at: nowIso
              }).catch(() => {});
            }
          }
        }
        updates.stock_restored = true;
        updates.stockRestored = true;
        updates.cancelledAt = nowIso;
        updates.cancelledBy = staffActor;
        if (notes) updates.cancelReason = notes;
        void bumpCatalogMeta(['productsUpdatedAt']);
      }

      // If confirming/processing a wholesaler self-submitted pending order, deduct stock & sync ledger once
      const shouldDeductNow =
        ['confirmed', 'processing', 'ready', 'delivered'].includes(status) &&
        orderData.stock_deducted !== true &&
        orderData.stockDeducted !== true &&
        Array.isArray(orderData.items) &&
        orderData.items.length > 0;

      if (shouldDeductNow) {
        for (const item of orderData.items) {
          if (item.productId && item.quantity > 0) {
            const pRef = doc(db, 'products', String(item.productId).trim());
            const pSnap = await getDoc(pRef).catch(() => null);
            if (pSnap && pSnap.exists()) {
              const curStock = Number(pSnap.data().stock ?? 0);
              await updateDoc(pRef, {
                stock: Math.max(0, curStock - Number(item.quantity)),
                updated_at: nowIso
              }).catch(() => {});
            }
          }
        }
        updates.stock_deducted = true;
        updates.stockDeducted = true;

        const targetCustId =
          orderData.wholesaleCustomerId || orderData.customerId || orderData.userId;
        if (targetCustId && orderData.ledgerSynced !== true) {
          const custRef = doc(db, 'wholesale_customers', String(targetCustId));
          const custSnap = await getDoc(custRef).catch(() => null);
          if (custSnap && custSnap.exists()) {
            const cData = custSnap.data();
            const newPurchase =
              Number(cData.totalWholesalePurchase || 0) + Number(orderData.finalAmount || 0);
            const newDue =
              Number(cData.totalDue ?? cData.currentDue ?? 0) + Number(orderData.dueAmount || 0);
            await setDoc(
              custRef,
              sanitizeForFirestore({
                totalOrders: Number(cData.totalOrders || 0) + 1,
                totalWholesalePurchase: newPurchase,
                totalDue: newDue,
                currentDue: newDue,
                updatedAt: nowIso
              }),
              { merge: true }
            ).catch(() => {});
          }
          updates.ledgerSynced = true;
        }
        void bumpCatalogMeta(['productsUpdatedAt']);
      }
    }

    await updateDoc(docRef, sanitizeForFirestore(updates));
  },

  /**
   * Cancel wholesale order and trigger inventory restoration
   */
  async cancelWholesaleOrder(
    orderId: string,
    reason?: string,
    cancelledBy?: string
  ): Promise<WholesaleOrder> {
    if (!orderId) throw new Error('Order ID is required.');

    const apiResult = await tryApiJson<CreateWholesaleOrderResult>(
      `/api/wholesale/orders/${encodeURIComponent(orderId)}/cancel`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason, cancelledBy })
      }
    );

    if (apiResult.available) {
      if (!apiResult.ok || !apiResult.data?.success || !apiResult.data.order) {
        throw new Error(
          apiResult.data?.error || apiResult.data?.message || 'Failed to cancel wholesale order.'
        );
      }
      return apiResult.data.order;
    }

    // Direct Firestore cancellation fallback
    await this.updateOrderStatus(orderId, 'cancelled', reason || 'Wholesale Order Cancelled', cancelledBy);
    const updated = await this.getWholesaleOrder(orderId);
    if (!updated) {
      throw new Error('Wholesale order not found.');
    }
    return updated;
  }
};
