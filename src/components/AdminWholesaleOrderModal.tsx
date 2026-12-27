import React, { useState, useEffect, useMemo } from 'react';
import { WholesaleCustomer, WholesaleOrder, Product } from '../types';
import { productService } from '../services/productService';
import { wholesaleService } from '../services/wholesaleService';
import { wholesaleOrderService } from '../services/wholesaleOrderService';
import { auth } from '../services/firebase';
import { getWholesalePrice } from '../utils/pricing';
import { 
  X, 
  Search, 
  Plus, 
  Trash2, 
  Building2, 
  User, 
  Phone, 
  MapPin, 
  Truck, 
  CreditCard, 
  Receipt, 
  AlertCircle, 
  CheckCircle2, 
  Loader2, 
  Package, 
  FileText,
  Printer,
  Download,
  ArrowRight,
  ShieldAlert,
  ChevronDown,
  PackageCheck,
  Check,
  Hash,
  Info
} from 'lucide-react';
import { wholesaleOrderToOrder } from '../utils/invoicePaper';
import { downloadInvoicePDF, printInvoice } from '../utils/invoicePdf';

interface OrderItemEntry {
  productId: string;
  product: Product;
  quantity: number;
  unitPrice: number;
  customCodPrice?: number;
}

interface AdminWholesaleOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialCustomer?: WholesaleCustomer | null;
  onOrderCreated?: (order: WholesaleOrder) => void;
  mode?: 'admin' | 'wholesaler';
}

export function AdminWholesaleOrderModal({
  isOpen,
  onClose,
  initialCustomer,
  onOrderCreated,
  mode = 'admin'
}: AdminWholesaleOrderModalProps) {
  const isWholesalerMode = mode === 'wholesaler';
  // Data State
  const [allCustomers, setAllCustomers] = useState<WholesaleCustomer[]>([]);
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [selectedCustomer, setSelectedCustomer] = useState<WholesaleCustomer | null>(null);

  // Customer search (when no initial customer provided)
  const [customerSearchTerm, setCustomerSearchTerm] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);

  // Product Search State
  const [productSearchTerm, setProductSearchTerm] = useState('');
  const [showProductDropdown, setShowProductDropdown] = useState(false);

  // Order Items
  const [orderItems, setOrderItems] = useState<OrderItemEntry[]>([]);

  // Checkout Type & Shipping / Logistics State
  const [checkoutType, setCheckoutType] = useState<'COD_DIRECT' | 'PARCEL_COURIER'>('COD_DIRECT');

  // Type 1: COD Delivery Fields
  const [deliveryName, setDeliveryName] = useState('');
  const [deliveryPhone, setDeliveryPhone] = useState('');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [codPriceInput, setCodPriceInput] = useState<string>('');
  const [courier, setCourier] = useState('Steadfast');
  const [orderNote, setOrderNote] = useState('');

  // Type 2: Parcel / Courier Fields
  const [parcelId, setParcelId] = useState('');
  const [velouriaId, setVelouriaId] = useState('');
  const [parcelCustomerName, setParcelCustomerName] = useState('');
  const [parcelCourier, setParcelCourier] = useState('Steadfast');
  const [parcelCodPrice, setParcelCodPrice] = useState<string>('');
  const [parcelNote, setParcelNote] = useState('');

  // Financials & Payment State
  const [deliveryCharge, setDeliveryCharge] = useState<number>(0);
  const [discount, setDiscount] = useState<number>(0);
  const [paidAmount, setPaidAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<string>('Cash');
  const [paymentReference, setPaymentReference] = useState<string>('');
  const [orderStatus, setOrderStatus] = useState<'confirmed' | 'processing' | 'pending'>('confirmed');

  // Submission & Result State
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdOrder, setCreatedOrder] = useState<WholesaleOrder | null>(null);

  // Load Customers & Products on Open
  useEffect(() => {
    if (!isOpen) return;

    // Load products
    const unsubscribe = productService.subscribe((prods) => {
      setAllProducts(prods);
    });

    // Load customers (staff/admin mode only; wholesalers cannot list all wholesale_customers)
    if (!isWholesalerMode) {
      wholesaleService.getAllWholesaleCustomers().then(custs => {
        setAllCustomers(custs);
      }).catch((err) => {
        console.warn('[AdminWholesaleOrderModal] Failed to load customers:', err);
      });
    }

    // If initial customer passed, pre-select
    if (initialCustomer) {
      setSelectedCustomer(initialCustomer);
      setDeliveryName(initialCustomer.name || '');
      setDeliveryPhone(initialCustomer.phone || '');
      setDeliveryAddress(initialCustomer.businessAddress || initialCustomer.address || initialCustomer.location || '');
    } else {
      setSelectedCustomer(null);
      setDeliveryName('');
      setDeliveryPhone('');
      setDeliveryAddress('');
    }

    // Reset Form
    setCheckoutType('COD_DIRECT');
    setOrderItems([]);
    setCodPriceInput('');
    setParcelId('');
    setVelouriaId('');
    setParcelCustomerName('');
    setParcelCourier('Steadfast');
    setParcelCodPrice('');
    setParcelNote('');
    setDeliveryCharge(0);
    setDiscount(0);
    setPaidAmount(0);
    setPaymentMethod('Cash');
    setPaymentReference('');
    setOrderStatus('confirmed');
    setOrderNote('');
    setErrorMessage(null);
    setCreatedOrder(null);
    setCustomerSearchTerm('');
    setProductSearchTerm('');

    return () => {
      unsubscribe();
    };
  }, [isOpen, initialCustomer]);

  // When customer changes, update shipping info
  const handleSelectCustomer = (customer: WholesaleCustomer) => {
    setSelectedCustomer(customer);
    setDeliveryName(customer.name || '');
    setDeliveryPhone(customer.phone || '');
    setDeliveryAddress(customer.businessAddress || customer.address || customer.location || '');
    setShowCustomerDropdown(false);
    setCustomerSearchTerm('');
  };

  // Filter Customers for Autocomplete
  const filteredCustomers = useMemo(() => {
    if (!customerSearchTerm.trim()) return allCustomers.slice(0, 8);
    const q = customerSearchTerm.toLowerCase();
    return allCustomers.filter(c => 
      c.name.toLowerCase().includes(q) ||
      c.phone.includes(q) ||
      c.businessName?.toLowerCase().includes(q) ||
      c.pageName?.toLowerCase().includes(q)
    ).slice(0, 8);
  }, [allCustomers, customerSearchTerm]);

  // Filter Products for Autocomplete
  const filteredProducts = useMemo(() => {
    if (!productSearchTerm.trim()) return [];
    const q = productSearchTerm.toLowerCase();
    return allProducts.filter(p => 
      p.name?.toLowerCase().includes(q) ||
      p.brand?.toLowerCase().includes(q) ||
      p.sku?.toLowerCase().includes(q) ||
      p.barcode?.toLowerCase().includes(q)
    ).slice(0, 10);
  }, [allProducts, productSearchTerm]);

  // Add Product to Order
  const handleAddProduct = (product: Product) => {
    const existingIndex = orderItems.findIndex(item => item.productId === product.id);
    const currentStock = Number(product.stock || 0);

    if (currentStock <= 0) {
      setErrorMessage(`Product "${product.name}" is currently out of stock.`);
      return;
    }

    // Determine initial wholesale price
    let initialPrice = 0;
    if (product.wholesalePrice && Number(product.wholesalePrice) > 0) {
      initialPrice = Number(product.wholesalePrice);
    } else if (product.discountRetailPrice && Number(product.discountRetailPrice) > 0) {
      initialPrice = Number(product.discountRetailPrice);
    } else {
      initialPrice = Number(product.retailPrice ?? product.price ?? 0);
    }

    if (existingIndex >= 0) {
      const currentQty = orderItems[existingIndex].quantity;
      if (currentQty + 1 > currentStock) {
        setErrorMessage(`Cannot add more. Available stock for "${product.name}" is ${currentStock}.`);
        return;
      }
      const nextQty = currentQty + 1;
      setOrderItems(prev => prev.map((item, idx) =>
        idx === existingIndex
          ? {
              ...item,
              quantity: nextQty,
              ...(isWholesalerMode ? { unitPrice: getWholesalePrice(product, nextQty) } : {})
            }
          : item
      ));
    } else {
      const resolvedInitialPrice = isWholesalerMode ? getWholesalePrice(product, 1) : initialPrice;
      setOrderItems(prev => [
        ...prev,
        {
          productId: product.id,
          product,
          quantity: 1,
          unitPrice: resolvedInitialPrice,
          customCodPrice: resolvedInitialPrice
        }
      ]);
    }

    setProductSearchTerm('');
    setShowProductDropdown(false);
    setErrorMessage(null);
  };

  // Update Item Quantity
  const handleQuantityChange = (index: number, newQty: number) => {
    const item = orderItems[index];
    const maxStock = Number(item.product.stock || 0);
    const clampedQty = Math.max(1, Math.min(maxStock, newQty));

    setOrderItems(prev => prev.map((it, idx) => 
      idx === index
        ? {
            ...it,
            quantity: clampedQty,
            ...(isWholesalerMode ? { unitPrice: getWholesalePrice(it.product, clampedQty) } : {})
          }
        : it
    ));
  };

  // Update Item Unit Price
  const handlePriceChange = (index: number, newPrice: number) => {
    const validPrice = Math.max(0, newPrice);
    setOrderItems(prev => prev.map((it, idx) => 
      idx === index ? { ...it, unitPrice: validPrice, customCodPrice: validPrice } : it
    ));
  };

  // Remove Item
  const handleRemoveItem = (index: number) => {
    setOrderItems(prev => prev.filter((_, idx) => idx !== index));
  };

  // Compute Financial Totals
  const itemsSubtotal = useMemo(() => {
    return orderItems.reduce((acc, it) => acc + (it.unitPrice * it.quantity), 0);
  }, [orderItems]);

  const totalUnits = useMemo(() => {
    return orderItems.reduce((acc, it) => acc + it.quantity, 0);
  }, [orderItems]);

  const grandTotal = useMemo(() => {
    return Math.max(0, itemsSubtotal + Number(deliveryCharge || 0) - Number(discount || 0));
  }, [itemsSubtotal, deliveryCharge, discount]);

  const balanceDue = useMemo(() => {
    return Math.max(0, grandTotal - Number(paidAmount || 0));
  }, [grandTotal, paidAmount]);

  // Credit limit check
  const isCreditExceeded = useMemo(() => {
    if (!selectedCustomer) return false;
    const currentCustomerDue = Number(selectedCustomer.totalDue || 0);
    const creditLimit = Number(selectedCustomer.creditLimit || 0);
    if (creditLimit <= 0) return false;
    return (currentCustomerDue + balanceDue) > creditLimit;
  }, [selectedCustomer, balanceDue]);

  // Quick Payment buttons
  const handleSetPaidFull = () => {
    setPaidAmount(grandTotal);
  };

  const handleSetPaidZero = () => {
    setPaidAmount(0);
  };

  // Live COD Selling Price & Wholesaler Margin Calculation
  const activeCodPriceRaw = checkoutType === 'COD_DIRECT' ? codPriceInput : parcelCodPrice;
  const parsedCodPrice = activeCodPriceRaw.trim() !== '' && !isNaN(Number(activeCodPriceRaw))
    ? Math.max(0, Number(activeCodPriceRaw))
    : 0;
  const estimatedWholesalerMargin = parsedCodPrice - itemsSubtotal;

  // Submit Order
  const handleSubmitOrder = async () => {
    if (!selectedCustomer) {
      setErrorMessage('Please select a wholesale customer first.');
      return;
    }
    if (orderItems.length === 0) {
      setErrorMessage('Please add at least one product to the order.');
      return;
    }

    const isParcelMode = checkoutType === 'PARCEL_COURIER';

    if (isParcelMode) {
      if (!parcelId.trim()) {
        setErrorMessage('Parcel ID / Courier Tracking Code is required for Parcel / Courier orders.');
        return;
      }
      if (!velouriaId.trim()) {
        setErrorMessage('Velouria ID / Platform Reference is required for Parcel / Courier orders.');
        return;
      }
      if (!parcelCustomerName.trim()) {
        setErrorMessage('Customer Name on Parcel is required.');
        return;
      }
    } else {
      if (!deliveryName.trim()) {
        setErrorMessage('Delivery recipient name is required.');
        return;
      }
      if (!deliveryPhone.trim()) {
        setErrorMessage('Delivery recipient phone is required.');
        return;
      }
      if (isWholesalerMode && !deliveryAddress.trim()) {
        setErrorMessage('Complete shipping address is required for COD delivery.');
        return;
      }
    }

    setErrorMessage(null);
    setIsSubmitting(true);

    try {
      const effectiveNote = isParcelMode ? parcelNote.trim() : orderNote.trim();
      const explicitCodVal = activeCodPriceRaw.trim() !== '' && !isNaN(Number(activeCodPriceRaw))
        ? Math.max(0, Number(activeCodPriceRaw))
        : undefined;

      if (isWholesalerMode) {
        const currentUserId = auth.currentUser?.uid || selectedCustomer.userId || selectedCustomer.id;
        const order = await wholesaleOrderService.createWholesaleOrder({
          userId: currentUserId,
          customer: {
            wholesaleCustomerId: selectedCustomer.id,
            userId: currentUserId,
            customerName: selectedCustomer.name,
            businessName: selectedCustomer.businessName || selectedCustomer.pageName || '',
            pageName: selectedCustomer.pageName || '',
            contactNumber: selectedCustomer.phone || ''
          },
          items: orderItems.map(it => ({
            productId: it.productId,
            quantity: it.quantity,
            customCodPrice: it.customCodPrice ?? it.unitPrice,
            barcode: it.product.barcode || ''
          })),
          checkoutInfo: isParcelMode
            ? {
                checkoutType: 'PARCEL' as const,
                parcelId: parcelId.trim(),
                velouriaId: velouriaId.trim(),
                deliveryName: parcelCustomerName.trim(),
                courier: parcelCourier,
                codPrice: explicitCodVal !== undefined ? explicitCodVal : itemsSubtotal,
                orderNote: effectiveNote
              }
            : {
                checkoutType: 'COD' as const,
                deliveryName: deliveryName.trim(),
                deliveryPhone: deliveryPhone.trim(),
                deliveryAddress: deliveryAddress.trim(),
                courier,
                codPrice: explicitCodVal !== undefined ? explicitCodVal : itemsSubtotal,
                orderNote: effectiveNote
              },
          deliveryCharge: 0,
          notes: effectiveNote,
          orderSource: 'wholesale_profile'
        });

        setCreatedOrder(order);
        if (onOrderCreated) {
          onOrderCreated(order);
        }
        return;
      }

      const params = {
        customerId: selectedCustomer.id,
        customerName: selectedCustomer.name,
        businessName: selectedCustomer.businessName || selectedCustomer.pageName,
        phone: selectedCustomer.phone,
        items: orderItems.map(it => ({
          productId: it.productId,
          quantity: it.quantity,
          unitPrice: it.unitPrice,
          customCodPrice: it.unitPrice,
          productName: it.product.name,
          sku: it.product.sku || it.product.barcode,
          barcode: it.product.barcode,
          image: it.product.image
        })),
        shippingAddress: isParcelMode
          ? {
              deliveryName: parcelCustomerName.trim(),
              deliveryPhone: selectedCustomer.phone || '',
              deliveryAddress: '',
              courier: parcelCourier,
              orderNote: effectiveNote
            }
          : {
              deliveryName: deliveryName.trim(),
              deliveryPhone: deliveryPhone.trim(),
              deliveryAddress: deliveryAddress.trim(),
              courier,
              orderNote: effectiveNote
            },
        checkoutInfo: isParcelMode
          ? {
              checkoutType: 'PARCEL' as const,
              parcelId: parcelId.trim(),
              velouriaId: velouriaId.trim(),
              deliveryName: parcelCustomerName.trim(),
              courier: parcelCourier,
              ...(explicitCodVal !== undefined ? { codPrice: explicitCodVal } : {}),
              orderNote: effectiveNote
            }
          : {
              checkoutType: 'COD' as const,
              deliveryName: deliveryName.trim(),
              deliveryPhone: deliveryPhone.trim(),
              deliveryAddress: deliveryAddress.trim(),
              courier,
              ...(explicitCodVal !== undefined ? { codPrice: explicitCodVal } : {}),
              orderNote: effectiveNote
            },
        deliveryCharge: Number(deliveryCharge || 0),
        discount: Number(discount || 0),
        paidAmount: Number(paidAmount || 0),
        paymentMethod,
        paymentReference: paymentReference.trim(),
        status: orderStatus,
        notes: effectiveNote,
        createdBy: 'Super Admin'
      };

      const order = await wholesaleOrderService.createAdminWholesaleOrder(params);
      setCreatedOrder(order);
      if (onOrderCreated) {
        onOrderCreated(order);
      }
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to create wholesale order.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-2 sm:p-5">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh] animate-in fade-in zoom-in-95 duration-200">
        
        {/* Header */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-start sm:items-center justify-between gap-3 bg-slate-50">
          <div className="flex items-center gap-3 min-w-0 flex-1">
            <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
              <Receipt size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-xl font-bold text-slate-900 truncate">
                {isWholesalerMode ? 'Place Wholesale Order' : 'Create Wholesale Order'}
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 font-medium">
                {isWholesalerMode
                  ? 'Submit a direct wholesale order for warehouse verification and fulfillment'
                  : 'Direct manual order entry with live inventory decrement & ledger sync'}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-600 hover:bg-slate-100 rounded-xl transition-colors shrink-0"
          >
            <X size={20} />
          </button>
        </div>

        {/* Modal Body / Success View */}
        {createdOrder ? (
          <div className="flex-1 overflow-y-auto p-4 sm:p-8 text-center space-y-5 sm:space-y-6 animate-in fade-in duration-200">
            <div className="w-14 h-14 sm:w-16 sm:h-16 bg-emerald-50 text-emerald-600 border border-emerald-200 rounded-2xl flex items-center justify-center mx-auto shadow-sm">
              <CheckCircle2 size={30} />
            </div>

            <div>
              <h3 className="text-xl sm:text-2xl font-black text-slate-900">
                {isWholesalerMode ? 'Wholesale Order Submitted!' : 'Order Placed Successfully!'}
              </h3>
              <p className="text-xs sm:text-sm text-slate-500 mt-1 font-medium break-words">
                {isWholesalerMode ? (
                  <>
                    Wholesale order <span className="font-mono font-bold text-slate-800">#{createdOrder.orderNumber}</span> has been submitted and is pending admin confirmation.
                  </>
                ) : (
                  <>
                    Wholesale order <span className="font-mono font-bold text-slate-800">#{createdOrder.orderNumber}</span> has been confirmed and ledger synced.
                  </>
                )}
              </p>
            </div>

            {/* Order Card Overview */}
            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 sm:p-5 max-w-md mx-auto text-left text-xs sm:text-sm space-y-2.5">
              <div className="flex flex-wrap justify-between gap-1.5">
                <span className="text-slate-500 font-medium">Wholesaler:</span>
                <span className="font-bold text-slate-800 break-words">{createdOrder.customer.customerName}</span>
              </div>
              <div className="flex flex-wrap justify-between items-center gap-1.5">
                <span className="text-slate-500 font-medium">Order Type:</span>
                <span className={`px-2 py-0.5 rounded-md text-xs font-bold ${
                  createdOrder.checkoutInfo?.checkoutType === 'PARCEL'
                    ? 'bg-purple-100 text-purple-700'
                    : 'bg-pink-100 text-[#C81E78]'
                }`}>
                  {createdOrder.checkoutInfo?.checkoutType === 'PARCEL' ? 'Type 2: Parcel / Courier' : 'Type 1: COD Delivery'}
                </span>
              </div>
              {createdOrder.checkoutInfo?.checkoutType === 'PARCEL' && (
                <>
                  <div className="flex flex-wrap justify-between gap-1.5">
                    <span className="text-slate-500 font-medium">Parcel ID:</span>
                    <span className="font-mono font-bold text-purple-700 break-all">{(createdOrder.checkoutInfo as any).parcelId}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-1.5">
                    <span className="text-slate-500 font-medium">Velouria ID:</span>
                    <span className="font-mono font-bold text-slate-800 break-all">{(createdOrder.checkoutInfo as any).velouriaId}</span>
                  </div>
                  <div className="flex flex-wrap justify-between gap-1.5">
                    <span className="text-slate-500 font-medium">Customer on Parcel:</span>
                    <span className="font-bold text-slate-800 break-words">{(createdOrder.checkoutInfo as any).deliveryName}</span>
                  </div>
                </>
              )}
              <div className="flex flex-wrap justify-between gap-1.5">
                <span className="text-slate-500 font-medium">Items / Units:</span>
                <span className="font-bold text-slate-800">{createdOrder.items?.length || 0} products ({createdOrder.totalUnits} units)</span>
              </div>
              <div className="flex flex-wrap justify-between gap-1.5">
                <span className="text-slate-500 font-medium">Grand Total:</span>
                <span className="font-bold text-indigo-600 font-mono tabular-nums">৳{createdOrder.finalAmount.toLocaleString()}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-1.5">
                <span className="text-slate-500 font-medium">Advance Paid:</span>
                <span className="font-bold text-emerald-600 font-mono tabular-nums">৳{(createdOrder.paidAmount || 0).toLocaleString()}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-1.5 border-t border-slate-200 pt-2">
                <span className="text-slate-700 font-bold">Balance Added to Due:</span>
                <span className="font-bold text-rose-600 font-mono tabular-nums">৳{(createdOrder.dueAmount || 0).toLocaleString()}</span>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center justify-center gap-2 sm:gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => printInvoice(wholesaleOrderToOrder(createdOrder))}
                className="px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Printer size={15} className="shrink-0" />
                <span>Print Invoice</span>
              </button>
              <button
                type="button"
                onClick={() => downloadInvoicePDF(wholesaleOrderToOrder(createdOrder))}
                className="px-3.5 sm:px-4 py-2.5 text-xs sm:text-sm font-bold text-[#C81E78] bg-pink-50 border border-pink-200 hover:bg-pink-100 rounded-xl transition-all shadow-sm flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Download size={15} className="shrink-0" />
                <span>Download PDF</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setCreatedOrder(null);
                  setOrderItems([]);
                  setCodPriceInput('');
                  setParcelId('');
                  setVelouriaId('');
                  setParcelCustomerName('');
                  setParcelCodPrice('');
                  setParcelNote('');
                  setOrderNote('');
                  setDeliveryCharge(0);
                  setDiscount(0);
                  setPaidAmount(0);
                  setPaymentReference('');
                }}
                className="col-span-2 sm:col-span-1 px-4 sm:px-5 py-2.5 text-xs sm:text-sm font-bold text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-xl transition-all shadow-sm cursor-pointer"
              >
                + Create Another Order
              </button>
              <button
                type="button"
                onClick={onClose}
                className="col-span-2 sm:col-span-1 px-6 py-2.5 text-xs sm:text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 rounded-xl transition-all shadow-md shadow-indigo-600/20 cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        ) : (
          <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5 sm:space-y-6">
            
            {/* Error banner */}
            {errorMessage && (
              <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-rose-800 text-sm">
                <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600" />
                <span>{errorMessage}</span>
              </div>
            )}

            {/* SECTION 1: Wholesaler Selection */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  1. {isWholesalerMode ? 'Wholesale Partner Account' : 'Target Wholesaler'}
                </h3>
                {selectedCustomer && !isWholesalerMode && (
                  <button
                    type="button"
                    onClick={() => setSelectedCustomer(null)}
                    className="text-xs text-indigo-600 font-bold hover:underline"
                  >
                    Change Customer
                  </button>
                )}
              </div>

              {selectedCustomer ? (
                <div className="p-3.5 sm:p-4 bg-slate-50 border border-slate-200 rounded-2xl flex flex-col md:flex-row md:items-center justify-between gap-3 sm:gap-4">
                  <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                    <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-slate-700 font-bold shrink-0">
                      <Building2 size={18} className="text-indigo-600" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm sm:text-base font-bold text-slate-900 break-words">
                        {selectedCustomer.businessName || selectedCustomer.name}
                      </div>
                      <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="break-words">{selectedCustomer.name}</span>
                        <span>·</span>
                        <span className="font-mono break-all">{selectedCustomer.phone}</span>
                        {selectedCustomer.location && (
                          <>
                            <span>·</span>
                            <span className="break-words">{selectedCustomer.location}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Customer Financial Quick Pill */}
                  <div className="grid grid-cols-2 md:flex items-center gap-3 text-xs bg-white px-3 py-2 rounded-xl border border-slate-200 w-full md:w-auto shrink-0">
                    <div className="min-w-0">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Credit Limit</span>
                      <span className="font-mono font-bold text-slate-800 tabular-nums break-words">৳{(selectedCustomer.creditLimit || 0).toLocaleString()}</span>
                    </div>
                    <div className="hidden md:block h-6 w-px bg-slate-200" />
                    <div className="min-w-0 text-right md:text-left">
                      <span className="text-slate-400 block text-[10px] font-bold uppercase">Current Due</span>
                      <span className="font-mono font-bold text-rose-600 tabular-nums break-words">৳{(selectedCustomer.totalDue || 0).toLocaleString()}</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="relative">
                  <div className="relative">
                    <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={customerSearchTerm}
                      onChange={(e) => {
                        setCustomerSearchTerm(e.target.value);
                        setShowCustomerDropdown(true);
                      }}
                      onFocus={() => setShowCustomerDropdown(true)}
                      placeholder="Search wholesaler by name, business, phone..."
                      className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-600 transition-all"
                    />
                  </div>

                  {/* Dropdown list */}
                  {showCustomerDropdown && (
                    <div className="absolute z-20 top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl max-h-56 overflow-y-auto divide-y divide-slate-100">
                      {filteredCustomers.length === 0 ? (
                        <div className="p-4 text-center text-xs text-slate-500 font-medium">
                          No wholesale customers matching "{customerSearchTerm}"
                        </div>
                      ) : (
                        filteredCustomers.map(c => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => handleSelectCustomer(c)}
                            className="w-full text-left p-3 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="text-sm font-bold text-slate-900 truncate">
                                {c.businessName || c.name}
                              </div>
                              <div className="text-xs text-slate-500 truncate">
                                {c.name} · <span className="font-mono">{c.phone}</span> {c.location ? `· ${c.location}` : ''}
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <span className="text-xs font-mono font-semibold text-rose-600 block">
                                Due: ৳{(c.totalDue || 0).toLocaleString()}
                              </span>
                              <span className="text-[11px] text-slate-400 font-medium">
                                Limit: ৳{(c.creditLimit || 0).toLocaleString()}
                              </span>
                            </div>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* SECTION 2: Product Search & Item Entry */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                2. Order Products ({orderItems.length} items · {totalUnits} units)
              </h3>

              {/* Product Search Bar */}
              <div className="relative">
                <div className="relative">
                  <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={productSearchTerm}
                    onChange={(e) => {
                      setProductSearchTerm(e.target.value);
                      setShowProductDropdown(true);
                    }}
                    onFocus={() => setShowProductDropdown(true)}
                    placeholder="Search product catalog by name, brand, SKU, or barcode to add..."
                    className="w-full pl-10 pr-4 py-2.5 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:ring-4 focus:ring-indigo-500/10 focus:border-indigo-600 transition-all"
                  />
                </div>

                {/* Dropdown list */}
                {showProductDropdown && productSearchTerm.trim().length > 0 && (
                  <div className="absolute z-20 top-full left-0 right-0 mt-1.5 bg-white border border-slate-200 rounded-xl shadow-xl max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {filteredProducts.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500 font-medium">
                        No products matching "{productSearchTerm}"
                      </div>
                    ) : (
                      filteredProducts.map(p => {
                        const stock = Number(p.stock || 0);
                        const isOutOfStock = stock <= 0;
                        const wsPrice = p.wholesalePrice || p.discountRetailPrice || p.retailPrice || p.price || 0;

                        return (
                          <button
                            key={p.id}
                            type="button"
                            disabled={isOutOfStock}
                            onClick={() => handleAddProduct(p)}
                            className={`w-full text-left p-3 hover:bg-slate-50 flex items-center justify-between gap-2 transition-colors ${
                              isOutOfStock ? 'opacity-50 cursor-not-allowed' : ''
                            }`}
                          >
                            <div className="flex items-center gap-2.5 sm:gap-3 min-w-0 flex-1">
                              {p.image ? (
                                <img
                                  src={p.image}
                                  alt={p.name}
                                  className="w-9 h-9 object-cover rounded-lg border border-slate-200 shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                  <Package size={16} />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <div className="text-xs sm:text-sm font-bold text-slate-900 line-clamp-1">{p.name}</div>
                                <div className="text-[11px] sm:text-xs text-slate-500 truncate">
                                  {p.brand} {p.sku ? `· SKU: ${p.sku}` : ''}
                                </div>
                              </div>
                            </div>
                            <div className="text-right shrink-0">
                              <div className="text-xs sm:text-sm font-bold font-mono text-indigo-600 tabular-nums">
                                ৳{Number(wsPrice).toLocaleString()}
                              </div>
                              <div className={`text-[11px] sm:text-xs font-semibold ${isOutOfStock ? 'text-rose-600' : 'text-emerald-600'}`}>
                                {isOutOfStock ? 'Out of Stock' : `Stock: ${stock}`}
                              </div>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                )}
              </div>

              {/* Selected Items — Mobile Cards (< md) + Desktop Table (>= md) */}
              {orderItems.length > 0 ? (
                <div className="border border-slate-200 rounded-2xl overflow-hidden shadow-sm">
                  {/* Mobile Item Cards */}
                  <div className="md:hidden p-2.5 bg-slate-100/70 space-y-2.5">
                    {orderItems.map((item, index) => {
                      const lineTotal = item.unitPrice * item.quantity;
                      const stock = Number(item.product.stock || 0);
                      return (
                        <div key={item.productId} className="bg-white border border-slate-200/90 rounded-xl p-3 shadow-xs space-y-2.5">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              {item.product.image ? (
                                <img
                                  src={item.product.image}
                                  alt={item.product.name}
                                  className="w-9 h-9 object-cover rounded-lg border border-slate-200 shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              ) : (
                                <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400 shrink-0">
                                  <Package size={15} />
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-slate-900 block text-xs leading-snug break-words">
                                  {item.product.name}
                                </span>
                                <span className="text-[11px] text-slate-500 block truncate">
                                  {item.product.brand} · Stock: {stock}
                                </span>
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleRemoveItem(index)}
                              className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors shrink-0"
                              aria-label="Remove item"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>

                          <div className="grid grid-cols-3 gap-2 items-end bg-slate-50 rounded-xl p-2 border border-slate-100">
                            <div>
                              <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Qty</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleQuantityChange(index, item.quantity - 1)}
                                  className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 font-bold flex items-center justify-center text-xs shrink-0"
                                >
                                  -
                                </button>
                                <input
                                  type="number"
                                  value={item.quantity}
                                  min="1"
                                  max={stock}
                                  onChange={(e) => handleQuantityChange(index, Number(e.target.value))}
                                  className="w-10 py-1 text-center font-mono font-bold text-xs bg-white border border-slate-300 rounded-lg focus:border-indigo-600 tabular-nums"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleQuantityChange(index, item.quantity + 1)}
                                  disabled={item.quantity >= stock}
                                  className="w-7 h-7 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 disabled:opacity-40 text-slate-700 font-bold flex items-center justify-center text-xs shrink-0"
                                >
                                  +
                                </button>
                              </div>
                            </div>

                            <div>
                              <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Unit (৳)</span>
                              {isWholesalerMode ? (
                                <span className="font-mono font-bold text-xs text-slate-800 tabular-nums block py-1">
                                  ৳{item.unitPrice.toLocaleString()}
                                </span>
                              ) : (
                                <input
                                  type="number"
                                  value={item.unitPrice}
                                  min="0"
                                  onChange={(e) => handlePriceChange(index, Number(e.target.value))}
                                  className="w-full py-1 px-2 text-right font-mono font-bold text-xs bg-white border border-slate-300 rounded-lg focus:border-indigo-600 tabular-nums"
                                />
                              )}
                            </div>

                            <div className="text-right min-w-0">
                              <span className="text-[10px] font-bold uppercase text-slate-400 block mb-1">Total</span>
                              <span className="font-mono font-black text-indigo-700 text-xs tabular-nums block py-1 break-words">
                                ৳{lineTotal.toLocaleString()}
                              </span>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop Table (>= md) */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead>
                        <tr className="bg-slate-50 border-b border-slate-200 text-slate-500 text-xs uppercase font-bold tracking-wider">
                          <th className="p-3">Product</th>
                          <th className="p-3 text-center">Stock</th>
                          <th className="p-3 text-center w-28">Quantity</th>
                          <th className="p-3 text-right w-32">Unit Price (৳)</th>
                          <th className="p-3 text-right w-28">Total (৳)</th>
                          <th className="p-3 text-center w-12"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {orderItems.map((item, index) => {
                          const lineTotal = item.unitPrice * item.quantity;
                          const stock = Number(item.product.stock || 0);

                          return (
                            <tr key={item.productId} className="hover:bg-slate-50/60">
                              <td className="p-3">
                                <div className="flex items-center gap-2.5">
                                  {item.product.image ? (
                                    <img
                                      src={item.product.image}
                                      alt={item.product.name}
                                      className="w-8 h-8 object-cover rounded-lg border border-slate-200"
                                      referrerPolicy="no-referrer"
                                    />
                                  ) : (
                                    <div className="w-8 h-8 rounded-lg bg-slate-100 flex items-center justify-center text-slate-400">
                                      <Package size={14} />
                                    </div>
                                  )}
                                  <div>
                                    <span className="font-bold text-slate-900 block text-xs line-clamp-1">
                                      {item.product.name}
                                    </span>
                                    <span className="text-[11px] text-slate-500">
                                      {item.product.brand} {item.product.sku ? `· ${item.product.sku}` : ''}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="p-3 text-center text-xs font-mono font-medium text-slate-600 tabular-nums">
                                {stock}
                              </td>
                              <td className="p-3">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleQuantityChange(index, item.quantity - 1)}
                                    className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 font-bold flex items-center justify-center text-xs"
                                  >
                                    -
                                  </button>
                                  <input
                                    type="number"
                                    value={item.quantity}
                                    min="1"
                                    max={stock}
                                    onChange={(e) => handleQuantityChange(index, Number(e.target.value))}
                                    className="w-12 py-1 text-center font-mono font-bold text-xs bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-indigo-600 tabular-nums"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleQuantityChange(index, item.quantity + 1)}
                                    disabled={item.quantity >= stock}
                                    className="w-6 h-6 rounded bg-slate-100 hover:bg-slate-200 disabled:opacity-40 text-slate-700 font-bold flex items-center justify-center text-xs"
                                  >
                                    +
                                  </button>
                                </div>
                              </td>
                              <td className="p-3 text-right">
                                {isWholesalerMode ? (
                                  <span className="font-mono font-bold text-xs text-slate-800 tabular-nums">
                                    ৳{item.unitPrice.toLocaleString()}
                                  </span>
                                ) : (
                                  <input
                                    type="number"
                                    value={item.unitPrice}
                                    min="0"
                                    onChange={(e) => handlePriceChange(index, Number(e.target.value))}
                                    className="w-24 py-1 px-2 text-right font-mono font-bold text-xs bg-slate-50 border border-slate-300 rounded focus:bg-white focus:border-indigo-600 tabular-nums"
                                  />
                                )}
                              </td>
                              <td className="p-3 text-right font-mono font-bold text-slate-900 text-xs tabular-nums">
                                ৳{lineTotal.toLocaleString()}
                              </td>
                              <td className="p-3 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(index)}
                                  className="p-1 text-slate-400 hover:text-rose-600 rounded transition-colors"
                                >
                                  <Trash2 size={15} />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="p-6 border border-dashed border-slate-300 rounded-2xl text-center text-slate-500 text-xs font-medium">
                  Search and add products above to start building the wholesale order.
                </div>
              )}
            </div>

            {/* SECTION 3: Delivery Information & Financial Breakdown */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-5 pt-2 border-t border-slate-200">
              
              {/* Left Column: Checkout Type & Delivery / Parcel Form */}
              <div className="space-y-3 min-w-0">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  3. Delivery & Checkout Method
                </h3>

                {/* 2-Type Selector: COD Delivery vs Parcel / Courier */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutType('COD_DIRECT');
                      setErrorMessage(null);
                    }}
                    className={`p-3 rounded-xl border-2 text-left transition cursor-pointer relative ${
                      checkoutType === 'COD_DIRECT'
                        ? 'bg-pink-50/60 border-[#E91E8C] ring-2 ring-pink-500/15'
                        : 'bg-white border-slate-200 hover:border-pink-200 text-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          checkoutType === 'COD_DIRECT' ? 'bg-[#E91E8C] text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          <Truck size={15} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-slate-900 block leading-tight">Type 1: COD Delivery</span>
                          <span className="text-[10px] text-slate-500 font-semibold block truncate">Direct Fulfillment</span>
                        </div>
                      </div>
                      {checkoutType === 'COD_DIRECT' && (
                        <span className="w-4 h-4 rounded-full bg-[#E91E8C] text-white flex items-center justify-center shrink-0">
                          <Check size={10} />
                        </span>
                      )}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setCheckoutType('PARCEL_COURIER');
                      setErrorMessage(null);
                    }}
                    className={`p-3 rounded-xl border-2 text-left transition cursor-pointer relative ${
                      checkoutType === 'PARCEL_COURIER'
                        ? 'bg-purple-50/60 border-purple-600 ring-2 ring-purple-500/15'
                        : 'bg-white border-slate-200 hover:border-purple-200 text-slate-600'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="flex items-center gap-2">
                        <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                          checkoutType === 'PARCEL_COURIER' ? 'bg-purple-600 text-white' : 'bg-slate-100 text-slate-600'
                        }`}>
                          <PackageCheck size={15} />
                        </div>
                        <div className="min-w-0">
                          <span className="text-xs font-black text-slate-900 block leading-tight">Type 2: Parcel / Courier</span>
                          <span className="text-[10px] text-slate-500 font-semibold block truncate">Existing Consignment</span>
                        </div>
                      </div>
                      {checkoutType === 'PARCEL_COURIER' && (
                        <span className="w-4 h-4 rounded-full bg-purple-600 text-white flex items-center justify-center shrink-0">
                          <Check size={10} />
                        </span>
                      )}
                    </div>
                  </button>
                </div>

                {/* TYPE 1: COD DELIVERY FORM */}
                {checkoutType === 'COD_DIRECT' ? (
                  <div className="space-y-3 bg-pink-50/20 border border-pink-100 rounded-2xl p-3.5">
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Recipient / Customer Full Name <span className="text-rose-500">*</span>
                      </label>
                      <input
                        type="text"
                        value={deliveryName}
                        onChange={(e) => setDeliveryName(e.target.value)}
                        placeholder="Receiver / End Customer Name"
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:border-[#E91E8C] outline-none"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Contact Phone <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={deliveryPhone}
                          onChange={(e) => setDeliveryPhone(e.target.value)}
                          placeholder="017XXXXXXXX"
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-mono font-medium text-slate-900 focus:border-[#E91E8C] outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Courier Partner
                        </label>
                        <select
                          value={courier}
                          onChange={(e) => setCourier(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-900 focus:border-[#E91E8C] outline-none"
                        >
                          <option value="Steadfast">Steadfast Courier</option>
                          <option value="Pathao">Pathao Courier</option>
                          <option value="RedX">RedX Logistics</option>
                          <option value="Paperfly">Paperfly</option>
                          <option value="Hub Delivery">SA Paribahan / Sundarban Hub</option>
                          <option value="Self Pickup">Store Self Pickup</option>
                        </select>
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Complete Shipping Address {isWholesalerMode && <span className="text-rose-500">*</span>}
                      </label>
                      <textarea
                        rows={2}
                        value={deliveryAddress}
                        onChange={(e) => setDeliveryAddress(e.target.value)}
                        placeholder="House No, Road / Sector, Area, Thana / District..."
                        className="w-full p-2.5 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:border-[#E91E8C] outline-none resize-none"
                      />
                    </div>

                    {/* Optional COD Selling Price */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          COD Price (Customer Selling Price ৳)
                        </label>
                        {parsedCodPrice > 0 && (
                          <span className={`text-[10px] font-bold font-mono ${
                            estimatedWholesalerMargin >= 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}>
                            Margin: {estimatedWholesalerMargin >= 0 ? '+' : '-'}৳{Math.abs(estimatedWholesalerMargin).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={codPriceInput}
                        onChange={(e) => setCodPriceInput(e.target.value)}
                        placeholder={`Optional · Default ৳${itemsSubtotal.toLocaleString()}`}
                        className="w-full px-3 py-2 bg-white border border-pink-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:border-[#E91E8C] outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Order / Dispatch Notes
                      </label>
                      <input
                        type="text"
                        value={orderNote}
                        onChange={(e) => setOrderNote(e.target.value)}
                        placeholder="Special packing instructions or notes..."
                        className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-xs font-medium text-slate-900 focus:border-[#E91E8C] outline-none"
                      />
                    </div>
                  </div>
                ) : (
                  /* TYPE 2: PARCEL / COURIER FORM */
                  <div className="space-y-3 bg-purple-50/30 border border-purple-200 rounded-2xl p-3.5">
                    <div className="p-2.5 bg-purple-50 rounded-xl border border-purple-100 text-[11px] text-purple-900 flex items-start gap-2">
                      <Info size={14} className="text-purple-600 shrink-0 mt-0.5" />
                      <span>
                        Use for pre-booked courier parcels (Steadfast, Velouria, Pathao, etc.). Warehouse will label the parcel using these tracking IDs.
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Parcel ID / Tracking Code <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <Hash size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={parcelId}
                            onChange={(e) => setParcelId(e.target.value)}
                            placeholder="STF-84920492"
                            className="w-full pl-7 pr-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:border-purple-600 outline-none"
                          />
                        </div>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Velouria ID / Reference <span className="text-rose-500">*</span>
                        </label>
                        <div className="relative">
                          <FileText size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
                          <input
                            type="text"
                            value={velouriaId}
                            onChange={(e) => setVelouriaId(e.target.value)}
                            placeholder="VEL-49204"
                            className="w-full pl-7 pr-2.5 py-2 bg-white border border-purple-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:border-purple-600 outline-none"
                          />
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Customer Name on Parcel <span className="text-rose-500">*</span>
                        </label>
                        <input
                          type="text"
                          value={parcelCustomerName}
                          onChange={(e) => setParcelCustomerName(e.target.value)}
                          placeholder="e.g. Farhana Yasmin"
                          className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-medium text-slate-900 focus:border-purple-600 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Courier Partner
                        </label>
                        <select
                          value={parcelCourier}
                          onChange={(e) => setParcelCourier(e.target.value)}
                          className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-bold text-slate-900 focus:border-purple-600 outline-none"
                        >
                          <option value="Steadfast">Steadfast Courier</option>
                          <option value="Velouria">Velouria</option>
                          <option value="Pathao">Pathao Courier</option>
                          <option value="RedX">RedX Logistics</option>
                          <option value="Paperfly">Paperfly</option>
                          <option value="Hub Delivery">SA Paribahan / Sundarban Hub</option>
                        </select>
                      </div>
                    </div>

                    {/* COD Price for Parcel */}
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-1 mb-1">
                        <label className="block text-xs font-semibold text-slate-700">
                          COD Price (Parcel Collection ৳)
                        </label>
                        {parsedCodPrice > 0 && (
                          <span className={`text-[10px] font-bold font-mono ${
                            estimatedWholesalerMargin >= 0 ? 'text-emerald-700' : 'text-amber-700'
                          }`}>
                            Margin: {estimatedWholesalerMargin >= 0 ? '+' : '-'}৳{Math.abs(estimatedWholesalerMargin).toLocaleString()}
                          </span>
                        )}
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={parcelCodPrice}
                        onChange={(e) => setParcelCodPrice(e.target.value)}
                        placeholder={`Optional · Default ৳${itemsSubtotal.toLocaleString()}`}
                        className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-mono font-bold text-slate-900 focus:border-purple-600 outline-none"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Parcel / Packing Note
                      </label>
                      <input
                        type="text"
                        value={parcelNote}
                        onChange={(e) => setParcelNote(e.target.value)}
                        placeholder="Optional packing or courier dispatch notes..."
                        className="w-full px-3 py-2 bg-white border border-purple-200 rounded-xl text-xs font-medium text-slate-900 focus:border-purple-600 outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Right Column: Pricing & Payment Breakdown */}
              <div className="space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  {isWholesalerMode ? '4. Wholesale Order Summary' : '4. Payment & Financial Settlement'}
                </h3>

                {isWholesalerMode ? (
                  <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3 text-xs">
                    <div className="space-y-2">
                      <div className="flex justify-between text-slate-600">
                        <span>Total Items / Units:</span>
                        <span className="font-mono font-bold text-slate-900">
                          {orderItems.length} items ({totalUnits} units)
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Wholesale Cost:</span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          ৳{itemsSubtotal.toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between text-slate-600">
                        <span>Customer COD Value:</span>
                        <span className="font-mono font-bold text-[#E91E8C] tabular-nums">
                          ৳{(parsedCodPrice > 0 ? parsedCodPrice : itemsSubtotal).toLocaleString()}
                        </span>
                      </div>
                      <div className="flex justify-between pt-2 border-t border-slate-200 text-sm font-black">
                        <span className="text-slate-900">Estimated Margin:</span>
                        <span className={`font-mono tabular-nums ${
                          (parsedCodPrice > 0 ? estimatedWholesalerMargin : 0) >= 0
                            ? 'text-emerald-600'
                            : 'text-rose-600'
                        }`}>
                          {(parsedCodPrice > 0 ? estimatedWholesalerMargin : 0) >= 0 ? '+' : '-'}৳
                          {Math.abs(parsedCodPrice > 0 ? estimatedWholesalerMargin : 0).toLocaleString()}
                        </span>
                      </div>
                    </div>

                    <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-amber-900">
                      <Info size={15} className="shrink-0 text-amber-600 mt-0.5" />
                      <span className="leading-relaxed">
                        Orders placed from your Wholesale Profile are submitted with <strong>Pending</strong> status. Our warehouse team will verify stock, confirm the order, and update your ledger.
                      </span>
                    </div>
                  </div>
                ) : (
                <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 space-y-3">
                  
                  {/* Financial inputs */}
                  <div className="grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="text-slate-600 font-medium block mb-1">Delivery Charge (৳)</label>
                      <input
                        type="number"
                        value={deliveryCharge}
                        min="0"
                        onChange={(e) => setDeliveryCharge(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900 tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="text-slate-600 font-medium block mb-1">Special Discount (৳)</label>
                      <input
                        type="number"
                        value={discount}
                        min="0"
                        onChange={(e) => setDiscount(Math.max(0, Number(e.target.value) || 0))}
                        className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-bold text-slate-900 tabular-nums"
                      />
                    </div>
                  </div>

                  {/* Calculations */}
                  <div className="pt-2 border-t border-slate-200 space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-600">
                      <span>Products Subtotal:</span>
                      <span className="font-mono font-semibold tabular-nums">৳{itemsSubtotal.toLocaleString()}</span>
                    </div>
                    <div className="flex justify-between text-slate-600">
                      <span>Delivery Charge:</span>
                      <span className="font-mono font-semibold tabular-nums">+৳{deliveryCharge.toLocaleString()}</span>
                    </div>
                    {discount > 0 && (
                      <div className="flex justify-between text-emerald-600 font-semibold">
                        <span>Discount / Adjustment:</span>
                        <span className="font-mono tabular-nums">-৳{discount.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between text-sm font-black text-slate-900 pt-1 border-t border-slate-200">
                      <span>Grand Total:</span>
                      <span className="font-mono text-indigo-600 tabular-nums">৳{grandTotal.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Payment controls */}
                  <div className="pt-3 border-t border-slate-200 space-y-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-1.5">
                      <label className="text-xs font-bold text-slate-700">
                        Advance / Paid Amount (৳)
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={handleSetPaidZero}
                          className="text-[11px] font-bold px-2 py-0.5 rounded bg-slate-200 hover:bg-slate-300 text-slate-700"
                        >
                          Full Due (৳0)
                        </button>
                        <button
                          type="button"
                          onClick={handleSetPaidFull}
                          className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 hover:bg-emerald-200 text-emerald-800"
                        >
                          Full Paid
                        </button>
                      </div>
                    </div>

                    <input
                      type="number"
                      value={paidAmount}
                      min="0"
                      max={grandTotal}
                      onChange={(e) => setPaidAmount(Math.max(0, Math.min(grandTotal, Number(e.target.value) || 0)))}
                      className="w-full px-3 py-2 bg-white border border-slate-300 rounded-xl text-sm font-mono font-black text-emerald-700 tabular-nums focus:border-emerald-600"
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                      <div>
                        <label className="text-slate-600 font-medium block mb-1">Payment Method</label>
                        <select
                          value={paymentMethod}
                          onChange={(e) => setPaymentMethod(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-semibold text-slate-900"
                        >
                          <option value="Cash">Cash at Office / Store</option>
                          <option value="bKash">bKash Merchant / Personal</option>
                          <option value="Nagad">Nagad</option>
                          <option value="Bank Transfer">Bank Wire / Deposit</option>
                          <option value="Cheque">Cheque</option>
                          <option value="Credit / Due">Credit / Ledger Due</option>
                        </select>
                      </div>

                      <div>
                        <label className="text-slate-600 font-medium block mb-1">TrxID / Reference</label>
                        <input
                          type="text"
                          value={paymentReference}
                          onChange={(e) => setPaymentReference(e.target.value)}
                          placeholder="TrxID / Cheque #"
                          className="w-full px-2.5 py-1.5 bg-white border border-slate-300 rounded-lg text-xs font-mono font-medium text-slate-900"
                        />
                      </div>
                    </div>

                    {/* Balance Due Display */}
                    <div className="p-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center justify-between gap-1 text-xs">
                      <span className="font-bold text-slate-700">Remaining Due to Ledger:</span>
                      <span className="font-mono font-black text-rose-600 text-sm tabular-nums">
                        ৳{balanceDue.toLocaleString()}
                      </span>
                    </div>

                    {/* Credit warning */}
                    {isCreditExceeded && (
                      <div className="p-2.5 bg-amber-50 border border-amber-200 rounded-xl flex items-start gap-2 text-amber-800 text-xs">
                        <ShieldAlert size={16} className="shrink-0 text-amber-600 mt-0.5" />
                        <span>
                          <strong>Credit Alert:</strong> This order will exceed the customer's credit limit (৳{(selectedCustomer?.creditLimit || 0).toLocaleString()}). Super Admin override permitted.
                        </span>
                      </div>
                    )}
                  </div>

                </div>
                )}
              </div>

            </div>

          </div>
        )}

        {/* Footer Actions */}
        {!createdOrder && (
          <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-t border-slate-200 bg-slate-50 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-semibold text-slate-600 hover:text-slate-800 bg-white sm:bg-transparent border border-slate-200 sm:border-transparent hover:bg-slate-200/60 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <div className="flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4 w-full sm:w-auto">
              <div className="flex items-center justify-between sm:block sm:text-right px-1 sm:px-0">
                <span className="text-xs text-slate-500 font-medium sm:block">Total Payable</span>
                <span className="text-base font-black font-mono text-indigo-600 tabular-nums">৳{grandTotal.toLocaleString()}</span>
              </div>
              <button
                type="button"
                onClick={handleSubmitOrder}
                disabled={isSubmitting || orderItems.length === 0 || !selectedCustomer}
                className="w-full sm:w-auto px-5 sm:px-6 py-2.5 text-sm font-bold text-white bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 rounded-xl transition-all shadow-md shadow-indigo-600/20 flex items-center justify-center gap-2"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={16} className="animate-spin" />
                    Placing Order...
                  </>
                ) : (
                  <>
                    <Receipt size={16} className="shrink-0" />
                    {isWholesalerMode ? 'Submit Wholesale Order' : 'Confirm & Create Order'}
                  </>
                )}
              </button>
            </div>
          </div>
        )}

      </div>
    </div>
  );
}
