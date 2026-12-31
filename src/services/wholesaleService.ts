import { WholesaleCustomer, UserProfile } from '../types';
import { db, handleFirestoreError, OperationType, sanitizeForFirestore } from './firebase';
import { authFetch } from './apiClient';
import { 
  collection, 
  doc, 
  getDoc, 
  getDocs, 
  setDoc, 
  updateDoc, 
  deleteDoc,
  writeBatch,
  onSnapshot, 
  serverTimestamp,
  query,
  where,
  orderBy,
  limit,
  startAfter,
  QueryDocumentSnapshot
} from 'firebase/firestore';

function normalizeTimestampToIso(val: any): string {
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
}

function buildCustomerFromUserDoc(id: string, u: any): WholesaleCustomer {
  const createdAt = normalizeTimestampToIso(u?.createdAt) || new Date().toISOString();
  const updatedAt = normalizeTimestampToIso(u?.updatedAt) || createdAt;
  return {
    id,
    userId: u?.uid || id,
    name: u?.name || u?.displayName || 'Unnamed User',
    phone: u?.phone || '',
    altPhone: u?.altPhone || '',
    email: u?.email || '',
    logoUrl: u?.logoUrl || u?.businessLogoUrl || u?.photoURL || '',
    businessLogoUrl: u?.businessLogoUrl || u?.logoUrl || '',
    businessName: u?.businessName || u?.storeName || u?.pageName || u?.name || 'Wholesale Buyer',
    storeName: u?.storeName || u?.businessName || '',
    pageName: u?.pageName || '',
    businessType: u?.businessType || 'Retailer',
    location: u?.location || '',
    address: u?.address || u?.businessAddress || '',
    businessAddress: u?.businessAddress || u?.address || '',
    facebookPageUrl: u?.facebookPageUrl || '',
    instagramUrl: u?.instagramUrl || '',
    whatsappNumber: u?.whatsappNumber || '',
    websiteUrl: u?.websiteUrl || '',
    otherSocialInfo: u?.otherSocialInfo || '',
    tradeLicenseNumber: u?.tradeLicenseNumber || '',
    wholesaleAccess: u?.wholesaleAccess !== false,
    creditLimit: Number(u?.creditLimit || 0),
    currentDue: Number(u?.currentDue ?? u?.totalDue ?? 0),
    totalDue: Number(u?.totalDue ?? u?.currentDue ?? 0),
    totalPaid: Number(u?.totalPaid || 0),
    totalOrders: Number(u?.totalOrders || 0),
    totalWholesalePurchase: Number(u?.totalWholesalePurchase || 0),
    tier: u?.tier || 'standard',
    defaultDiscountPct: Number(u?.defaultDiscountPct || 0),
    paymentTerms: u?.paymentTerms || 'Cash on Delivery',
    status: (u?.wholesaleStatus || u?.status || 'active') as WholesaleCustomer['status'],
    notes: u?.notes || '',
    totalPurchasedBDT: Number(u?.totalPurchasedBDT || u?.totalWholesalePurchase || 0),
    customerSince: normalizeTimestampToIso(u?.customerSince) || createdAt,
    createdAt,
    updatedAt
  };
}

export interface WholesaleProfileValidationResult {
  isValid: boolean;
  errors: Record<string, string>;
}

/**
 * Validates Bangladeshi or standard international phone numbers
 * e.g. 01712345678, +8801712345678, 8801712345678, or 10-15 digit phone
 */
export function isValidPhoneNumber(phone: string): boolean {
  if (!phone) return false;
  const cleaned = phone.replace(/[\s\-\(\)]/g, '');
  // Bangladesh phone regex: optional + or 88, then 01[3-9] followed by 8 digits
  const bdRegex = /^(?:\+?880|0)?1[3-9]\d{8}$/;
  // General fallback: international 9-15 digits
  const generalRegex = /^\+?[0-9]{9,15}$/;
  return bdRegex.test(cleaned) || generalRegex.test(cleaned);
}

/**
 * Validates URL format for Facebook, Instagram, or Web addresses
 */
export function isValidUrl(url: string): boolean {
  if (!url || !url.trim()) return true; // Optional URLs pass when empty
  const trimmed = url.trim();
  
  // Basic URL regex allowing with or without protocol
  const urlPattern = /^(https?:\/\/)?(www\.)?[-a-zA-Z0-9@:%._+~#=]{1,256}\.[a-zA-Z0-9()]{1,6}\b([-a-zA-Z0-9()@:%_+.~#?&//=]*)$/i;
  return urlPattern.test(trimmed);
}

/**
 * Formats URL to ensure https:// prefix if omitted
 */
export function formatUrl(url: string): string {
  if (!url || !url.trim()) return '';
  let trimmed = url.trim();
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  return trimmed;
}

/**
 * Validates wholesale profile fields
 */
export function validateWholesaleProfile(data: Partial<WholesaleCustomer>): WholesaleProfileValidationResult {
  const errors: Record<string, string> = {};

  // 1. Full Name (Required)
  if (!data.name || !data.name.trim()) {
    errors.name = 'Full name is required.';
  } else if (data.name.trim().length < 2) {
    errors.name = 'Name must be at least 2 characters long.';
  }

  // 2. Contact Number (Required)
  if (!data.phone || !data.phone.trim()) {
    errors.phone = 'Primary contact number is required.';
  } else if (!isValidPhoneNumber(data.phone.trim())) {
    errors.phone = 'Please enter a valid phone number (e.g. 01712345678).';
  }

  // 3. Alternative Contact Number (Optional)
  if (data.altPhone && data.altPhone.trim()) {
    if (!isValidPhoneNumber(data.altPhone.trim())) {
      errors.altPhone = 'Alternative contact number format is invalid.';
    }
  }

  // 4. Email format (Optional / Readonly from auth)
  if (data.email && data.email.trim()) {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(data.email.trim())) {
      errors.email = 'Please enter a valid email address.';
    }
  }

  // 5. Facebook Page URL (Optional)
  if (data.facebookPageUrl && data.facebookPageUrl.trim()) {
    if (!isValidUrl(data.facebookPageUrl.trim())) {
      errors.facebookPageUrl = 'Please enter a valid Facebook URL or link.';
    }
  }

  // 6. Instagram URL (Optional)
  if (data.instagramUrl && data.instagramUrl.trim()) {
    if (!isValidUrl(data.instagramUrl.trim())) {
      errors.instagramUrl = 'Please enter a valid Instagram URL or handle.';
    }
  }

  // 7. Website URL (Optional)
  if (data.websiteUrl && data.websiteUrl.trim()) {
    if (!isValidUrl(data.websiteUrl.trim())) {
      errors.websiteUrl = 'Please enter a valid website URL.';
    }
  }

  return {
    isValid: Object.keys(errors).length === 0,
    errors
  };
}

export const wholesaleService = {
  /**
   * Fetch wholesale customer profile by userId / customerId.
   * Checks wholesale_customers/{id}, wholesale_customers where userId == id,
   * and falls back to / enriches from users/{id} so wholesalers listed via users.wholesaleAccess also load.
   */
  async getWholesaleCustomer(userId: string): Promise<WholesaleCustomer | null> {
    if (!userId) return null;
    try {
      let wsDocData: any = null;
      let wsDocId: string = userId;

      const directSnap = await getDoc(doc(db, 'wholesale_customers', userId));
      if (directSnap.exists()) {
        wsDocData = directSnap.data();
        wsDocId = directSnap.id;
      } else {
        // Fallback: check if any wholesale_customers doc links to this userId
        const byUserSnap = await getDocs(
          query(collection(db, 'wholesale_customers'), where('userId', '==', userId))
        ).catch(() => null);
        if (byUserSnap && !byUserSnap.empty) {
          const firstDoc = byUserSnap.docs[0];
          wsDocData = firstDoc.data();
          wsDocId = firstDoc.id;
        }
      }

      // Check users collection as fallback or enrichment source
      const linkedUid = wsDocData?.userId || userId;
      let userData: any = null;
      try {
        const userSnap = await getDoc(doc(db, 'users', linkedUid));
        if (userSnap.exists()) {
          userData = userSnap.data();
        } else if (linkedUid !== userId) {
          const altUserSnap = await getDoc(doc(db, 'users', userId));
          if (altUserSnap.exists()) {
            userData = altUserSnap.data();
          }
        }
      } catch {
        // Non-fatal if users doc cannot be read
      }

      if (wsDocData) {
        const createdAt =
          normalizeTimestampToIso(wsDocData.createdAt) ||
          normalizeTimestampToIso(userData?.createdAt) ||
          new Date().toISOString();
        const updatedAt = normalizeTimestampToIso(wsDocData.updatedAt) || createdAt;
        return {
          ...wsDocData,
          id: wsDocId,
          userId: wsDocData.userId || userData?.uid || wsDocId,
          name: wsDocData.name || userData?.name || userData?.displayName || 'Unnamed Wholesaler',
          phone: wsDocData.phone || userData?.phone || '',
          email: wsDocData.email || userData?.email || '',
          logoUrl: wsDocData.logoUrl || wsDocData.businessLogoUrl || userData?.photoURL || '',
          businessName: wsDocData.businessName || wsDocData.storeName || userData?.businessName || '',
          status: (wsDocData.status || 'active') as WholesaleCustomer['status'],
          creditLimit: Number(wsDocData.creditLimit || 0),
          currentDue: Number(wsDocData.currentDue ?? wsDocData.totalDue ?? 0),
          totalDue: Number(wsDocData.totalDue ?? wsDocData.currentDue ?? 0),
          totalPaid: Number(wsDocData.totalPaid || 0),
          totalPurchasedBDT: Number(wsDocData.totalPurchasedBDT || wsDocData.totalWholesalePurchase || 0),
          createdAt,
          updatedAt
        } as WholesaleCustomer;
      }

      if (userData) {
        return buildCustomerFromUserDoc(userId, userData);
      }

      return null;
    } catch (err: any) {
      console.error('[WholesaleService] Error getting wholesale customer:', err);
      handleFirestoreError(err, OperationType.GET, `wholesale_customers/${userId}`, false);
      throw err;
    }
  },

  /**
   * Permanently delete a wholesale customer profile (and revoke wholesaleAccess on linked user doc).
   * Optionally deletes linked wholesale orders and payment records as well.
   */
  async adminDeleteWholesaleCustomer(
    customerId: string,
    options?: { linkedUserId?: string; deleteOrdersAndPayments?: boolean }
  ): Promise<{ deletedOrders: number; deletedPayments: number }> {
    if (!customerId) throw new Error('Customer ID is required.');

    const candidateIds = Array.from(
      new Set([customerId, options?.linkedUserId].filter((v): v is string => Boolean(v && v.trim())))
    );

    let deletedOrders = 0;
    let deletedPayments = 0;

    try {
      // 1. Delete wholesale_customers docs matching customerId or userId
      const wsDocIdsToDelete = new Set<string>([customerId]);
      for (const id of candidateIds) {
        const linkedWsSnap = await getDocs(
          query(collection(db, 'wholesale_customers'), where('userId', '==', id))
        ).catch(() => null);
        linkedWsSnap?.forEach((d) => wsDocIdsToDelete.add(d.id));
      }

      for (const docId of wsDocIdsToDelete) {
        const wsRef = doc(db, 'wholesale_customers', docId);
        const snap = await getDoc(wsRef).catch(() => null);
        if (snap?.exists()) {
          await deleteDoc(wsRef);
        }
      }

      // 2. Clean up or revoke wholesale access on linked users/{id} docs so they never reappear in directory
      for (const id of candidateIds) {
        const userRef = doc(db, 'users', id);
        const userSnap = await getDoc(userRef).catch(() => null);
        if (userSnap?.exists()) {
          if (id.startsWith('ws_')) {
            await deleteDoc(userRef);
          } else {
            await updateDoc(userRef, {
              wholesaleAccess: false,
              wholesaleStatus: 'deleted',
              updatedAt: serverTimestamp()
            });
          }
        }
      }

      // 3. Optionally delete associated wholesale_orders and wholesale_payments
      if (options?.deleteOrdersAndPayments) {
        const orderRefsToDelete = new Map<string, ReturnType<typeof doc>>();
        const paymentRefsToDelete = new Map<string, ReturnType<typeof doc>>();

        for (const id of candidateIds) {
          const orderQueries = [
            query(collection(db, 'wholesale_orders'), where('userId', '==', id)),
            query(collection(db, 'wholesale_orders'), where('wholesaleCustomerId', '==', id)),
            query(collection(db, 'wholesale_orders'), where('customerId', '==', id)),
            query(collection(db, 'wholesale_orders'), where('customer.userId', '==', id)),
            query(collection(db, 'wholesale_orders'), where('customer.wholesaleCustomerId', '==', id))
          ];
          const orderSnaps = await Promise.all(orderQueries.map((q) => getDocs(q).catch(() => null)));
          orderSnaps.forEach((snap) => {
            snap?.forEach((d) => orderRefsToDelete.set(d.id, d.ref));
          });

          const paymentQueries = [
            query(collection(db, 'wholesale_payments'), where('wholesaleCustomerId', '==', id)),
            query(collection(db, 'wholesale_payments'), where('userId', '==', id)),
            query(collection(db, 'wholesale_payments'), where('customerId', '==', id))
          ];
          const paymentSnaps = await Promise.all(paymentQueries.map((q) => getDocs(q).catch(() => null)));
          paymentSnaps.forEach((snap) => {
            snap?.forEach((d) => paymentRefsToDelete.set(d.id, d.ref));
          });
        }

        const allRefs = [...orderRefsToDelete.values(), ...paymentRefsToDelete.values()];
        const CHUNK_SIZE = 400;
        for (let i = 0; i < allRefs.length; i += CHUNK_SIZE) {
          const batch = writeBatch(db);
          allRefs.slice(i, i + CHUNK_SIZE).forEach((ref) => batch.delete(ref));
          await batch.commit();
        }

        deletedOrders = orderRefsToDelete.size;
        deletedPayments = paymentRefsToDelete.size;
      }

      return { deletedOrders, deletedPayments };
    } catch (err: any) {
      console.error('[WholesaleService] Error deleting wholesale customer:', err);
      handleFirestoreError(err, OperationType.DELETE, `wholesale_customers/${customerId}`);
      throw err;
    }
  },

  /**
   * Live subscribe to a wholesale customer document
   */
  subscribeWholesaleCustomer(userId: string, callback: (customer: WholesaleCustomer | null) => void): () => void {
    if (!userId) {
      callback(null);
      return () => {};
    }
    const docRef = doc(db, 'wholesale_customers', userId);
    return onSnapshot(docRef, (snap) => {
      if (snap.exists()) {
        callback({ id: snap.id, ...snap.data() } as WholesaleCustomer);
      } else {
        callback(null);
      }
    }, (err) => {
      console.warn('[WholesaleService] onSnapshot subscription warning:', err);
      handleFirestoreError(err, OperationType.GET, `wholesale_customers/${userId}`, false);
    });
  },

  /**
   * Update wholesale profile by customer (safely whitelist editable fields)
   * Prevents customer from modifying privileged fields (wholesaleAccess, status, creditLimit, etc.)
   */
  async updateProfileByCustomer(userId: string, data: Partial<WholesaleCustomer>): Promise<void> {
    if (!userId) throw new Error('User ID is required.');

    const validation = validateWholesaleProfile(data);
    if (!validation.isValid) {
      const firstError = Object.values(validation.errors)[0];
      throw new Error(firstError || 'Validation failed. Please check your inputs.');
    }

    // Explicitly whitelist only client-editable profile attributes
    const safePayload: Partial<WholesaleCustomer> = {
      name: data.name?.trim() || '',
      phone: data.phone?.trim() || '',
      altPhone: data.altPhone?.trim() || '',
      email: data.email?.trim() || '',
      businessName: data.businessName?.trim() || '',
      storeName: data.businessName?.trim() || '',
      pageName: data.pageName?.trim() || '',
      businessType: data.businessType || 'Retailer',
      location: data.location?.trim() || '',
      address: data.businessAddress?.trim() || data.address?.trim() || '',
      businessAddress: data.businessAddress?.trim() || '',
      facebookPageUrl: data.facebookPageUrl ? formatUrl(data.facebookPageUrl) : '',
      instagramUrl: data.instagramUrl ? formatUrl(data.instagramUrl) : '',
      whatsappNumber: data.whatsappNumber?.trim() || '',
      websiteUrl: data.websiteUrl ? formatUrl(data.websiteUrl) : '',
      otherSocialInfo: data.otherSocialInfo?.trim() || '',
      tradeLicenseNumber: data.tradeLicenseNumber?.trim() || '',
      updatedAt: new Date().toISOString()
    };

    try {
      const wholesaleDocRef = doc(db, 'wholesale_customers', userId);
      const existingSnap = await getDoc(wholesaleDocRef);

      if (existingSnap.exists()) {
        await updateDoc(wholesaleDocRef, sanitizeForFirestore(safePayload));
      } else {
        // First-time creation by authenticated user
        const initialDoc: Partial<WholesaleCustomer> = {
          ...safePayload,
          id: userId,
          userId: userId,
          wholesaleAccess: false, // Default false until verified by admin
          status: 'pending',
          creditLimit: 0,
          currentDue: 0,
          totalPurchasedBDT: 0,
          customerSince: new Date().toISOString(),
          createdAt: new Date().toISOString()
        };
        await setDoc(wholesaleDocRef, sanitizeForFirestore(initialDoc));
      }

      // Also sync user profile document in users collection
      const userDocRef = doc(db, 'users', userId);
      const userSnap = await getDoc(userDocRef);
      if (userSnap.exists()) {
        await updateDoc(userDocRef, sanitizeForFirestore({
          name: safePayload.name,
          phone: safePayload.phone,
          altPhone: safePayload.altPhone,
          businessName: safePayload.businessName,
          pageName: safePayload.pageName,
          businessType: safePayload.businessType,
          location: safePayload.location,
          businessAddress: safePayload.businessAddress,
          address: safePayload.businessAddress || safePayload.address,
          facebookPageUrl: safePayload.facebookPageUrl,
          instagramUrl: safePayload.instagramUrl,
          whatsappNumber: safePayload.whatsappNumber,
          websiteUrl: safePayload.websiteUrl,
          otherSocialInfo: safePayload.otherSocialInfo,
          updatedAt: serverTimestamp()
        }));
      }
    } catch (err) {
      console.error('[WholesaleService] Error updating profile by customer:', err);
      handleFirestoreError(err, OperationType.UPDATE, `wholesale_customers/${userId}`);
      throw err;
    }
  },

  /**
   * Submit wholesale registration application (signed-in user or public guest applicant)
   */
  async submitWholesaleApplication(params: {
    userId?: string | null;
    name: string;
    phone: string;
    altPhone?: string;
    whatsappNumber?: string;
    email?: string;
    businessName: string;
    pageName?: string;
    businessType: string;
    location: string;
    businessAddress: string;
    tradeLicenseNumber?: string;
    expectedMonthlyVolume?: string;
    facebookPageUrl?: string;
    instagramUrl?: string;
    websiteUrl?: string;
    otherSocialInfo?: string;
    notes?: string;
    privacyPolicyAccepted: boolean;
  }): Promise<WholesaleCustomer> {
    if (!params.privacyPolicyAccepted) {
      throw new Error('You must read and accept the Wholesale Privacy Policy & Terms before submitting.');
    }

    const validation = validateWholesaleProfile(params);
    if (!validation.isValid) {
      const firstError = Object.values(validation.errors)[0];
      throw new Error(firstError || 'Validation failed. Please check your inputs.');
    }

    if (!params.businessName?.trim() || params.businessName.trim().length < 2) {
      throw new Error('Business or Store Name is required.');
    }
    if (!params.location?.trim() || params.location.trim().length < 2) {
      throw new Error('District / City is required.');
    }
    if (!params.businessAddress?.trim() || params.businessAddress.trim().length < 4) {
      throw new Error('Full Store / Delivery Address is required.');
    }

    const isGuest = !params.userId;
    const docId = isGuest
      ? `ws_req_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`
      : params.userId!;
    const nowIso = new Date().toISOString();

    const applicationPayload: WholesaleCustomer = {
      id: docId,
      userId: docId,
      name: params.name.trim(),
      phone: params.phone.trim(),
      altPhone: params.altPhone?.trim() || '',
      whatsappNumber: params.whatsappNumber?.trim() || params.phone.trim(),
      email: params.email?.trim() || '',
      businessName: params.businessName.trim(),
      storeName: params.businessName.trim(),
      pageName: params.pageName?.trim() || '',
      businessType: params.businessType?.trim() || 'Retailer',
      location: params.location.trim(),
      address: params.businessAddress.trim(),
      businessAddress: params.businessAddress.trim(),
      facebookPageUrl: params.facebookPageUrl ? formatUrl(params.facebookPageUrl) : '',
      instagramUrl: params.instagramUrl ? formatUrl(params.instagramUrl) : '',
      websiteUrl: params.websiteUrl ? formatUrl(params.websiteUrl) : '',
      otherSocialInfo: params.otherSocialInfo?.trim() || '',
      tradeLicenseNumber: params.tradeLicenseNumber?.trim() || '',
      expectedMonthlyVolume: params.expectedMonthlyVolume?.trim() || '',
      notes: params.notes?.trim() || '',
      wholesaleAccess: false,
      status: 'pending',
      creditLimit: 0,
      currentDue: 0,
      totalPurchasedBDT: 0,
      totalOrders: 0,
      totalWholesalePurchase: 0,
      totalPaid: 0,
      totalDue: 0,
      tier: 'standard',
      privacyPolicyAccepted: true,
      privacyPolicyAcceptedAt: nowIso,
      applicationSource: 'become_a_wholesaler',
      isGuestApplication: isGuest,
      rejectionReason: '',
      customerSince: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    try {
      const wholesaleDocRef = doc(db, 'wholesale_customers', docId);
      if (!isGuest) {
        const existingSnap = await getDoc(wholesaleDocRef).catch(() => null);
        if (existingSnap?.exists()) {
          const existing = existingSnap.data();
          if (existing?.status === 'active' || existing?.wholesaleAccess === true) {
            throw new Error('Your account already has active Wholesale Partner access.');
          }
          // Re-submitting after rejection or updating pending request
          await updateDoc(wholesaleDocRef, sanitizeForFirestore({
            name: applicationPayload.name,
            phone: applicationPayload.phone,
            altPhone: applicationPayload.altPhone,
            whatsappNumber: applicationPayload.whatsappNumber,
            email: applicationPayload.email,
            businessName: applicationPayload.businessName,
            storeName: applicationPayload.storeName,
            pageName: applicationPayload.pageName,
            businessType: applicationPayload.businessType,
            location: applicationPayload.location,
            address: applicationPayload.address,
            businessAddress: applicationPayload.businessAddress,
            facebookPageUrl: applicationPayload.facebookPageUrl,
            instagramUrl: applicationPayload.instagramUrl,
            websiteUrl: applicationPayload.websiteUrl,
            otherSocialInfo: applicationPayload.otherSocialInfo,
            tradeLicenseNumber: applicationPayload.tradeLicenseNumber,
            expectedMonthlyVolume: applicationPayload.expectedMonthlyVolume,
            notes: applicationPayload.notes,
            status: 'pending',
            wholesaleAccess: false,
            privacyPolicyAccepted: true,
            privacyPolicyAcceptedAt: nowIso,
            applicationSource: 'become_a_wholesaler',
            updatedAt: nowIso
          }));
        } else {
          await setDoc(wholesaleDocRef, sanitizeForFirestore(applicationPayload));
        }

        // Sync pending metadata to user document (non-blocking)
        try {
          const userDocRef = doc(db, 'users', docId);
          const userSnap = await getDoc(userDocRef);
          if (userSnap.exists()) {
            await updateDoc(userDocRef, sanitizeForFirestore({
              name: applicationPayload.name,
              phone: applicationPayload.phone,
              businessName: applicationPayload.businessName,
              pageName: applicationPayload.pageName,
              businessType: applicationPayload.businessType,
              location: applicationPayload.location,
              businessAddress: applicationPayload.businessAddress,
              facebookPageUrl: applicationPayload.facebookPageUrl,
              wholesaleStatus: 'pending',
              updatedAt: serverTimestamp()
            }));
          }
        } catch (uErr) {
          console.warn('[WholesaleService] Note: user doc sync on wholesale application:', uErr);
        }
      } else {
        await setDoc(wholesaleDocRef, sanitizeForFirestore(applicationPayload));
      }

      return applicationPayload;
    } catch (err) {
      console.error('[WholesaleService] Error submitting wholesale application:', err);
      handleFirestoreError(err, OperationType.WRITE, `wholesale_customers/${docId}`);
      throw err;
    }
  },

  /**
   * Legacy wrapper for submitting wholesale registration application
   */
  async applyForWholesale(userId: string, data: Partial<WholesaleCustomer>): Promise<void> {
    await this.submitWholesaleApplication({
      userId,
      name: data.name || '',
      phone: data.phone || '',
      altPhone: data.altPhone,
      whatsappNumber: data.whatsappNumber,
      email: data.email,
      businessName: data.businessName || data.storeName || '',
      pageName: data.pageName,
      businessType: data.businessType || 'Retailer',
      location: data.location || '',
      businessAddress: data.businessAddress || data.address || '',
      tradeLicenseNumber: data.tradeLicenseNumber,
      expectedMonthlyVolume: data.expectedMonthlyVolume,
      facebookPageUrl: data.facebookPageUrl,
      instagramUrl: data.instagramUrl,
      websiteUrl: data.websiteUrl,
      otherSocialInfo: data.otherSocialInfo,
      notes: data.notes,
      privacyPolicyAccepted: data.privacyPolicyAccepted !== false
    });
  },

  /**
   * Super Admin ONLY: Approve a pending wholesale request and grant B2B access
   */
  async approveWholesaleRequest(
    customerId: string,
    options?: {
      creditLimit?: number;
      tier?: string;
      reviewedBy?: string;
      notes?: string;
    }
  ): Promise<void> {
    if (!customerId) throw new Error('Customer ID is required.');
    const nowIso = new Date().toISOString();
    try {
      const wsRef = doc(db, 'wholesale_customers', customerId);
      const wsSnap = await getDoc(wsRef);
      const existing = wsSnap.exists() ? (wsSnap.data() as Partial<WholesaleCustomer>) : {};

      const creditLimit = options?.creditLimit !== undefined ? Math.max(0, Number(options.creditLimit) || 0) : (Number(existing.creditLimit) || 50000);
      const tier = options?.tier || existing.tier || 'standard';

      // Resolve linked user account (either direct userId or matching email for guest requests)
      let linkedUserId = existing.userId && !existing.isGuestApplication ? existing.userId : (!customerId.startsWith('ws_req_') ? customerId : '');
      if (!linkedUserId && existing.email?.trim()) {
        try {
          const emailSnap = await getDocs(
            query(collection(db, 'users'), where('email', '==', existing.email.trim()), limit(1))
          );
          if (!emailSnap.empty) {
            linkedUserId = emailSnap.docs[0].id;
          }
        } catch {
          // Non-fatal
        }
      }

      const targetUserId = linkedUserId || customerId;
      const userRef = doc(db, 'users', targetUserId);
      let shouldSyncUser = !customerId.startsWith('ws_req_');
      if (!shouldSyncUser) {
        try {
          const userSnap = await getDoc(userRef);
          shouldSyncUser = userSnap.exists();
        } catch {
          shouldSyncUser = false;
        }
      }

      // Atomic write batch: update wholesale_customers and users together
      const batch = writeBatch(db);
      batch.set(
        wsRef,
        sanitizeForFirestore({
          status: 'active',
          wholesaleAccess: true,
          creditLimit,
          tier,
          rejectionReason: '',
          ...(options?.notes !== undefined ? { notes: options.notes } : {}),
          ...(linkedUserId ? { userId: linkedUserId } : {}),
          reviewedBy: options?.reviewedBy || 'Super Admin',
          reviewedAt: nowIso,
          updatedAt: nowIso
        }),
        { merge: true }
      );

      if (shouldSyncUser) {
        batch.set(
          userRef,
          sanitizeForFirestore({
            uid: targetUserId,
            ...(existing.name ? { name: existing.name } : {}),
            ...(existing.phone ? { phone: existing.phone } : {}),
            ...(existing.email ? { email: existing.email } : {}),
            ...(existing.businessName ? { businessName: existing.businessName } : {}),
            wholesaleAccess: true,
            wholesaleStatus: 'active',
            creditLimit,
            updatedAt: serverTimestamp()
          }),
          { merge: true }
        );
      }

      await batch.commit();
    } catch (err) {
      console.error('[WholesaleService] Approve wholesale request failed:', err);
      handleFirestoreError(err, OperationType.UPDATE, `wholesale_customers/${customerId}`);
      throw err;
    }
  },

  /**
   * Super Admin ONLY: Reject a pending wholesale request
   */
  async rejectWholesaleRequest(
    customerId: string,
    options?: {
      rejectionReason?: string;
      reviewedBy?: string;
    }
  ): Promise<void> {
    if (!customerId) throw new Error('Customer ID is required.');
    const nowIso = new Date().toISOString();
    try {
      const wsRef = doc(db, 'wholesale_customers', customerId);
      const wsSnap = await getDoc(wsRef);
      const existing = wsSnap.exists() ? (wsSnap.data() as Partial<WholesaleCustomer>) : {};

      const linkedUserId = existing.userId || customerId;
      let userExists = false;
      const userRef = linkedUserId && !linkedUserId.startsWith('ws_req_') ? doc(db, 'users', linkedUserId) : null;
      if (userRef) {
        try {
          const userSnap = await getDoc(userRef);
          userExists = userSnap.exists();
        } catch {
          userExists = false;
        }
      }

      const batch = writeBatch(db);
      batch.set(
        wsRef,
        sanitizeForFirestore({
          status: 'rejected',
          wholesaleAccess: false,
          rejectionReason: options?.rejectionReason?.trim() || 'Application did not meet current wholesale eligibility requirements.',
          reviewedBy: options?.reviewedBy || 'Super Admin',
          reviewedAt: nowIso,
          updatedAt: nowIso
        }),
        { merge: true }
      );

      if (userRef && userExists) {
        batch.update(userRef, {
          wholesaleAccess: false,
          wholesaleStatus: 'rejected',
          updatedAt: serverTimestamp()
        });
      }

      await batch.commit();
    } catch (err) {
      console.error('[WholesaleService] Reject wholesale request failed:', err);
      handleFirestoreError(err, OperationType.UPDATE, `wholesale_customers/${customerId}`);
      throw err;
    }
  },

  /**
   * Admin / Staff privileged update
   */
  /**
   * Admin / Staff privileged update.
   * Uses setDoc with merge to ensure document creation if customer does not exist yet.
   */
  async adminUpdateWholesaleCustomer(customerId: string, data: Partial<WholesaleCustomer>): Promise<void> {
    if (!customerId) throw new Error('Customer ID is required.');
    try {
      const wholesaleDocRef = doc(db, 'wholesale_customers', customerId);
      const userDocRef = doc(db, 'users', customerId);
      
      let existingUserData: any = {};
      try {
        const userSnap = await getDoc(userDocRef);
        if (userSnap.exists()) {
          existingUserData = userSnap.data();
        }
      } catch (e) {
        console.warn('[WholesaleService] Note: user doc read exception in adminUpdate:', e);
      }

      const updatePayload: Partial<WholesaleCustomer> = {
        id: customerId,
        userId: customerId,
        name: data.name || existingUserData.name || 'Wholesale Partner',
        email: data.email || existingUserData.email || '',
        phone: data.phone || existingUserData.phone || '',
        businessName: data.businessName || existingUserData.businessName || '',
        wholesaleAccess: data.wholesaleAccess !== undefined ? data.wholesaleAccess : (existingUserData.wholesaleAccess ?? true),
        status: data.status || existingUserData.wholesaleStatus || 'active',
        creditLimit: data.creditLimit !== undefined ? Number(data.creditLimit) : (existingUserData.creditLimit || 50000),
        currentDue: data.currentDue !== undefined ? Number(data.currentDue) : (existingUserData.currentDue || 0),
        ...data,
        updatedAt: new Date().toISOString()
      };

      const batch = writeBatch(db);
      batch.set(wholesaleDocRef, sanitizeForFirestore(updatePayload), { merge: true });

      // Synchronize wholesaleAccess & status to users/{customerId} doc in the same atomic batch
      if (data.wholesaleAccess !== undefined || data.status !== undefined) {
        const userUpdates: any = { updatedAt: serverTimestamp() };
        if (data.wholesaleAccess !== undefined) {
          userUpdates.wholesaleAccess = data.wholesaleAccess;
        }
        if (data.status !== undefined) {
          userUpdates.wholesaleStatus = data.status;
        }
        batch.set(userDocRef, userUpdates, { merge: true });
      }

      await batch.commit();
    } catch (err) {
      console.error('[WholesaleService] Admin update failed:', err);
      handleFirestoreError(err, OperationType.UPDATE, `wholesale_customers/${customerId}`);
      throw err;
    }
  },

  /**
   * Admin / Staff manually creates a new wholesale customer profile
   */
  async adminCreateWholesaleCustomer(data: {
    name: string;
    phone: string;
    altPhone?: string;
    email?: string;
    businessName?: string;
    storeName?: string;
    pageName?: string;
    businessType?: string;
    location?: string;
    businessAddress?: string;
    address?: string;
    facebookPageUrl?: string;
    instagramUrl?: string;
    whatsappNumber?: string;
    websiteUrl?: string;
    tradeLicenseNumber?: string;
    creditLimit?: number;
    status?: 'active' | 'pending' | 'suspended';
    wholesaleAccess?: boolean;
    tier?: string;
    notes?: string;
  }): Promise<WholesaleCustomer> {
    if (!data.name?.trim()) throw new Error('Customer full name is required.');
    if (!data.phone?.trim()) throw new Error('Customer primary phone number is required.');

    const newCustomerId = `ws_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
    const nowIso = new Date().toISOString();

    const customerPayload: WholesaleCustomer = {
      id: newCustomerId,
      userId: newCustomerId,
      name: data.name.trim(),
      phone: data.phone.trim(),
      altPhone: data.altPhone?.trim() || '',
      email: data.email?.trim() || '',
      businessName: data.businessName?.trim() || data.storeName?.trim() || '',
      storeName: data.storeName?.trim() || data.businessName?.trim() || '',
      pageName: data.pageName?.trim() || '',
      businessType: data.businessType || 'Retailer',
      location: data.location?.trim() || '',
      address: data.businessAddress?.trim() || data.address?.trim() || '',
      businessAddress: data.businessAddress?.trim() || data.address?.trim() || '',
      facebookPageUrl: data.facebookPageUrl ? formatUrl(data.facebookPageUrl) : '',
      instagramUrl: data.instagramUrl ? formatUrl(data.instagramUrl) : '',
      whatsappNumber: data.whatsappNumber?.trim() || data.phone.trim(),
      websiteUrl: data.websiteUrl ? formatUrl(data.websiteUrl) : '',
      tradeLicenseNumber: data.tradeLicenseNumber?.trim() || '',
      wholesaleAccess: data.wholesaleAccess !== false,
      status: data.status || 'active',
      creditLimit: Number(data.creditLimit) || 50000,
      currentDue: 0,
      totalPurchasedBDT: 0,
      totalOrders: 0,
      totalWholesalePurchase: 0,
      totalPaid: 0,
      totalDue: 0,
      tier: data.tier || 'standard',
      notes: data.notes?.trim() || '',
      customerSince: nowIso,
      createdAt: nowIso,
      updatedAt: nowIso
    };

    try {
      const batch = writeBatch(db);
      const wholesaleDocRef = doc(db, 'wholesale_customers', newCustomerId);
      batch.set(wholesaleDocRef, sanitizeForFirestore(customerPayload));

      // Atomically create user placeholder doc in the same batch
      const userDocRef = doc(db, 'users', newCustomerId);
      batch.set(
        userDocRef,
        sanitizeForFirestore({
          uid: newCustomerId,
          name: customerPayload.name,
          phone: customerPayload.phone,
          email: customerPayload.email || '',
          businessName: customerPayload.businessName,
          pageName: customerPayload.pageName,
          businessType: customerPayload.businessType,
          location: customerPayload.location,
          address: customerPayload.businessAddress,
          businessAddress: customerPayload.businessAddress,
          role: 'customer',
          wholesaleAccess: customerPayload.wholesaleAccess,
          wholesaleStatus: customerPayload.status,
          creditLimit: customerPayload.creditLimit,
          currentDue: 0,
          createdAt: nowIso,
          updatedAt: serverTimestamp()
        }),
        { merge: true }
      );

      await batch.commit();
      return customerPayload;
    } catch (err) {
      console.error('[WholesaleService] Error creating manual wholesale customer:', err);
      handleFirestoreError(err, OperationType.WRITE, `wholesale_customers/${newCustomerId}`);
      throw err;
    }
  },

  /**
   * Get all wholesale customer records for admin dashboard.
   * Merges wholesale_customers collection and users collection (with wholesaleAccess === true).
   */
  async getAllWholesaleCustomers(): Promise<WholesaleCustomer[]> {
    try {
      const customersMap = new Map<string, WholesaleCustomer>();

      // 1. Fetch bounded page from wholesale_customers
      try {
        const snap = await getDocs(
          query(collection(db, 'wholesale_customers'), orderBy('createdAt', 'desc'), limit(100))
        );
        snap.forEach(docSnap => {
          const cData = { id: docSnap.id, ...docSnap.data() } as WholesaleCustomer;
          customersMap.set(docSnap.id, cData);
        });
      } catch (wsErr) {
        console.warn('[WholesaleService] Error reading wholesale_customers:', wsErr);
      }

      // 2. Fetch bounded users who have wholesaleAccess === true
      try {
        const qUsers = query(
          collection(db, 'users'),
          where('wholesaleAccess', '==', true),
          limit(100)
        );
        const userSnap = await getDocs(qUsers);
        userSnap.forEach(uDoc => {
          const u = uDoc.data();
          const uId = uDoc.id || u.uid;
          if (!uId) return;

          const existing = customersMap.get(uId);
          if (existing) {
            // Ensure wholesaleAccess is synced
            customersMap.set(uId, {
              ...existing,
              wholesaleAccess: true,
              status: existing.status || 'active',
              name: existing.name || u.name || 'Wholesale Partner',
              email: existing.email || u.email || '',
              phone: existing.phone || u.phone || '',
              businessName: existing.businessName || u.businessName || ''
            });
          } else {
            // Add user directly as wholesale customer
            customersMap.set(uId, {
              id: uId,
              userId: uId,
              name: u.name || 'Wholesale Partner',
              email: u.email || '',
              phone: u.phone || '',
              businessName: u.businessName || '',
              pageName: u.pageName || '',
              location: u.location || '',
              businessAddress: u.businessAddress || u.address || '',
              address: u.address || u.businessAddress || '',
              wholesaleAccess: true,
              status: (u.wholesaleStatus as any) || (u.status === 'suspended' ? 'suspended' : 'active'),
              creditLimit: u.creditLimit || 50000,
              currentDue: u.currentDue || 0,
              totalPaid: u.totalPaid || 0,
              totalPurchasedBDT: u.totalPurchasedBDT || 0,
              totalOrders: u.totalOrders || 0,
              totalWholesalePurchase: u.totalPurchasedBDT || 0,
              createdAt: u.createdAt || new Date().toISOString(),
              updatedAt: u.updatedAt || new Date().toISOString()
            });
          }
        });
      } catch (uErr) {
        console.warn('[WholesaleService] Note: reading users with wholesaleAccess:', uErr);
      }

      const list = Array.from(customersMap.values());
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      return list;
    } catch (err) {
      console.warn('[WholesaleService] Error getting all wholesale customers:', err);
      return [];
    }
  },

  /**
   * Live subscribe to all wholesale customers for admin.
   * Real-time sync of both wholesale_customers and users with wholesaleAccess.
   */
  subscribeAllWholesaleCustomers(callback: (customers: WholesaleCustomer[]) => void): () => void {
    let wsCustomers: WholesaleCustomer[] = [];
    let wsUsers: WholesaleCustomer[] = [];

    const emitMerged = () => {
      const mergedMap = new Map<string, WholesaleCustomer>();
      wsCustomers.forEach(c => mergedMap.set(c.id, c));
      wsUsers.forEach(u => {
        const existing = mergedMap.get(u.id);
        if (existing) {
          mergedMap.set(u.id, {
            ...existing,
            wholesaleAccess: true,
            status: existing.status || u.status || 'active',
            name: existing.name || u.name,
            email: existing.email || u.email,
            phone: existing.phone || u.phone,
            businessName: existing.businessName || u.businessName
          });
        } else {
          mergedMap.set(u.id, u);
        }
      });

      const list = Array.from(mergedMap.values());
      list.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
      callback(list);
    };

    const unsubWs = onSnapshot(
      query(collection(db, 'wholesale_customers'), orderBy('createdAt', 'desc'), limit(100)),
      (snap) => {
        const list: WholesaleCustomer[] = [];
        snap.forEach(docSnap => {
          list.push({ id: docSnap.id, ...docSnap.data() } as WholesaleCustomer);
        });
        wsCustomers = list;
        emitMerged();
      },
      (err) => {
        console.warn('[WholesaleService] wholesale_customers subscription warning:', err);
      }
    );

    const unsubUsers = onSnapshot(
      query(collection(db, 'users'), where('wholesaleAccess', '==', true), limit(100)), 
      (snap) => {
        const list: WholesaleCustomer[] = [];
        snap.forEach(docSnap => {
          const u = docSnap.data();
          const uId = docSnap.id || u.uid;
          if (!uId) return;
          list.push({
            id: uId,
            userId: uId,
            name: u.name || 'Wholesale Partner',
            email: u.email || '',
            phone: u.phone || '',
            businessName: u.businessName || '',
            pageName: u.pageName || '',
            location: u.location || '',
            businessAddress: u.businessAddress || u.address || '',
            address: u.address || u.businessAddress || '',
            wholesaleAccess: true,
            status: (u.wholesaleStatus as any) || (u.status === 'suspended' ? 'suspended' : 'active'),
            creditLimit: u.creditLimit || 50000,
            currentDue: u.currentDue || 0,
            totalPaid: u.totalPaid || 0,
            totalPurchasedBDT: u.totalPurchasedBDT || 0,
            totalOrders: u.totalOrders || 0,
            totalWholesalePurchase: u.totalPurchasedBDT || 0,
            createdAt: u.createdAt || new Date().toISOString(),
            updatedAt: u.updatedAt || new Date().toISOString()
          });
        });
        wsUsers = list;
        emitMerged();
      }, 
      (err) => {
        console.warn('[WholesaleService] users wholesaleAccess subscription warning:', err);
      }
    );

    return () => {
      unsubWs();
      unsubUsers();
    };
  },

  /**
   * Cursor-paginated wholesale customers fetcher for large partner directories.
   */
  async fetchWholesaleCustomersPage(options: {
    pageSize?: number;
    startAfterDoc?: QueryDocumentSnapshot | null;
  } = {}): Promise<{
    items: WholesaleCustomer[];
    lastDoc: QueryDocumentSnapshot | null;
    hasMore: boolean;
  }> {
    const pageSize = Math.min(Math.max(1, options.pageSize || 50), 100);
    const constraints: any[] = [orderBy('createdAt', 'desc'), limit(pageSize + 1)];
    if (options.startAfterDoc) {
      constraints.push(startAfter(options.startAfterDoc));
    }
    const snap = await getDocs(query(collection(db, 'wholesale_customers'), ...constraints));
    const hasMore = snap.docs.length > pageSize;
    const docs = hasMore ? snap.docs.slice(0, pageSize) : snap.docs;
    return {
      items: docs.map((d) => ({ id: d.id, ...d.data() } as WholesaleCustomer)),
      lastDoc: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore,
    };
  }
};

export const wholesaleLedgerService = {
  async addPayment(paymentData: {
    wholesaleCustomerId: string;
    amount: number;
    paymentMethod: string;
    reference?: string;
    note?: string;
    createdBy: string;
    orderId?: string;
  }) {
    try {
      const res = await authFetch('/api/wholesale/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(paymentData)
      });
      const data = await res.json();
      if (res.ok && data.success) {
        return data.payment;
      }
      throw new Error(data.error || 'Failed to add payment via API');
    } catch (apiErr: any) {
      console.warn('[wholesaleLedgerService] API addPayment failed, using direct Firestore transaction:', apiErr);
      // Direct Firestore transaction fallback
      const customerRef = doc(db, 'wholesale_customers', paymentData.wholesaleCustomerId);
      const paymentId = `wp-${Date.now()}-${Math.floor(100 + Math.random() * 900)}`;
      const paymentRef = doc(db, 'wholesale_payments', paymentId);
      const nowIso = new Date().toISOString();

      const custSnap = await getDoc(customerRef);
      if (!custSnap.exists()) throw new Error('Wholesale customer not found');

      const custData = custSnap.data();
      const currentPaid = Number(custData.totalPaid || 0);
      const currentDue = Number(custData.totalDue || 0);
      const newPaid = currentPaid + paymentData.amount;
      const newDue = currentDue - paymentData.amount;

      const paymentDoc = {
        id: paymentId,
        wholesaleCustomerId: paymentData.wholesaleCustomerId,
        previousDue: currentDue,
        remainingDue: newDue,
        amount: paymentData.amount,
        paymentMethod: paymentData.paymentMethod,
        reference: paymentData.reference || '',
        note: paymentData.note || '',
        createdBy: paymentData.createdBy,
        createdAt: nowIso,
        ...(paymentData.orderId ? { orderId: paymentData.orderId } : {})
      };

      // Atomically update customer due balance and write payment ledger entry
      const batch = writeBatch(db);
      batch.update(customerRef, {
        totalPaid: newPaid,
        totalDue: newDue,
        currentDue: newDue,
        updatedAt: nowIso
      });
      batch.set(paymentRef, paymentDoc);
      await batch.commit();

      return paymentDoc;
    }
  },

  async getPayments(wholesaleCustomerId: string, altUserId?: string) {
    if (!wholesaleCustomerId) return [];

    const candidateIds = Array.from(
      new Set([wholesaleCustomerId, altUserId].filter((v): v is string => Boolean(v && v.trim())))
    );

    const normalizePayment = (id: string, raw: any) => ({
      ...raw,
      id,
      amount: Number(raw?.amount || 0),
      paymentMethod: raw?.paymentMethod || 'Cash',
      createdAt: normalizeTimestampToIso(raw?.createdAt) || new Date().toISOString()
    });

    // 1. Prefer direct authenticated Firestore queries (bounded to 100 entries)
    try {
      const merged = new Map<string, any>();
      const queryList = candidateIds.flatMap((id) => [
        getDocs(query(collection(db, 'wholesale_payments'), where('wholesaleCustomerId', '==', id), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'wholesale_payments'), where('userId', '==', id), limit(100))).catch(() => null),
        getDocs(query(collection(db, 'wholesale_payments'), where('customerId', '==', id), limit(100))).catch(() => null)
      ]);
      const snaps = await Promise.all(queryList);
      snaps.forEach((snap) => {
        snap?.forEach((d) => {
          merged.set(d.id, normalizePayment(d.id, d.data()));
        });
      });

      if (merged.size > 0) {
        const payments = Array.from(merged.values());
        payments.sort((a: any, b: any) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
        return payments;
      }
    } catch (err: any) {
      console.warn('[wholesaleLedgerService] Direct Firestore payments query notice:', err);
    }

    // 2. API fallback if direct query returned empty or hit a rule constraint
    try {
      const res = await authFetch(`/api/wholesale/payments/${encodeURIComponent(wholesaleCustomerId)}`);
      if (res.ok) {
        const data = await res.json();
        if (data.success && Array.isArray(data.payments)) {
          return data.payments.map((p: any) => normalizePayment(p.id, p));
        }
      }
    } catch (apiErr) {
      console.warn('[wholesaleLedgerService] API getPayments fallback failed:', apiErr);
    }

    return [];
  }
};
