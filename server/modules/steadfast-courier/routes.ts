import express from 'express';
import {
  getIdTokenFromRequest,
  getFirestoreDocWithToken,
  setFirestoreDocWithToken,
  queryFirestoreCollectionWithToken,
} from '../../config/firebase';
import { verifyAdminAuth } from '../../middleware/auth';
import { writeAuditLog } from '../../utils/auditLog';
import { awardDeliveredOrderLoyaltyPoints } from '../customers/loyaltyService';

const router = express.Router();

const DEFAULT_STEADFAST_BASE_URL = 'https://portal.packzy.com/api/v1';
const ALLOWED_STEADFAST_HOSTS = new Set(['portal.packzy.com', 'portal.steadfast.com.bd']);

function getSteadfastConfig() {
  const apiKey = (process.env.STEADFAST_API_KEY || '').trim();
  const secretKey = (process.env.STEADFAST_SECRET_KEY || '').trim();
  const rawBaseUrl = (process.env.STEADFAST_BASE_URL || '').trim();
  const isSandboxMode = (process.env.STEADFAST_SANDBOX_MODE || '').trim().toLowerCase() === 'true';

  let baseUrl = DEFAULT_STEADFAST_BASE_URL;
  if (rawBaseUrl) {
    try {
      const parsed = new URL(rawBaseUrl);
      if (parsed.protocol === 'https:' && ALLOWED_STEADFAST_HOSTS.has(parsed.hostname.toLowerCase())) {
        // Prefer portal.packzy.com if legacy portal.steadfast.com.bd is configured,
        // while keeping the configured path.
        if (parsed.hostname.toLowerCase() === 'portal.steadfast.com.bd') {
          baseUrl = DEFAULT_STEADFAST_BASE_URL;
        } else {
          baseUrl = rawBaseUrl.replace(/\/+$/, '');
        }
      }
    } catch {
      baseUrl = DEFAULT_STEADFAST_BASE_URL;
    }
  }

  return { apiKey, secretKey, baseUrl, isSandboxMode };
}

function normalizeBdPhone(raw: unknown): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 13 && digits.startsWith('8801')) {
    return digits.slice(2);
  }
  if (digits.length === 14 && digits.startsWith('008801')) {
    return digits.slice(4);
  }
  if (digits.length === 11 && digits.startsWith('01')) {
    return digits;
  }
  if (digits.length === 10 && digits.startsWith('1')) {
    return `0${digits}`;
  }
  return digits;
}

function isValidBdMobile(phone: string): boolean {
  return /^01[3-9]\d{8}$/.test(phone);
}

function sanitizeInvoiceId(orderId: string): string {
  const cleaned = orderId.trim().replace(/[^A-Za-z0-9_-]/g, '-').replace(/-+/g, '-');
  return (cleaned || `ORD-${Date.now()}`).slice(0, 50);
}

function buildRecipientAddress(orderData: any, fallbackAddress?: unknown): string {
  const addr = orderData?.shippingAddress;
  if (addr && typeof addr === 'object') {
    const parts = [
      addr.address || addr.street || addr.line1,
      addr.area || addr.thana || addr.upazila,
      addr.city || addr.district,
      addr.postalCode || addr.zip,
    ]
      .map((p) => (typeof p === 'string' ? p.trim() : ''))
      .filter(Boolean);
    if (parts.length > 0) {
      return parts.join(', ').slice(0, 250);
    }
  }

  const raw =
    (typeof orderData?.address === 'string' && orderData.address.trim()) ||
    (typeof fallbackAddress === 'string' && fallbackAddress.trim()) ||
    '';

  return raw.slice(0, 250);
}

async function callSteadfastApi(
  pathSuffix: string,
  options: { method?: 'GET' | 'POST'; body?: Record<string, unknown> },
  config: { apiKey: string; secretKey: string; baseUrl: string }
): Promise<{ ok: boolean; status: number; data: any; rawText: string }> {
  const url = `${config.baseUrl}${pathSuffix.startsWith('/') ? pathSuffix : `/${pathSuffix}`}`;
  const response = await fetch(url, {
    method: options.method || 'GET',
    headers: {
      'Api-Key': config.apiKey,
      'Secret-Key': config.secretKey,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });

  const rawText = await response.text();
  let data: any = null;
  try {
    data = rawText ? JSON.parse(rawText) : {};
  } catch {
    data = { message: rawText.slice(0, 240) };
  }

  return { ok: response.ok, status: response.status, data, rawText };
}

function mapSteadfastStatus(raw: unknown): 'pending' | 'in_transit' | 'delivered' | 'cancelled' | 'returned' {
  const s = String(raw || '').trim().toLowerCase();
  if (s.includes('delivered')) return 'delivered';
  if (s.includes('cancel')) return 'cancelled';
  if (s.includes('return')) return 'returned';
  if (s === 'pending' || s === 'in_review' || s === 'hold') return 'pending';
  return 'in_transit';
}

function extractSteadfastError(data: any, status: number): string {
  if (data?.errors) {
    if (typeof data.errors === 'string') return data.errors;
    if (typeof data.errors === 'object') {
      const messages = Object.entries(data.errors)
        .map(([field, val]) => {
          const detail = Array.isArray(val) ? val.join(', ') : String(val);
          return `${field}: ${detail}`;
        })
        .filter(Boolean);
      if (messages.length > 0) return messages.join(' | ');
    }
  }
  if (data?.message && typeof data.message === 'string') return data.message;
  if (data?.error && typeof data.error === 'string') return data.error;
  if (status === 401 || status === 403) {
    return 'Steadfast rejected the API credentials (HTTP 401). Please verify STEADFAST_API_KEY and STEADFAST_SECRET_KEY.';
  }
  return `Steadfast API request failed (HTTP ${status})`;
}

router.get('/api/steadfast/health', verifyAdminAuth, async (_req, res) => {
  const config = getSteadfastConfig();

  if (!config.apiKey || !config.secretKey) {
    return res.json({
      success: true,
      configured: false,
      connected: false,
      sandboxMode: config.isSandboxMode,
      baseUrl: config.baseUrl,
      message: 'STEADFAST_API_KEY and STEADFAST_SECRET_KEY are not set in server environment secrets.',
    });
  }

  try {
    const result = await callSteadfastApi('/get_balance', { method: 'GET' }, config);
    if (result.ok && (result.data?.status === 200 || typeof result.data?.current_balance !== 'undefined')) {
      return res.json({
        success: true,
        configured: true,
        connected: true,
        sandboxMode: config.isSandboxMode,
        baseUrl: config.baseUrl,
        currentBalance: Number(result.data?.current_balance ?? 0),
        message: 'Connected to Steadfast Courier API.',
      });
    }

    return res.json({
      success: true,
      configured: true,
      connected: false,
      sandboxMode: config.isSandboxMode,
      baseUrl: config.baseUrl,
      message: extractSteadfastError(result.data, result.status),
    });
  } catch (err: any) {
    return res.json({
      success: true,
      configured: true,
      connected: false,
      sandboxMode: config.isSandboxMode,
      baseUrl: config.baseUrl,
      message: err?.message || 'Unable to reach Steadfast Courier API.',
    });
  }
});

router.post('/api/steadfast/create-consignment', verifyAdminAuth, async (req, res) => {
  const orderId = String(req.body?.orderId || '').trim();
  const note = typeof req.body?.note === 'string' ? req.body.note.trim().slice(0, 250) : '';
  const orderSource = String(req.body?.orderSource || '').toUpperCase();

  if (!orderId || orderId.length > 128) {
    return res.status(400).json({ success: false, error: 'Missing or invalid orderId.' });
  }

  const idToken = getIdTokenFromRequest(req);
  const actor = (req as any).user;

  try {
    // Load authoritative order record using the verified admin's Firebase ID token
    let orderCollection: 'orders' | 'wholesale_orders' =
      orderSource === 'WHOLESALE' ? 'wholesale_orders' : 'orders';
    let orderData = await getFirestoreDocWithToken(orderCollection, orderId, idToken);

    if (!orderData) {
      const altCollection: 'orders' | 'wholesale_orders' =
        orderCollection === 'orders' ? 'wholesale_orders' : 'orders';
      const altDoc = await getFirestoreDocWithToken(altCollection, orderId, idToken);
      if (altDoc) {
        orderData = altDoc;
        orderCollection = altCollection;
      }
    }

    if (!orderData) {
      return res.status(404).json({
        success: false,
        error: `Order #${orderId} not found in database.`,
      });
    }

    // Prevent accidental duplicate live bookings for the same order
    const existingConsignmentId = String(orderData?.courier?.consignmentId || '').trim();
    if (existingConsignmentId && !existingConsignmentId.startsWith('SANDBOX-')) {
      return res.json({
        success: true,
        alreadyBooked: true,
        message: `Order already dispatched to Steadfast (CN: #${existingConsignmentId}).`,
        courier: orderData.courier,
      });
    }

    const customerName = String(
      orderData.customerName ||
        orderData.name ||
        orderData.businessName ||
        orderData.shippingAddress?.fullName ||
        orderData.shippingAddress?.name ||
        req.body?.customerName ||
        'Customer'
    )
      .trim()
      .slice(0, 100);

    const rawPhone =
      orderData.customerPhone ||
      orderData.phone ||
      orderData.shippingAddress?.phone ||
      req.body?.customerPhone ||
      '';
    const recipientPhone = normalizeBdPhone(rawPhone);

    const recipientAddress = buildRecipientAddress(orderData, req.body?.customerAddress);

    if (!customerName) {
      return res.status(400).json({ success: false, error: 'Order is missing customer name.' });
    }
    if (!isValidBdMobile(recipientPhone)) {
      return res.status(400).json({
        success: false,
        error: `Invalid Bangladesh mobile number "${String(rawPhone || '').trim()}". Steadfast requires an 11-digit 01XXXXXXXXX number.`,
      });
    }
    if (!recipientAddress) {
      return res.status(400).json({ success: false, error: 'Order is missing delivery address.' });
    }

    const totalAmount = Number(orderData.totalAmount ?? orderData.total ?? 0);
    const isPaid = Boolean(orderData.isPaid) || String(orderData.paymentStatus || '').toLowerCase() === 'paid';
    const rawCod = isPaid
      ? 0
      : typeof orderData.dueAmount === 'number'
        ? orderData.dueAmount
        : totalAmount;
    const numCodAmount = Math.max(0, Math.round(Number.isFinite(rawCod) ? rawCod : 0));

    const numDeliveryFee = Number(
      orderData.deliveryFee ??
        req.body?.deliveryFee ??
        (recipientAddress.toLowerCase().includes('dhaka') ? 60 : 120)
    );

    const config = getSteadfastConfig();

    if (config.apiKey && config.secretKey) {
      const invoice = sanitizeInvoiceId(orderId);
      const apiResult = await callSteadfastApi(
        '/create_order',
        {
          method: 'POST',
          body: {
            invoice,
            recipient_name: customerName,
            recipient_phone: recipientPhone,
            recipient_address: recipientAddress,
            cod_amount: numCodAmount,
            note: note || 'Korean Skin Food BD cosmetics',
          },
        },
        config
      );

      const responseData = apiResult.data;
      if (
        apiResult.ok &&
        (responseData?.status === 200 || responseData?.code === 200) &&
        responseData?.consignment
      ) {
        const c = responseData.consignment;
        const consignmentId = String(c.consignment_id || c.id || '').trim();
        const trackingCode = String(c.tracking_code || c.tracking_id || consignmentId).trim();
        const trackingUrl = `https://steadfast.com.bd/t/${encodeURIComponent(trackingCode)}`;

        const courierPayload = {
          provider: 'steadfast' as const,
          consignmentId,
          trackingCode,
          status: mapSteadfastStatus(c.status || 'pending'),
          codAmount: numCodAmount,
          deliveryFee: numDeliveryFee,
          trackingUrl,
          createdAt: new Date().toISOString(),
        };

        // Persist courier info to Firestore from server as well
        try {
          await setFirestoreDocWithToken(
            orderCollection,
            orderId,
            {
              courier: courierPayload,
              ...(orderData.status === 'pending' ? { status: 'processing' } : {}),
              updatedAt: new Date().toISOString(),
            },
            idToken,
            true
          );
        } catch (persistErr: any) {
          console.warn('[Steadfast] Server-side order courier persist warning:', persistErr?.message);
        }

        await writeAuditLog(
          {
            action: 'COURIER_CONSIGNMENT_CREATED',
            entityType: 'order',
            entityId: orderId,
            actorUid: actor?.uid,
            actorEmail: actor?.email,
            actorRole: actor?.role,
            details: { provider: 'steadfast', consignmentId, trackingCode, invoice, codAmount: numCodAmount },
          },
          idToken
        );

        return res.json({
          success: true,
          message: `Consignment created successfully on Steadfast Courier (CN: #${consignmentId}).`,
          courier: courierPayload,
        });
      }

      const apiErrorMessage = extractSteadfastError(responseData, apiResult.status);
      if (!config.isSandboxMode) {
        return res.status(400).json({
          success: false,
          error: `Steadfast API error: ${apiErrorMessage}`,
        });
      }
    } else if (!config.isSandboxMode) {
      return res.status(400).json({
        success: false,
        error:
          'Steadfast is not configured yet. Add STEADFAST_API_KEY and STEADFAST_SECRET_KEY in Settings -> Secrets and restart the server.',
      });
    }

    // Explicit sandbox simulation mode
    const consignmentId = `SANDBOX-SF-${Math.floor(100000 + Math.random() * 900000)}`;
    const trackingCode = `S${Math.floor(1000000 + Math.random() * 9000000)}`;
    const trackingUrl = `https://steadfast.com.bd/t/${trackingCode}`;

    const sandboxCourier = {
      provider: 'steadfast' as const,
      consignmentId,
      trackingCode,
      status: 'in_transit',
      codAmount: numCodAmount,
      deliveryFee: numDeliveryFee,
      trackingUrl,
      createdAt: new Date().toISOString(),
    };

    try {
      await setFirestoreDocWithToken(
        orderCollection,
        orderId,
        {
          courier: sandboxCourier,
          updatedAt: new Date().toISOString(),
        },
        idToken,
        true
      );
    } catch {
      // non-fatal in sandbox mode
    }

    return res.json({
      success: true,
      message: '[SANDBOX MODE] Consignment simulated for testing.',
      isSandboxFallback: true,
      courier: sandboxCourier,
    });
  } catch (err: any) {
    return res.status(500).json({
      success: false,
      error: err?.message || 'Internal server error processing Steadfast consignment.',
    });
  }
});

router.get('/api/steadfast/status/:consignmentId', verifyAdminAuth, async (req, res) => {
  const consignmentId = String(req.params.consignmentId || '').trim();
  if (!consignmentId || consignmentId.length > 64) {
    return res.status(400).json({ success: false, error: 'Invalid consignmentId.' });
  }

  const idToken = getIdTokenFromRequest(req);
  const config = getSteadfastConfig();

  if (config.isSandboxMode || consignmentId.startsWith('SANDBOX')) {
    return res.json({
      success: true,
      status: 200,
      delivery_status: 'in_transit',
      consignment_id: consignmentId,
    });
  }

  if (!config.apiKey || !config.secretKey) {
    return res.status(400).json({
      success: false,
      error: 'Steadfast API credentials are not configured in server secrets.',
    });
  }

  try {
    const apiResult = await callSteadfastApi(
      `/status_by_cid/${encodeURIComponent(consignmentId)}`,
      { method: 'GET' },
      config
    );

    if (!apiResult.ok) {
      return res.status(400).json({
        success: false,
        error: extractSteadfastError(apiResult.data, apiResult.status),
      });
    }

    const data = apiResult.data || {};
    const deliveryStatus = String(data?.delivery_status || '').toLowerCase();

    if (deliveryStatus && idToken) {
      try {
        const matchedOrders = await queryFirestoreCollectionWithToken(
          'orders',
          [{ field: 'courier.consignmentId', value: consignmentId }],
          idToken
        );

        for (const ord of matchedOrders) {
          if (!ord?.id) continue;
          const nowIso = new Date().toISOString();
          const updatedCourier = {
            ...(ord.courier || {}),
            status: mapSteadfastStatus(deliveryStatus),
            lastSyncedAt: nowIso,
          };

          if (deliveryStatus === 'delivered' || deliveryStatus === 'partial_delivered') {
            await setFirestoreDocWithToken(
              'orders',
              ord.id,
              {
                courier: updatedCourier,
                status: 'delivered',
                isPaid: true,
                deliveredAt: ord.deliveredAt || nowIso,
                updatedAt: nowIso,
              },
              idToken,
              true
            );
            await awardDeliveredOrderLoyaltyPoints(ord.id, 'steadfast-sync', idToken);
          } else {
            await setFirestoreDocWithToken(
              'orders',
              ord.id,
              {
                courier: updatedCourier,
                updatedAt: nowIso,
              },
              idToken,
              true
            );
          }
        }
      } catch (syncErr: any) {
        console.warn('[Steadfast] Non-fatal order status sync warning:', syncErr?.message);
      }
    }

    return res.json({
      success: true,
      ...data,
    });
  } catch (err: any) {
    return res.status(502).json({
      success: false,
      error: err?.message || 'Failed connecting to Steadfast Courier status API.',
    });
  }
});

export default router;
