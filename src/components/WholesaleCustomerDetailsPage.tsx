import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { WholesaleCustomer, WholesaleOrder, WholesalePayment } from '../types';
import { wholesaleService, wholesaleLedgerService } from '../services/wholesaleService';
import { wholesaleOrderService } from '../services/wholesaleOrderService';
import { WholesaleCustomerEditModal } from './WholesaleCustomerEditModal';
import { AdminWholesaleOrderModal } from './AdminWholesaleOrderModal';
import { WholesaleLedgerModal } from './WholesaleLedgerModal';
import { useAuth } from '../context/AuthContext';
import {
  Building2,
  ArrowLeft,
  Phone,
  MapPin,
  Globe,
  Facebook,
  Instagram,
  Receipt,
  Wallet,
  AlertCircle,
  CheckCircle2,
  Clock,
  Eye,
  ChevronLeft,
  ChevronRight,
  X,
  CreditCard,
  ShieldAlert,
  Edit,
  Plus,
  Printer,
  Download,
  Calendar,
  FileDown,
  Trash2,
  RefreshCw,
  Loader2,
  AlertTriangle
} from 'lucide-react';
import { wholesaleOrderToOrder } from '../utils/invoicePaper';
import { downloadInvoicePDF, printInvoice } from '../utils/invoicePdf';
import {
  computeWholesaleOrdersTotals,
  downloadWholesaleOrdersReportPdf,
  getWholesaleOrderYmd,
  isYmdInRange,
  parseSafeDate,
  toLocalYmd
} from '../utils/wholesaleReportPdf';

type DatePreset = 'all' | 'today' | '7d' | '30d' | 'month' | 'custom';

function formatSafeDateParts(val: any): { date: string; time: string; full: string } {
  const d = parseSafeDate(val);
  if (!d) return { date: 'N/A', time: '', full: 'N/A' };
  const date = d.toLocaleDateString();
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return { date, time, full: `${date} • ${time}` };
}

export function WholesaleCustomerDetailsPage() {
  const { customerId } = useParams<{ customerId: string }>();
  const navigate = useNavigate();
  const { user, profile, loading: authLoading, isSuperAdmin, isAdmin } = useAuth();

  const [customer, setCustomer] = useState<WholesaleCustomer | null>(null);
  const [orders, setOrders] = useState<WholesaleOrder[]>([]);
  const [payments, setPayments] = useState<WholesalePayment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Modals
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isLedgerModalOpen, setIsLedgerModalOpen] = useState(false);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  // Delete State
  const [deleteWithHistory, setDeleteWithHistory] = useState(false);
  const [deletingCustomer, setDeletingCustomer] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  // Selected Order for Details Modal
  const [selectedOrder, setSelectedOrder] = useState<WholesaleOrder | null>(null);

  // Date Range Filter & PDF Report Export State
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [activePreset, setActivePreset] = useState<DatePreset>('all');
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [reportFeedback, setReportFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Pagination for Order History & Payment History
  const [orderPage, setOrderPage] = useState(1);
  const [paymentPage, setPaymentPage] = useState(1);
  const itemsPerPage = 5;

  // Wait while Firebase auth & user profile snapshot resolve so we never prematurely fail with permission-denied
  const isAuthResolving = authLoading || (Boolean(user) && !profile && !isSuperAdmin);
  const hasAdminAccess = isSuperAdmin || isAdmin;

  const fetchAllCustomerData = useCallback(
    async (showSpinner = true) => {
      if (!customerId) {
        setError('Invalid wholesale customer ID.');
        setLoading(false);
        return;
      }

      if (showSpinner) {
        setLoading(true);
      }
      setError(null);

      try {
        const custData = await wholesaleService.getWholesaleCustomer(customerId);

        if (!custData) {
          setCustomer(null);
          setOrders([]);
          setPayments([]);
          setError('Wholesale customer not found.');
          return;
        }

        const extraIds = custData.userId && custData.userId !== customerId ? [custData.userId] : [];
        const [ordersData, paymentsData] = await Promise.all([
          wholesaleOrderService.getWholesaleOrders(customerId, extraIds).catch((err) => {
            console.warn('[WholesaleCustomerDetails] Orders load notice:', err);
            return [];
          }),
          wholesaleLedgerService.getPayments(customerId, custData.userId).catch((err) => {
            console.warn('[WholesaleCustomerDetails] Payments load notice:', err);
            return [];
          })
        ]);

        setCustomer(custData);
        setOrders(ordersData || []);
        setPayments(paymentsData || []);
      } catch (err: any) {
        console.error('[WholesaleCustomerDetails] Failed to load customer data:', err);
        setError(err?.message || 'Failed to load wholesale customer details. Please try again.');
      } finally {
        setLoading(false);
      }
    },
    [customerId]
  );

  useEffect(() => {
    if (isAuthResolving) return;
    if (!hasAdminAccess) {
      setLoading(false);
      return;
    }
    fetchAllCustomerData(true);
  }, [isAuthResolving, hasAdminAccess, fetchAllCustomerData]);

  // Reset pagination whenever date filter changes
  useEffect(() => {
    setOrderPage(1);
  }, [fromDate, toDate]);

  // Filtered Orders & Range Totals
  const filteredOrders = useMemo(() => {
    return orders.filter((order) => isYmdInRange(getWholesaleOrderYmd(order), fromDate, toDate));
  }, [orders, fromDate, toDate]);

  const filteredTotals = useMemo(() => {
    return computeWholesaleOrdersTotals(filteredOrders);
  }, [filteredOrders]);

  const applyDatePreset = (preset: DatePreset) => {
    setActivePreset(preset);
    setReportFeedback(null);
    const today = new Date();
    const todayStr = toLocalYmd(today);

    if (preset === 'all') {
      setFromDate('');
      setToDate('');
      return;
    }
    if (preset === 'today') {
      setFromDate(todayStr);
      setToDate(todayStr);
      return;
    }
    if (preset === '7d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 6);
      setFromDate(toLocalYmd(start));
      setToDate(todayStr);
      return;
    }
    if (preset === '30d') {
      const start = new Date(today);
      start.setDate(start.getDate() - 29);
      setFromDate(toLocalYmd(start));
      setToDate(todayStr);
      return;
    }
    if (preset === 'month') {
      const start = new Date(today.getFullYear(), today.getMonth(), 1);
      setFromDate(toLocalYmd(start));
      setToDate(todayStr);
    }
  };

  const handleDownloadRangePdf = async () => {
    if (!customer || filteredOrders.length === 0 || downloadingReport) return;
    setDownloadingReport(true);
    setReportFeedback(null);
    try {
      await downloadWholesaleOrdersReportPdf({
        customer,
        orders: filteredOrders,
        payments,
        fromDate,
        toDate
      });
      setReportFeedback({
        type: 'success',
        message: `PDF report downloaded (${filteredOrders.length} order${filteredOrders.length === 1 ? '' : 's'}).`
      });
    } catch (err: any) {
      console.error('[WholesaleCustomerDetails] PDF report export failed:', err);
      setReportFeedback({
        type: 'error',
        message: err?.message || 'Failed to generate PDF report. Please try again.'
      });
    } finally {
      setDownloadingReport(false);
    }
  };

  const handleConfirmDeleteCustomer = async () => {
    if (!customer || deletingCustomer) return;
    setDeletingCustomer(true);
    setDeleteError(null);
    try {
      await wholesaleService.adminDeleteWholesaleCustomer(customer.id, {
        linkedUserId: customer.userId,
        deleteOrdersAndPayments: deleteWithHistory
      });
      setIsDeleteModalOpen(false);
      navigate('/admin/wholesale', { replace: true });
    } catch (err: any) {
      console.error('[WholesaleCustomerDetails] Failed to delete wholesaler:', err);
      setDeleteError(err?.message || 'Failed to delete wholesaler. Please try again.');
    } finally {
      setDeletingCustomer(false);
    }
  };

  if (isAuthResolving || loading) {
    return (
      <div className="flex items-center justify-center p-16 sm:p-20">
        <div className="text-center">
          <div className="w-10 h-10 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin mx-auto mb-4"></div>
          <p className="text-slate-600 font-medium text-sm sm:text-base">Loading wholesale customer profile...</p>
        </div>
      </div>
    );
  }

  if (!hasAdminAccess) {
    return (
      <div className="p-6 sm:p-8 text-center bg-white rounded-2xl shadow-sm border border-slate-100 mt-6 max-w-md mx-auto">
        <ShieldAlert className="w-12 h-12 text-rose-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Access Denied</h2>
        <p className="text-slate-600 text-sm">Only administrators have access to wholesale customer financial records.</p>
      </div>
    );
  }

  if (error || !customer) {
    return (
      <div className="p-6 sm:p-8 text-center bg-white rounded-2xl shadow-sm border border-slate-100 mt-6 max-w-md mx-auto">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Unable to Load Profile</h2>
        <p className="text-slate-600 text-sm mb-6 break-words">{error || 'Customer not found.'}</p>
        <div className="flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => fetchAllCustomerData(true)}
            className="px-4 py-2 bg-slate-900 text-white font-bold text-sm rounded-xl hover:bg-slate-800 transition inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw size={15} /> Retry
          </button>
          <Link
            to="/admin/wholesale"
            className="px-4 py-2 bg-indigo-600 text-white font-bold text-sm rounded-xl hover:bg-indigo-700 transition"
          >
            Back to Wholesale Management
          </Link>
        </div>
      </div>
    );
  }

  const safeStatus = (customer.status || 'active') as 'active' | 'pending' | 'suspended';

  // Overall Financials across all loaded orders / customer record
  const totalWholesaleCost = orders.reduce((sum, o) => sum + Number(o.totalWholesaleCost || 0), 0);
  const totalCODValue = orders.reduce((sum, o) => sum + Number(o.totalCODValue || 0), 0);
  const totalProfit = orders.reduce((sum, o) => sum + Number(o.totalProfit || 0), 0);
  const paymentsSum = payments.reduce((sum, p) => sum + Number(p.amount || 0), 0);
  const totalPaid = Math.max(Number(customer.totalPaid || 0), paymentsSum);
  const totalDue =
    customer.totalDue !== undefined && customer.totalDue !== null
      ? Number(customer.totalDue)
      : customer.currentDue !== undefined && customer.currentDue !== null
      ? Number(customer.currentDue)
      : Math.max(0, totalWholesaleCost - totalPaid);

  const hasDateFilter = Boolean(fromDate || toDate);

  // Pagination slices (orders use filteredOrders)
  const totalOrderPages = Math.ceil(filteredOrders.length / itemsPerPage) || 1;
  const safeOrderPage = Math.min(orderPage, totalOrderPages);
  const paginatedOrders = filteredOrders.slice((safeOrderPage - 1) * itemsPerPage, safeOrderPage * itemsPerPage);

  const totalPaymentPages = Math.ceil(payments.length / itemsPerPage) || 1;
  const paginatedPayments = payments.slice((paymentPage - 1) * itemsPerPage, paymentPage * itemsPerPage);

  return (
    <div className="space-y-4 sm:space-y-6 pb-8 sm:pb-12 w-full max-w-full min-w-0">
      {/* Top Back & Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
        <div className="flex items-start sm:items-center gap-3 min-w-0">
          <Link
            to="/admin/wholesale"
            className="p-2 sm:p-2.5 bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 rounded-xl transition shadow-sm shrink-0 min-h-[40px] min-w-[40px] flex items-center justify-center"
            aria-label="Back to Wholesale Management"
          >
            <ArrowLeft size={18} />
          </Link>

          {(customer.logoUrl || customer.businessLogoUrl) ? (
            <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-white border border-slate-200 p-1.5 shadow-sm overflow-hidden flex items-center justify-center shrink-0">
              <img
                src={customer.logoUrl || customer.businessLogoUrl}
                alt={customer.businessName || customer.name}
                className="w-full h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-11 h-11 sm:w-14 sm:h-14 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0 font-black">
              <Building2 size={22} />
            </div>
          )}

          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg sm:text-2xl font-black text-slate-900 tracking-tight break-words">{customer.name}</h1>
              <span
                className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold border shrink-0 ${
                  safeStatus === 'active'
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                    : safeStatus === 'pending'
                    ? 'bg-amber-50 text-amber-700 border-amber-200'
                    : 'bg-rose-50 text-rose-700 border-rose-200'
                }`}
              >
                {safeStatus === 'active' ? (
                  <CheckCircle2 size={11} className="mr-1 shrink-0" />
                ) : (
                  <Clock size={11} className="mr-1 shrink-0" />
                )}
                {safeStatus.toUpperCase()}
              </span>
            </div>
            <p className="text-slate-500 text-xs sm:text-sm font-medium mt-0.5 break-words">
              {customer.businessName || customer.pageName || 'Independent Wholesaler'}
            </p>
            <div className="flex items-center gap-1.5 mt-1 sm:hidden">
              <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider shrink-0">ID:</span>
              <code className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded text-[10px] font-mono break-all">
                {customer.id}
              </code>
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-2 sm:gap-2.5 w-full lg:w-auto">
          <div className="hidden sm:flex items-center gap-2 min-w-0">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider shrink-0">ID:</span>
            <code className="px-2.5 py-1 bg-slate-100 text-slate-700 rounded-lg text-xs font-mono break-all">
              {customer.id}
            </code>
          </div>
          <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setIsOrderModalOpen(true)}
              className="col-span-2 sm:col-span-1 px-3.5 py-2.5 sm:py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[40px]"
            >
              <Plus size={15} className="shrink-0" />
              <span>Create Order</span>
            </button>
            <button
              type="button"
              onClick={() => setIsEditModalOpen(true)}
              className="px-3 py-2.5 sm:py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[40px]"
            >
              <Edit size={14} className="shrink-0" />
              <span>Edit Profile</span>
            </button>
            <button
              type="button"
              onClick={() => setIsLedgerModalOpen(true)}
              className="px-3 py-2.5 sm:py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[40px]"
            >
              <Wallet size={14} className="shrink-0" />
              <span>Ledger</span>
            </button>
            {isSuperAdmin && (
              <button
                type="button"
                onClick={() => {
                  setDeleteError(null);
                  setDeleteWithHistory(false);
                  setIsDeleteModalOpen(true);
                }}
                className="col-span-2 sm:col-span-1 px-3 py-2.5 sm:py-2 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer min-h-[40px]"
              >
                <Trash2 size={14} className="shrink-0" />
                <span>Delete Wholesaler</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Customer Info Card */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 shadow-sm grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
        <div className="space-y-2.5 min-w-0">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Contact Information</h3>
          <div className="flex flex-wrap items-center gap-2 text-slate-700 font-medium text-sm min-w-0">
            <Phone size={15} className="text-indigo-600 shrink-0" />
            <span className="break-all">{customer.phone || 'Not provided'}</span>
            {customer.altPhone && <span className="text-slate-400 text-xs break-all">(Alt: {customer.altPhone})</span>}
          </div>
          {customer.email && (
            <div className="flex items-start gap-2 text-slate-700 font-medium text-sm min-w-0">
              <Building2 size={15} className="text-indigo-600 shrink-0 mt-0.5" />
              <span className="break-all">{customer.email}</span>
            </div>
          )}
        </div>

        <div className="space-y-2.5 min-w-0">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Business & Location</h3>
          <div className="flex items-start gap-2 text-slate-700 font-medium text-sm min-w-0">
            <Building2 size={15} className="text-indigo-600 shrink-0 mt-0.5" />
            <span className="break-words">
              {customer.businessName || 'N/A'} {customer.pageName ? `(${customer.pageName})` : ''}
            </span>
          </div>
          <div className="flex items-start gap-2 text-slate-700 font-medium text-sm min-w-0">
            <MapPin size={15} className="text-indigo-600 shrink-0 mt-0.5" />
            <span className="break-words">{customer.location || customer.businessAddress || 'Location not specified'}</span>
          </div>
        </div>

        <div className="space-y-2.5 min-w-0">
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-wider">Social Channels</h3>
          <div className="flex flex-wrap gap-2">
            {customer.facebookPageUrl && (
              <a
                href={customer.facebookPageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-50 text-blue-700 hover:bg-blue-100 text-xs font-bold rounded-lg transition"
              >
                <Facebook size={14} /> Facebook Page
              </a>
            )}
            {customer.instagramUrl && (
              <a
                href={customer.instagramUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-pink-50 text-pink-700 hover:bg-pink-100 text-xs font-bold rounded-lg transition"
              >
                <Instagram size={14} /> Instagram
              </a>
            )}
            {customer.websiteUrl && (
              <a
                href={customer.websiteUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 text-xs font-bold rounded-lg transition"
              >
                <Globe size={14} /> Website
              </a>
            )}
            {!customer.facebookPageUrl && !customer.instagramUrl && !customer.websiteUrl && (
              <span className="text-xs sm:text-sm text-slate-400 font-medium italic">No social links registered</span>
            )}
          </div>
        </div>
      </div>

      {/* Overall Financial Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-4">
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-slate-400 uppercase tracking-wider block mb-1 truncate">
            Total Orders
          </span>
          <div className="text-lg sm:text-2xl font-black text-slate-900 tabular-nums break-words">{orders.length}</div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-indigo-600 uppercase tracking-wider block mb-1 truncate">
            Wholesale Cost
          </span>
          <div className="text-lg sm:text-2xl font-black text-indigo-900 tabular-nums break-words">
            ৳{totalWholesaleCost.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-emerald-600 uppercase tracking-wider block mb-1 truncate">
            COD / Selling
          </span>
          <div className="text-lg sm:text-2xl font-black text-emerald-900 tabular-nums break-words">
            ৳{totalCODValue.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-teal-600 uppercase tracking-wider block mb-1 truncate">
            Total Profit
          </span>
          <div className="text-lg sm:text-2xl font-black text-teal-700 tabular-nums break-words">
            ৳{totalProfit.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-blue-600 uppercase tracking-wider block mb-1 truncate">
            Total Paid
          </span>
          <div className="text-lg sm:text-2xl font-black text-blue-700 tabular-nums break-words">
            ৳{totalPaid.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-rose-200 shadow-sm bg-rose-50/30 min-w-0">
          <span className="text-[10px] sm:text-xs font-bold text-rose-600 uppercase tracking-wider block mb-1 truncate">
            Current Due
          </span>
          <div className="text-lg sm:text-2xl font-black text-rose-700 tabular-nums break-words">
            ৳{totalDue.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Order History Section + Date-Range Filter & PDF Report Export */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        {/* Header Row */}
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-indigo-50 text-indigo-600 rounded-xl flex items-center justify-center shrink-0">
              <Receipt size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 truncate">Wholesale Order History</h2>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                Filter orders by date range and download full order details PDF with totals
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-indigo-50 text-indigo-700 text-xs font-bold rounded-full border border-indigo-200 shrink-0">
            {hasDateFilter ? `${filteredOrders.length} of ${orders.length} Orders` : `${orders.length} Orders`}
          </span>
        </div>

        {/* Date Range Picker & PDF Download Toolbar */}
        <div className="p-3.5 sm:p-5 border-b border-slate-200 bg-white space-y-3">
          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 uppercase tracking-wider mr-1">
              <Calendar size={13} className="text-indigo-600 shrink-0" />
              Range:
            </span>
            {(
              [
                { key: 'all', label: 'All Time' },
                { key: 'today', label: 'Today' },
                { key: '7d', label: 'Last 7 Days' },
                { key: '30d', label: 'Last 30 Days' },
                { key: 'month', label: 'This Month' }
              ] as const
            ).map((preset) => (
              <button
                key={preset.key}
                type="button"
                onClick={() => applyDatePreset(preset.key)}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                  activePreset === preset.key
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>

          {/* Date Inputs + Download PDF Button */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-12 gap-2.5 items-end">
            <div className="lg:col-span-3 min-w-0">
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                From Date
              </label>
              <input
                type="date"
                value={fromDate}
                max={toDate || undefined}
                onChange={(e) => {
                  setFromDate(e.target.value);
                  setActivePreset(e.target.value || toDate ? 'custom' : 'all');
                  setReportFeedback(null);
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              />
            </div>

            <div className="lg:col-span-3 min-w-0">
              <label className="block text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1">
                To Date
              </label>
              <input
                type="date"
                value={toDate}
                min={fromDate || undefined}
                onChange={(e) => {
                  setToDate(e.target.value);
                  setActivePreset(fromDate || e.target.value ? 'custom' : 'all');
                  setReportFeedback(null);
                }}
                className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs sm:text-sm font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500 min-h-[40px]"
              />
            </div>

            <div className="sm:col-span-2 lg:col-span-6 flex flex-wrap items-center gap-2 lg:justify-end">
              {hasDateFilter && (
                <button
                  type="button"
                  onClick={() => applyDatePreset('all')}
                  className="px-3 py-2 bg-white hover:bg-slate-50 text-slate-600 border border-slate-200 rounded-xl text-xs font-bold transition min-h-[40px] cursor-pointer"
                >
                  Clear Filter
                </button>
              )}
              <button
                type="button"
                onClick={handleDownloadRangePdf}
                disabled={filteredOrders.length === 0 || downloadingReport}
                className="flex-1 sm:flex-none px-4 py-2 bg-[#C81E78] hover:bg-[#a91764] disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs sm:text-sm font-bold rounded-xl transition flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:cursor-not-allowed min-h-[40px]"
              >
                {downloadingReport ? (
                  <>
                    <Loader2 size={15} className="animate-spin shrink-0" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <FileDown size={16} className="shrink-0" />
                    <span>Download Order Report PDF ({filteredOrders.length})</span>
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Inline Report Feedback */}
          {reportFeedback && (
            <div
              className={`px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between gap-2 border ${
                reportFeedback.type === 'success'
                  ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                  : 'bg-rose-50 text-rose-700 border-rose-200'
              }`}
            >
              <span className="break-words">{reportFeedback.message}</span>
              <button
                type="button"
                onClick={() => setReportFeedback(null)}
                className="p-0.5 hover:opacity-75 cursor-pointer shrink-0"
                aria-label="Dismiss message"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Selected Range Live Totals Strip */}
          {filteredOrders.length > 0 && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 bg-slate-50 border border-slate-200/80 rounded-xl p-2.5 sm:p-3 text-xs">
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-slate-400 uppercase block truncate">
                  {hasDateFilter ? 'Range Orders / Units' : 'All Orders / Units'}
                </span>
                <span className="font-black text-slate-900 tabular-nums break-words">
                  {filteredTotals.orderCount} ({filteredTotals.totalUnits} pcs)
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-indigo-600 uppercase block truncate">Range Wholesale</span>
                <span className="font-black text-indigo-900 tabular-nums break-words">
                  ৳{filteredTotals.totalWholesaleCost.toLocaleString()}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-emerald-600 uppercase block truncate">Range COD Value</span>
                <span className="font-black text-emerald-800 tabular-nums break-words">
                  ৳{filteredTotals.totalCODValue.toLocaleString()}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-teal-600 uppercase block truncate">Range Profit</span>
                <span className="font-black text-teal-700 tabular-nums break-words">
                  ৳{filteredTotals.totalProfit.toLocaleString()}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-blue-600 uppercase block truncate">Range Paid</span>
                <span className="font-black text-blue-700 tabular-nums break-words">
                  ৳{filteredTotals.totalPaid.toLocaleString()}
                </span>
              </div>
              <div className="min-w-0">
                <span className="text-[10px] font-bold text-rose-600 uppercase block truncate">Range Due</span>
                <span className="font-black text-rose-700 tabular-nums break-words">
                  ৳{filteredTotals.totalDue.toLocaleString()}
                </span>
              </div>
            </div>
          )}
        </div>

        {/* Mobile & Tablet Order Cards (< lg) */}
        <div className="lg:hidden p-3 sm:p-4 bg-slate-100/70 space-y-3.5">
          {filteredOrders.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500 font-medium bg-white border border-slate-200 rounded-2xl space-y-2">
              <p>
                {hasDateFilter
                  ? 'No wholesale orders found in the selected date range.'
                  : 'No wholesale orders found for this customer.'}
              </p>
              {hasDateFilter && (
                <button
                  type="button"
                  onClick={() => applyDatePreset('all')}
                  className="px-3.5 py-1.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg border border-indigo-200 cursor-pointer"
                >
                  Show All Orders
                </button>
              )}
            </div>
          ) : (
            paginatedOrders.map((order) => {
              const items = Array.isArray(order.items) ? order.items : [];
              const totalQty = items.reduce((s, i) => s + Number(i?.quantity || 0), 0);
              const firstProdName = items[0]?.productName || 'Product';
              const moreCount = items.length > 1 ? ` +${items.length - 1} more` : '';
              const dateInfo = formatSafeDateParts((order as any).orderDate || order.createdAt);
              const checkoutType = order.checkoutInfo?.checkoutType || 'COD';
              const orderStatus = order.status || 'pending';

              return (
                <div key={order.id} className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-3">
                  {/* Top Row: Order ID, Date & Status */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="font-mono font-bold text-indigo-600 text-sm block break-all">
                        #{order.orderNumber || order.id.slice(0, 8)}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 block mt-0.5">{dateInfo.full}</span>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 flex-wrap justify-end">
                      <span className="px-2 py-0.5 bg-slate-100 text-slate-700 text-[10px] font-bold rounded border border-slate-200">
                        {checkoutType}
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold border capitalize ${
                          orderStatus === 'delivered'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : orderStatus === 'cancelled'
                            ? 'bg-rose-50 text-rose-700 border-rose-200'
                            : 'bg-amber-50 text-amber-700 border-amber-200'
                        }`}
                      >
                        {orderStatus}
                      </span>
                    </div>
                  </div>

                  {/* Product summary */}
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 text-sm break-words">
                      {firstProdName}
                      {moreCount}
                    </div>
                    <div className="text-xs text-slate-500 font-medium">Qty: {totalQty} units</div>
                  </div>

                  {/* Financial grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50 border border-slate-100 rounded-xl p-2.5 text-xs">
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase text-slate-400 block">Wholesale</span>
                      <span className="font-black text-slate-800 tabular-nums break-words">
                        ৳{Number(order.totalWholesaleCost || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase text-emerald-600/80 block">COD Value</span>
                      <span className="font-black text-emerald-700 tabular-nums break-words">
                        ৳{Number(order.totalCODValue || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase text-teal-600/80 block">Profit</span>
                      <span className="font-black text-teal-700 tabular-nums break-words">
                        ৳{Number(order.totalProfit || 0).toLocaleString()}
                      </span>
                    </div>
                    <div className="min-w-0">
                      <span className="text-[10px] font-bold uppercase text-blue-600/80 block">Paid / Due</span>
                      <span className="font-black text-blue-700 tabular-nums block break-words">
                        ৳{Number(order.paidAmount || 0).toLocaleString()}
                      </span>
                      <span className="font-bold text-rose-600 text-[11px] tabular-nums block break-words">
                        Due: ৳{Number(order.dueAmount || 0).toLocaleString()}
                      </span>
                    </div>
                  </div>

                  {/* Action button */}
                  <button
                    type="button"
                    onClick={() => setSelectedOrder(order)}
                    className="w-full py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200 transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                  >
                    <Eye size={14} /> View Order Details & Invoice
                  </button>
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Order Table (>= lg) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50/50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500 tracking-wider">
                <th className="p-4">Order ID</th>
                <th className="p-4">Date</th>
                <th className="p-4">Products & Qty</th>
                <th className="p-4 text-right">Wholesale Cost</th>
                <th className="p-4 text-right">COD Value</th>
                <th className="p-4 text-right">Profit</th>
                <th className="p-4 text-right">Paid / Due</th>
                <th className="p-4 text-center">Type</th>
                <th className="p-4 text-center">Status</th>
                <th className="p-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={10} className="p-12 text-center text-slate-500 font-medium">
                    <p>
                      {hasDateFilter
                        ? 'No wholesale orders found in the selected date range.'
                        : 'No wholesale orders found for this customer.'}
                    </p>
                    {hasDateFilter && (
                      <button
                        type="button"
                        onClick={() => applyDatePreset('all')}
                        className="mt-2 px-3.5 py-1.5 bg-indigo-50 text-indigo-700 font-bold text-xs rounded-lg border border-indigo-200 cursor-pointer"
                      >
                        Show All Orders
                      </button>
                    )}
                  </td>
                </tr>
              ) : (
                paginatedOrders.map((order) => {
                  const items = Array.isArray(order.items) ? order.items : [];
                  const totalQty = items.reduce((s, i) => s + Number(i?.quantity || 0), 0);
                  const firstProdName = items[0]?.productName || 'Product';
                  const moreCount = items.length > 1 ? ` +${items.length - 1} more` : '';
                  const dateInfo = formatSafeDateParts((order as any).orderDate || order.createdAt);
                  const checkoutType = order.checkoutInfo?.checkoutType || 'COD';
                  const orderStatus = order.status || 'pending';

                  return (
                    <tr key={order.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="p-4 font-mono font-bold text-indigo-600 text-sm">
                        {order.orderNumber || order.id.slice(0, 8)}
                      </td>
                      <td className="p-4 text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {dateInfo.date} {dateInfo.time}
                      </td>
                      <td className="p-4">
                        <div className="font-bold text-slate-900 text-sm">
                          {firstProdName}
                          {moreCount}
                        </div>
                        <div className="text-xs text-slate-500 font-medium">Qty: {totalQty} units</div>
                      </td>
                      <td className="p-4 text-right font-black text-slate-800">
                        ৳{Number(order.totalWholesaleCost || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-right font-black text-emerald-700">
                        ৳{Number(order.totalCODValue || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-right font-black text-teal-700">
                        ৳{Number(order.totalProfit || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-right">
                        <div className="font-black text-blue-700 text-sm">
                          ৳{Number(order.paidAmount || 0).toLocaleString()}
                        </div>
                        <div className="font-bold text-rose-600 text-xs">
                          Due: ৳{Number(order.dueAmount || 0).toLocaleString()}
                        </div>
                      </td>
                      <td className="p-4 text-center">
                        <span className="px-2 py-1 bg-slate-100 text-slate-700 text-xs font-bold rounded border border-slate-200">
                          {checkoutType}
                        </span>
                      </td>
                      <td className="p-4 text-center">
                        <span
                          className={`px-2.5 py-1 rounded-full text-xs font-bold border ${
                            orderStatus === 'delivered'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : orderStatus === 'cancelled'
                              ? 'bg-rose-50 text-rose-700 border-rose-200'
                              : 'bg-amber-50 text-amber-700 border-amber-200'
                          }`}
                        >
                          {orderStatus}
                        </span>
                      </td>
                      <td className="p-4 text-right">
                        <button
                          type="button"
                          onClick={() => setSelectedOrder(order)}
                          className="px-3 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-200 transition inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Eye size={14} /> Details
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Order Pagination */}
        {totalOrderPages > 1 && (
          <div className="p-3.5 sm:p-4 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50">
            <span className="text-xs font-bold text-slate-500">
              Page {safeOrderPage} of {totalOrderPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setOrderPage((p) => Math.max(p - 1, 1))}
                disabled={safeOrderPage === 1}
                className="p-2 border border-slate-200 rounded-lg bg-white text-slate-700 disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setOrderPage((p) => Math.min(p + 1, totalOrderPages))}
                disabled={safeOrderPage === totalOrderPages}
                className="p-2 border border-slate-200 rounded-lg bg-white text-slate-700 disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Payment History Section */}
      <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 sm:p-6 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <div className="w-8 h-8 sm:w-9 sm:h-9 bg-emerald-50 text-emerald-600 rounded-xl flex items-center justify-center shrink-0">
              <CreditCard size={17} />
            </div>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black text-slate-900 truncate">Wholesale Payment History</h2>
              <p className="text-[11px] sm:text-xs font-medium text-slate-500">
                Recorded payments and ledger settlements
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 bg-emerald-50 text-emerald-700 text-xs font-bold rounded-full border border-emerald-200 shrink-0">
            {payments.length} Payments
          </span>
        </div>

        {/* Mobile Payment Cards (< md) */}
        <div className="md:hidden p-3 sm:p-4 bg-slate-100/70 space-y-3.5">
          {payments.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 font-medium bg-white border border-slate-200 rounded-2xl">
              No payment records found for this wholesaler.
            </div>
          ) : (
            paginatedPayments.map((payment) => {
              const pDate = formatSafeDateParts(payment.createdAt);
              return (
                <div key={payment.id} className="bg-white border border-slate-200/90 rounded-2xl p-3.5 sm:p-4 shadow-sm space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-emerald-600 text-base tabular-nums">
                      ৳{Number(payment.amount || 0).toLocaleString()}
                    </span>
                    <span className="px-2.5 py-0.5 bg-slate-100 text-slate-700 text-[11px] font-bold rounded-lg border border-slate-200 shrink-0">
                      {payment.paymentMethod || 'Cash'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
                    <span className="font-semibold text-slate-500">{pDate.full}</span>
                    <span className="text-slate-600 font-semibold">By: {payment.createdBy || 'Admin'}</span>
                  </div>
                  <div className="text-xs font-mono font-bold text-indigo-600 break-all">
                    Ref: {payment.reference || payment.orderId || 'General Deposit'}
                  </div>
                  {payment.note && (
                    <p className="text-xs text-slate-500 italic break-words bg-slate-50 px-2.5 py-1.5 rounded-lg border border-slate-100">
                      {payment.note}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Payment Table (>= md) */}
        <div className="hidden md:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50/50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500 tracking-wider">
                <th className="p-4">Date</th>
                <th className="p-4">Amount</th>
                <th className="p-4">Method</th>
                <th className="p-4">Reference / Order ID</th>
                <th className="p-4">Recorded By</th>
                <th className="p-4">Note</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} className="p-12 text-center text-slate-500 font-medium">
                    No payment records found for this wholesaler.
                  </td>
                </tr>
              ) : (
                paginatedPayments.map((payment) => {
                  const pDate = formatSafeDateParts(payment.createdAt);
                  return (
                    <tr key={payment.id} className="hover:bg-slate-50/50 transition-colors">
                      <td className="p-4 text-xs font-semibold text-slate-600">
                        {pDate.date} {pDate.time}
                      </td>
                      <td className="p-4 font-black text-emerald-600 text-base">
                        ৳{Number(payment.amount || 0).toLocaleString()}
                      </td>
                      <td className="p-4">
                        <span className="px-2.5 py-1 bg-slate-100 text-slate-700 text-xs font-bold rounded-lg border border-slate-200">
                          {payment.paymentMethod || 'Cash'}
                        </span>
                      </td>
                      <td className="p-4 font-mono text-xs font-bold text-indigo-600">
                        {payment.reference || payment.orderId || 'General Deposit'}
                      </td>
                      <td className="p-4 text-xs font-semibold text-slate-700">{payment.createdBy || 'Admin'}</td>
                      <td className="p-4 text-xs text-slate-500 italic max-w-xs truncate">
                        {payment.note || 'No note provided'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Payment Pagination */}
        {totalPaymentPages > 1 && (
          <div className="p-3.5 sm:p-4 border-t border-slate-100 flex items-center justify-between gap-2 bg-slate-50">
            <span className="text-xs font-bold text-slate-500">
              Page {paymentPage} of {totalPaymentPages}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setPaymentPage((p) => Math.max(p - 1, 1))}
                disabled={paymentPage === 1}
                className="p-2 border border-slate-200 rounded-lg bg-white text-slate-700 disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => setPaymentPage((p) => Math.min(p + 1, totalPaymentPages))}
                disabled={paymentPage === totalPaymentPages}
                className="p-2 border border-slate-200 rounded-lg bg-white text-slate-700 disabled:opacity-50 transition cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Order Details Modal */}
      {selectedOrder && (
        <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden my-auto">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-3 p-4 sm:p-6 border-b border-slate-100 bg-slate-50">
              <div className="min-w-0 flex-1">
                <h3 className="text-base sm:text-xl font-black text-slate-900 flex items-center gap-2 break-all">
                  <Receipt className="text-indigo-600 shrink-0" size={18} />
                  <span>Order #{selectedOrder.orderNumber || selectedOrder.id}</span>
                </h3>
                <p className="text-[11px] sm:text-xs font-semibold text-slate-500 mt-1 break-words">
                  Placed on {formatSafeDateParts((selectedOrder as any).orderDate || selectedOrder.createdAt).full} •
                  Status: <span className="uppercase text-indigo-600 font-bold">{selectedOrder.status || 'pending'}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="p-2 hover:bg-slate-200 rounded-full transition cursor-pointer shrink-0"
              >
                <X size={20} className="text-slate-500" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
              {/* Products — Mobile Cards (< sm) + Desktop Table (>= sm) */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 sm:mb-3">
                  Order Items & Pricing
                </h4>
                {/* Mobile Item Cards */}
                <div className="sm:hidden space-y-2.5">
                  {(Array.isArray(selectedOrder.items) ? selectedOrder.items : []).map((item, idx) => (
                    <div key={idx} className="p-3 space-y-2 bg-white border border-slate-200 rounded-xl shadow-xs">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="font-bold text-slate-900 text-sm break-words">{item.productName}</div>
                          {item.sku && <div className="text-[11px] text-slate-400 font-mono break-all">SKU: {item.sku}</div>}
                        </div>
                        <span className="px-2 py-0.5 bg-slate-100 text-slate-700 rounded-md text-xs font-bold shrink-0">
                          ×{item.quantity}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 bg-slate-50 rounded-lg p-2 text-xs">
                        <div className="min-w-0">
                          <span className="text-[10px] text-slate-400 font-bold block">Wholesale</span>
                          <span className="font-bold text-slate-800 tabular-nums">
                            ৳{Number(item.wholesaleUnitPrice || item.wholesaleCost || 0).toLocaleString()}
                          </span>
                        </div>
                        <div className="min-w-0">
                          <span className="text-[10px] text-emerald-600 font-bold block">COD Price</span>
                          <span className="font-bold text-emerald-700 tabular-nums">
                            ৳{Number(item.CODUnitPrice || item.CODValue || 0).toLocaleString()}
                          </span>
                        </div>
                        <div className="min-w-0 text-right">
                          <span className="text-[10px] text-teal-600 font-bold block">Profit</span>
                          <span className="font-bold text-teal-700 tabular-nums">
                            ৳{Number(item.profit || 0).toLocaleString()}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop Table */}
                <div className="hidden sm:block border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-left text-sm">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold uppercase text-slate-500">
                        <th className="p-3">Product</th>
                        <th className="p-3 text-center">Qty</th>
                        <th className="p-3 text-right">Wholesale Price</th>
                        <th className="p-3 text-right">COD Price</th>
                        <th className="p-3 text-right">Profit</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {(Array.isArray(selectedOrder.items) ? selectedOrder.items : []).map((item, idx) => (
                        <tr key={idx} className="hover:bg-slate-50/50">
                          <td className="p-3">
                            <div className="font-bold text-slate-900">{item.productName}</div>
                            {item.sku && <div className="text-xs text-slate-400 font-mono">SKU: {item.sku}</div>}
                          </td>
                          <td className="p-3 text-center font-bold text-slate-700">{item.quantity}</td>
                          <td className="p-3 text-right font-medium text-slate-700">
                            ৳{Number(item.wholesaleUnitPrice || item.wholesaleCost || 0).toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-bold text-emerald-700">
                            ৳{Number(item.CODUnitPrice || item.CODValue || 0).toLocaleString()}
                          </td>
                          <td className="p-3 text-right font-bold text-teal-700">
                            ৳{Number(item.profit || 0).toLocaleString()}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Checkout / Delivery Information */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 sm:mb-3">
                  Checkout & Delivery Information
                </h4>
                <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-xl space-y-2.5 text-xs sm:text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-500">Checkout Type:</span>
                    <span className="font-black text-indigo-700 px-2.5 py-0.5 bg-indigo-50 border border-indigo-200 rounded-lg">
                      {selectedOrder.checkoutInfo?.checkoutType || 'COD'}
                    </span>
                  </div>
                  {(selectedOrder.checkoutInfo?.checkoutType || 'COD') === 'COD' ? (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500">Delivery Name:</span>
                        <span className="font-semibold text-slate-800 break-words">
                          {(selectedOrder.checkoutInfo as any)?.deliveryName || 'N/A'}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500">Delivery Phone:</span>
                        <span className="font-semibold text-slate-800 break-all">
                          {(selectedOrder.checkoutInfo as any)?.deliveryPhone || 'N/A'}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500 shrink-0">Delivery Address:</span>
                        <span className="font-semibold text-slate-800 sm:text-right break-words max-w-full sm:max-w-md">
                          {(selectedOrder.checkoutInfo as any)?.deliveryAddress || 'N/A'}
                        </span>
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500">Parcel ID / Tracking:</span>
                        <span className="font-mono font-bold text-purple-700 break-all">
                          {(selectedOrder.checkoutInfo as any)?.parcelId || 'N/A'}
                        </span>
                      </div>
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500">Velouria ID / Reference:</span>
                        <span className="font-mono font-bold text-slate-800 break-all">
                          {(selectedOrder.checkoutInfo as any)?.velouriaId || 'N/A'}
                        </span>
                      </div>
                      {(selectedOrder.checkoutInfo as any)?.courier && (
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                          <span className="font-bold text-slate-500">Courier Partner:</span>
                          <span className="font-semibold text-slate-800 break-words">
                            {(selectedOrder.checkoutInfo as any).courier}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-0.5 sm:gap-2">
                        <span className="font-bold text-slate-500">Customer Name on Parcel:</span>
                        <span className="font-semibold text-slate-800 break-words">
                          {(selectedOrder.checkoutInfo as any)?.deliveryName || 'N/A'}
                        </span>
                      </div>
                    </>
                  )}
                  {selectedOrder.checkoutInfo?.orderNote && (
                    <div className="pt-2 border-t border-slate-200 mt-2">
                      <span className="font-bold text-slate-500 block mb-1">Order Note:</span>
                      <p className="text-slate-700 italic bg-white p-2.5 rounded-lg border border-slate-200 text-xs break-words">
                        {selectedOrder.checkoutInfo.orderNote}
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Financial Breakdown */}
              <div>
                <h4 className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2.5 sm:mb-3">
                  Financial Breakdown
                </h4>
                <div className="grid grid-cols-2 md:grid-cols-5 gap-2.5 sm:gap-3">
                  <div className="p-2.5 sm:p-3 bg-indigo-50/50 border border-indigo-200 rounded-xl text-center min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold text-indigo-600 block mb-0.5">Wholesale Cost</span>
                    <span className="font-black text-indigo-900 text-base sm:text-lg tabular-nums break-words">
                      ৳{Number(selectedOrder.totalWholesaleCost || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2.5 sm:p-3 bg-emerald-50/50 border border-emerald-200 rounded-xl text-center min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold text-emerald-600 block mb-0.5">COD Value</span>
                    <span className="font-black text-emerald-900 text-base sm:text-lg tabular-nums break-words">
                      ৳{Number(selectedOrder.totalCODValue || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2.5 sm:p-3 bg-teal-50/50 border border-teal-200 rounded-xl text-center min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold text-teal-600 block mb-0.5">Total Profit</span>
                    <span className="font-black text-teal-900 text-base sm:text-lg tabular-nums break-words">
                      ৳{Number(selectedOrder.totalProfit || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="p-2.5 sm:p-3 bg-blue-50/50 border border-blue-200 rounded-xl text-center min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold text-blue-600 block mb-0.5">Paid</span>
                    <span className="font-black text-blue-900 text-base sm:text-lg tabular-nums break-words">
                      ৳{Number(selectedOrder.paidAmount || 0).toLocaleString()}
                    </span>
                  </div>
                  <div className="col-span-2 md:col-span-1 p-2.5 sm:p-3 bg-rose-50/50 border border-rose-200 rounded-xl text-center min-w-0">
                    <span className="text-[11px] sm:text-xs font-bold text-rose-600 block mb-0.5">Due</span>
                    <span className="font-black text-rose-900 text-base sm:text-lg tabular-nums break-words">
                      ৳{Number(selectedOrder.dueAmount || 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-3.5 sm:p-4 border-t border-slate-100 bg-slate-50 grid grid-cols-2 sm:flex sm:flex-wrap items-center sm:justify-end gap-2">
              <button
                type="button"
                onClick={() => printInvoice(wholesaleOrderToOrder(selectedOrder))}
                className="px-3 sm:px-4 py-2.5 sm:py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold rounded-xl transition text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer size={14} className="shrink-0" />
                <span>Print Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => downloadInvoicePDF(wholesaleOrderToOrder(selectedOrder))}
                className="px-3 sm:px-4 py-2.5 sm:py-2 bg-pink-50 border border-pink-200 hover:bg-pink-100 text-[#C81E78] font-bold rounded-xl transition text-xs flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download size={14} className="shrink-0" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => setSelectedOrder(null)}
                className="col-span-2 sm:col-span-1 px-5 py-2.5 sm:py-2 bg-slate-900 text-white font-bold rounded-xl hover:bg-slate-800 transition text-sm cursor-pointer"
              >
                Close Details
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Wholesaler Confirmation Modal */}
      {isDeleteModalOpen && customer && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 z-50 overflow-y-auto">
          <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl overflow-hidden my-auto border border-slate-200">
            <div className="p-4 sm:p-5 bg-rose-50 border-b border-rose-100 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                  <AlertTriangle size={20} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base sm:text-lg font-black text-slate-900">Delete Wholesaler?</h3>
                  <p className="text-xs text-rose-700 font-semibold mt-0.5">This action cannot be undone.</p>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingCustomer}
                onClick={() => setIsDeleteModalOpen(false)}
                className="p-1.5 hover:bg-rose-100 rounded-full text-slate-500 transition cursor-pointer shrink-0 disabled:opacity-50"
              >
                <X size={18} />
              </button>
            </div>

            <div className="p-4 sm:p-5 space-y-4 text-sm">
              <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1">
                <div className="font-black text-slate-900 break-words">{customer.name}</div>
                <div className="text-xs font-semibold text-slate-600 break-words">
                  {customer.businessName || customer.pageName || 'Independent Wholesaler'}
                </div>
                {customer.phone && <div className="text-xs text-slate-500 font-mono break-all">{customer.phone}</div>}
                <div className="pt-1.5 flex flex-wrap gap-2 text-[11px] font-bold">
                  <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-700">
                    {orders.length} Order{orders.length === 1 ? '' : 's'}
                  </span>
                  <span className="px-2 py-0.5 bg-white border border-slate-200 rounded-md text-slate-700">
                    {payments.length} Payment{payments.length === 1 ? '' : 's'}
                  </span>
                </div>
              </div>

              {totalDue > 0 && (
                <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-800 font-semibold flex items-start gap-2">
                  <AlertCircle size={15} className="text-amber-600 shrink-0 mt-0.5" />
                  <span>
                    Warning: This wholesaler currently has an unpaid balance of{' '}
                    <strong className="font-black">৳{totalDue.toLocaleString()}</strong>.
                  </span>
                </div>
              )}

              <p className="text-xs text-slate-600 leading-relaxed">
                Deleting this wholesaler will remove their profile from Wholesale Management and revoke their wholesale
                portal access.
              </p>

              {(orders.length > 0 || payments.length > 0) && (
                <label className="flex items-start gap-2.5 p-3 bg-rose-50/60 border border-rose-200 rounded-xl cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={deleteWithHistory}
                    onChange={(e) => setDeleteWithHistory(e.target.checked)}
                    disabled={deletingCustomer}
                    className="mt-0.5 w-4 h-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500 shrink-0"
                  />
                  <span className="text-xs text-slate-700 leading-snug">
                    <strong className="text-rose-700 block mb-0.5">
                      Also permanently delete all {orders.length} order{orders.length === 1 ? '' : 's'} &{' '}
                      {payments.length} payment record{payments.length === 1 ? '' : 's'}
                    </strong>
                    Leave unchecked to keep historical orders and ledger records for accounting.
                  </span>
                </label>
              )}

              {deleteError && (
                <div className="p-2.5 bg-rose-50 border border-rose-200 text-rose-700 text-xs font-bold rounded-xl break-words">
                  {deleteError}
                </div>
              )}
            </div>

            <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-slate-100 grid grid-cols-2 sm:flex sm:justify-end gap-2">
              <button
                type="button"
                disabled={deletingCustomer}
                onClick={() => setIsDeleteModalOpen(false)}
                className="px-4 py-2.5 sm:py-2 bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold text-xs sm:text-sm rounded-xl transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingCustomer}
                onClick={handleConfirmDeleteCustomer}
                className="px-4 py-2.5 sm:py-2 bg-rose-600 hover:bg-rose-700 text-white font-bold text-xs sm:text-sm rounded-xl transition flex items-center justify-center gap-1.5 shadow-sm cursor-pointer disabled:opacity-60"
              >
                {deletingCustomer ? (
                  <>
                    <Loader2 size={15} className="animate-spin shrink-0" />
                    <span>Deleting...</span>
                  </>
                ) : (
                  <>
                    <Trash2 size={15} className="shrink-0" />
                    <span>Confirm Delete</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Edit Customer Profile Modal */}
      {isEditModalOpen && customer && (
        <WholesaleCustomerEditModal
          isOpen={isEditModalOpen}
          customer={customer}
          onClose={() => setIsEditModalOpen(false)}
          onCustomerUpdated={(updated) => {
            setCustomer(updated);
            fetchAllCustomerData(false);
          }}
        />
      )}

      {/* Create Wholesale Order Modal */}
      {isOrderModalOpen && customer && (
        <AdminWholesaleOrderModal
          isOpen={isOrderModalOpen}
          initialCustomer={customer}
          onClose={() => setIsOrderModalOpen(false)}
          onOrderCreated={() => {
            fetchAllCustomerData(false);
          }}
        />
      )}

      {/* Wholesale Ledger Modal */}
      {isLedgerModalOpen && customer && (
        <WholesaleLedgerModal
          wholesaleCustomerId={customer.id}
          onClose={() => {
            setIsLedgerModalOpen(false);
            fetchAllCustomerData(false);
          }}
        />
      )}
    </div>
  );
}
