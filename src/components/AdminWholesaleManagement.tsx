import React, { useState, useEffect, useMemo } from 'react';
import { WholesaleCustomer } from '../types';
import { wholesaleService } from '../services/wholesaleService';
import { WholesaleLedgerModal } from './WholesaleLedgerModal';
import { WholesaleCustomerEditModal } from './WholesaleCustomerEditModal';
import { AdminWholesaleOrderModal } from './AdminWholesaleOrderModal';
import { AdminAddWholesaleCustomerModal } from './AdminAddWholesaleCustomerModal';
import { useAuth } from '../context/AuthContext';
import {
  Building2,
  Clock,
  Search,
  CheckCircle2,
  AlertCircle,
  ExternalLink,
  Phone,
  MapPin,
  TrendingUp,
  Receipt,
  Users,
  Wallet,
  Loader2,
  Edit,
  Plus,
  ShoppingCart,
  UserPlus,
  ShieldCheck,
  XCircle,
  Lock,
  Facebook,
  Instagram,
  Globe,
  FileCheck2,
  X,
  Inbox
} from 'lucide-react';
import { Link } from 'react-router-dom';

type StatusTab = 'ALL' | 'pending' | 'active' | 'suspended' | 'rejected';

export function AdminWholesaleManagement() {
  const { isSuperAdmin, isAdmin, profile, user } = useAuth();
  const [customers, setCustomers] = useState<WholesaleCustomer[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Filters
  const [searchTerm, setSearchTerm] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusTab>('ALL');

  // Modals
  const [ledgerCustomerId, setLedgerCustomerId] = useState<string | null>(null);
  const [editingCustomer, setEditingCustomer] = useState<WholesaleCustomer | null>(null);
  const [orderModalCustomer, setOrderModalCustomer] = useState<WholesaleCustomer | null>(null);
  const [isCreateOrderModalOpen, setIsCreateOrderModalOpen] = useState(false);
  const [isAddCustomerModalOpen, setIsAddCustomerModalOpen] = useState(false);

  // Super Admin Request Approval / Rejection Modals
  const [approvingCustomer, setApprovingCustomer] = useState<WholesaleCustomer | null>(null);
  const [approveCreditLimit, setApproveCreditLimit] = useState<number>(50000);
  const [approveTier, setApproveTier] = useState<string>('standard');
  const [approveNotes, setApproveNotes] = useState<string>('');
  const [isProcessingDecision, setIsProcessingDecision] = useState(false);

  const [rejectingCustomer, setRejectingCustomer] = useState<WholesaleCustomer | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');

  const showToast = (type: 'success' | 'error', message: string) => {
    setToast({ type, message });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 4500);
  };

  const handleCustomerAdded = (newCustomer: WholesaleCustomer, openOrderModal?: boolean) => {
    setCustomers((prev) => [newCustomer, ...prev.filter((c) => c.id !== newCustomer.id)]);
    showToast('success', `Wholesaler "${newCustomer.businessName || newCustomer.name}" created.`);
    if (openOrderModal) {
      setOrderModalCustomer(newCustomer);
      setIsCreateOrderModalOpen(true);
    }
  };

  const fetchCustomers = async () => {
    setIsLoading(true);
    try {
      const data = await wholesaleService.getAllWholesaleCustomers();
      setCustomers(data);
    } catch (err: any) {
      showToast('error', err.message || 'Failed to fetch wholesale customers.');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    setIsLoading(true);
    const unsubscribe = wholesaleService.subscribeAllWholesaleCustomers((data) => {
      setCustomers(data);
      setIsLoading(false);
    });

    return () => {
      unsubscribe();
    };
  }, []);

  // Compute stats
  const stats = useMemo(() => {
    let totalWholesalers = 0;
    let activeWholesalers = 0;
    let pendingRequests = 0;
    let suspendedCount = 0;
    let rejectedCount = 0;
    let totalOrders = 0;
    let totalSales = 0;
    let totalPaid = 0;
    let totalDue = 0;

    customers.forEach((c) => {
      if (c.status === 'pending') {
        pendingRequests++;
      } else if (c.status === 'rejected') {
        rejectedCount++;
      } else {
        totalWholesalers++;
        if (c.status === 'active') activeWholesalers++;
        if (c.status === 'suspended') suspendedCount++;
      }
      totalOrders += c.totalOrders || 0;
      totalSales += c.totalWholesalePurchase || 0;
      totalPaid += c.totalPaid || 0;
      totalDue += c.totalDue || 0;
    });

    return {
      totalAll: customers.length,
      totalWholesalers,
      activeWholesalers,
      pendingRequests,
      suspendedCount,
      rejectedCount,
      totalOrders,
      totalSales,
      totalPaid,
      totalDue
    };
  }, [customers]);

  // Filter Data
  const filteredCustomers = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return customers.filter((c) => {
      const matchesSearch =
        !q ||
        c.name?.toLowerCase().includes(q) ||
        c.businessName?.toLowerCase().includes(q) ||
        c.pageName?.toLowerCase().includes(q) ||
        c.phone?.includes(searchTerm.trim()) ||
        c.email?.toLowerCase().includes(q) ||
        c.location?.toLowerCase().includes(q) ||
        c.businessAddress?.toLowerCase().includes(q);

      const matchesStatus = statusFilter === 'ALL' || c.status === statusFilter;
      return matchesSearch && matchesStatus;
    });
  }, [customers, searchTerm, statusFilter]);

  const handleToggleAccess = async (customer: WholesaleCustomer) => {
    if (!isSuperAdmin) {
      showToast('error', 'Only Super Admin can activate or suspend wholesale access.');
      return;
    }
    if (customer.status === 'pending') {
      openApproveModal(customer);
      return;
    }
    try {
      const newStatus = customer.status === 'active' ? 'suspended' : 'active';
      const access = newStatus === 'active';

      await wholesaleService.adminUpdateWholesaleCustomer(customer.id, {
        status: newStatus,
        wholesaleAccess: access
      });

      setCustomers((prev) =>
        prev.map((c) =>
          c.id === customer.id ? { ...c, status: newStatus, wholesaleAccess: access } : c
        )
      );
      showToast(
        'success',
        `${customer.businessName || customer.name} is now ${newStatus.toUpperCase()}.`
      );
    } catch (err: any) {
      showToast('error', err?.message || 'Error updating wholesale access.');
    }
  };

  const openApproveModal = (customer: WholesaleCustomer) => {
    if (!isSuperAdmin) {
      showToast('error', 'Only Super Admin can approve wholesale applications.');
      return;
    }
    setApprovingCustomer(customer);
    setApproveCreditLimit(Number(customer.creditLimit) || 50000);
    setApproveTier(customer.tier || 'standard');
    setApproveNotes(customer.notes || '');
  };

  const handleConfirmApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!approvingCustomer || !isSuperAdmin) return;
    setIsProcessingDecision(true);
    try {
      const reviewer = profile?.name || user?.email || 'Super Admin';
      await wholesaleService.approveWholesaleRequest(approvingCustomer.id, {
        creditLimit: approveCreditLimit,
        tier: approveTier,
        notes: approveNotes,
        reviewedBy: reviewer
      });

      setCustomers((prev) =>
        prev.map((c) =>
          c.id === approvingCustomer.id
            ? {
                ...c,
                status: 'active',
                wholesaleAccess: true,
                creditLimit: approveCreditLimit,
                tier: approveTier,
                notes: approveNotes,
                rejectionReason: '',
                reviewedBy: reviewer,
                reviewedAt: new Date().toISOString()
              }
            : c
        )
      );

      showToast(
        'success',
        `Approved "${approvingCustomer.businessName || approvingCustomer.name}" — Wholesale access is now active.`
      );
      setApprovingCustomer(null);
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to approve wholesale request.');
    } finally {
      setIsProcessingDecision(false);
    }
  };

  const openRejectModal = (customer: WholesaleCustomer) => {
    if (!isSuperAdmin) {
      showToast('error', 'Only Super Admin can reject wholesale applications.');
      return;
    }
    setRejectingCustomer(customer);
    setRejectionReason(customer.rejectionReason || '');
  };

  const handleConfirmReject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingCustomer || !isSuperAdmin) return;
    setIsProcessingDecision(true);
    try {
      const reviewer = profile?.name || user?.email || 'Super Admin';
      await wholesaleService.rejectWholesaleRequest(rejectingCustomer.id, {
        rejectionReason,
        reviewedBy: reviewer
      });

      setCustomers((prev) =>
        prev.map((c) =>
          c.id === rejectingCustomer.id
            ? {
                ...c,
                status: 'rejected',
                wholesaleAccess: false,
                rejectionReason:
                  rejectionReason.trim() ||
                  'Application did not meet current wholesale eligibility requirements.',
                reviewedBy: reviewer,
                reviewedAt: new Date().toISOString()
              }
            : c
        )
      );

      showToast(
        'success',
        `Rejected application from "${rejectingCustomer.businessName || rejectingCustomer.name}".`
      );
      setRejectingCustomer(null);
      setRejectionReason('');
    } catch (err: any) {
      showToast('error', err?.message || 'Failed to reject wholesale request.');
    } finally {
      setIsProcessingDecision(false);
    }
  };

  if (!isSuperAdmin && !isAdmin) {
    return (
      <div className="p-8 text-center bg-white rounded-2xl shadow-sm border border-slate-100 mt-6 max-w-md mx-auto">
        <AlertCircle className="w-12 h-12 text-rose-500 mx-auto mb-4" />
        <h2 className="text-xl font-bold text-slate-900 mb-2">Access Denied</h2>
        <p className="text-slate-600">You do not have permission to view wholesale management.</p>
      </div>
    );
  }

  return (
    <div className="space-y-4 sm:space-y-6 w-full max-w-full min-w-0">
      {/* Inline Notification Toast */}
      {toast && (
        <div
          className={`p-3.5 sm:p-4 rounded-2xl border flex items-center justify-between gap-3 text-xs sm:text-sm font-bold shadow-sm ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {toast.type === 'success' ? (
              <CheckCircle2 size={17} className="shrink-0 text-emerald-600" />
            ) : (
              <AlertCircle size={17} className="shrink-0 text-rose-600" />
            )}
            <span className="break-words">{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="p-1 rounded-lg hover:bg-black/5 shrink-0 cursor-pointer"
            aria-label="Dismiss message"
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5 sm:gap-3">
            <Building2 className="w-6 h-6 sm:w-8 sm:h-8 text-indigo-600 shrink-0" />
            <span className="truncate">Wholesale Management</span>
          </h1>
          <p className="text-xs sm:text-base text-slate-500 mt-1 font-medium">
            Manage wholesale partners, review incoming Become a Wholesaler requests, and track B2B ledgers.
          </p>
        </div>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2 sm:gap-2.5 w-full md:w-auto">
          {isSuperAdmin ? (
            <button
              type="button"
              onClick={() => setIsAddCustomerModalOpen(true)}
              className="px-3 sm:px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md shadow-emerald-600/20 flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer min-h-[42px]"
            >
              <UserPlus size={16} className="shrink-0" />
              <span className="truncate">Add Wholesaler</span>
            </button>
          ) : (
            <div
              className="px-3 py-2.5 bg-slate-100 text-slate-500 border border-slate-200 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5 min-h-[42px]"
              title="Only Super Admin can create or approve wholesalers"
            >
              <Lock size={14} className="shrink-0" />
              <span className="truncate">Super Admin Only</span>
            </div>
          )}
          <button
            type="button"
            onClick={() => {
              setOrderModalCustomer(null);
              setIsCreateOrderModalOpen(true);
            }}
            className="px-3 sm:px-4 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs sm:text-sm font-bold rounded-xl shadow-md shadow-indigo-600/20 flex items-center justify-center gap-1.5 sm:gap-2 transition-all cursor-pointer min-h-[42px]"
          >
            <Plus size={16} className="shrink-0" />
            <span className="truncate">Create Order</span>
          </button>
        </div>
      </div>

      {/* Pending Applications Alert Banner */}
      {stats.pendingRequests > 0 && statusFilter !== 'pending' && (
        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Inbox size={18} />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-black text-amber-950">
                {stats.pendingRequests} Pending Wholesale{' '}
                {stats.pendingRequests === 1 ? 'Application' : 'Applications'} Waiting for Review
              </p>
              <p className="text-xs text-amber-800 font-medium mt-0.5">
                {isSuperAdmin
                  ? 'Review submitted store details, social links, and Privacy Policy acceptance to approve or reject.'
                  : 'Only Super Admin can approve or reject incoming wholesale requests.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStatusFilter('pending')}
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors shrink-0 cursor-pointer"
          >
            Review Pending Requests
          </button>
        </div>
      )}

      {/* Summary Cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-4">
        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-blue-50 text-blue-600 rounded-lg flex items-center justify-center shrink-0">
              <Users size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
              Wholesalers
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 tabular-nums break-words">
            {stats.totalWholesalers}
          </div>
          <div className="text-xs sm:text-sm font-semibold text-blue-600 mt-0.5 sm:mt-1">
            {stats.activeWholesalers} Active
          </div>
        </div>

        <button
          type="button"
          onClick={() => setStatusFilter(statusFilter === 'pending' ? 'ALL' : 'pending')}
          className={`text-left p-3.5 sm:p-5 rounded-2xl border shadow-sm min-w-0 transition-all cursor-pointer ${
            stats.pendingRequests > 0
              ? 'bg-amber-50/70 border-amber-300 hover:bg-amber-50'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-amber-100 text-amber-700 rounded-lg flex items-center justify-center shrink-0">
              <Clock size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-amber-700 uppercase tracking-wider truncate">
              Requests
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-amber-900 tabular-nums break-words">
            {stats.pendingRequests}
          </div>
          <div className="text-xs font-semibold text-amber-700 mt-0.5 sm:mt-1 truncate">
            Pending Review
          </div>
        </button>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-emerald-50 text-emerald-600 rounded-lg flex items-center justify-center shrink-0">
              <Receipt size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
              Total Orders
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 tabular-nums break-words">
            {stats.totalOrders}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-indigo-50 text-indigo-600 rounded-lg flex items-center justify-center shrink-0">
              <TrendingUp size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
              Total Sales
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 tabular-nums break-words">
            ৳{stats.totalSales.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-slate-200 shadow-sm min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-teal-50 text-teal-600 rounded-lg flex items-center justify-center shrink-0">
              <Wallet size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-slate-500 uppercase tracking-wider truncate">
              Total Paid
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-slate-900 tabular-nums break-words">
            ৳{stats.totalPaid.toLocaleString()}
          </div>
        </div>

        <div className="bg-white p-3.5 sm:p-5 rounded-2xl border border-rose-200 shadow-sm bg-rose-50/30 min-w-0">
          <div className="flex items-center gap-2 sm:gap-3 mb-1.5 sm:mb-2 min-w-0">
            <div className="w-7 h-7 sm:w-8 sm:h-8 bg-rose-100 text-rose-600 rounded-lg flex items-center justify-center shrink-0">
              <AlertCircle size={15} />
            </div>
            <span className="text-[10px] sm:text-xs font-bold text-rose-600 uppercase tracking-wider truncate">
              Total Due
            </span>
          </div>
          <div className="text-lg sm:text-2xl font-black text-rose-700 tabular-nums break-words">
            ৳{stats.totalDue.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Status Tabs & Search Controls */}
      <div className="space-y-3">
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'ALL', label: 'All', count: stats.totalAll },
              { id: 'pending', label: 'Pending Requests', count: stats.pendingRequests },
              { id: 'active', label: 'Active Partners', count: stats.activeWholesalers },
              { id: 'suspended', label: 'Suspended', count: stats.suspendedCount },
              { id: 'rejected', label: 'Rejected', count: stats.rejectedCount }
            ] as Array<{ id: StatusTab; label: string; count: number }>
          ).map((tab) => {
            const active = statusFilter === tab.id;
            const highlightPending = tab.id === 'pending' && tab.count > 0 && !active;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusFilter(tab.id)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all flex items-center gap-1.5 cursor-pointer ${
                  active
                    ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                    : highlightPending
                    ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                    : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                }`}
              >
                <span>{tab.label}</span>
                <span
                  className={`px-1.5 py-0.5 rounded-md text-[10px] font-black tabular-nums ${
                    active
                      ? 'bg-white/20 text-white'
                      : highlightPending
                      ? 'bg-amber-600 text-white'
                      : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="relative min-w-0">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
          <input
            type="text"
            placeholder="Search name, business, email, phone, location..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            className="w-full pl-10 pr-3.5 py-2.5 sm:py-3 bg-white border border-slate-300 rounded-xl focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-500 text-sm font-medium text-slate-900 transition-all placeholder:text-slate-400"
          />
        </div>
      </div>

      {/* Directory List — Mobile Cards (< lg) + Desktop Table (>= lg) */}
      <div className="lg:bg-white lg:border lg:border-slate-200 lg:rounded-2xl lg:shadow-sm lg:overflow-hidden">
        {/* Mobile & Tablet Card View (Zero Horizontal Scroll) */}
        <div className="lg:hidden space-y-3.5">
          {isLoading ? (
            <div className="p-10 text-center bg-white border border-slate-200 rounded-2xl shadow-sm">
              <Loader2 className="w-7 h-7 text-indigo-500 animate-spin mx-auto mb-3" />
              <span className="text-sm text-slate-500 font-medium">Loading wholesale directory...</span>
            </div>
          ) : filteredCustomers.length === 0 ? (
            <div className="p-10 text-center text-sm text-slate-500 font-medium bg-white border border-slate-200 rounded-2xl shadow-sm">
              No wholesale records found matching your filters.
            </div>
          ) : (
            filteredCustomers.map((customer) => {
              const isPending = customer.status === 'pending';
              const isRejected = customer.status === 'rejected';
              return (
                <div
                  key={customer.id}
                  className={`bg-white rounded-2xl p-4 shadow-sm space-y-3 border ${
                    isPending ? 'border-amber-300' : 'border-slate-200/90'
                  }`}
                >
                  {/* Top: Name, Business & Status */}
                  <div className="flex items-start justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <Link
                        to={`/admin/wholesale/${customer.id}`}
                        className="font-black text-slate-900 hover:text-indigo-600 transition text-sm sm:text-base leading-snug block break-words"
                      >
                        {customer.name}
                      </Link>
                      {(customer.businessName || customer.pageName) && (
                        <div className="text-xs font-semibold text-slate-500 flex items-center gap-1 mt-0.5 min-w-0">
                          <Building2 size={12} className="shrink-0 text-slate-400" />
                          <span className="truncate">
                            {customer.businessName || customer.pageName}
                            {customer.businessType ? ` · ${customer.businessType}` : ''}
                          </span>
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={!isSuperAdmin || isRejected}
                      onClick={() => handleToggleAccess(customer)}
                      className={`shrink-0 inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                        customer.status === 'active'
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          : isPending
                          ? 'bg-amber-50 text-amber-700 border-amber-200'
                          : isRejected
                          ? 'bg-slate-100 text-slate-600 border-slate-200'
                          : 'bg-rose-50 text-rose-700 border-rose-200'
                      } ${isSuperAdmin && !isRejected ? 'cursor-pointer hover:opacity-80' : 'cursor-default'}`}
                      title={
                        isSuperAdmin
                          ? isPending
                            ? 'Click to review & approve'
                            : 'Click to toggle access'
                          : 'Only Super Admin can modify wholesale access'
                      }
                    >
                      {customer.status === 'active' ? (
                        <>
                          <CheckCircle2 size={11} className="mr-1 shrink-0" /> Active
                        </>
                      ) : isPending ? (
                        <>
                          <Clock size={11} className="mr-1 shrink-0" /> Pending
                        </>
                      ) : isRejected ? (
                        <>
                          <XCircle size={11} className="mr-1 shrink-0" /> Rejected
                        </>
                      ) : (
                        <>
                          <AlertCircle size={11} className="mr-1 shrink-0" /> Suspended
                        </>
                      )}
                    </button>
                  </div>

                  {/* Contact & Location */}
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-700">
                      <Phone size={12} className="text-slate-400 shrink-0" />
                      <span className="break-all">{customer.phone}</span>
                    </span>
                    {(customer.location || customer.businessAddress) && (
                      <span className="inline-flex items-center gap-1 text-slate-500 min-w-0 max-w-full">
                        <MapPin size={12} className="text-slate-400 shrink-0" />
                        <span className="truncate">{customer.location || customer.businessAddress}</span>
                      </span>
                    )}
                  </div>

                  {/* Application Extra Details for Pending / Rejected Requests */}
                  {(isPending || isRejected) && (
                    <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 space-y-2 text-xs">
                      {customer.businessAddress && (
                        <p className="text-slate-700 break-words">
                          <span className="font-bold text-slate-500">Address:</span> {customer.businessAddress}
                        </p>
                      )}
                      {customer.expectedMonthlyVolume && (
                        <p className="text-slate-700">
                          <span className="font-bold text-slate-500">Est. Volume:</span>{' '}
                          {customer.expectedMonthlyVolume}
                        </p>
                      )}
                      {customer.notes && (
                        <p className="text-slate-600 break-words">
                          <span className="font-bold text-slate-500">Notes:</span> {customer.notes}
                        </p>
                      )}
                      {isRejected && customer.rejectionReason && (
                        <p className="text-rose-700 font-medium break-words">
                          <span className="font-bold">Rejection Reason:</span> {customer.rejectionReason}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        {customer.privacyPolicyAccepted && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                            <FileCheck2 size={12} /> Policy Accepted
                          </span>
                        )}
                        {customer.facebookPageUrl && (
                          <a
                            href={customer.facebookPageUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"
                          >
                            <Facebook size={12} /> Facebook
                          </a>
                        )}
                        {customer.instagramUrl && (
                          <a
                            href={customer.instagramUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-pink-600 hover:underline"
                          >
                            <Instagram size={12} /> Instagram
                          </a>
                        )}
                        {customer.websiteUrl && (
                          <a
                            href={customer.websiteUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-700 hover:underline"
                          >
                            <Globe size={12} /> Website
                          </a>
                        )}
                      </div>
                    </div>
                  )}

                  {/* Financial Stats Strip (for non-pending partners) */}
                  {!isPending && !isRejected && (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-slate-50/90 border border-slate-100 rounded-xl p-2.5">
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Orders
                        </span>
                        <span className="text-xs sm:text-sm font-black text-slate-900 tabular-nums">
                          {customer.totalOrders || 0}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                          Purchase
                        </span>
                        <span className="text-xs sm:text-sm font-black text-slate-900 tabular-nums break-words">
                          ৳{(customer.totalWholesalePurchase || 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-600/80 block">
                          Paid
                        </span>
                        <span className="text-xs sm:text-sm font-black text-emerald-600 tabular-nums break-words">
                          ৳{(customer.totalPaid || 0).toLocaleString()}
                        </span>
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-rose-500/80 block">
                          Due
                        </span>
                        <span className="text-xs sm:text-sm font-black text-rose-600 tabular-nums break-words">
                          ৳{(customer.totalDue || 0).toLocaleString()}
                        </span>
                      </div>
                    </div>
                  )}

                  {/* Action Buttons */}
                  {isPending ? (
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {isSuperAdmin ? (
                        <>
                          <button
                            type="button"
                            onClick={() => openApproveModal(customer)}
                            className="px-3 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px]"
                          >
                            <CheckCircle2 size={14} className="shrink-0" />
                            <span>Approve</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => openRejectModal(customer)}
                            className="px-3 py-2.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[40px]"
                          >
                            <XCircle size={14} className="shrink-0" />
                            <span>Reject</span>
                          </button>
                        </>
                      ) : (
                        <div className="col-span-2 px-3 py-2 bg-slate-100 text-slate-500 text-xs font-bold rounded-xl flex items-center justify-center gap-1.5">
                          <Lock size={13} /> Super Admin Approval Required
                        </div>
                      )}
                      <Link
                        to={`/admin/wholesale/${customer.id}`}
                        className="col-span-2 sm:col-span-1 px-3 py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition flex items-center justify-center gap-1.5 min-h-[40px]"
                      >
                        <ExternalLink size={13} className="shrink-0" />
                        <span>Details</span>
                      </Link>
                    </div>
                  ) : isRejected ? (
                    <div className="grid grid-cols-2 gap-2">
                      {isSuperAdmin && (
                        <button
                          type="button"
                          onClick={() => openApproveModal(customer)}
                          className="px-3 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-xl transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                        >
                          <CheckCircle2 size={13} className="shrink-0" />
                          <span>Approve Now</span>
                        </button>
                      )}
                      <Link
                        to={`/admin/wholesale/${customer.id}`}
                        className={`${
                          isSuperAdmin ? '' : 'col-span-2'
                        } px-3 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition flex items-center justify-center gap-1.5 min-h-[38px]`}
                      >
                        <ExternalLink size={13} className="shrink-0" />
                        <span>View Details</span>
                      </Link>
                    </div>
                  ) : (
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setOrderModalCustomer(customer);
                          setIsCreateOrderModalOpen(true);
                        }}
                        className="px-2.5 py-2 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold rounded-xl border border-emerald-200 transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                      >
                        <ShoppingCart size={13} className="shrink-0" />
                        <span>+ Order</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingCustomer(customer)}
                        className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                      >
                        <Edit size={13} className="shrink-0" />
                        <span>Edit</span>
                      </button>
                      <Link
                        to={`/admin/wholesale/${customer.id}`}
                        className="px-2.5 py-2 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-xl border border-slate-200 transition flex items-center justify-center gap-1.5 min-h-[38px]"
                      >
                        <ExternalLink size={13} className="shrink-0" />
                        <span>Details</span>
                      </Link>
                      <button
                        type="button"
                        onClick={() => setLedgerCustomerId(customer.id)}
                        className="px-2.5 py-2 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-xl border border-indigo-200 transition flex items-center justify-center gap-1.5 cursor-pointer min-h-[38px]"
                      >
                        <Wallet size={13} className="shrink-0" />
                        <span>Ledger</span>
                      </button>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Desktop Table View (>= lg) */}
        <div className="hidden lg:block overflow-x-auto">
          <table className="w-full text-left">
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200">
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500">
                  Wholesaler / Applicant
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500">
                  Contact &amp; Store
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-center">
                  Orders
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-right">
                  Purchase
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-right">
                  Paid
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-right">
                  Due
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-center">
                  Status
                </th>
                <th className="p-4 font-bold text-xs uppercase tracking-wider text-slate-500 text-right">
                  Actions
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center">
                    <Loader2 className="w-8 h-8 text-indigo-500 animate-spin mx-auto mb-4" />
                    <span className="text-slate-500 font-medium">Loading wholesale directory...</span>
                  </td>
                </tr>
              ) : filteredCustomers.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-12 text-center text-slate-500 font-medium">
                    No wholesale records found matching your filters.
                  </td>
                </tr>
              ) : (
                filteredCustomers.map((customer) => {
                  const isPending = customer.status === 'pending';
                  const isRejected = customer.status === 'rejected';
                  return (
                    <tr
                      key={customer.id}
                      className={`transition-colors ${
                        isPending ? 'bg-amber-50/35 hover:bg-amber-50/60' : 'hover:bg-slate-50/50'
                      }`}
                    >
                      <td className="p-4">
                        <Link
                          to={`/admin/wholesale/${customer.id}`}
                          className="font-black text-slate-900 hover:text-indigo-600 transition block"
                        >
                          {customer.name}
                        </Link>
                        {(customer.businessName || customer.pageName) && (
                          <div className="text-xs font-semibold text-slate-500 flex items-center gap-1 mt-1">
                            <Building2 size={12} className="shrink-0" />
                            <span>
                              {customer.businessName || customer.pageName}
                              {customer.businessType ? ` · ${customer.businessType}` : ''}
                            </span>
                          </div>
                        )}
                        {(isPending || isRejected) && (
                          <div className="flex flex-wrap items-center gap-2 mt-1.5">
                            {customer.privacyPolicyAccepted && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                                <FileCheck2 size={12} /> Policy Accepted
                              </span>
                            )}
                            {customer.facebookPageUrl && (
                              <a
                                href={customer.facebookPageUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline"
                              >
                                <Facebook size={11} /> FB
                              </a>
                            )}
                            {customer.instagramUrl && (
                              <a
                                href={customer.instagramUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-pink-600 hover:underline"
                              >
                                <Instagram size={11} /> IG
                              </a>
                            )}
                            {customer.websiteUrl && (
                              <a
                                href={customer.websiteUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:underline"
                              >
                                <Globe size={11} /> Web
                              </a>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="p-4">
                        <div className="font-semibold text-slate-700 text-sm">{customer.phone}</div>
                        {(customer.location || customer.businessAddress) && (
                          <div className="text-xs text-slate-500 flex items-center gap-1 mt-1 max-w-[200px]">
                            <MapPin size={12} className="shrink-0" />
                            <span className="truncate">
                              {customer.location || customer.businessAddress}
                            </span>
                          </div>
                        )}
                        {isPending && customer.expectedMonthlyVolume && (
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            Vol: {customer.expectedMonthlyVolume}
                          </div>
                        )}
                      </td>
                      <td className="p-4 text-center">
                        <span className="inline-flex items-center justify-center min-w-[2rem] h-6 px-2 bg-slate-100 text-slate-700 rounded-full text-xs font-bold border border-slate-200">
                          {customer.totalOrders || 0}
                        </span>
                      </td>
                      <td className="p-4 text-right font-black text-slate-900 tabular-nums">
                        ৳{(customer.totalWholesalePurchase || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-right font-black text-emerald-600 tabular-nums">
                        ৳{(customer.totalPaid || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-right font-black text-rose-600 tabular-nums">
                        ৳{(customer.totalDue || 0).toLocaleString()}
                      </td>
                      <td className="p-4 text-center">
                        <button
                          type="button"
                          disabled={!isSuperAdmin || isRejected}
                          onClick={() => handleToggleAccess(customer)}
                          className={`inline-flex items-center px-2.5 py-1 rounded-full text-xs font-bold border transition ${
                            customer.status === 'active'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                              : isPending
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : isRejected
                              ? 'bg-slate-100 text-slate-600 border-slate-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                          } ${
                            isSuperAdmin && !isRejected
                              ? 'cursor-pointer hover:opacity-80'
                              : 'cursor-default'
                          }`}
                          title={
                            isSuperAdmin
                              ? isPending
                                ? 'Click to review & approve request'
                                : 'Click to toggle access'
                              : 'Only Super Admin can change wholesale status'
                          }
                        >
                          {customer.status === 'active' ? (
                            <>
                              <CheckCircle2 size={12} className="mr-1" /> Active
                            </>
                          ) : isPending ? (
                            <>
                              <Clock size={12} className="mr-1" /> Pending
                            </>
                          ) : isRejected ? (
                            <>
                              <XCircle size={12} className="mr-1" /> Rejected
                            </>
                          ) : (
                            <>
                              <AlertCircle size={12} className="mr-1" /> Suspended
                            </>
                          )}
                        </button>
                      </td>
                      <td className="p-4 text-right">
                        {isPending ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {isSuperAdmin ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => openApproveModal(customer)}
                                  className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold rounded-lg transition flex items-center gap-1 cursor-pointer"
                                >
                                  <CheckCircle2 size={13} />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openRejectModal(customer)}
                                  className="px-3 py-1.5 bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold rounded-lg transition flex items-center gap-1 cursor-pointer"
                                >
                                  <XCircle size={13} />
                                  Reject
                                </button>
                              </>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-slate-100 text-slate-500 text-xs font-bold rounded-lg">
                                <Lock size={12} /> Super Admin Only
                              </span>
                            )}
                            <Link
                              to={`/admin/wholesale/${customer.id}`}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 transition whitespace-nowrap"
                            >
                              Details
                            </Link>
                          </div>
                        ) : isRejected ? (
                          <div className="flex items-center justify-end gap-1.5">
                            {isSuperAdmin && (
                              <button
                                type="button"
                                onClick={() => openApproveModal(customer)}
                                className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 text-xs font-bold rounded-lg transition flex items-center gap-1 cursor-pointer"
                              >
                                <CheckCircle2 size={13} />
                                Approve
                              </button>
                            )}
                            <Link
                              to={`/admin/wholesale/${customer.id}`}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 transition whitespace-nowrap"
                            >
                              Details
                            </Link>
                          </div>
                        ) : (
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setOrderModalCustomer(customer);
                                setIsCreateOrderModalOpen(true);
                              }}
                              className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-bold rounded-lg border border-emerald-200 transition flex items-center gap-1 cursor-pointer"
                              title="Create Wholesale Order for this customer"
                            >
                              <ShoppingCart size={13} />
                              + Order
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingCustomer(customer)}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 transition flex items-center gap-1 cursor-pointer"
                              title="Edit Customer Profile & Settings"
                            >
                              <Edit size={13} />
                              Edit
                            </button>
                            <Link
                              to={`/admin/wholesale/${customer.id}`}
                              className="px-2.5 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold rounded-lg border border-slate-200 transition whitespace-nowrap"
                              title="View Details & Orders"
                            >
                              Details
                            </Link>
                            <button
                              type="button"
                              onClick={() => setLedgerCustomerId(customer.id)}
                              className="px-2.5 py-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 text-xs font-bold rounded-lg border border-indigo-200 transition whitespace-nowrap cursor-pointer"
                            >
                              Ledger
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Super Admin Approve Request Modal */}
      {approvingCustomer && isSuperAdmin && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-emerald-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <ShieldCheck size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 truncate">
                    Approve Wholesale Application
                  </h3>
                  <p className="text-xs text-slate-600 truncate">
                    {approvingCustomer.businessName || approvingCustomer.name} · {approvingCustomer.phone}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setApprovingCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmApprove} className="p-5 space-y-4">
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs space-y-1.5 text-slate-700">
                <div>
                  <span className="font-bold text-slate-500">Applicant:</span> {approvingCustomer.name}
                </div>
                <div>
                  <span className="font-bold text-slate-500">Store / Type:</span>{' '}
                  {approvingCustomer.businessName || 'N/A'} ({approvingCustomer.businessType || 'Retailer'})
                </div>
                <div>
                  <span className="font-bold text-slate-500">Address:</span>{' '}
                  {approvingCustomer.businessAddress || approvingCustomer.location || 'N/A'}
                </div>
                {approvingCustomer.email && (
                  <div>
                    <span className="font-bold text-slate-500">Email:</span> {approvingCustomer.email}
                  </div>
                )}
                {approvingCustomer.tradeLicenseNumber && (
                  <div>
                    <span className="font-bold text-slate-500">Trade License:</span>{' '}
                    {approvingCustomer.tradeLicenseNumber}
                  </div>
                )}
                {approvingCustomer.privacyPolicyAccepted && (
                  <div className="text-emerald-700 font-bold flex items-center gap-1 pt-0.5">
                    <FileCheck2 size={13} /> Wholesale Privacy Policy accepted by applicant
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Initial Credit Limit (৳)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="1000"
                    value={approveCreditLimit}
                    onChange={(e) => setApproveCreditLimit(Math.max(0, Number(e.target.value) || 0))}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono font-bold text-slate-900 focus:bg-white focus:border-emerald-600 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                    Pricing Tier
                  </label>
                  <select
                    value={approveTier}
                    onChange={(e) => setApproveTier(e.target.value)}
                    className="w-full px-3 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-bold text-slate-900 focus:bg-white focus:border-emerald-600 focus:outline-none"
                  >
                    <option value="standard">Standard Tier (1-49 vs 50+)</option>
                    <option value="silver">Silver Tier Partner</option>
                    <option value="gold">Gold Tier VIP</option>
                    <option value="platinum">Platinum Distributor</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Internal Approval Note (Optional)
                </label>
                <textarea
                  rows={2}
                  value={approveNotes}
                  onChange={(e) => setApproveNotes(e.target.value)}
                  placeholder="Optional internal note for this partner..."
                  className="w-full px-3.5 py-2 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:border-emerald-600 focus:outline-none"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setApprovingCustomer(null)}
                  disabled={isProcessingDecision}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessingDecision}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isProcessingDecision ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={14} />
                  )}
                  <span>Approve &amp; Activate Access</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Super Admin Reject Request Modal */}
      {rejectingCustomer && isSuperAdmin && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6">
          <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 bg-rose-50/70 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-rose-600 text-white flex items-center justify-center shrink-0">
                  <XCircle size={18} />
                </div>
                <div className="min-w-0">
                  <h3 className="text-base font-black text-slate-900 truncate">
                    Reject Wholesale Application
                  </h3>
                  <p className="text-xs text-slate-600 truncate">
                    {rejectingCustomer.businessName || rejectingCustomer.name}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setRejectingCustomer(null)}
                className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleConfirmReject} className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                  Rejection Reason (Shown to Applicant)
                </label>
                <textarea
                  rows={3}
                  value={rejectionReason}
                  onChange={(e) => setRejectionReason(e.target.value)}
                  placeholder="e.g. Store or Facebook page could not be verified. Please provide active business links and re-apply."
                  className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:border-rose-500 focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setRejectingCustomer(null)}
                  disabled={isProcessingDecision}
                  className="px-4 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isProcessingDecision}
                  className="px-5 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-sm flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  {isProcessingDecision ? (
                    <Loader2 size={14} className="animate-spin" />
                  ) : (
                    <XCircle size={14} />
                  )}
                  <span>Confirm Rejection</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Customer Profile Modal */}
      {editingCustomer && (
        <WholesaleCustomerEditModal
          isOpen={Boolean(editingCustomer)}
          customer={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onCustomerUpdated={(updated) => {
            setCustomers((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
          }}
        />
      )}

      {/* Create Wholesale Order Modal */}
      {isCreateOrderModalOpen && (
        <AdminWholesaleOrderModal
          isOpen={isCreateOrderModalOpen}
          initialCustomer={orderModalCustomer}
          onClose={() => {
            setIsCreateOrderModalOpen(false);
            setOrderModalCustomer(null);
          }}
          onOrderCreated={() => {
            fetchCustomers();
          }}
        />
      )}

      {/* Ledger Modal */}
      {ledgerCustomerId && (
        <WholesaleLedgerModal
          wholesaleCustomerId={ledgerCustomerId}
          onClose={() => {
            setLedgerCustomerId(null);
            fetchCustomers();
          }}
        />
      )}

      {/* Super Admin ONLY: Manually Add Wholesale Customer Modal */}
      {isAddCustomerModalOpen && isSuperAdmin && (
        <AdminAddWholesaleCustomerModal
          isOpen={isAddCustomerModalOpen}
          onClose={() => setIsAddCustomerModalOpen(false)}
          onCustomerAdded={handleCustomerAdded}
        />
      )}
    </div>
  );
}
