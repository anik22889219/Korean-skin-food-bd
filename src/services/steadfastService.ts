import { Order, CourierData } from '../types';
import { db, handleFirestoreError, OperationType, sanitizeForFirestore } from './firebase';
import { authFetch } from './apiClient';
import { doc, updateDoc, setDoc } from 'firebase/firestore';

export interface CreateConsignmentResult {
  success: boolean;
  message: string;
  courier?: CourierData;
  alreadyBooked?: boolean;
}

export interface SteadfastStatusResult {
  success: boolean;
  deliveryStatus?: CourierData['status'];
  rawStatus?: string;
  message?: string;
}

function mapSteadfastStatus(raw?: string): CourierData['status'] {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('delivered')) return 'delivered';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('return')) return 'returned';
  if (s === 'pending' || s === 'in_review' || s === 'hold') return 'pending';
  return 'in_transit';
}

export interface SteadfastHealthResult {
  success: boolean;
  configured: boolean;
  connected: boolean;
  sandboxMode: boolean;
  currentBalance?: number;
  message: string;
}

/**
 * Checks whether Steadfast credentials are configured and valid on the backend server.
 */
export async function checkSteadfastHealth(): Promise<SteadfastHealthResult> {
  try {
    const response = await authFetch('/api/steadfast/health');
    const data = await response.json();
    if (!response.ok) {
      return {
        success: false,
        configured: false,
        connected: false,
        sandboxMode: false,
        message: data?.error || data?.message || 'Failed to check Steadfast status.',
      };
    }
    return data as SteadfastHealthResult;
  } catch (error: any) {
    return {
      success: false,
      configured: false,
      connected: false,
      sandboxMode: false,
      message: error?.message || 'Network error checking Steadfast status.',
    };
  }
}

/**
 * Creates a Steadfast Courier consignment for an order via backend server proxy,
 * and updates the Firestore order document with courier consignment tracking information.
 */
export async function createSteadfastConsignment(
  order: Order,
  note: string = 'Korean Skin Food BD order'
): Promise<CreateConsignmentResult> {
  if (!order || !order.id) {
    return { success: false, message: 'Invalid order object provided.' };
  }

  // Calculate items subtotal and delivery charge
  const itemsSubtotal = order.items.reduce((sum, item) => sum + item.price * item.quantity, 0);
  const deliveryCharge =
    Math.max(0, order.totalAmount - itemsSubtotal) ||
    (order.address?.toLowerCase().includes('dhaka') ? 60 : 120);
  const codAmount = order.isPaid ? 0 : order.totalAmount;

  try {
    const response = await authFetch('/api/steadfast/create-consignment', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        orderId: order.id,
        orderSource: order.order_source || 'WEBSITE',
        customerName: order.customerName || 'Customer',
        customerPhone: order.customerPhone || '',
        customerAddress: order.address || '',
        codAmount,
        deliveryFee: deliveryCharge,
        note,
      }),
    });

    const data = await response.json();

    if (!response.ok || !data.success || !data.courier) {
      const failResult: CreateConsignmentResult = {
        success: false,
        message: data.error || data.message || 'Failed to create Steadfast consignment.',
      };

      import('./slackNotificationService').then(({ slackNotificationService }) => {
        slackNotificationService.notifySteadfastCourier(order, failResult).catch(console.warn);
      });

      return failResult;
    }

    const courierData: CourierData = data.courier;
    const targetCollection = order.order_source === 'WHOLESALE' ? 'wholesale_orders' : 'orders';

    // Persist courier details to Firestore order document
    try {
      const orderRef = doc(db, targetCollection, order.id);
      await updateDoc(
        orderRef,
        sanitizeForFirestore({
          courier: courierData,
          ...(order.status === 'pending' ? { status: 'processing' } : {}),
          updatedAt: new Date().toISOString(),
        })
      );
    } catch (firestoreErr) {
      console.warn('[SteadfastService] Firestore updateDoc warning, attempting setDoc merge:', firestoreErr);
      try {
        const orderRef = doc(db, targetCollection, order.id);
        await setDoc(orderRef, sanitizeForFirestore({ courier: courierData }), { merge: true });
      } catch (mergeErr) {
        handleFirestoreError(mergeErr, OperationType.UPDATE, `${targetCollection}/${order.id}`, false);
      }
    }

    const successResult: CreateConsignmentResult = {
      success: true,
      alreadyBooked: Boolean(data.alreadyBooked),
      message: data.message || `Steadfast consignment created (CN ID: ${courierData.consignmentId})`,
      courier: courierData,
    };

    if (!data.alreadyBooked) {
      import('./slackNotificationService').then(({ slackNotificationService }) => {
        slackNotificationService.notifySteadfastCourier(order, successResult).catch(console.warn);
      });
    }

    return successResult;
  } catch (error: any) {
    console.error('Error creating Steadfast consignment:', error);
    return {
      success: false,
      message: error.message || 'Network error connecting to Steadfast service.',
    };
  }
}

/**
 * Fetches live Steadfast delivery status by consignment ID via backend proxy.
 */
export async function syncSteadfastStatus(consignmentId: string): Promise<SteadfastStatusResult> {
  if (!consignmentId) {
    return { success: false, message: 'Missing consignment ID.' };
  }

  try {
    const response = await authFetch(`/api/steadfast/status/${encodeURIComponent(consignmentId)}`);
    const data = await response.json();
    if (!response.ok || data.success === false) {
      return {
        success: false,
        message: data.error || data.message || 'Failed to sync Steadfast status.',
      };
    }

    const rawStatus = String(data.delivery_status || 'in_transit');
    return {
      success: true,
      deliveryStatus: mapSteadfastStatus(rawStatus),
      rawStatus,
      message: `Steadfast status synced: ${rawStatus.replace(/_/g, ' ')}`,
    };
  } catch (error: any) {
    return {
      success: false,
      message: error?.message || 'Network error syncing Steadfast status.',
    };
  }
}
