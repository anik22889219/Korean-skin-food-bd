import { jsPDF } from 'jspdf';
import { WholesaleCustomer, WholesaleOrder, WholesalePayment } from '../types';
import { renderSafeCanvas } from './html2canvasSafe';

/**
 * Safely parse any date value (ISO string, YYYY-MM-DD, Date, or Firestore Timestamp) into a Date object.
 */
export function parseSafeDate(val: any): Date | null {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (typeof val === 'number') {
    const d = new Date(val);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (!trimmed) return null;
    // Handle pure YYYY-MM-DD as local midnight so timezone offsets don't shift dates
    const ymdMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    if (ymdMatch) {
      return new Date(Number(ymdMatch[1]), Number(ymdMatch[2]) - 1, Number(ymdMatch[3]), 12, 0, 0);
    }
    const d = new Date(trimmed);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof val?.toDate === 'function') {
    try {
      const d = val.toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d : null;
    } catch {
      return null;
    }
  }
  if (typeof val?.seconds === 'number') {
    return new Date(val.seconds * 1000);
  }
  return null;
}

/**
 * Format a Date object into local YYYY-MM-DD string for reliable date-range comparisons.
 */
export function toLocalYmd(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Get the canonical business date (local YYYY-MM-DD) for a wholesale order.
 * Prefers `orderDate` (used by admin-created historical orders) if present, else `createdAt`.
 */
export function getWholesaleOrderYmd(order: WholesaleOrder): string {
  const rawOrderDate = (order as any)?.orderDate;
  if (typeof rawOrderDate === 'string' && /^\d{4}-\d{2}-\d{2}/.test(rawOrderDate.trim())) {
    return rawOrderDate.trim().slice(0, 10);
  }
  const d = parseSafeDate(order?.createdAt);
  return d ? toLocalYmd(d) : '';
}

export function getWholesalePaymentYmd(payment: WholesalePayment): string {
  const d = parseSafeDate(payment?.createdAt);
  return d ? toLocalYmd(d) : '';
}

export function isYmdInRange(ymd: string, fromDate: string, toDate: string): boolean {
  if (!fromDate && !toDate) return true;
  if (!ymd) return false;
  if (fromDate && ymd < fromDate) return false;
  if (toDate && ymd > toDate) return false;
  return true;
}

export interface WholesaleOrderRangeTotals {
  orderCount: number;
  activeOrderCount: number;
  cancelledOrderCount: number;
  totalUnits: number;
  totalWholesaleCost: number;
  totalCODValue: number;
  totalProfit: number;
  totalDeliveryCharge: number;
  totalDiscount: number;
  totalFinalAmount: number;
  totalPaid: number;
  totalDue: number;
}

export function computeWholesaleOrdersTotals(orders: WholesaleOrder[]): WholesaleOrderRangeTotals {
  return orders.reduce<WholesaleOrderRangeTotals>(
    (acc, o) => {
      const items = Array.isArray(o.items) ? o.items : [];
      const orderUnits =
        typeof o.totalUnits === 'number' && o.totalUnits > 0
          ? o.totalUnits
          : items.reduce((s, item) => s + Number(item?.quantity || 0), 0);

      acc.orderCount += 1;
      if (o.status === 'cancelled') {
        acc.cancelledOrderCount += 1;
      } else {
        acc.activeOrderCount += 1;
      }
      acc.totalUnits += orderUnits;
      acc.totalWholesaleCost += Number(o.totalWholesaleCost || 0);
      acc.totalCODValue += Number(o.totalCODValue || 0);
      acc.totalProfit += Number(o.totalProfit || 0);
      acc.totalDeliveryCharge += Number(o.deliveryCharge || 0);
      acc.totalDiscount += Number((o as any).discount || 0);
      acc.totalFinalAmount += Number(o.finalAmount || o.totalWholesaleCost || 0);
      acc.totalPaid += Number(o.paidAmount || 0);
      acc.totalDue += Number(o.dueAmount || 0);
      return acc;
    },
    {
      orderCount: 0,
      activeOrderCount: 0,
      cancelledOrderCount: 0,
      totalUnits: 0,
      totalWholesaleCost: 0,
      totalCODValue: 0,
      totalProfit: 0,
      totalDeliveryCharge: 0,
      totalDiscount: 0,
      totalFinalAmount: 0,
      totalPaid: 0,
      totalDue: 0
    }
  );
}

function escapeHtml(value: any): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBDT(amount: number | undefined | null): string {
  const num = Number(amount || 0);
  return `৳${num.toLocaleString('en-US')}`;
}

function formatDisplayDate(val: any): string {
  const d = parseSafeDate(val);
  if (!d) return 'N/A';
  return d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  });
}

function formatDisplayDateTime(val: any): string {
  const d = parseSafeDate(val);
  if (!d) return 'N/A';
  return `${d.toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  })} • ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function getStatusBadgeColors(status: string): { bg: string; text: string; border: string } {
  switch ((status || '').toLowerCase()) {
    case 'delivered':
      return { bg: '#ecfdf5', text: '#047857', border: '#a7f3d0' };
    case 'confirmed':
    case 'ready':
      return { bg: '#eef2ff', text: '#4338ca', border: '#c7d2fe' };
    case 'cancelled':
      return { bg: '#fff1f2', text: '#be123c', border: '#fecdd3' };
    default:
      return { bg: '#fffbeb', text: '#b45309', border: '#fde68a' };
  }
}

function buildHeaderBlockHtml(
  customer: WholesaleCustomer,
  totals: WholesaleOrderRangeTotals,
  dateRangeLabel: string,
  generatedAt: string
): string {
  const businessLabel = customer.businessName || customer.pageName || 'Independent Wholesaler';
  const addressLabel = customer.location || customer.businessAddress || customer.address || 'Not specified';
  const statusUpper = (customer.status || 'active').toUpperCase();

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Bengali', Arial, sans-serif; color: #0f172a; background: #ffffff; padding: 4px 0 12px 0;">
      <!-- Top Brand Bar -->
      <div style="display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #c81e78; padding-bottom: 12px; margin-bottom: 14px;">
        <div>
          <div style="font-size: 18px; font-weight: 900; letter-spacing: 0.4px; color: #c81e78;">KOREAN SKIN FOOD BD</div>
          <div style="font-size: 13px; font-weight: 800; color: #0f172a; margin-top: 2px;">WHOLESALER ORDER DETAILS STATEMENT</div>
          <div style="font-size: 11px; color: #64748b; margin-top: 2px;">Generated: ${escapeHtml(generatedAt)}</div>
        </div>
        <div style="text-align: right; background: #fdf2f8; border: 1px solid #fbcfe8; border-radius: 8px; padding: 8px 12px;">
          <div style="font-size: 9px; font-weight: 800; color: #9d174d; text-transform: uppercase; letter-spacing: 0.6px;">Selected Date Range</div>
          <div style="font-size: 12px; font-weight: 800; color: #0f172a; margin-top: 2px;">${escapeHtml(dateRangeLabel)}</div>
          <div style="font-size: 10px; color: #64748b; margin-top: 2px;">${totals.orderCount} Order${totals.orderCount === 1 ? '' : 's'} • ${totals.totalUnits} Units</div>
        </div>
      </div>

      <!-- Wholesaler Profile Info -->
      <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 12px 14px; margin-bottom: 14px;">
        <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px;">
          <div>
            <span style="font-size: 15px; font-weight: 900; color: #0f172a;">${escapeHtml(customer.name)}</span>
            <span style="font-size: 12px; font-weight: 700; color: #475569; margin-left: 8px;">— ${escapeHtml(businessLabel)}</span>
          </div>
          <span style="font-size: 10px; font-weight: 800; color: #047857; background: #ecfdf5; border: 1px solid #a7f3d0; padding: 2px 8px; border-radius: 999px;">${escapeHtml(statusUpper)}</span>
        </div>
        <table style="width: 100%; border-collapse: collapse; font-size: 11px; color: #334155;">
          <tr>
            <td style="padding: 2px 10px 2px 0; width: 34%;"><strong>Phone:</strong> ${escapeHtml(customer.phone || 'N/A')}${customer.altPhone ? ` (${escapeHtml(customer.altPhone)})` : ''}</td>
            <td style="padding: 2px 10px 2px 0; width: 34%;"><strong>Email:</strong> ${escapeHtml(customer.email || 'N/A')}</td>
            <td style="padding: 2px 0; width: 32%;"><strong>Customer ID:</strong> <span style="font-family: monospace;">${escapeHtml(customer.id)}</span></td>
          </tr>
          <tr>
            <td colspan="3" style="padding: 3px 0 0 0;"><strong>Address / Location:</strong> ${escapeHtml(addressLabel)}</td>
          </tr>
        </table>
      </div>

      <!-- Summary KPI Strip for Selected Date Range -->
      <div style="display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px;">
        <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #64748b; text-transform: uppercase;">Orders / Units</div>
          <div style="font-size: 14px; font-weight: 900; color: #0f172a; margin-top: 2px;">${totals.orderCount} <span style="font-size: 10px; color: #64748b;">(${totals.totalUnits} pcs)</span></div>
        </div>
        <div style="background: #eef2ff; border: 1px solid #c7d2fe; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #4338ca; text-transform: uppercase;">Wholesale Cost</div>
          <div style="font-size: 13px; font-weight: 900; color: #312e81; margin-top: 2px;">${formatBDT(totals.totalWholesaleCost)}</div>
        </div>
        <div style="background: #ecfdf5; border: 1px solid #a7f3d0; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #047857; text-transform: uppercase;">COD / Selling</div>
          <div style="font-size: 13px; font-weight: 900; color: #064e3b; margin-top: 2px;">${formatBDT(totals.totalCODValue)}</div>
        </div>
        <div style="background: #f0fdfa; border: 1px solid #99f6e4; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #0f766e; text-transform: uppercase;">Total Profit</div>
          <div style="font-size: 13px; font-weight: 900; color: #134e4a; margin-top: 2px;">${formatBDT(totals.totalProfit)}</div>
        </div>
        <div style="background: #eff6ff; border: 1px solid #bfdbfe; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #1d4ed8; text-transform: uppercase;">Order Paid</div>
          <div style="font-size: 13px; font-weight: 900; color: #1e3a8a; margin-top: 2px;">${formatBDT(totals.totalPaid)}</div>
        </div>
        <div style="background: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 8px 10px;">
          <div style="font-size: 9px; font-weight: 800; color: #be123c; text-transform: uppercase;">Order Due</div>
          <div style="font-size: 13px; font-weight: 900; color: #881337; margin-top: 2px;">${formatBDT(totals.totalDue)}</div>
        </div>
      </div>

      <div style="font-size: 11px; font-weight: 800; color: #475569; text-transform: uppercase; letter-spacing: 0.6px; margin-top: 14px;">
        Order-by-Order Full Breakdown (${totals.orderCount})
      </div>
    </div>
  `;
}

function buildOrderCardHtml(order: WholesaleOrder, index: number): string {
  const items = Array.isArray(order.items) ? order.items : [];
  const checkout: any = order.checkoutInfo || {};
  const checkoutType = checkout.checkoutType || 'COD';
  const statusColors = getStatusBadgeColors(order.status || 'pending');
  const orderDateRaw = (order as any).orderDate || order.createdAt;
  const orderUnits =
    typeof order.totalUnits === 'number' && order.totalUnits > 0
      ? order.totalUnits
      : items.reduce((s, i) => s + Number(i?.quantity || 0), 0);
  const deliveryCharge = Number(order.deliveryCharge || 0);
  const discount = Number((order as any).discount || 0);
  const noteText = checkout.orderNote || order.notes || '';

  const deliveryHtml =
    checkoutType === 'PARCEL'
      ? `
        <span><strong>Parcel ID:</strong> ${escapeHtml(checkout.parcelId || 'N/A')}</span>
        <span style="margin-left: 12px;"><strong>Velouria ID:</strong> ${escapeHtml(checkout.velouriaId || 'N/A')}</span>
        ${checkout.courier ? `<span style="margin-left: 12px;"><strong>Courier:</strong> ${escapeHtml(checkout.courier)}</span>` : ''}
        <span style="margin-left: 12px;"><strong>Recipient:</strong> ${escapeHtml(checkout.deliveryName || 'N/A')}</span>
      `
      : `
        <span><strong>Recipient:</strong> ${escapeHtml(checkout.deliveryName || order.customer?.customerName || 'N/A')}</span>
        <span style="margin-left: 12px;"><strong>Phone:</strong> ${escapeHtml(checkout.deliveryPhone || order.customer?.contactNumber || 'N/A')}</span>
        ${checkout.courier ? `<span style="margin-left: 12px;"><strong>Courier:</strong> ${escapeHtml(checkout.courier)}</span>` : ''}
        ${checkout.deliveryAddress ? `<div style="margin-top: 2px;"><strong>Address:</strong> ${escapeHtml(checkout.deliveryAddress)}</div>` : ''}
      `;

  const rowsHtml =
    items.length === 0
      ? `<tr><td colspan="7" style="padding: 8px; text-align: center; color: #94a3b8; font-style: italic;">No item rows recorded</td></tr>`
      : items
          .map((item, idx) => {
            const qty = Number(item?.quantity || 0);
            const wsUnit = Number(item?.wholesaleUnitPrice || 0);
            const wsCost = Number(item?.wholesaleCost ?? wsUnit * qty);
            const codUnit = Number(item?.CODUnitPrice || 0);
            const codVal = Number(item?.CODValue ?? codUnit * qty);
            const profit = Number(item?.profit ?? Math.max(0, codVal - wsCost));
            return `
              <tr style="border-top: 1px solid #f1f5f9;">
                <td style="padding: 6px 8px; color: #64748b; text-align: center; width: 28px;">${idx + 1}</td>
                <td style="padding: 6px 8px;">
                  <div style="font-weight: 700; color: #0f172a;">${escapeHtml(item?.productName || 'Product')}</div>
                  ${item?.sku ? `<div style="font-size: 9.5px; color: #64748b; font-family: monospace;">SKU: ${escapeHtml(item.sku)}</div>` : ''}
                </td>
                <td style="padding: 6px 8px; text-align: center; font-weight: 700; color: #0f172a;">${qty}</td>
                <td style="padding: 6px 8px; text-align: right; color: #334155;">${formatBDT(wsUnit)}</td>
                <td style="padding: 6px 8px; text-align: right; font-weight: 700; color: #1e293b;">${formatBDT(wsCost)}</td>
                <td style="padding: 6px 8px; text-align: right; font-weight: 700; color: #047857;">${formatBDT(codVal)}</td>
                <td style="padding: 6px 8px; text-align: right; font-weight: 700; color: #0f766e;">${formatBDT(profit)}</td>
              </tr>
            `;
          })
          .join('');

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Bengali', Arial, sans-serif; color: #0f172a; background: #ffffff; padding: 0 0 10px 0;">
      <div style="border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden;">
        <!-- Order Header -->
        <div style="background: #f8fafc; border-bottom: 1px solid #e2e8f0; padding: 8px 12px; display: flex; justify-content: space-between; align-items: center;">
          <div>
            <span style="display: inline-block; background: #0f172a; color: #ffffff; font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 4px; margin-right: 6px;">#${index + 1}</span>
            <span style="font-family: monospace; font-size: 12.5px; font-weight: 900; color: #4338ca;">${escapeHtml(order.orderNumber || order.id)}</span>
            <span style="font-size: 10.5px; color: #64748b; margin-left: 8px;">${escapeHtml(formatDisplayDateTime(orderDateRaw))}</span>
          </div>
          <div style="display: flex; align-items: center; gap: 6px;">
            <span style="font-size: 10px; font-weight: 800; color: #334155; background: #e2e8f0; padding: 2px 7px; border-radius: 4px;">${escapeHtml(checkoutType)}</span>
            <span style="font-size: 10px; font-weight: 800; color: ${statusColors.text}; background: ${statusColors.bg}; border: 1px solid ${statusColors.border}; padding: 2px 8px; border-radius: 999px; text-transform: uppercase;">${escapeHtml(order.status || 'pending')}</span>
          </div>
        </div>

        <!-- Delivery / Parcel Info -->
        <div style="padding: 7px 12px; background: #ffffff; border-bottom: 1px solid #f1f5f9; font-size: 10.5px; color: #334155; line-height: 1.45;">
          ${deliveryHtml}
          ${noteText ? `<div style="margin-top: 3px; color: #64748b; font-style: italic;"><strong>Note:</strong> ${escapeHtml(noteText)}</div>` : ''}
        </div>

        <!-- Items Table -->
        <table style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
          <thead>
            <tr style="background: #f1f5f9; color: #475569; font-size: 9.5px; text-transform: uppercase;">
              <th style="padding: 6px 8px; text-align: center;">#</th>
              <th style="padding: 6px 8px; text-align: left;">Product</th>
              <th style="padding: 6px 8px; text-align: center;">Qty</th>
              <th style="padding: 6px 8px; text-align: right;">WS Unit</th>
              <th style="padding: 6px 8px; text-align: right;">WS Total</th>
              <th style="padding: 6px 8px; text-align: right;">COD Value</th>
              <th style="padding: 6px 8px; text-align: right;">Profit</th>
            </tr>
          </thead>
          <tbody>
            ${rowsHtml}
          </tbody>
        </table>

        <!-- Order Summary Footer -->
        <div style="background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 7px 12px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 8px; font-size: 10.5px;">
          <div style="color: #475569;">
            <strong>Units:</strong> ${orderUnits}
            ${deliveryCharge > 0 ? `<span style="margin-left: 10px;"><strong>Delivery:</strong> ${formatBDT(deliveryCharge)}</span>` : ''}
            ${discount > 0 ? `<span style="margin-left: 10px;"><strong>Discount:</strong> -${formatBDT(discount)}</span>` : ''}
          </div>
          <div style="display: flex; flex-wrap: wrap; gap: 12px; font-weight: 800;">
            <span style="color: #312e81;">WS: ${formatBDT(order.totalWholesaleCost)}</span>
            <span style="color: #047857;">COD: ${formatBDT(order.totalCODValue)}</span>
            <span style="color: #0f766e;">Profit: ${formatBDT(order.totalProfit)}</span>
            <span style="color: #1d4ed8;">Paid: ${formatBDT(order.paidAmount)}</span>
            <span style="color: #be123c;">Due: ${formatBDT(order.dueAmount)}</span>
          </div>
        </div>
      </div>
    </div>
  `;
}

function buildGrandTotalBlockHtml(
  totals: WholesaleOrderRangeTotals,
  rangePayments: WholesalePayment[],
  dateRangeLabel: string
): string {
  const totalPaymentsInRange = rangePayments.reduce((s, p) => s + Number(p.amount || 0), 0);

  const paymentsHtml =
    rangePayments.length === 0
      ? ''
      : `
        <div style="margin-top: 14px; border: 1px solid #cbd5e1; border-radius: 10px; overflow: hidden;">
          <div style="background: #ecfdf5; border-bottom: 1px solid #a7f3d0; padding: 8px 12px; display: flex; justify-content: space-between; align-items: center;">
            <span style="font-size: 11px; font-weight: 900; color: #065f46; text-transform: uppercase;">Payments Recorded in Selected Period (${rangePayments.length})</span>
            <span style="font-size: 12px; font-weight: 900; color: #047857;">Total Received: ${formatBDT(totalPaymentsInRange)}</span>
          </div>
          <table style="width: 100%; border-collapse: collapse; font-size: 10.5px;">
            <thead>
              <tr style="background: #f8fafc; color: #475569; font-size: 9.5px; text-transform: uppercase;">
                <th style="padding: 6px 10px; text-align: left;">Date</th>
                <th style="padding: 6px 10px; text-align: left;">Method</th>
                <th style="padding: 6px 10px; text-align: left;">Reference / Order</th>
                <th style="padding: 6px 10px; text-align: left;">Note</th>
                <th style="padding: 6px 10px; text-align: right;">Amount</th>
              </tr>
            </thead>
            <tbody>
              ${rangePayments
                .map(
                  (p) => `
                  <tr style="border-top: 1px solid #f1f5f9;">
                    <td style="padding: 6px 10px; color: #475569;">${escapeHtml(formatDisplayDate(p.createdAt))}</td>
                    <td style="padding: 6px 10px; font-weight: 700; color: #1e293b;">${escapeHtml(p.paymentMethod || 'Cash')}</td>
                    <td style="padding: 6px 10px; font-family: monospace; color: #4338ca;">${escapeHtml(p.reference || p.orderId || 'General Deposit')}</td>
                    <td style="padding: 6px 10px; color: #64748b;">${escapeHtml(p.note || '—')}</td>
                    <td style="padding: 6px 10px; text-align: right; font-weight: 800; color: #047857;">${formatBDT(p.amount)}</td>
                  </tr>
                `
                )
                .join('')}
            </tbody>
          </table>
        </div>
      `;

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Noto Sans Bengali', Arial, sans-serif; color: #0f172a; background: #ffffff; padding: 6px 0 4px 0;">
      <div style="border: 2px solid #0f172a; border-radius: 10px; overflow: hidden;">
        <div style="background: #0f172a; color: #ffffff; padding: 10px 14px; display: flex; justify-content: space-between; align-items: center;">
          <span style="font-size: 12.5px; font-weight: 900; letter-spacing: 0.4px; text-transform: uppercase;">GRAND TOTAL SUMMARY</span>
          <span style="font-size: 11px; color: #cbd5e1;">${escapeHtml(dateRangeLabel)}</span>
        </div>
        <div style="padding: 12px 14px; background: #ffffff;">
          <table style="width: 100%; border-collapse: collapse; font-size: 11.5px;">
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #475569; font-weight: 700;">Total Orders (${totals.activeOrderCount} Active${totals.cancelledOrderCount > 0 ? `, ${totals.cancelledOrderCount} Cancelled` : ''})</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #0f172a;">${totals.orderCount} Orders</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #475569; font-weight: 700;">Total Product Units</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #0f172a;">${totals.totalUnits.toLocaleString('en-US')} Units</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #4338ca; font-weight: 700;">Total Wholesale Cost</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #312e81;">${formatBDT(totals.totalWholesaleCost)}</td>
            </tr>
            ${
              totals.totalDeliveryCharge > 0
                ? `<tr style="border-bottom: 1px solid #e2e8f0;">
                    <td style="padding: 6px 4px; color: #475569; font-weight: 700;">Total Delivery Charges</td>
                    <td style="padding: 6px 4px; text-align: right; font-weight: 800; color: #334155;">${formatBDT(totals.totalDeliveryCharge)}</td>
                  </tr>`
                : ''
            }
            ${
              totals.totalDiscount > 0
                ? `<tr style="border-bottom: 1px solid #e2e8f0;">
                    <td style="padding: 6px 4px; color: #475569; font-weight: 700;">Total Discounts</td>
                    <td style="padding: 6px 4px; text-align: right; font-weight: 800; color: #b45309;">-${formatBDT(totals.totalDiscount)}</td>
                  </tr>`
                : ''
            }
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #047857; font-weight: 700;">Total COD / Selling Value</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #064e3b;">${formatBDT(totals.totalCODValue)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #0f766e; font-weight: 700;">Total Profit</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #134e4a;">${formatBDT(totals.totalProfit)}</td>
            </tr>
            <tr style="border-bottom: 1px solid #e2e8f0;">
              <td style="padding: 6px 4px; color: #1d4ed8; font-weight: 700;">Total Paid (Selected Orders)</td>
              <td style="padding: 6px 4px; text-align: right; font-weight: 900; color: #1e3a8a;">${formatBDT(totals.totalPaid)}</td>
            </tr>
            <tr style="background: #fff1f2;">
              <td style="padding: 8px 6px; color: #be123c; font-weight: 900; font-size: 13px;">Total Due (Selected Orders)</td>
              <td style="padding: 8px 6px; text-align: right; font-weight: 900; color: #881337; font-size: 14px;">${formatBDT(totals.totalDue)}</td>
            </tr>
          </table>
        </div>
      </div>
      ${paymentsHtml}
    </div>
  `;
}

async function renderHtmlBlockToCanvas(html: string, host: HTMLElement): Promise<HTMLCanvasElement> {
  host.innerHTML = html;
  const blockEl = host.firstElementChild as HTMLElement;
  return renderSafeCanvas(blockEl, {
    scale: 2,
    useCORS: true,
    backgroundColor: '#ffffff',
    logging: false
  });
}

function addCanvasBlockToPdf(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  state: { cursorY: number },
  pageWidthMm: number,
  pageHeightMm: number,
  marginX: number,
  marginTop: number,
  marginBottom: number
): void {
  const usableWidthMm = pageWidthMm - marginX * 2;
  const usableHeightMm = pageHeightMm - marginTop - marginBottom;
  const blockHeightMm = (canvas.height * usableWidthMm) / canvas.width;

  // Fits cleanly on current page
  if (state.cursorY + blockHeightMm <= pageHeightMm - marginBottom) {
    pdf.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      marginX,
      state.cursorY,
      usableWidthMm,
      blockHeightMm,
      undefined,
      'FAST'
    );
    state.cursorY += blockHeightMm;
    return;
  }

  // Fits cleanly on a fresh page
  if (blockHeightMm <= usableHeightMm) {
    pdf.addPage();
    state.cursorY = marginTop;
    pdf.addImage(
      canvas.toDataURL('image/png'),
      'PNG',
      marginX,
      state.cursorY,
      usableWidthMm,
      blockHeightMm,
      undefined,
      'FAST'
    );
    state.cursorY += blockHeightMm;
    return;
  }

  // Very tall single block (e.g., an order with 30+ items): slice cleanly into page-sized strips
  if (state.cursorY > marginTop + 5) {
    pdf.addPage();
    state.cursorY = marginTop;
  }
  const pxPerMm = canvas.width / usableWidthMm;
  const maxSliceHeightPx = Math.floor(usableHeightMm * pxPerMm);
  let offsetY = 0;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(maxSliceHeightPx, canvas.height - offsetY);
    const sliceCanvas = document.createElement('canvas');
    sliceCanvas.width = canvas.width;
    sliceCanvas.height = sliceHeightPx;
    const ctx = sliceCanvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height);
      ctx.drawImage(
        canvas,
        0,
        offsetY,
        canvas.width,
        sliceHeightPx,
        0,
        0,
        canvas.width,
        sliceHeightPx
      );
    }
    const sliceHeightMm = sliceHeightPx / pxPerMm;
    pdf.addImage(
      sliceCanvas.toDataURL('image/png'),
      'PNG',
      marginX,
      state.cursorY,
      usableWidthMm,
      sliceHeightMm,
      undefined,
      'FAST'
    );
    offsetY += sliceHeightPx;
    if (offsetY < canvas.height) {
      pdf.addPage();
      state.cursorY = marginTop;
    } else {
      state.cursorY += sliceHeightMm;
    }
  }
}

export interface DownloadWholesaleReportOptions {
  customer: WholesaleCustomer;
  orders: WholesaleOrder[];
  payments?: WholesalePayment[];
  fromDate?: string;
  toDate?: string;
}

/**
 * Generates and downloads a multi-page A4 PDF report containing full details
 * of every selected wholesale order in the chosen date range plus grand totals.
 */
export async function downloadWholesaleOrdersReportPdf({
  customer,
  orders,
  payments = [],
  fromDate = '',
  toDate = ''
}: DownloadWholesaleReportOptions): Promise<void> {
  const dateRangeLabel =
    fromDate && toDate
      ? `${formatDisplayDate(fromDate)} – ${formatDisplayDate(toDate)}`
      : fromDate
      ? `From ${formatDisplayDate(fromDate)}`
      : toDate
      ? `Up to ${formatDisplayDate(toDate)}`
      : 'All Dates';

  const generatedAt = new Date().toLocaleString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const totals = computeWholesaleOrdersTotals(orders);
  const rangePayments = payments.filter((p) =>
    isYmdInRange(getWholesalePaymentYmd(p), fromDate, toDate)
  );

  // Offscreen render host matching A4 width (794px @ 96dpi)
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-10000px';
  host.style.top = '0';
  host.style.width = '794px';
  host.style.backgroundColor = '#ffffff';
  host.style.zIndex = '-1';
  document.body.appendChild(host);

  try {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true
    });

    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();
    const marginX = 10;
    const marginTop = 10;
    const marginBottom = 14;
    const state = { cursorY: marginTop };

    // 1. Header + Wholesaler Profile + KPI Summary
    const headerCanvas = await renderHtmlBlockToCanvas(
      buildHeaderBlockHtml(customer, totals, dateRangeLabel, generatedAt),
      host
    );
    addCanvasBlockToPdf(pdf, headerCanvas, state, pageWidthMm, pageHeightMm, marginX, marginTop, marginBottom);

    // 2. Full Detail Card for Each Order in Selected Range
    for (let i = 0; i < orders.length; i += 1) {
      const orderCanvas = await renderHtmlBlockToCanvas(buildOrderCardHtml(orders[i], i), host);
      addCanvasBlockToPdf(pdf, orderCanvas, state, pageWidthMm, pageHeightMm, marginX, marginTop, marginBottom);
    }

    // 3. Grand Total Summary (+ Payments in Range if any)
    const totalsCanvas = await renderHtmlBlockToCanvas(
      buildGrandTotalBlockHtml(totals, rangePayments, dateRangeLabel),
      host
    );
    addCanvasBlockToPdf(pdf, totalsCanvas, state, pageWidthMm, pageHeightMm, marginX, marginTop, marginBottom);

    // 4. Stamp page numbers and footer on all pages
    const totalPages = pdf.getNumberOfPages();
    for (let pageNum = 1; pageNum <= totalPages; pageNum += 1) {
      pdf.setPage(pageNum);
      pdf.setDrawColor(226, 232, 240);
      pdf.line(marginX, pageHeightMm - 10, pageWidthMm - marginX, pageHeightMm - 10);
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(
        `Korean Skin Food BD  |  Wholesale Report (${dateRangeLabel})`,
        marginX,
        pageHeightMm - 5.5
      );
      pdf.text(
        `Page ${pageNum} of ${totalPages}`,
        pageWidthMm - marginX,
        pageHeightMm - 5.5,
        { align: 'right' }
      );
    }

    const safeName = (customer.businessName || customer.name || customer.id || 'wholesaler')
      .replace(/[^a-zA-Z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40);
    const rangeSlug =
      fromDate || toDate ? `${fromDate || 'start'}_to_${toDate || 'end'}` : 'all_dates';
    const filename = `Wholesale_Orders_${safeName}_${rangeSlug}.pdf`;

    const blob = pdf.output('blob');
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 15000);
  } finally {
    if (host.parentNode) {
      host.parentNode.removeChild(host);
    }
  }
}
