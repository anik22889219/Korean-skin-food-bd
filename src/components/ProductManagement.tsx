import React, { useState, useEffect, useRef, useMemo } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { productService } from '../services/productService';
import { taxonomyService } from '../services/taxonomyService';
import { useProducts } from '../hooks/queries/products';
import { useCategories } from '../hooks/queries/categories';
import { useBrands } from '../hooks/queries/brands';
import { useAllTaxonomies } from '../hooks/queries/taxonomies';
import { agentService } from '../services/agentService';
import { authFetch } from '../services/apiClient';
import { cloudinaryService } from '../services/cloudinaryService';
import { Product, TaxonomyDimensionType } from '../types';
import { MediaLibraryModal } from './MediaLibraryModal';
import { 
  auditProductsBarcodes, 
  checkDuplicateBarcode, 
  normalizeBarcode, 
  validateBarcodeFormat,
  extractCodeFromScanText,
  scanBarcodeFromImageFile,
  scanBarcodeFromLiveVideoSnapshot,
  applyCameraTrackConstraints,
  startUnifiedCameraScanner,
  ScannerController,
  BarcodeAuditReport 
} from '../utils/barcode';
import { 
  Plus, Wand2, QrCode, Search, 
  Trash2, Edit, AlertCircle, CheckCircle, X, 
  Image as ImageIcon, Languages, HelpCircle, Eye, EyeOff,
  Barcode, ShieldAlert, Check, RefreshCw, Camera, Tag, Info,
  LayoutGrid, List, Package, AlertTriangle, Layers, Copy, DollarSign, ArrowUpDown,
  Globe, FileText, Sparkles, Banknote, Download, FileSpreadsheet, Box, SlidersHorizontal,
  Filter, Droplets, Droplet, Target, ChevronDown, ChevronUp, CheckCircle2,
  Calendar, Building2, User, ExternalLink
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { KOREAN_BRANDS, getUniqueBrandList, isSameBrand, getCanonicalBrandName } from '../data/brands';
import { normalizeProductPricing, getRetailPrice, getWholesalePrice, getComboEffectiveStock } from '../utils/pricing';
import { ComboPackageModal } from './ComboPackageModal';
import { evaluateProductCompleteness } from '../utils/productCompleteness';

const SINGLE_CATEGORIES = [
  'All', 
  'Cleanser', 
  'Toner', 
  'Serum & Essence', 
  'Cream & Moisturizer', 
  'Sunscreen', 
  'Lip Care',
  'Eye Care',
  'Mask & Pack',
  'Exfoliator',
  'Body & Hair Care',
  'Oral Care',
  'Supplements',
  'Spot Treatment',
  'Makeup & Tone-Up'
];

const getExpiryBadgeInfo = (expiryDate?: string): { label: string; tone: 'expired' | 'soon' | 'ok' } | null => {
  if (!expiryDate || !expiryDate.trim()) return null;
  const parsed = new Date(`${expiryDate.trim()}T00:00:00`);
  if (isNaN(parsed.getTime())) {
    return { label: expiryDate.trim(), tone: 'ok' };
  }
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diffDays = Math.ceil((parsed.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
  if (diffDays < 0) return { label: `Expired (${expiryDate.trim()})`, tone: 'expired' };
  if (diffDays <= 60) return { label: `Exp in ${diffDays}d (${expiryDate.trim()})`, tone: 'soon' };
  return { label: `Exp: ${expiryDate.trim()}`, tone: 'ok' };
};

export const ProductManagement: React.FC = () => {
  const navigate = useNavigate();
  const { profile, user, isSuperAdmin } = useAuth();
  const hasSuperAdminAccess = isSuperAdmin || profile?.role === 'super_admin' || user?.email === 'koreanskinfood.bd@gmail.com';

  const { data: products = [], isLoading: isProductsLoading, refetch: refetchProducts } = useProducts();
  const { data: categories = SINGLE_CATEGORIES } = useCategories();
  const { data: brandsData } = useBrands();

  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [selectedProductForPopup, setSelectedProductForPopup] = useState<Product | null>(null);
  const [isAddingProduct, setIsAddingProduct] = useState(false);
  const [isComboModalOpen, setIsComboModalOpen] = useState(false);
  const [comboToEdit, setComboToEdit] = useState<Product | null>(null);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  
  // Scanned Barcode & Confirmation Modal States
  const [pendingScannedBarcode, setPendingScannedBarcode] = useState<string | null>(null);
  const [confirmationProductData, setConfirmationProductData] = useState<Product | null>(null);
  const [isConfirmationModalOpen, setIsConfirmationModalOpen] = useState(false);
  const [isSavingConfirmedProduct, setIsSavingConfirmedProduct] = useState(false);
  
  // Barcode Audit Modal State
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [auditResult, setAuditResult] = useState<BarcodeAuditReport | null>(null);

  // Search and dynamic taxonomy filters
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('All');
  const [brandFilter, setBrandFilter] = useState('All');
  const [skinTypeFilter, setSkinTypeFilter] = useState('All');
  const [concernFilter, setConcernFilter] = useState('All');
  const [benefitFilter, setBenefitFilter] = useState('All');
  const [routineStepFilter, setRoutineStepFilter] = useState('All');
  const [ingredientFilter, setIngredientFilter] = useState('All');
  const [stockStatusFilter, setStockStatusFilter] = useState<'all' | 'in_stock' | 'low_stock' | 'out_of_stock'>('all');
  const [sortBy, setSortBy] = useState<'newest' | 'price_asc' | 'price_desc' | 'stock_asc' | 'stock_desc' | 'name_asc'>('newest');
  const [isAdvancedFiltersExpanded, setIsAdvancedFiltersExpanded] = useState(false);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [selectedBrands, setSelectedBrands] = useState<string[]>([]);
  const [selectedSkinTypes, setSelectedSkinTypes] = useState<string[]>([]);
  const [selectedConcerns, setSelectedConcerns] = useState<string[]>([]);
  const [selectedBenefits, setSelectedBenefits] = useState<string[]>([]);
  const [selectedRoutineSteps, setSelectedRoutineSteps] = useState<string[]>([]);
  const [selectedIngredients, setSelectedIngredients] = useState<string[]>([]);

  const toggleMultiSelect = (list: string[], item: string, setter: (val: string[]) => void) => {
    if (list.includes(item)) {
      setter(list.filter(i => i !== item));
    } else {
      setter([...list, item]);
    }
  };

  // Live dynamic taxonomies
  const { data: allTaxonomies = [] } = useAllTaxonomies();
  const [copiedBarcode, setCopiedBarcode] = useState<string | null>(null);
  const [isAiGeneratingContent, setIsAiGeneratingContent] = useState<string | null>(null);
  const [alertMsg, setAlertMsg] = useState<{ type: 'success' | 'warning' | 'error'; text: string } | null>(null);
  const [isExportingCsv, setIsExportingCsv] = useState(false);
  const [showCsvDropdown, setShowCsvDropdown] = useState(false);
  const csvDropdownRef = useRef<HTMLDivElement>(null);

  // Close CSV dropdown on outside click
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (csvDropdownRef.current && !csvDropdownRef.current.contains(e.target as Node)) {
        setShowCsvDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Filter ONLY Single Products (Strictly excluding combo sets / routine bundles)
  const singleProducts = useMemo(() => {
    return products.filter((p) => !p.isCombo && p.category !== 'Combo & Sets' && !p.comboConfig);
  }, [products]);

  // Count combo packages for cross-navigation badge
  const comboPackagesCount = useMemo(() => {
    return products.filter((p) => p.isCombo === true || p.category === 'Combo & Sets' || !!p.comboConfig).length;
  }, [products]);

  const handleCopyBarcode = (e: React.MouseEvent, code: string) => {
    e.stopPropagation();
    if (!code) return;
    try {
      navigator.clipboard.writeText(code);
      setCopiedBarcode(code);
      setTimeout(() => setCopiedBarcode(null), 2000);
    } catch (err) {
      console.warn('Copy failed:', err);
    }
  };

  // Dynamic Real-time CSV Export for Single Products
  const handleDownloadCSV = (exportMode: 'all' | 'filtered' = 'all') => {
    if (!hasSuperAdminAccess) {
      setAlertMsg({ type: 'error', text: 'Access Denied: Only Super Admin is authorized to export the product catalog CSV.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }

    setIsExportingCsv(true);

    try {
      // Pull dynamic fresh products directly from productService live cache & query state
      const freshAllProducts = productService.getProducts();
      const freshSingleProducts = (freshAllProducts && freshAllProducts.length > 0)
        ? freshAllProducts.filter((p) => !p.isCombo && p.category !== 'Combo & Sets' && !p.comboConfig)
        : singleProducts;

      const targetList = exportMode === 'filtered' ? filteredProducts : freshSingleProducts;

      if (!targetList || targetList.length === 0) {
        setAlertMsg({ type: 'warning', text: 'No single products available to export.' });
        setTimeout(() => setAlertMsg(null), 4000);
        setIsExportingCsv(false);
        setShowCsvDropdown(false);
        return;
      }

      const escapeCsvCell = (val: any): string => {
        if (val === null || val === undefined) return '""';
        const str = String(val).replace(/"/g, '""');
        return `"${str}"`;
      };

      const headers = [
        'Product ID',
        'Product Type',
        'Product Name',
        'Product Name (Bangla)',
        'Brand',
        'Category',
        'Barcode / EAN-13',
        'SKU',
        'Volume / Size',
        'Current Stock (Units)',
        'Stock Status',
        'Low Stock Alert Threshold',
        'Import Cost (BDT)',
        'Wholesale Market Price 50+ (BDT)',
        'Page Owner Price 1-49 (BDT)',
        'Website / Retail Price (BDT)',
        'Discount Retail Price (BDT)',
        'Cash Price (BDT)',
        'Total Inventory Valuation (BDT)',
        'Rating',
        'Reviews Count',
        'Skin Types',
        'Primary Image URL',
        'Additional Images Count',
        'SEO / Meta Title',
        'SEO / Meta Description',
        'Product Description (English)',
        'Product Description (Bangla)',
        'Dynamic Export Timestamp (BDT)'
      ];

      const nowFormatted = new Date().toLocaleString('en-GB', { timeZone: 'Asia/Dhaka' });

      const rows = targetList.map((p) => {
        const np = normalizeProductPricing(p);
        const stockQty = Number(p.stock) || 0;
        const retailP = getRetailPrice(np);
        const threshold = p.lowStockThreshold ?? 5;
        const stockStatus = stockQty === 0 
          ? 'Out of Stock' 
          : stockQty <= threshold 
            ? 'Low Stock' 
            : 'In Stock';
        const totalValuation = stockQty * retailP;
        const galleryCount = Array.isArray(p.images) ? p.images.length : 0;

        return [
          escapeCsvCell(p.id),
          escapeCsvCell('Single Product'),
          escapeCsvCell(p.name),
          escapeCsvCell(p.nameBN || ''),
          escapeCsvCell(p.brand || ''),
          escapeCsvCell(p.category || ''),
          escapeCsvCell(p.barcode || ''),
          escapeCsvCell(p.sku || ''),
          escapeCsvCell(p.ml || ''),
          escapeCsvCell(stockQty),
          escapeCsvCell(stockStatus),
          escapeCsvCell(threshold),
          escapeCsvCell(np.importPrice ?? ''),
          escapeCsvCell(np.wholesalePrice50Plus ?? ''),
          escapeCsvCell(np.wholesalePrice ?? ''),
          escapeCsvCell(retailP),
          escapeCsvCell(np.discountRetailPrice ?? ''),
          escapeCsvCell(np.cashPrice ?? ''),
          escapeCsvCell(totalValuation),
          escapeCsvCell(p.rating ?? 0),
          escapeCsvCell(p.reviewsCount ?? 0),
          escapeCsvCell(Array.isArray(p.skinTypes) ? p.skinTypes.join(', ') : ''),
          escapeCsvCell(p.image || ''),
          escapeCsvCell(galleryCount),
          escapeCsvCell(p.metaTitle || p.seoTitle || ''),
          escapeCsvCell(p.metaDescription || ''),
          escapeCsvCell(p.description || ''),
          escapeCsvCell(p.descriptionBN || ''),
          escapeCsvCell(nowFormatted)
        ].join(',');
      });

      // Prepend UTF-8 BOM so Excel and Google Sheets render Bangla font without encoding issues
      const csvContent = '\uFEFF' + [headers.map(escapeCsvCell).join(','), ...rows].join('\r\n');
      const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      const dateStr = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);
      link.href = url;
      link.setAttribute('download', `ksf_single_products_${exportMode === 'filtered' ? 'filtered_' : 'catalog_'}${dateStr}.csv`);
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      setAlertMsg({
        type: 'success',
        text: `✅ Dynamic Single Products CSV downloaded (${targetList.length} products with live updated stock & prices).`
      });
      setTimeout(() => setAlertMsg(null), 4500);
    } catch (err: any) {
      console.error('Failed to export CSV:', err);
      setAlertMsg({
        type: 'error',
        text: 'Failed to export CSV: ' + (err?.message || 'Unknown error')
      });
      setTimeout(() => setAlertMsg(null), 4000);
    } finally {
      setIsExportingCsv(false);
      setShowCsvDropdown(false);
    }
  };

  // Inventory stats summary metrics for SINGLE products
  const inventoryMetrics = useMemo(() => {
    let totalStockUnits = 0;
    let totalValuationBDT = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;
    let discountedCount = 0;

    singleProducts.forEach((p) => {
      const np = normalizeProductPricing(p);
      const qty = Number(np.stock) || 0;
      const pr = getRetailPrice(np);
      totalStockUnits += qty;
      totalValuationBDT += qty * pr;
      if (qty === 0) {
        outOfStockCount++;
      } else if (qty <= (np.lowStockThreshold ?? 5)) {
        lowStockCount++;
      }
      if (np.discountRetailPrice && np.discountRetailPrice < np.retailPrice) {
        discountedCount++;
      }
    });

    return {
      totalProducts: singleProducts.length,
      totalStockUnits,
      totalValuationBDT,
      lowStockCount,
      outOfStockCount,
      discountedCount
    };
  }, [singleProducts]);

  // Memoized unique brands synced strictly with Categories page brand list (for the primary Brand Filter)
  const categorySyncedBrandsForFilter = useMemo(() => {
    const taxonomyBrands = allTaxonomies.filter((t) => t.type === 'brand');
    const brandMap = new Map<string, string>();

    if (taxonomyBrands.length > 0) {
      taxonomyBrands
        .filter((t) => t.isActive !== false)
        .forEach((t) => {
          const trimmed = (t.name || '').trim();
          if (trimmed && !brandMap.has(trimmed.toLowerCase())) {
            brandMap.set(trimmed.toLowerCase(), trimmed);
          }
        });
    } else {
      singleProducts.forEach((p) => {
        const trimmed = (p.brand || '').trim();
        if (trimmed && !brandMap.has(trimmed.toLowerCase())) {
          brandMap.set(trimmed.toLowerCase(), getCanonicalBrandName(trimmed));
        }
      });
    }

    return Array.from(brandMap.values()).sort((a, b) =>
      a.localeCompare(b, undefined, { sensitivity: 'base' })
    );
  }, [allTaxonomies, singleProducts]);

  // Memoized unique brands for single products filter
  const availableBrandsForFilter = useMemo(() => {
    const taxBrands = allTaxonomies.filter((t) => t.type === 'brand' && t.isActive).map((t) => t.name);
    const prodBrands = getUniqueBrandList(singleProducts);
    const merged = Array.from<string>(new Set<string>([...taxBrands, ...prodBrands]));
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic categories from live taxonomies + existing products
  const dynamicCategories = useMemo(() => {
    const taxCats = allTaxonomies.filter((t) => t.type === 'category' && t.isActive).map((t) => t.name);
    const prodCats = Array.from<string>(new Set<string>(singleProducts.map((p) => p.category).filter((c): c is string => Boolean(c))));
    const merged = Array.from<string>(new Set<string>([...taxCats, ...prodCats]));
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic skin types from live taxonomies + existing products
  const dynamicSkinTypes = useMemo(() => {
    const taxST = allTaxonomies.filter((t) => t.type === 'skin_type' && t.isActive).map((t) => t.name);
    const prodST: string[] = [];
    singleProducts.forEach((p) => {
      if (Array.isArray(p.skinTypes)) prodST.push(...p.skinTypes);
    });
    const merged = Array.from<string>(new Set<string>([...taxST, ...prodST])).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic skin concerns from live taxonomies + existing products
  const dynamicSkinConcerns = useMemo(() => {
    const taxC = allTaxonomies.filter((t) => t.type === 'skin_concern' && t.isActive).map((t) => t.name);
    const prodC: string[] = [];
    singleProducts.forEach((p) => {
      if (Array.isArray(p.concerns)) prodC.push(...p.concerns);
    });
    const merged = Array.from<string>(new Set<string>([...taxC, ...prodC])).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic target benefits from live taxonomies + existing products
  const dynamicTargetBenefits = useMemo(() => {
    const taxB = allTaxonomies.filter((t) => t.type === 'target_benefit' && t.isActive).map((t) => t.name);
    const prodB: string[] = [];
    singleProducts.forEach((p) => {
      if (Array.isArray(p.benefits)) prodB.push(...p.benefits);
    });
    const merged = Array.from<string>(new Set<string>([...taxB, ...prodB])).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic routine steps from live taxonomies + existing products
  const dynamicRoutineSteps = useMemo(() => {
    const taxR = allTaxonomies.filter((t) => t.type === 'routine_step' && t.isActive).map((t) => t.name);
    const prodR: string[] = singleProducts.map((p) => p.routineStep).filter((r): r is string => Boolean(r));
    const merged = Array.from<string>(new Set<string>([...taxR, ...prodR])).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Dynamic key ingredients from live taxonomies + existing products
  const dynamicIngredients = useMemo(() => {
    const taxI = allTaxonomies.filter((t) => t.type === 'ingredient' && t.isActive).map((t) => t.name);
    const prodI: string[] = [];
    singleProducts.forEach((p) => {
      if (Array.isArray(p.keyIngredients)) prodI.push(...p.keyIngredients);
    });
    const merged = Array.from<string>(new Set<string>([...taxI, ...prodI])).filter(Boolean);
    return merged.sort((a, b) => a.localeCompare(b));
  }, [allTaxonomies, singleProducts]);

  // Count active extra filters (Skin type, Concern, Benefit, Routine, Ingredient)
  const activeExtraFiltersCount = useMemo(() => {
    let count = 0;
    if (skinTypeFilter !== 'All') count++;
    if (concernFilter !== 'All') count++;
    if (benefitFilter !== 'All') count++;
    if (routineStepFilter !== 'All') count++;
    if (ingredientFilter !== 'All') count++;
    return count;
  }, [skinTypeFilter, concernFilter, benefitFilter, routineStepFilter, ingredientFilter]);

  // Total active filters count
  const totalActiveFiltersCount = useMemo(() => {
    let count = activeExtraFiltersCount;
    if (categoryFilter !== 'All') count++;
    if (brandFilter !== 'All') count++;
    if (stockStatusFilter !== 'all') count++;
    if (searchQuery.trim()) count++;
    return count;
  }, [activeExtraFiltersCount, categoryFilter, brandFilter, stockStatusFilter, searchQuery]);

  const handleResetAllFilters = () => {
    setSearchQuery('');
    setCategoryFilter('All');
    setBrandFilter('All');
    setSkinTypeFilter('All');
    setConcernFilter('All');
    setBenefitFilter('All');
    setRoutineStepFilter('All');
    setIngredientFilter('All');
    setStockStatusFilter('all');
    setSortBy('newest');
  };

  // Cloudinary media library popup states
  const [isMediaModalOpen, setIsMediaModalOpen] = useState(false);
  const [mediaPurpose, setMediaPurpose] = useState<'main' | 'gallery'>('main');

  // Edit Form Camera Barcode Scanner States
  const [isFormCameraActive, setIsFormCameraActive] = useState(false);
  const [isPhotoScanning, setIsPhotoScanning] = useState(false);
  const [formCameraError, setFormCameraError] = useState<string | null>(null);
  const [useFormFrontCamera, setUseFormFrontCamera] = useState(false);
  const [formCameraZoom, setFormCameraZoom] = useState<number>(1.5);
  const formScannerControllerRef = useRef<ScannerController | null>(null);

  const handleBarcodeScanResult = async (rawBarcode: string) => {
    if (!rawBarcode || !rawBarcode.trim()) return;
    const cleanBc = normalizeBarcode(rawBarcode);

    if (editingProduct && editingProduct.name && editingProduct.name.trim() !== '' && !isAddingProduct) {
      // Editing existing product -> set barcode code only
      setEditingProduct(prev => prev ? {
        ...prev,
        barcode: cleanBc,
        barcodeNormalized: cleanBc
      } : null);
      setAlertMsg({
        type: 'success',
        text: `✅ Barcode code "${cleanBc}" scanned and assigned to product!`
      });
      setTimeout(() => setAlertMsg(null), 4000);
    } else {
      // Run barcode identification flow
      await handleIdentifyProductByBarcode(cleanBc);
    }
  };

  const handleIdentifyProductByBarcode = async (rawBarcode: string) => {
    if (!rawBarcode || !rawBarcode.trim()) return;
    const cleanBc = normalizeBarcode(rawBarcode);

    setIsPhotoScanning(true);
    setAlertMsg({ type: 'info', text: `🔍 Searching inventory for barcode "${cleanBc}"...` });

    try {
      // 1. Check local catalog / inventory first
      const localMatch = productService.getProductByBarcode(cleanBc) || 
        productService.getProducts().find(p => p.barcodeNormalized === cleanBc || normalizeBarcode(p.barcode) === cleanBc);

      if (localMatch) {
        // FOUND IN INVENTORY -> Load confirmation modal for review/confirmation
        const fullProdObj: Product = {
          ...localMatch,
          barcode: cleanBc,
          barcodeNormalized: cleanBc
        } as any;
        setConfirmationProductData(fullProdObj);
        setIsConfirmationModalOpen(true);
        setAlertMsg({ 
          type: 'success', 
          text: `✅ Found in inventory: "${localMatch.name}" (${localMatch.brand})! Review product details and confirm.` 
        });
        setTimeout(() => setAlertMsg(null), 5000);
        return localMatch;
      }

      // 2. NOT FOUND IN INVENTORY ("amr inventory te na payle"):
      // Search online/Google for product name
      setAlertMsg({ type: 'info', text: `🔍 Barcode "${cleanBc}" inventory-তে পাওয়া যায়নি। Google search করে Product Name খোঁজ করা হচ্ছে...` });

      const res = await authFetch('/api/gemini/identify-barcode', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ barcode: cleanBc })
      });

      if (res.ok) {
        const data = await res.json();
        if (data && (data.name || data.brand)) {
          const foundProductName = data.name || `${data.brand || 'K-Beauty'} Skincare Item`;
          setPendingScannedBarcode(cleanBc);

          // Notify Slack of scanned barcode product import request
          authFetch('/api/slack/notify-product-import', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              productName: foundProductName,
              brand: data.brand || 'Korean Skincare',
              barcode: cleanBc,
              variant: data.variant || data.ml || 'Full Size',
              volume: data.ml || '50 ml',
              imageMatchScore: '98.5%',
              imageUrl: data.imageUrl,
              category: data.category || 'Serum & Essence',
              price: data.price || 1500,
              source: 'barcode_scan',
              performedBy: 'Barcode Scanner'
            })
          }).catch(err => console.warn('Slack notify error:', err));

          // Open instant Product Registration Confirmation Modal with AI-identified data
          const fullProdObj: Product = {
            id: 'p' + Math.floor(100 + Math.random() * 900),
            name: foundProductName,
            nameBN: data.nameBN || '',
            brand: data.brand || 'Korean Skincare',
            category: data.category || 'Serum & Essence',
            skinTypes: ['All'],
            price: Number(data.price) || 1500,
            stock: 20,
            ml: data.ml || '100ml',
            image: data.imageUrl || 'https://images.unsplash.com/photo-1608248597481-496100c8c836?w=600&auto=format&fit=crop&q=60',
            images: [],
            description: data.description || `Authentic Korean skincare product with barcode ${cleanBc}. Formulated to hydrate and restore natural radiance.`,
            descriptionBN: data.descriptionBN || 'আমদানিকৃত আসল কোরিয়ান স্কিনকেয়ার প্রোডাক্ট যা আপনার ত্বকের গভীর আর্দ্রতা ও গ্লো প্রদান করে।',
            rating: 0,
            reviewsCount: 0,
            barcode: cleanBc,
            barcodeNormalized: cleanBc,
            sku: '',
            lowStockThreshold: 5,
            generatedSeoContent: `SEO Title: ${foundProductName} | Korean Skin Food BD\nKeywords: ${data.brand || 'K-Beauty'}, skincare, Bangladesh\nMeta Description: Buy authentic ${foundProductName} in Bangladesh at Korean Skin Food BD.`
          };

          setShowUploadSelector(false);
          setConfirmationProductData(fullProdObj);
          setIsConfirmationModalOpen(true);

          setAlertMsg({
            type: 'success',
            text: `✨ Barcode identified: "${foundProductName}" (${data.brand || 'K-Beauty'})! Please review and confirm to save to inventory.`
          });
          setTimeout(() => setAlertMsg(null), 7000);
          return data;
        }
      }

      // Fallback if online search returned generic fallback:
      setPendingScannedBarcode(cleanBc);
      setShowUploadSelector(true);
      setUploadSelectorMode('name');
      setNameSearchQuery(`Barcode ${cleanBc}`);
      setAlertMsg({ type: 'warning', text: `Barcode "${cleanBc}" not in inventory. Please type product name in "Upload by Product Name" to view suggestions.` });
      setTimeout(() => setAlertMsg(null), 5000);
    } catch (err) {
      console.error("Barcode identification error:", err);
      setAlertMsg({ type: 'error', text: 'Error searching barcode online.' });
    } finally {
      setIsPhotoScanning(false);
    }
  };

  const handleLiveLensSnap = async (containerId: string) => {
    setIsPhotoScanning(true);
    setAlertMsg({ type: 'info', text: '🔍 Performing Google Lens HD Instant Scan from live camera frame...' });

    try {
      const scannedBc = await scanBarcodeFromLiveVideoSnapshot(containerId);
      if (scannedBc) {
        stopFormCameraScanner();
        await handleBarcodeScanResult(scannedBc);
      } else {
        setAlertMsg({ 
          type: 'error', 
          text: 'Could not read barcode from this instant frame. Tip: Hold camera ~15cm away (do not place too close to avoid lens focus blur) and tap "📸 Lens Live Snap" again!' 
        });
        setTimeout(() => setAlertMsg(null), 5000);
      }
    } catch (err) {
      console.error("Live Lens snap error:", err);
      setAlertMsg({ type: 'error', text: 'Error performing live Lens snapshot scan.' });
    } finally {
      setIsPhotoScanning(false);
    }
  };

  const handleZoomChange = async (newZoom: number) => {
    setFormCameraZoom(newZoom);
    if (isFormCameraActive) {
      await applyCameraTrackConstraints("edit-form-barcode-scanner-container", { zoom: newZoom, triggerFocus: true });
    }
  };

  const handleGoogleLensPhotoScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setIsPhotoScanning(true);
    setAlertMsg({ type: 'info', text: '🔍 Analyzing photo with Google Lens barcode scanner...' });

    try {
      const scannedBc = await scanBarcodeFromImageFile(file);
      if (scannedBc) {
        stopFormCameraScanner();
        await handleBarcodeScanResult(scannedBc);
      } else {
        setAlertMsg({ 
          type: 'error', 
          text: 'Could not detect a barcode in this photo. Please ensure the barcode is clearly visible and try snapping a closer, focused photo.' 
        });
        setTimeout(() => setAlertMsg(null), 5000);
      }
    } catch (err) {
      console.error("Photo scan error:", err);
      setAlertMsg({ type: 'error', text: 'Error analyzing barcode photo. Please try again.' });
    } finally {
      setIsPhotoScanning(false);
      e.target.value = '';
    }
  };

  const stopFormCameraScanner = async () => {
    if (formScannerControllerRef.current) {
      await formScannerControllerRef.current.stop();
      formScannerControllerRef.current = null;
    }
    setIsFormCameraActive(false);
  };

  useEffect(() => {
    if (!isFormCameraActive || !editingProduct) {
      if (formScannerControllerRef.current) {
        formScannerControllerRef.current.stop();
        formScannerControllerRef.current = null;
      }
      return;
    }

    let isCancelled = false;

    const startScanner = async () => {
      setFormCameraError(null);

      if (formScannerControllerRef.current) {
        await formScannerControllerRef.current.stop();
        formScannerControllerRef.current = null;
      }

      await new Promise(res => setTimeout(res, 80));
      if (isCancelled) return;

      try {
        const controller = await startUnifiedCameraScanner({
          containerId: "edit-form-barcode-scanner-container",
          useFrontCamera: useFormFrontCamera,
          onScanSuccess: async (scannedBc) => {
            if (isCancelled) return;
            if (scannedBc) {
              stopFormCameraScanner();
              await handleBarcodeScanResult(scannedBc);
            }
          },
          onError: (errMsg) => {
            if (isCancelled) return;
            setFormCameraError(errMsg);
            setIsFormCameraActive(false);
          },
          debounceMs: 1200
        });

        if (isCancelled) {
          controller.stop();
        } else {
          formScannerControllerRef.current = controller;
        }
      } catch (err: any) {
        if (isCancelled) return;
        console.error("Edit form camera startup error:", err);
        setFormCameraError(err.message || "Camera permission blocked or unavailable.");
      }
    };

    startScanner();

    return () => {
      isCancelled = true;
      if (formScannerControllerRef.current) {
        formScannerControllerRef.current.stop();
        formScannerControllerRef.current = null;
      }
    };
  }, [isFormCameraActive, editingProduct, useFormFrontCamera]);

  // AI automation states
  const [isTranslatingName, setIsTranslatingName] = useState(false);
  const [isAnalyzingImage, setIsAnalyzingImage] = useState(false);

  // AI upload selector/wizard states
  const [showUploadSelector, setShowUploadSelector] = useState(false);
  const [uploadSelectorMode, setUploadSelectorMode] = useState<'select' | 'name' | 'image' | 'camera'>('select');

  // Name Search upload states
  const [nameSearchQuery, setNameSearchQuery] = useState('');
  const [nameSuggestions, setNameSuggestions] = useState<any[]>([]);
  const [isSearchingNames, setIsSearchingNames] = useState(false);

  // Debounce search by product name
  useEffect(() => {
    if (uploadSelectorMode !== 'name') return;
    const trimmed = nameSearchQuery.trim();
    if (trimmed.length < 2) {
      setNameSuggestions([]);
      setIsSearchingNames(false);
      return;
    }
    const timer = setTimeout(() => {
      handleSearchProductsByName(trimmed);
    }, 400);
    return () => clearTimeout(timer);
  }, [nameSearchQuery, uploadSelectorMode]);

  // Image/Camera upload states
  const [capturedImageBase64, setCapturedImageBase64] = useState<string | null>(null);
  const [cameraStream, setCameraStream] = useState<MediaStream | null>(null);
  const [isAnalyzingCapturedImage, setIsAnalyzingCapturedImage] = useState(false);

  const videoRef = React.useRef<HTMLVideoElement | null>(null);

  // Handle live search by product name
  const handleSearchProductsByName = async (queryVal: string) => {
    if (!queryVal || queryVal.trim().length < 2) {
      setNameSuggestions([]);
      return;
    }
    setIsSearchingNames(true);
    try {
      const res = await authFetch('/api/gemini/search-skincare', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: queryVal.trim() })
      });
      if (!res.ok) throw new Error('Search failed');
      const data = await res.json();
      setNameSuggestions(data.suggestions || []);
    } catch (err) {
      console.error('Skincare name search failed:', err);
    } finally {
      setIsSearchingNames(false);
    }
  };

  // Camera capture methods
  const startCamera = async () => {
    setUploadSelectorMode('camera');
    setCapturedImageBase64(null);
    try {
      const s = await navigator.mediaDevices.getUserMedia({ 
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } } 
      });
      setCameraStream(s);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = s;
          videoRef.current.play().catch(e => console.error("Play failed:", e));
        }
      }, 100);
    } catch (err) {
      console.error("Camera access error:", err);
      setAlertMsg({ type: 'error', text: 'Could not access device camera. Please upload an image file instead.' });
      setUploadSelectorMode('image');
      setTimeout(() => setAlertMsg(null), 4000);
    }
  };

  const stopCamera = () => {
    if (cameraStream) {
      cameraStream.getTracks().forEach(track => track.stop());
      setCameraStream(null);
    }
  };

  const capturePhoto = () => {
    if (!videoRef.current) return;
    try {
      const video = videoRef.current;
      const canvas = document.createElement('canvas');
      canvas.width = video.videoWidth || 640;
      canvas.height = video.videoHeight || 480;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const base64 = canvas.toDataURL('image/jpeg');
        setCapturedImageBase64(base64);
        stopCamera();
        setUploadSelectorMode('image');
      }
    } catch (err) {
      console.error("Failed to capture image:", err);
    }
  };

  const handleImageFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setCapturedImageBase64(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  // Process product name selection: populate full product object and open confirmation modal
  const handleSelectNameSuggestion = async (sug: any) => {
    setIsSearchingNames(true);
    setAlertMsg({ type: 'info', text: 'Fetching product details and preparing configuration...' });
    
    try {
      const newId = 'prod_' + Date.now();
      const barcodeToUse = pendingScannedBarcode || (sug.barcode ? normalizeBarcode(sug.barcode) : '');
      
      let finalImageUrl = sug.imageUrl || 'https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?q=80&w=600&auto=format&fit=crop';
      try {
        const uploadedImg = await cloudinaryService.uploadImage(sug.name, finalImageUrl);
        if (uploadedImg && uploadedImg.url) {
          finalImageUrl = uploadedImg.url;
        }
      } catch (cloudErr) {
        console.warn("Cloudinary upload failed, using original URL:", cloudErr);
      }

      let nameBN = sug.nameBN || '';
      if (!nameBN) {
        try {
          const transRes = await authFetch('/api/gemini/translate-name', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: sug.name })
          });
          if (transRes.ok) {
            const transData = await transRes.json();
            nameBN = transData.translatedName || '';
          }
        } catch (transErr) {
          console.warn("Translation failed:", transErr);
        }
      }

      const fullProductBasePrice = Number(sug.price) || 1500;
      const fullProductObj: Product = normalizeProductPricing({
        id: newId,
        name: sug.name || 'Authentic K-Beauty Skincare',
        nameBN: nameBN || sug.name,
        brand: sug.brand || 'COSRX',
        category: sug.category || 'Serum & Essence',
        skinTypes: ['All'],
        price: fullProductBasePrice,
        retailPrice: fullProductBasePrice,
        importPrice: Math.round(fullProductBasePrice * 0.7),
        wholesalePrice: Math.round(fullProductBasePrice * 0.85),
        wholesalePrice50Plus: Math.round(fullProductBasePrice * 0.78),
        discountRetailPrice: undefined,
        discountPrice: undefined,
        stock: 20,
        ml: sug.ml || '100ml',
        image: finalImageUrl,
        images: [],
        description: sug.description || 'Premium skincare product imported directly from Seoul, Korea.',
        descriptionBN: 'আমদানিকৃত আসল কোরিয়ান স্কিনকেয়ার প্রোডাক্ট যা আপনার ত্বকের যত্নে অত্যন্ত কার্যকরী।',
        rating: 0,
        reviewsCount: 0,
        barcode: barcodeToUse,
        barcodeNormalized: barcodeToUse,
        sku: '',
        lowStockThreshold: 5
      } as any);

      // Open Confirmation Modal ("confirmation cabe")!
      setConfirmationProductData(fullProductObj);
      setIsConfirmationModalOpen(true);

      setAlertMsg({ 
        type: 'success', 
        text: `✨ Product details filled for "${sug.name}". Please review and confirm to save to inventory!` 
      });
      setTimeout(() => setAlertMsg(null), 5000);
    } catch (err: any) {
      console.error("Auto population by product name failed:", err);
      setAlertMsg({ type: 'error', text: 'Failed to populate product details: ' + err.message });
      setTimeout(() => setAlertMsg(null), 5000);
    } finally {
      setIsSearchingNames(false);
    }
  };

  const handleConfirmSaveProduct = async () => {
    if (!confirmationProductData) return;
    setIsSavingConfirmedProduct(true);
    setAlertMsg({ type: 'info', text: 'Saving product to inventory database...' });
    try {
      const normalizedData = normalizeProductPricing(confirmationProductData);
      await productService.createProduct(normalizedData);
      refreshProducts();
      setAlertMsg({ 
        type: 'success', 
        text: `🎉 "${normalizedData.name}" successfully added to inventory!` 
      });
      setIsConfirmationModalOpen(false);
      setConfirmationProductData(null);
      setShowUploadSelector(false);
      setPendingScannedBarcode(null);
      setTimeout(() => setAlertMsg(null), 5000);
    } catch (err: any) {
      console.error("Failed to confirm & save product:", err);
      setAlertMsg({ type: 'error', text: 'Error saving product: ' + err.message });
    } finally {
      setIsSavingConfirmedProduct(false);
    }
  };

  // Automatically process product image with Gemini, upload to Cloudinary, and present for confirmation/save
  const handleProcessImageWithGemini = async (base64Img: string) => {
    setIsAnalyzingCapturedImage(true);
    setAlertMsg({ type: 'info', text: 'Step 1 of 3: Gemini Vision is analyzing the skincare bottle design & labels...' });
    
    try {
      // 1. Fetch analysis details from Gemini
      const res = await authFetch('/api/gemini/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: base64Img })
      });
      if (!res.ok) throw new Error('Analysis failed');
      const data = await res.json();
      
      const newId = 'p' + Math.floor(100 + Math.random() * 900);
      const barcode = data.barcode ? normalizeBarcode(data.barcode) : '';
      const fallbackName = data.brand && data.ml ? `${data.brand} Skincare (${data.ml})` : 'Authentic K-Beauty Skincare';
      const productName = data.name || data.seoTitle || fallbackName;

      setAlertMsg({ type: 'info', text: 'Step 2 of 3: Uploading high-resolution captured snapshot to Cloudinary...' });

      // 2. Upload captured photo to Cloudinary
      let finalImageUrl = base64Img;
      try {
        const uploadedImg = await cloudinaryService.uploadImage(productName, base64Img);
        if (uploadedImg && uploadedImg.url) {
          finalImageUrl = uploadedImg.url;
        }
      } catch (cloudErr) {
        console.warn("Cloudinary photo upload failed, using local base64:", cloudErr);
      }

      setAlertMsg({ type: 'info', text: 'Step 3 of 3: Finalizing bilingual translation and product details...' });

      // 3. Fetch phonetic translation if not provided by Gemini
      let nameBN = data.nameBN || '';
      if (!nameBN) {
        try {
          const transRes = await authFetch('/api/gemini/translate-name', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ name: productName })
          });
          if (transRes.ok) {
            const transData = await transRes.json();
            nameBN = transData.translatedName || '';
          }
        } catch (transErr) {
          console.warn("Phonetic translation fallback:", transErr);
        }
      }

      const parsedPrice = Number(data.price) || 1850;

      // 4. Assemble full Product object
      const completeProduct: Product = normalizeProductPricing({
        id: newId,
        name: productName,
        nameBN: nameBN,
        brand: data.brand || 'Authentic K-Beauty',
        category: data.category || 'Serum & Essence',
        skinTypes: ['All'],
        price: parsedPrice,
        retailPrice: parsedPrice,
        importPrice: Math.round(parsedPrice * 0.7),
        wholesalePrice: Math.round(parsedPrice * 0.85),
        wholesalePrice50Plus: Math.round(parsedPrice * 0.78),
        discountRetailPrice: undefined,
        discountPrice: undefined,
        stock: 20,
        ml: data.ml || '100ml',
        image: finalImageUrl,
        images: [],
        description: data.description || 'Premium Korean skincare imported directly from Seoul.',
        descriptionBN: data.descriptionBN || 'আমদানিকৃত আসল কোরিয়ান স্কিনকেয়ার প্রোডাক্ট যা আপনার ত্বকের গভীর আর্দ্রতা ও গ্লো প্রদান করে।',
        rating: 0,
        reviewsCount: 0,
        barcode: barcode || undefined,
        barcodeNormalized: barcode || undefined,
        sku: '',
        lowStockThreshold: 5,
        generatedSeoContent: `SEO Title: ${data.seoTitle || productName}\nKeywords: ${data.keywords || (data.brand + ', K-Beauty, Bangladesh')}\nMeta Description: ${data.metaDescription || ('Buy authentic ' + productName + ' in Bangladesh.')}`
      });

      // 5. Present in confirmation modal for admin review & confirmation
      setShowUploadSelector(false);
      setConfirmationProductData(completeProduct);
      setIsConfirmationModalOpen(true);

      setAlertMsg({ 
        type: 'success', 
        text: `✨ Gemini successfully analyzed "${productName}" (${data.brand || 'K-Beauty'})! Please review details and confirm to save to inventory.` 
      });
      setTimeout(() => setAlertMsg(null), 7000);
    } catch (err: any) {
      console.error("Gemini image analysis failed:", err);
      setAlertMsg({ type: 'error', text: 'Image analysis failed: ' + (err.message || 'Please try again') });
      setTimeout(() => setAlertMsg(null), 5000);
    } finally {
      setIsAnalyzingCapturedImage(false);
    }
  };

  const refreshProducts = () => {
    // TanStack Query handles automatic cache synchronization
  };

  const handleStartAddProduct = () => {
    stopFormCameraScanner();
    setIsAddingProduct(true);
    setEditingProduct({
      id: 'p' + Math.floor(100 + Math.random() * 900),
      name: '',
      nameBN: '',
      brand: '',
      category: 'Cleanser',
      importPrice: 800,
      wholesalePrice50Plus: 900,
      wholesalePrice: 1000,
      retailPrice: 1200,
      cashPrice: undefined,
      discountRetailPrice: undefined,
      price: 1200,
      discountPrice: undefined,
      ml: '100ml',
      stock: 20,
      image: 'https://images.unsplash.com/photo-1608248597279-f99d160bfcbc?q=80&w=600&auto=format&fit=crop',
      images: [],
      imageAltText: '',
      metaTitle: '',
      metaDescription: '',
      description: '',
      descriptionBN: '',
      skinTypes: ['All'],
      rating: 0,
      reviewsCount: 0,
      barcode: '',
      barcodeNormalized: '',
      sku: '',
      lowStockThreshold: 5,
      expiryDate: '',
      supplier: '',
      batchNumber: '',
      lastReceivedBy: '',
      stockInNotes: '',
      lastInvoiceImageUrl: ''
    } as any);
  };

  const handleStartEditProduct = (p: Product) => {
    stopFormCameraScanner();
    setIsAddingProduct(false);
    const np = normalizeProductPricing(p);
    setEditingProduct({ 
      ...np,
      images: np.images || [],
      imageAltText: np.imageAltText || (np as any).altText || '',
      metaTitle: np.metaTitle || (np as any).seoTitle || '',
      metaDescription: np.metaDescription || '',
      cashPrice: np.cashPrice,
      sku: np.sku || '',
      lowStockThreshold: np.lowStockThreshold ?? 5,
      expiryDate: np.expiryDate || '',
      supplier: np.supplier || '',
      batchNumber: np.batchNumber || '',
      lastReceivedBy: np.lastReceivedBy || '',
      stockInNotes: np.stockInNotes || '',
      lastInvoiceImageUrl: np.lastInvoiceImageUrl || ''
    });
  };

  const handleSaveProduct = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingProduct) return;

    // Pricing validation
    const impPrice = Number(editingProduct.importPrice);
    const ws50Price = Number(editingProduct.wholesalePrice50Plus);
    const wsPrice = Number(editingProduct.wholesalePrice);
    const retPrice = Number(editingProduct.retailPrice ?? editingProduct.price);
    const discPrice = editingProduct.discountRetailPrice !== undefined && editingProduct.discountRetailPrice !== null && String(editingProduct.discountRetailPrice).trim() !== ''
      ? Number(editingProduct.discountRetailPrice)
      : undefined;
    const cashPrice = editingProduct.cashPrice !== undefined && editingProduct.cashPrice !== null && String(editingProduct.cashPrice).trim() !== ''
      ? Number(editingProduct.cashPrice)
      : undefined;

    if (isNaN(impPrice) || impPrice < 0) {
      setAlertMsg({ type: 'error', text: 'Import Cost is required and must be a valid number >= 0.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }
    if (isNaN(ws50Price) || ws50Price < 0) {
      setAlertMsg({ type: 'error', text: 'Wholesale Market Price (50+) is required and must be a valid number >= 0.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }
    if (isNaN(wsPrice) || wsPrice < 0) {
      setAlertMsg({ type: 'error', text: 'Page Owner Price (1–49) is required and must be a valid number >= 0.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }
    if (isNaN(retPrice) || retPrice < 0) {
      setAlertMsg({ type: 'error', text: 'Website Price is required and must be a valid number >= 0.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }
    if (cashPrice !== undefined && (isNaN(cashPrice) || cashPrice < 0)) {
      setAlertMsg({ type: 'error', text: 'Cash Price must be a valid number >= 0.' });
      setTimeout(() => setAlertMsg(null), 4000);
      return;
    }
    if (discPrice !== undefined) {
      if (isNaN(discPrice) || discPrice < 0) {
        setAlertMsg({ type: 'error', text: 'Discount retail price must be a valid number >= 0.' });
        setTimeout(() => setAlertMsg(null), 4000);
        return;
      }
      if (discPrice >= retPrice) {
        setAlertMsg({ type: 'error', text: 'Discount retail price must be strictly less than normal retail price.' });
        setTimeout(() => setAlertMsg(null), 4000);
        return;
      }
    }

    try {
      const rawBc = (editingProduct.barcode || '').trim();
      let isDupWarning = false;
      let dupProdName = '';

      if (rawBc) {
        // STEP 7: Check Duplicate Barcodes for warning feedback
        const dupCheck = checkDuplicateBarcode(products, rawBc, editingProduct.id);
        if (dupCheck.isDuplicate) {
          isDupWarning = true;
          dupProdName = dupCheck.conflictingProduct?.name || 'another item';
        }
      }

      const normBc = normalizeBarcode(rawBc);
      const normBrand = getCanonicalBrandName(editingProduct.brand) || editingProduct.brand;
      const cleanMetaTitle = (editingProduct.metaTitle || editingProduct.seoTitle || '').trim();
      const cleanMetaDesc = (editingProduct.metaDescription || '').trim();
      const cleanAltText = (editingProduct.imageAltText || editingProduct.altText || '').trim();
      const cleanExpiryDate = (editingProduct.expiryDate || '').trim().slice(0, 32) || undefined;
      const cleanSupplier = (editingProduct.supplier || '').trim().slice(0, 200) || undefined;
      const cleanBatchNumber = (editingProduct.batchNumber || '').trim().slice(0, 120) || undefined;
      const cleanLastReceivedBy = (editingProduct.lastReceivedBy || '').trim().slice(0, 120) || undefined;
      const cleanStockInNotes = (editingProduct.stockInNotes || '').trim().slice(0, 1000) || undefined;
      const cleanLastInvoiceImageUrl = (editingProduct.lastInvoiceImageUrl || '').trim().slice(0, 1200) || undefined;

      const updatedProd: Product = {
        ...editingProduct,
        importPrice: impPrice,
        wholesalePrice50Plus: ws50Price,
        wholesalePrice: wsPrice,
        retailPrice: retPrice,
        cashPrice: cashPrice,
        discountRetailPrice: discPrice,
        price: retPrice,
        discountPrice: discPrice,
        metaTitle: cleanMetaTitle,
        seoTitle: cleanMetaTitle,
        metaDescription: cleanMetaDesc,
        imageAltText: cleanAltText,
        altText: cleanAltText,
        brand: normBrand,
        barcode: rawBc,
        barcodeNormalized: normBc,
        expiryDate: cleanExpiryDate,
        supplier: cleanSupplier,
        batchNumber: cleanBatchNumber,
        lastReceivedBy: cleanLastReceivedBy,
        stockInNotes: cleanStockInNotes,
        lastInvoiceImageUrl: cleanLastInvoiceImageUrl
      };

      if (updatedProd.brand) {
        await taxonomyService.ensureTaxonomyItemExists('brand', updatedProd.brand);
      }
      if (updatedProd.category) {
        await taxonomyService.ensureTaxonomyItemExists('category', updatedProd.category);
      }
      if (updatedProd.routineStep) {
        await taxonomyService.ensureTaxonomyItemExists('routine_step', updatedProd.routineStep);
      }
      if (Array.isArray(updatedProd.skinTypes)) {
        for (const st of updatedProd.skinTypes) {
          if (st && st !== 'All') await taxonomyService.ensureTaxonomyItemExists('skin_type', st);
        }
      }
      if (Array.isArray(updatedProd.concerns)) {
        for (const c of updatedProd.concerns) {
          if (c && c !== 'All') await taxonomyService.ensureTaxonomyItemExists('skin_concern', c);
        }
      }
      if (Array.isArray(updatedProd.benefits)) {
        for (const b of updatedProd.benefits) {
          if (b && b !== 'All') await taxonomyService.ensureTaxonomyItemExists('target_benefit', b);
        }
      }
      if (Array.isArray(updatedProd.keyIngredients)) {
        for (const ing of updatedProd.keyIngredients) {
          if (ing) await taxonomyService.ensureTaxonomyItemExists('ingredient', ing);
        }
      }

      if (isAddingProduct) {
        await productService.createProduct(updatedProd);
        setAlertMsg({ 
          type: isDupWarning ? 'warning' : 'success', 
          text: isDupWarning 
            ? `New product created! ⚠️ Note: Barcode "${rawBc}" is also used by "${dupProdName}".`
            : 'New K-Beauty product registered successfully.' 
        });
      } else {
        await productService.updateProduct(updatedProd);
        setAlertMsg({ 
          type: isDupWarning ? 'warning' : 'success', 
          text: isDupWarning 
            ? `Product updated successfully! ⚠️ Note: Barcode "${rawBc}" is also assigned to "${dupProdName}".`
            : 'Product specs and stock updated successfully.' 
        });
      }
      stopFormCameraScanner();
      setEditingProduct(null);
      refreshProducts();
      setTimeout(() => setAlertMsg(null), 3000);
    } catch (err: any) {
      setAlertMsg({ type: 'error', text: err.message || 'Failed to save product.' });
    }
  };

  const handleDeleteProduct = (p: Product) => {
    setProductToDelete(p);
  };

  const handleConfirmDeleteProduct = async () => {
    if (!productToDelete) return;
    setIsDeleting(true);
    try {
      await productService.deleteProduct(productToDelete.id);
      setAlertMsg({ type: 'success', text: `Product "${productToDelete.name}" successfully removed.` });
      refreshProducts();
    } catch (err: any) {
      setAlertMsg({ type: 'error', text: err?.message || 'Failed to delete product.' });
    } finally {
      setIsDeleting(false);
      setProductToDelete(null);
      setTimeout(() => setAlertMsg(null), 3000);
    }
  };

  const handleGenerateOnDemandContent = async (productId: string) => {
    setIsAiGeneratingContent(productId);
    try {
      await agentService.generateProductMarketingContent(productId);
      setAlertMsg({ type: 'success', text: 'SEO and marketing content generated with Gemini.' });
      refreshProducts();
    } catch (err: any) {
      setAlertMsg({ type: 'error', text: `Copywriting failed: ${err.message}` });
    } finally {
      setIsAiGeneratingContent(null);
      setTimeout(() => setAlertMsg(null), 3000);
    }
  };

  // AI translation trigger
  const handleTranslateNameToBangla = async () => {
    if (!editingProduct || !editingProduct.name.trim()) {
      setAlertMsg({ type: 'error', text: 'Please enter an English product name first to translate.' });
      setTimeout(() => setAlertMsg(null), 3000);
      return;
    }
    setIsTranslatingName(true);
    try {
      const res = await authFetch('/api/gemini/translate-name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: editingProduct.name.trim() })
      });
      if (!res.ok) throw new Error('Translation failed');
      const data = await res.json();
      if (data.translatedName) {
        setEditingProduct(prev => prev ? { ...prev, nameBN: data.translatedName } : null);
        setAlertMsg({ type: 'success', text: 'Phonetic Bangla translation completed!' });
        setTimeout(() => setAlertMsg(null), 3000);
      }
    } catch (err: any) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Translation failed: ' + err.message });
      setTimeout(() => setAlertMsg(null), 3000);
    } finally {
      setIsTranslatingName(false);
    }
  };

  // AI image analysis trigger
  const handleAnalyzeImageWithAI = async () => {
    if (!editingProduct || !editingProduct.image) {
      setAlertMsg({ type: 'error', text: 'Please set a main product image first to analyze.' });
      setTimeout(() => setAlertMsg(null), 3000);
      return;
    }
    setIsAnalyzingImage(true);
    try {
      const isBase64 = editingProduct.image.startsWith('data:image/');
      const payload = isBase64 
        ? { imageBase64: editingProduct.image } 
        : { imageUrl: editingProduct.image };

      const res = await authFetch('/api/gemini/analyze-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error('Analysis failed');
      const data = await res.json();
      
      setEditingProduct(prev => {
        if (!prev) return null;
        return {
          ...prev,
          brand: data.brand || prev.brand || '',
          category: data.category || prev.category || 'Cleanser',
          ml: data.ml || prev.ml || '100ml',
          description: data.description || prev.description || '',
          generatedSeoContent: `SEO Title: ${data.seoTitle || ''}\nKeywords: ${data.keywords || ''}\nMeta Description: ${data.metaDescription || ''}`
        };
      });

      setAlertMsg({ type: 'success', text: 'Image analyzed successfully! Auto-filled brand, category, volume, and marketing description.' });
      setTimeout(() => setAlertMsg(null), 4000);
    } catch (err: any) {
      console.error(err);
      setAlertMsg({ type: 'error', text: 'Image analysis failed: ' + err.message });
      setTimeout(() => setAlertMsg(null), 3000);
    } finally {
      setIsAnalyzingImage(false);
    }
  };

  // Select image from our library callback
  const handleSelectMediaImage = (url: string) => {
    if (!editingProduct) return;
    if (mediaPurpose === 'main') {
      setEditingProduct({
        ...editingProduct,
        image: url
      });
    } else {
      const currentImages = editingProduct.images || [];
      if (!currentImages.includes(url)) {
        setEditingProduct({
          ...editingProduct,
          images: [...currentImages, url]
        });
      }
    }
  };

  // Remove thumbnail from gallery
  const handleRemoveGalleryImage = (indexToRemove: number) => {
    if (!editingProduct) return;
    const currentImages = editingProduct.images || [];
    const updatedImages = currentImages.filter((_, idx) => idx !== indexToRemove);
    setEditingProduct({
      ...editingProduct,
      images: updatedImages
    });
  };

  const handleRunBarcodeAudit = () => {
    const currentProds = productService.getProducts();
    const results = auditProductsBarcodes(currentProds);
    setAuditResult(results);
    setIsAuditModalOpen(true);
  };

  const handleBackfillAndNormalize = async () => {
    const currentProds = productService.getProducts();
    let count = 0;
    for (const p of currentProds) {
      const rawBc = p.barcode || '';
      const normBc = normalizeBarcode(rawBc);
      if (p.barcodeNormalized !== normBc || (p.barcode && p.barcode !== p.barcode.trim())) {
        const updated = {
          ...p,
          barcode: rawBc.trim(),
          barcodeNormalized: normBc
        };
        await productService.updateProduct(updated);
        count++;
      }
    }
    refreshProducts();
    const newResults = auditProductsBarcodes(productService.getProducts());
    setAuditResult(newResults);
    setAlertMsg({ type: 'success', text: `Normalized and backfilled barcodes for ${count} product(s)!` });
    setTimeout(() => setAlertMsg(null), 4000);
  };

  const openMediaLibrary = (purpose: 'main' | 'gallery') => {
    setMediaPurpose(purpose);
    setIsMediaModalOpen(true);
  };

  // Filtered Single Products list with complete dynamic taxonomy filters & sorting
  const filteredProducts = useMemo(() => {
    const list = singleProducts.filter((p) => {
      const q = searchQuery.toLowerCase().trim();
      if (q) {
        const matchesBasic = 
          (p.name && p.name.toLowerCase().includes(q)) || 
          (p.nameBN && p.nameBN.toLowerCase().includes(q)) || 
          (p.brand && p.brand.toLowerCase().includes(q)) ||
          (p.category && p.category.toLowerCase().includes(q)) ||
          (p.barcode && p.barcode.includes(q)) ||
          (p.sku && p.sku.toLowerCase().includes(q)) ||
          (p.description && p.description.toLowerCase().includes(q));

        const matchesTaxonomy =
          (Array.isArray(p.skinTypes) && p.skinTypes.some(st => st.toLowerCase().includes(q))) ||
          (Array.isArray(p.concerns) && p.concerns.some(c => c.toLowerCase().includes(q))) ||
          (Array.isArray(p.benefits) && p.benefits.some(b => b.toLowerCase().includes(q))) ||
          (p.routineStep && p.routineStep.toLowerCase().includes(q)) ||
          (Array.isArray(p.keyIngredients) && p.keyIngredients.some(k => k.toLowerCase().includes(q)));

        if (!matchesBasic && !matchesTaxonomy) return false;
      }

      // Category Filter (multi-select or single)
      if (selectedCategories.length > 0) {
        if (!p.category || !selectedCategories.some(c => c.toLowerCase() === p.category.toLowerCase())) return false;
      } else if (categoryFilter !== 'All') {
        if (!p.category || p.category.toLowerCase() !== categoryFilter.toLowerCase()) return false;
      }

      // Brand Filter (multi-select or single)
      if (selectedBrands.length > 0) {
        if (!p.brand || !selectedBrands.some(b => isSameBrand(p.brand, b))) return false;
      } else if (brandFilter !== 'All') {
        if (!p.brand || !isSameBrand(p.brand, brandFilter)) return false;
      }
      
      // Stock Status Filter
      const stockQty = Number(p.stock) || 0;
      const threshold = p.lowStockThreshold ?? 5;
      if (stockStatusFilter === 'in_stock' && stockQty <= threshold) return false;
      if (stockStatusFilter === 'low_stock' && (stockQty === 0 || stockQty > threshold)) return false;
      if (stockStatusFilter === 'out_of_stock' && stockQty !== 0) return false;

      // Skin Type Filter (multi-select or single)
      if (selectedSkinTypes.length > 0) {
        const stList = Array.isArray(p.skinTypes) ? p.skinTypes : [];
        const matchST = selectedSkinTypes.some(sel => 
          stList.some(st => st.toLowerCase().includes(sel.toLowerCase()) || sel.toLowerCase().includes(st.toLowerCase()) || st.toLowerCase() === 'all')
        );
        if (!matchST) return false;
      } else if (skinTypeFilter !== 'All') {
        const stList = Array.isArray(p.skinTypes) ? p.skinTypes : [];
        const matchST = stList.some((st) => 
          st.toLowerCase().includes(skinTypeFilter.toLowerCase()) || 
          skinTypeFilter.toLowerCase().includes(st.toLowerCase()) || 
          st.toLowerCase() === 'all' || 
          st.toLowerCase() === 'all skin types'
        );
        if (!matchST) return false;
      }

      // Skin Concern Filter (multi-select or single)
      if (selectedConcerns.length > 0) {
        const cList = Array.isArray(p.concerns) ? p.concerns : [];
        const matchC = selectedConcerns.some(sel => 
          cList.some(c => c.toLowerCase().includes(sel.toLowerCase()) || sel.toLowerCase().includes(c.toLowerCase()))
        );
        if (!matchC) return false;
      } else if (concernFilter !== 'All') {
        const cList = Array.isArray(p.concerns) ? p.concerns : [];
        const matchC = cList.some((c) => 
          c.toLowerCase().includes(concernFilter.toLowerCase()) || 
          concernFilter.toLowerCase().includes(c.toLowerCase())
        );
        if (!matchC) return false;
      }

      // Target Benefit Filter (multi-select or single)
      if (selectedBenefits.length > 0) {
        const bList = Array.isArray(p.benefits) ? p.benefits : [];
        const matchB = selectedBenefits.some(sel => 
          bList.some(b => b.toLowerCase().includes(sel.toLowerCase()) || sel.toLowerCase().includes(b.toLowerCase()))
        );
        if (!matchB) return false;
      } else if (benefitFilter !== 'All') {
        const bList = Array.isArray(p.benefits) ? p.benefits : [];
        const matchB = bList.some((b) => 
          b.toLowerCase().includes(benefitFilter.toLowerCase()) || 
          benefitFilter.toLowerCase().includes(b.toLowerCase())
        );
        if (!matchB) return false;
      }

      // Routine Step Filter (multi-select or single)
      if (selectedRoutineSteps.length > 0) {
        const matchR = selectedRoutineSteps.some(sel => 
          p.routineStep && (p.routineStep.toLowerCase().includes(sel.toLowerCase()) || sel.toLowerCase().includes(p.routineStep.toLowerCase()))
        );
        if (!matchR) return false;
      } else if (routineStepFilter !== 'All') {
        if (!p.routineStep || (!p.routineStep.toLowerCase().includes(routineStepFilter.toLowerCase()) && !routineStepFilter.toLowerCase().includes(p.routineStep.toLowerCase()))) {
          return false;
        }
      }

      // Key Ingredient Filter (multi-select or single)
      if (selectedIngredients.length > 0) {
        const iList = Array.isArray(p.keyIngredients) ? p.keyIngredients : [];
        const matchI = selectedIngredients.some(sel => 
          iList.some(ing => ing.toLowerCase().includes(sel.toLowerCase()) || sel.toLowerCase().includes(ing.toLowerCase())) ||
          (p.description && p.description.toLowerCase().includes(sel.toLowerCase()))
        );
        if (!matchI) return false;
      } else if (ingredientFilter !== 'All') {
        const iList = Array.isArray(p.keyIngredients) ? p.keyIngredients : [];
        const matchI = iList.some((ing) => 
          ing.toLowerCase().includes(ingredientFilter.toLowerCase()) || 
          ingredientFilter.toLowerCase().includes(ing.toLowerCase())
        ) || (p.description && p.description.toLowerCase().includes(ingredientFilter.toLowerCase()));
        if (!matchI) return false;
      }

      return true;
    });

    // Sort order
    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') {
        const npA = normalizeProductPricing(a);
        const npB = normalizeProductPricing(b);
        return getRetailPrice(npA) - getRetailPrice(npB);
      }
      if (sortBy === 'price_desc') {
        const npA = normalizeProductPricing(a);
        const npB = normalizeProductPricing(b);
        return getRetailPrice(npB) - getRetailPrice(npA);
      }
      if (sortBy === 'stock_asc') {
        return (Number(a.stock) || 0) - (Number(b.stock) || 0);
      }
      if (sortBy === 'stock_desc') {
        return (Number(b.stock) || 0) - (Number(a.stock) || 0);
      }
      if (sortBy === 'name_asc') {
        return (a.name || '').localeCompare(b.name || '');
      }
      return 0; // newest
    });
  }, [
    singleProducts, 
    searchQuery, 
    categoryFilter, 
    brandFilter, 
    stockStatusFilter,
    skinTypeFilter,
    concernFilter,
    benefitFilter,
    routineStepFilter,
    ingredientFilter,
    sortBy
  ]);

  return (
    <div className="bg-white p-4 sm:p-6 lg:p-7 rounded-[28px] border border-pink-100 shadow-sm space-y-6">
      
      {/* Top Navigation Tabs: Single Products vs Combo Packages */}
      <div className="flex items-center gap-2 p-1.5 bg-slate-100/80 rounded-2xl border border-slate-200/80 w-fit max-w-full overflow-x-auto">
        <button
          type="button"
          className="px-4 py-2 bg-white text-slate-900 shadow-sm rounded-xl text-xs font-black flex items-center gap-2 transition"
        >
          <Box size={14} className="text-[#E91E8C]" />
          <span>Single Products (একক পণ্য)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-pink-100 text-[#E91E8C]">
            {singleProducts.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/admin/combos')}
          className="px-4 py-2 text-slate-600 hover:text-purple-700 hover:bg-white/60 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer"
        >
          <Layers size={14} className="text-purple-600" />
          <span>Combo Packages (কম্বো প্যাকেজ)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-purple-100 text-purple-700">
            {comboPackagesCount}
          </span>
        </button>

        <button
          type="button"
          onClick={() => navigate('/admin/taxonomies')}
          className="px-4 py-2 text-slate-600 hover:text-rose-700 hover:bg-white/60 rounded-xl text-xs font-black flex items-center gap-2 transition cursor-pointer"
        >
          <SlidersHorizontal size={14} className="text-rose-600" />
          <span>Categories (ক্যাটাগরিসমূহ)</span>
        </button>
      </div>

      {/* Header and CTA */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-pink-50 pb-5">
        <div>
          <div className="flex items-center gap-2 mb-1 text-[10px] font-black uppercase tracking-[0.18em] text-[#E91E8C]">
            <Package size={13} />
            <span>Single Product Catalog & Stock</span>
          </div>
          <h2 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">Single Product Inventory Management</h2>
          <p className="text-xs text-slate-500 mt-1">Live single items catalog, barcode auditing, multi-warehouse stock levels, dynamic CSV export, and AI copywriting.</p>
        </div>

        <div className="flex gap-2 flex-wrap items-center">
          {/* Dynamic Real-time CSV Export Dropdown Button */}
          {hasSuperAdminAccess && (
            <div className="relative" ref={csvDropdownRef}>
              <button 
                type="button"
                onClick={() => setShowCsvDropdown(!showCsvDropdown)}
                disabled={isExportingCsv}
                className="px-3.5 py-2.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-2xl text-xs font-black cursor-pointer transition flex items-center gap-2 shadow-sm disabled:opacity-50"
                title="Download live dynamic product catalog as CSV (Super Admin Only)"
              >
                <div className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                <FileSpreadsheet size={15} className="text-emerald-600" />
                <span>{isExportingCsv ? 'Exporting...' : 'Export Dynamic CSV'}</span>
                <span className="text-[10px] px-1.5 py-0.5 bg-emerald-200/80 text-emerald-900 font-mono rounded-md font-extrabold">
                  {singleProducts.length}
                </span>
              </button>

              {/* Dynamic CSV Dropdown Options */}
              {showCsvDropdown && (
                <div className="absolute right-0 mt-2 w-72 bg-white rounded-2xl shadow-2xl border border-emerald-200 z-50 p-2.5 space-y-2 animate-in fade-in zoom-in-95">
                  <div className="px-2 py-1.5 border-b border-slate-100">
                    <div className="flex items-center gap-1.5 text-[11px] font-black text-slate-900">
                      <RefreshCw size={12} className="text-emerald-600 animate-spin" style={{ animationDuration: '3s' }} />
                      <span>Live Real-time Catalog CSV</span>
                    </div>
                    <p className="text-[10px] text-slate-500 mt-0.5">
                      Always downloads freshly updated data from Firestore.
                    </p>
                  </div>

                  {/* Option 1: All Single Products */}
                  <button
                    type="button"
                    onClick={() => handleDownloadCSV('all')}
                    className="w-full text-left p-2.5 rounded-xl hover:bg-emerald-50 transition cursor-pointer flex items-center justify-between group"
                  >
                    <div>
                      <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 flex items-center gap-1.5">
                        <Download size={13} className="text-emerald-600" />
                        <span>All Single Products</span>
                      </div>
                      <span className="text-[10px] text-slate-500 block">Complete live single catalog</span>
                    </div>
                    <span className="font-mono text-xs font-black text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                      {singleProducts.length} items
                    </span>
                  </button>

                  {/* Option 2: Filtered Results */}
                  {filteredProducts.length !== singleProducts.length && (
                    <button
                      type="button"
                      onClick={() => handleDownloadCSV('filtered')}
                      className="w-full text-left p-2.5 rounded-xl hover:bg-emerald-50 transition cursor-pointer flex items-center justify-between group"
                    >
                      <div>
                        <div className="text-xs font-bold text-slate-900 group-hover:text-emerald-800 flex items-center gap-1.5">
                          <Search size={13} className="text-emerald-600" />
                          <span>Current Filtered View</span>
                        </div>
                        <span className="text-[10px] text-slate-500 block">Matching search & category</span>
                      </div>
                      <span className="font-mono text-xs font-black text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md">
                        {filteredProducts.length} items
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          )}

          <button 
            type="button"
            onClick={handleRunBarcodeAudit}
            className="px-3.5 py-2.5 bg-slate-900 hover:bg-slate-800 text-amber-300 border border-slate-700 rounded-2xl text-xs font-extrabold cursor-pointer transition flex items-center gap-2 shadow-sm"
            title="Audit missing, duplicate, and unnormalized barcodes"
          >
            <Barcode size={14} className="text-amber-400" />
            <span>Audit Barcodes</span>
          </button>

          <button 
            onClick={() => navigate('/admin/pos')}
            className="px-3.5 py-2.5 bg-pink-50 hover:bg-pink-100 text-pink-700 border border-pink-200 rounded-2xl text-xs font-extrabold cursor-pointer transition flex items-center gap-2 shadow-sm"
          >
            <QrCode size={14} className="text-[#E91E8C]" />
            <span>POS Register</span>
          </button>

          <button 
            type="button"
            onClick={() => navigate('/admin/combos')}
            className="px-3.5 py-2.5 bg-purple-50 hover:bg-purple-100 text-purple-700 border border-purple-200 rounded-2xl text-xs font-extrabold cursor-pointer transition flex items-center gap-2 shadow-sm"
            title="Open Combos Management Hub"
          >
            <Layers size={14} className="text-purple-600" />
            <span>Combo Packages</span>
          </button>

          <button 
            onClick={() => {
              setNameSearchQuery('');
              setNameSuggestions([]);
              setCapturedImageBase64(null);
              setUploadSelectorMode('select');
              setShowUploadSelector(true);
            }}
            className="px-4 py-2.5 bg-gradient-to-r from-[#E91E8C] to-[#FF4B91] hover:opacity-95 text-white rounded-2xl text-xs font-black cursor-pointer transition flex items-center gap-2 shadow-md hover:shadow-pink-200"
          >
            <Plus size={15} />
            <span>Add Single Product</span>
          </button>
        </div>
      </div>

      {alertMsg && (
        <div className={`p-3.5 rounded-2xl border flex items-center gap-2.5 text-xs font-bold ${
          alertMsg.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-rose-50 border-rose-200 text-rose-800'
        }`}>
          {alertMsg.type === 'success' ? <CheckCircle size={15} /> : <AlertCircle size={15} />}
          <span>{alertMsg.text}</span>
        </div>
      )}

      {/* Inventory KPI Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {/* Total Single Products */}
        <div 
          onClick={() => setStockStatusFilter('all')}
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
            stockStatusFilter === 'all' 
              ? 'bg-pink-50/70 border-[#E91E8C] shadow-xs' 
              : 'bg-slate-50/60 border-slate-200 hover:bg-pink-50/30'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">
            <span>Single Products Catalog</span>
            <Package size={14} className="text-[#E91E8C]" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-black font-mono text-slate-900">{inventoryMetrics.totalProducts}</span>
            <span className="text-[11px] font-bold text-slate-500">Items ({inventoryMetrics.totalStockUnits} units)</span>
          </div>
        </div>

        {/* Low Stock Alerts */}
        <div 
          onClick={() => setStockStatusFilter(stockStatusFilter === 'low_stock' ? 'all' : 'low_stock')}
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
            stockStatusFilter === 'low_stock' 
              ? 'bg-amber-50 border-amber-400 shadow-xs' 
              : 'bg-white border-slate-200 hover:bg-amber-50/40'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-amber-700">
            <span>Low Stock Alert</span>
            <AlertTriangle size={14} className="text-amber-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-black font-mono text-amber-700">{inventoryMetrics.lowStockCount}</span>
            <span className="text-[11px] font-bold text-amber-600">&le; 5 units threshold</span>
          </div>
        </div>

        {/* Out of Stock */}
        <div 
          onClick={() => setStockStatusFilter(stockStatusFilter === 'out_of_stock' ? 'all' : 'out_of_stock')}
          className={`p-3.5 sm:p-4 rounded-2xl border transition-all cursor-pointer ${
            stockStatusFilter === 'out_of_stock' 
              ? 'bg-rose-50 border-rose-400 shadow-xs' 
              : 'bg-white border-slate-200 hover:bg-rose-50/40'
          }`}
        >
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-rose-700">
            <span>Out of Stock</span>
            <AlertCircle size={14} className="text-rose-500" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-black font-mono text-rose-700">{inventoryMetrics.outOfStockCount}</span>
            <span className="text-[11px] font-bold text-rose-600">Requires restocking</span>
          </div>
        </div>

        {/* Total Valuation */}
        <div className="p-3.5 sm:p-4 rounded-2xl border border-pink-100 bg-gradient-to-br from-pink-50/40 via-white to-rose-50/20">
          <div className="flex items-center justify-between text-[10px] font-black uppercase tracking-wider text-slate-400">
            <span>Single Items Valuation</span>
            <DollarSign size={14} className="text-emerald-600" />
          </div>
          <div className="mt-1.5 flex items-baseline gap-2">
            <span className="text-xl sm:text-2xl font-black font-mono text-slate-900">৳{inventoryMetrics.totalValuationBDT.toLocaleString()}</span>
            <span className="text-[11px] font-bold text-emerald-600">BDT value</span>
          </div>
        </div>
      </div>

      {/* Filters & View Switcher Bar (Comprehensive Dynamic Taxonomy Filter System) */}
      <div className="bg-pink-50/25 p-3.5 sm:p-4 rounded-2xl border border-pink-100/80 shadow-xs space-y-3.5">
        
        {/* Row 1: Search, Brand, Category, Stock, Sort & Actions */}
        <div className="flex flex-col xl:flex-row gap-3 justify-between items-stretch xl:items-center">
          
          {/* Search Field */}
          <div className="relative flex-1 min-w-[260px] max-w-lg">
            <Search className="absolute left-3.5 top-3 h-4 w-4 text-pink-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by brand, title, barcode, SKU, active ingredients..."
              className="w-full pl-10 pr-9 py-2 text-xs border border-pink-200 bg-white rounded-xl outline-none focus:ring-2 focus:ring-[#E91E8C]/20 focus:border-[#E91E8C] transition text-slate-900 placeholder:text-slate-400 font-medium shadow-xs"
            />
            {searchQuery && (
              <button 
                type="button" 
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-2.5 text-slate-400 hover:text-slate-600 p-0.5"
                title="Clear search"
              >
                <X size={14} />
              </button>
            )}
          </div>

          {/* Quick primary filter controls & view toggle */}
          <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
            
            {/* Category Filter (Dynamic from taxonomies) */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-pink-100 shadow-xs">
              <Layers size={13} className="text-[#E91E8C] shrink-0" />
              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="bg-transparent text-xs text-slate-800 font-bold outline-none cursor-pointer max-w-[140px] truncate"
                title="Filter by product category"
              >
                <option value="All">All Categories ({dynamicCategories.length})</option>
                {dynamicCategories.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Brand Filter (Dynamic from Categories/Taxonomies) */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-pink-100 shadow-xs">
              <Tag size={13} className="text-[#E91E8C] shrink-0" />
              <select
                value={brandFilter}
                onChange={(e) => setBrandFilter(e.target.value)}
                className="bg-transparent text-xs text-slate-800 font-bold outline-none cursor-pointer max-w-[130px] truncate"
                title="Filter by K-Beauty brand"
              >
                <option value="All">All Brands ({categorySyncedBrandsForFilter.length})</option>
                {categorySyncedBrandsForFilter.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            {/* Stock Filter */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-pink-100 shadow-xs">
              <Package size={13} className="text-emerald-600 shrink-0" />
              <select
                value={stockStatusFilter}
                onChange={(e) => setStockStatusFilter(e.target.value as any)}
                className="bg-transparent text-xs text-slate-800 font-bold outline-none cursor-pointer"
                title="Filter by stock status"
              >
                <option value="all">All Stocks</option>
                <option value="in_stock">In Stock ({inventoryMetrics.totalProducts - inventoryMetrics.lowStockCount - inventoryMetrics.outOfStockCount})</option>
                <option value="low_stock">Low Stock ({inventoryMetrics.lowStockCount})</option>
                <option value="out_of_stock">Out of Stock ({inventoryMetrics.outOfStockCount})</option>
              </select>
            </div>

            {/* Sort Order Selector */}
            <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-pink-100 shadow-xs">
              <ArrowUpDown size={13} className="text-slate-500 shrink-0" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as any)}
                className="bg-transparent text-xs text-slate-800 font-bold outline-none cursor-pointer max-w-[130px] truncate"
                title="Sort items"
              >
                <option value="newest">Newest First</option>
                <option value="price_asc">Price: Low to High</option>
                <option value="price_desc">Price: High to Low</option>
                <option value="stock_asc">Stock: Low to High</option>
                <option value="stock_desc">Stock: High to Low</option>
                <option value="name_asc">Name: A to Z</option>
              </select>
            </div>

            {/* Advanced Taxonomy Filters Toggle */}
            <button
              type="button"
              onClick={() => setIsAdvancedFiltersExpanded(!isAdvancedFiltersExpanded)}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer border shadow-xs ${
                isAdvancedFiltersExpanded || activeExtraFiltersCount > 0
                  ? 'bg-gradient-to-r from-[#E91E8C] to-[#FF4B91] text-white border-transparent'
                  : 'bg-white hover:bg-pink-50 text-slate-700 border-pink-100'
              }`}
              title="Toggle Skin Type, Concern, Benefit, Routine, and Ingredient filters"
            >
              <SlidersHorizontal size={13} />
              <span>Taxonomy Filters (ট্যাক্সোনমি)</span>
              {activeExtraFiltersCount > 0 && (
                <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono font-black bg-white text-[#E91E8C]">
                  {activeExtraFiltersCount}
                </span>
              )}
              {isAdvancedFiltersExpanded ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
            </button>

            {/* Mobile Filter Button */}
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              className="flex sm:hidden items-center gap-1.5 px-3.5 py-2 bg-gradient-to-r from-[#E91E8C] to-[#FF4B91] text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
            >
              <Filter size={14} />
              <span>Mobile Filter</span>
              {(selectedCategories.length + selectedBrands.length + selectedSkinTypes.length + selectedConcerns.length + selectedBenefits.length + selectedRoutineSteps.length + selectedIngredients.length) > 0 && (
                <span className="w-4 h-4 rounded-full bg-white text-[#E91E8C] font-mono font-black text-[10px] flex items-center justify-center">
                  {selectedCategories.length + selectedBrands.length + selectedSkinTypes.length + selectedConcerns.length + selectedBenefits.length + selectedRoutineSteps.length + selectedIngredients.length}
                </span>
              )}
            </button>

            {/* View Mode Toggle */}
            <div className="flex items-center bg-white p-1 rounded-xl border border-pink-100 shadow-xs">
              <button
                type="button"
                onClick={() => setViewMode('grid')}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'grid' 
                    ? 'bg-[#E91E8C] text-white shadow-xs' 
                    : 'text-slate-400 hover:text-slate-700'
                }`}
                title="Grid Card View"
              >
                <LayoutGrid size={15} />
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`p-1.5 rounded-lg transition cursor-pointer ${
                  viewMode === 'table' 
                    ? 'bg-[#E91E8C] text-white shadow-xs' 
                    : 'text-slate-400 hover:text-slate-700'
                }`}
                title="Dense Table View"
              >
                <List size={15} />
              </button>
            </div>

          </div>
        </div>

        {/* Row 2: Expanded Dynamic Taxonomy Filters (Skin Type, Concern, Benefit, Routine Step, Key Ingredient) */}
        {isAdvancedFiltersExpanded && (
          <div className="pt-3 border-t border-pink-100/80 grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-2.5">
            
            {/* Skin Type Filter */}
            <div className="bg-white p-2 rounded-xl border border-pink-100 shadow-2xs space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-blue-600 flex items-center gap-1">
                <Droplets size={12} />
                <span>Skin Type (স্কিন টাইপ)</span>
              </label>
              <select
                value={skinTypeFilter}
                onChange={(e) => setSkinTypeFilter(e.target.value)}
                className="w-full bg-slate-50/70 text-xs text-slate-800 font-bold p-1.5 rounded-lg border border-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Skin Types ({dynamicSkinTypes.length})</option>
                {dynamicSkinTypes.map((st) => (
                  <option key={st} value={st}>{st}</option>
                ))}
              </select>
            </div>

            {/* Skin Concern Filter */}
            <div className="bg-white p-2 rounded-xl border border-pink-100 shadow-2xs space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-amber-600 flex items-center gap-1">
                <Target size={12} />
                <span>Skin Concern (কনসার্ন)</span>
              </label>
              <select
                value={concernFilter}
                onChange={(e) => setConcernFilter(e.target.value)}
                className="w-full bg-slate-50/70 text-xs text-slate-800 font-bold p-1.5 rounded-lg border border-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Concerns ({dynamicSkinConcerns.length})</option>
                {dynamicSkinConcerns.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            {/* Target Benefit Filter */}
            <div className="bg-white p-2 rounded-xl border border-pink-100 shadow-2xs space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-emerald-600 flex items-center gap-1">
                <Sparkles size={12} />
                <span>Target Benefit (বেনিফিট)</span>
              </label>
              <select
                value={benefitFilter}
                onChange={(e) => setBenefitFilter(e.target.value)}
                className="w-full bg-slate-50/70 text-xs text-slate-800 font-bold p-1.5 rounded-lg border border-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Benefits ({dynamicTargetBenefits.length})</option>
                {dynamicTargetBenefits.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </select>
            </div>

            {/* Routine Step Filter */}
            <div className="bg-white p-2 rounded-xl border border-pink-100 shadow-2xs space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-rose-600 flex items-center gap-1">
                <Layers size={12} />
                <span>Routine Step (রুটিন ধাপ)</span>
              </label>
              <select
                value={routineStepFilter}
                onChange={(e) => setRoutineStepFilter(e.target.value)}
                className="w-full bg-slate-50/70 text-xs text-slate-800 font-bold p-1.5 rounded-lg border border-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Steps ({dynamicRoutineSteps.length})</option>
                {dynamicRoutineSteps.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>

            {/* Key Ingredient Filter */}
            <div className="bg-white p-2 rounded-xl border border-pink-100 shadow-2xs space-y-1">
              <label className="text-[10px] font-black uppercase tracking-wider text-teal-600 flex items-center gap-1">
                <Tag size={12} />
                <span>Key Ingredient (উপাদান)</span>
              </label>
              <select
                value={ingredientFilter}
                onChange={(e) => setIngredientFilter(e.target.value)}
                className="w-full bg-slate-50/70 text-xs text-slate-800 font-bold p-1.5 rounded-lg border border-slate-200 outline-none cursor-pointer"
              >
                <option value="All">All Ingredients ({dynamicIngredients.length})</option>
                {dynamicIngredients.map((i) => (
                  <option key={i} value={i}>{i}</option>
                ))}
              </select>
            </div>

          </div>
        )}

        {/* Row 3: Active Filter Pills & Reset Control */}
        {totalActiveFiltersCount > 0 && (
          <div className="pt-2.5 border-t border-pink-100/70 flex flex-wrap items-center gap-2 text-xs">
            <span className="text-[11px] font-bold text-slate-500 flex items-center gap-1">
              <Filter size={12} className="text-[#E91E8C]" />
              <span>Active filters:</span>
            </span>

            {searchQuery && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-white border border-pink-200 rounded-lg text-slate-700 font-semibold text-[11px] shadow-2xs">
                <span>Search: &ldquo;{searchQuery}&rdquo;</span>
                <button type="button" onClick={() => setSearchQuery('')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {categoryFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-purple-50 border border-purple-200 rounded-lg text-purple-800 font-semibold text-[11px] shadow-2xs">
                <span>Category: {categoryFilter}</span>
                <button type="button" onClick={() => setCategoryFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {brandFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-pink-50 border border-pink-200 rounded-lg text-pink-800 font-semibold text-[11px] shadow-2xs">
                <span>Brand: {brandFilter}</span>
                <button type="button" onClick={() => setBrandFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {stockStatusFilter !== 'all' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-semibold text-[11px] shadow-2xs">
                <span>Stock: {stockStatusFilter === 'in_stock' ? 'In Stock' : stockStatusFilter === 'low_stock' ? 'Low Stock' : 'Out of Stock'}</span>
                <button type="button" onClick={() => setStockStatusFilter('all')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {skinTypeFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-blue-50 border border-blue-200 rounded-lg text-blue-800 font-semibold text-[11px] shadow-2xs">
                <span>Skin: {skinTypeFilter}</span>
                <button type="button" onClick={() => setSkinTypeFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {concernFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-amber-50 border border-amber-200 rounded-lg text-amber-800 font-semibold text-[11px] shadow-2xs">
                <span>Concern: {concernFilter}</span>
                <button type="button" onClick={() => setConcernFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {benefitFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 border border-emerald-200 rounded-lg text-emerald-800 font-semibold text-[11px] shadow-2xs">
                <span>Benefit: {benefitFilter}</span>
                <button type="button" onClick={() => setBenefitFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {routineStepFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-rose-50 border border-rose-200 rounded-lg text-rose-800 font-semibold text-[11px] shadow-2xs">
                <span>Routine: {routineStepFilter}</span>
                <button type="button" onClick={() => setRoutineStepFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            {ingredientFilter !== 'All' && (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 bg-teal-50 border border-teal-200 rounded-lg text-teal-800 font-semibold text-[11px] shadow-2xs">
                <span>Ingredient: {ingredientFilter}</span>
                <button type="button" onClick={() => setIngredientFilter('All')} className="hover:text-rose-600 p-0.5"><X size={11} /></button>
              </span>
            )}

            <button
              type="button"
              onClick={handleResetAllFilters}
              className="text-[11px] font-black text-[#E91E8C] hover:underline cursor-pointer bg-pink-100/70 hover:bg-pink-100 px-3 py-1 rounded-lg transition ml-auto"
            >
              Clear All ({totalActiveFiltersCount})
            </button>
          </div>
        )}

      </div>

      {/* Results Header Count */}
      <div className="flex items-center justify-between px-1">
        <span className="text-xs font-extrabold text-slate-600">
          Showing <span className="text-[#E91E8C] font-mono font-black">{filteredProducts.length}</span> of {singleProducts.length} single formulations
        </span>
      </div>

      {/* PRODUCT CARDS: GRID VIEW */}
      {viewMode === 'grid' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5 gap-3.5 sm:gap-4 md:gap-5">
          {filteredProducts.length === 0 ? (
            <div className="col-span-full text-center py-16 bg-white rounded-3xl border border-pink-100 text-slate-400 font-bold space-y-2">
              <Package size={32} className="mx-auto text-pink-300" />
              <p className="text-sm">No formulations match the active search or filters.</p>
              <button 
                type="button"
                onClick={() => {
                  setBrandFilter('All');
                  setCategoryFilter('All');
                  setStockStatusFilter('all');
                  setSearchQuery('');
                }}
                className="text-xs text-[#E91E8C] underline font-bold"
              >
                Clear all filters
              </button>
            </div>
          ) : (
            filteredProducts.map((p) => {
              const effectivePrice = p.discountPrice || p.price;
              const hasDiscount = !!p.discountPrice && p.discountPrice < p.price;
              const discountPercent = hasDiscount ? Math.round(((p.price - p.discountPrice!) / p.price) * 100) : 0;
              const isLowStock = p.stock > 0 && p.stock <= (p.lowStockThreshold ?? 5);
              const isOutOfStock = p.stock === 0;
              const completeness = evaluateProductCompleteness(p);

              return (
                <div 
                  key={p.id}
                  onClick={() => setSelectedProductForPopup(p)}
                  className="bg-white rounded-2xl sm:rounded-3xl border border-pink-100 hover:border-pink-300 hover:shadow-xl transition-all duration-300 flex flex-col justify-between group p-3.5 sm:p-4 space-y-3 relative cursor-pointer"
                >
                  {/* Top Stack: Badges & Thumbnail */}
                  <div className="space-y-3">
                    
                    {/* Thumbnail Container */}
                    <div className="relative aspect-square rounded-2xl overflow-hidden bg-gradient-to-br from-pink-50/50 via-white to-pink-50/20 border border-pink-100/60 p-2">
                      
                      {/* Floating Stock & Promo Badges */}
                      <div className="absolute top-2.5 left-2.5 z-10 flex flex-col gap-1 items-start pointer-events-none">
                        {p.isCombo && (
                          <span className="bg-purple-600 text-white text-[9px] font-black uppercase px-2 py-0.5 rounded-lg shadow-sm flex items-center gap-1 tracking-wider">
                            <Layers size={10} />
                            {p.comboConfig?.type === 'customizable' ? 'Custom Set' : 'Combo Pack'}
                          </span>
                        )}
                        {hasDiscount && (
                          <span className="bg-[#E91E8C] text-white text-[9px] font-black uppercase px-2 py-0.5 rounded-lg shadow-sm tracking-wider">
                            -{discountPercent}% OFF
                          </span>
                        )}
                        {isOutOfStock ? (
                          <span className="bg-slate-900 text-white text-[9px] font-black uppercase px-2 py-0.5 rounded-lg shadow-sm">
                            Out of Stock
                          </span>
                        ) : isLowStock ? (
                          <span className="bg-amber-500 text-white text-[9px] font-black uppercase px-2 py-0.5 rounded-lg shadow-sm animate-pulse">
                            Only {p.stock} Left
                          </span>
                        ) : null}
                      </div>

                      {/* Category Pill Tag + Completeness */}
                      <div className="absolute top-2.5 right-2.5 z-10 pointer-events-none flex flex-col items-end gap-1">
                        <span className="bg-white/90 backdrop-blur text-slate-700 text-[9px] font-extrabold uppercase px-2 py-0.5 rounded-lg border border-pink-100/80 shadow-xs">
                          {p.category}
                        </span>
                        <span
                          className={`text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded-md border shadow-xs ${
                            completeness.level === 'complete'
                              ? 'bg-emerald-50/95 text-emerald-700 border-emerald-200'
                              : completeness.level === 'good'
                                ? 'bg-amber-50/95 text-amber-700 border-amber-200'
                                : 'bg-rose-50/95 text-rose-700 border-rose-200'
                          }`}
                        >
                          {completeness.score}% Ready
                        </span>
                      </div>

                      <img 
                        src={p.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=400'} 
                        alt={p.name} 
                        className="w-full h-full object-cover rounded-xl group-hover:scale-105 transition-transform duration-300"
                        referrerPolicy="no-referrer"
                      />

                      {/* Quick Inspect Hover Overlay */}
                      <div className="absolute inset-0 bg-black/25 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center p-3 rounded-2xl">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedProductForPopup(p);
                          }}
                          className="px-3 py-1.5 bg-white/95 backdrop-blur-md text-slate-900 text-[11px] font-black rounded-xl shadow-md hover:bg-[#E91E8C] hover:text-white transition flex items-center gap-1.5"
                        >
                          <Eye size={13} />
                          <span>View Specs</span>
                        </button>
                      </div>
                    </div>

                    {/* Branding & Bilingual Title */}
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-1 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-wider text-[#E91E8C] block truncate">
                          {p.brand || 'K-Beauty'}
                        </span>
                        {p.ml && (
                          <span className="text-[9px] font-bold font-mono text-slate-600 bg-pink-50 px-1.5 py-0.5 rounded border border-pink-100">
                            {p.ml}
                          </span>
                        )}
                      </div>

                      <h3 className="text-xs sm:text-sm font-black text-slate-900 leading-snug line-clamp-2 group-hover:text-[#E91E8C] transition-colors">
                        {p.name}
                      </h3>

                      {p.nameBN && (
                        <p className="text-[11px] text-pink-700 font-semibold truncate leading-tight">
                          {p.nameBN}
                        </p>
                      )}
                    </div>

                    {/* Barcode & SKU Chip Row */}
                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      {p.barcode ? (
                        <button
                          type="button"
                          onClick={(e) => handleCopyBarcode(e, p.barcode!)}
                          className="text-[9px] font-mono font-bold text-slate-600 bg-slate-100 hover:bg-pink-50 hover:text-[#E91E8C] px-2 py-0.5 rounded-lg border border-slate-200 transition flex items-center gap-1 cursor-pointer truncate max-w-full"
                          title="Click to copy barcode"
                        >
                          <Barcode size={11} />
                          <span>{p.barcode}</span>
                          {copiedBarcode === p.barcode ? (
                            <Check size={10} className="text-emerald-600 shrink-0" />
                          ) : (
                            <Copy size={9} className="opacity-40 shrink-0" />
                          )}
                        </button>
                      ) : (
                        <span className="text-[9px] text-amber-600 font-bold flex items-center gap-0.5">
                          <AlertTriangle size={10} />
                          <span>No Barcode</span>
                        </span>
                      )}

                      {p.sku && (
                        <span className="text-[9px] font-mono text-slate-400 truncate max-w-[90px]">
                          SKU: {p.sku}
                        </span>
                      )}
                    </div>

                    {/* Pricing & Stock Card Widget */}
                    <div className="p-2.5 bg-slate-50/80 rounded-2xl border border-slate-100 space-y-1.5">
                      <div className="flex items-baseline justify-between">
                        <span className="text-[9px] font-black uppercase text-slate-400">Retail Price</span>
                        <div className="flex items-baseline gap-1.5">
                          <span className="text-sm sm:text-base font-black font-mono text-slate-900">
                            ৳{effectivePrice.toLocaleString()}
                          </span>
                          {hasDiscount && (
                            <span className="text-[11px] font-mono text-slate-400 line-through">
                              ৳{(p.retailPrice || p.price).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </div>

                      {/* Wholesale Tiers Display */}
                      <div className="text-[9px] font-mono text-slate-600 bg-white/80 px-2 py-1 rounded-lg border border-slate-150 flex items-center justify-between">
                        <span className="font-bold text-slate-500">WS 1-49: <strong className="text-slate-800">৳{(p.wholesalePrice ?? Math.round(p.price * 0.85)).toLocaleString()}</strong></span>
                        <span className="font-bold text-slate-500">50+: <strong className="text-[#E91E8C]">৳{(p.wholesalePrice50Plus ?? Math.round(p.price * 0.78)).toLocaleString()}</strong></span>
                      </div>

                      <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-200/60">
                        <span className="text-slate-500 font-bold">Stock Available</span>
                        <span className={`px-2 py-0.5 rounded-md font-mono font-extrabold text-[10px] ${
                          isOutOfStock 
                            ? 'bg-rose-100 text-rose-800' 
                            : isLowStock 
                            ? 'bg-amber-100 text-amber-800' 
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {p.stock} units
                        </span>
                      </div>

                      {(() => {
                        const expInfo = getExpiryBadgeInfo(p.expiryDate);
                        if (!expInfo) return null;
                        return (
                          <div className="flex items-center justify-between text-[10px] pt-1 border-t border-slate-200/60">
                            <span className="text-slate-500 font-bold flex items-center gap-1">
                              <Calendar size={10} />
                              <span>Expiry</span>
                            </span>
                            <span className={`px-1.5 py-0.5 rounded-md font-mono font-bold text-[9px] ${
                              expInfo.tone === 'expired'
                                ? 'bg-rose-100 text-rose-800'
                                : expInfo.tone === 'soon'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-200/70 text-slate-700'
                            }`}>
                              {expInfo.label}
                            </span>
                          </div>
                        );
                      })()}
                    </div>

                  </div>

                  {/* Actions Row */}
                  <div className="flex items-center gap-2 pt-2 border-t border-pink-50" onClick={(e) => e.stopPropagation()}>
                    
                    {/* Edit Button */}
                    <button 
                      type="button"
                      onClick={() => handleStartEditProduct(p)}
                      className="flex-1 bg-pink-50 hover:bg-[#E91E8C] text-slate-800 hover:text-white border border-pink-200 py-1.5 px-3 rounded-xl text-xs font-extrabold cursor-pointer transition flex items-center justify-center gap-1.5 shadow-xs"
                      title="Edit product formulation & inventory specs"
                    >
                      <Edit size={13} />
                      <span>Edit</span>
                    </button>

                    {/* Delete Button */}
                    <button 
                      type="button"
                      onClick={() => handleDeleteProduct(p)}
                      className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 border border-rose-200 rounded-xl cursor-pointer transition shadow-xs"
                      title="Delete formulation from catalog"
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>

                </div>
              );
            })
          )}
        </div>
      )}

      {/* PRODUCT CARDS: DENSE TABLE VIEW */}
      {viewMode === 'table' && (
        <div className="overflow-x-auto rounded-2xl border border-pink-100 shadow-xs bg-white">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 border-b border-pink-100 text-[10px] font-black uppercase tracking-wider text-slate-500">
                <th className="py-3.5 px-4">Formulation</th>
                <th className="py-3.5 px-4">Barcode & SKU</th>
                <th className="py-3.5 px-4">Category</th>
                <th className="py-3.5 px-4">Stock Level</th>
                <th className="py-3.5 px-4">Retail Price (BDT)</th>
                <th className="py-3.5 px-4">Wholesale (1-49 / 50+)</th>
                <th className="py-3.5 px-4">Import Cost</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-pink-50/60">
              {filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="text-center py-12 text-slate-400 font-bold">
                    No formulations match the active filters.
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const effectivePrice = getRetailPrice(p);
                  const hasDiscount = !!(p.discountRetailPrice || p.discountPrice) && (p.discountRetailPrice || p.discountPrice)! < (p.retailPrice || p.price);
                  const isLowStock = p.stock > 0 && p.stock <= (p.lowStockThreshold ?? 5);
                  const isOutOfStock = p.stock === 0;

                  return (
                    <tr 
                      key={p.id} 
                      onClick={() => setSelectedProductForPopup(p)}
                      className="hover:bg-pink-50/30 transition-colors cursor-pointer"
                    >
                      {/* Product Formulation */}
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <img 
                            src={p.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'} 
                            alt="" 
                            className="w-12 h-12 object-cover rounded-xl border border-pink-100 shrink-0 bg-pink-50/20"
                            referrerPolicy="no-referrer"
                          />
                          <div className="min-w-0 max-w-xs sm:max-w-sm">
                            <div className="flex items-center gap-1.5">
                              <span className="text-[9px] font-black text-[#E91E8C] uppercase">{p.brand}</span>
                              {p.isCombo && (
                                <span className="text-[8px] font-black uppercase text-purple-700 bg-purple-100 px-1.5 py-0.5 rounded border border-purple-200">
                                  {p.comboConfig?.type === 'customizable' ? 'Custom Set' : 'Combo'}
                                </span>
                              )}
                              {p.ml && (
                                <span className="text-[8px] font-bold font-mono text-slate-500 bg-pink-50 px-1 rounded">
                                  {p.ml}
                                </span>
                              )}
                            </div>
                            <span className="font-extrabold text-slate-900 block truncate text-xs hover:text-[#E91E8C]">
                              {p.name}
                            </span>
                            {p.nameBN && (
                              <span className="text-[10px] text-pink-700 font-medium block truncate">
                                {p.nameBN}
                              </span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Barcode & SKU */}
                      <td className="py-3 px-4">
                        {p.barcode ? (
                          <div 
                            onClick={(e) => handleCopyBarcode(e, p.barcode!)}
                            className="font-mono text-slate-700 font-bold flex items-center gap-1 hover:text-[#E91E8C] cursor-pointer"
                            title="Copy Barcode"
                          >
                            <Barcode size={12} />
                            <span>{p.barcode}</span>
                            {copiedBarcode === p.barcode && <Check size={11} className="text-emerald-600" />}
                          </div>
                        ) : (
                          <span className="text-[10px] text-amber-600 font-semibold">N/A</span>
                        )}
                        {p.sku && <span className="text-[10px] text-slate-400 font-mono block">SKU: {p.sku}</span>}
                      </td>

                      {/* Category */}
                      <td className="py-3 px-4">
                        <span className="px-2 py-1 bg-slate-100 text-slate-700 rounded-lg text-[10px] font-extrabold">
                          {p.category}
                        </span>
                      </td>

                      {/* Stock Level */}
                      <td className="py-3 px-4">
                        <span className={`px-2.5 py-1 rounded-lg font-mono font-black text-[11px] inline-block ${
                          isOutOfStock 
                            ? 'bg-rose-100 text-rose-800' 
                            : isLowStock 
                            ? 'bg-amber-100 text-amber-800' 
                            : 'bg-emerald-100 text-emerald-800'
                        }`}>
                          {p.stock} units
                        </span>
                        {(() => {
                          const expInfo = getExpiryBadgeInfo(p.expiryDate);
                          if (!expInfo) return null;
                          return (
                            <span className={`mt-1 block w-fit px-1.5 py-0.5 rounded font-mono font-bold text-[9px] ${
                              expInfo.tone === 'expired'
                                ? 'bg-rose-100 text-rose-800'
                                : expInfo.tone === 'soon'
                                ? 'bg-amber-100 text-amber-800'
                                : 'bg-slate-100 text-slate-600'
                            }`}>
                              {expInfo.label}
                            </span>
                          );
                        })()}
                      </td>

                      {/* Retail Price */}
                      <td className="py-3 px-4">
                        <div className="flex items-baseline gap-1.5 font-mono">
                          <span className="font-black text-slate-900 text-sm">
                            ৳{effectivePrice.toLocaleString()}
                          </span>
                          {hasDiscount && (
                            <span className="text-[10px] text-slate-400 line-through">
                              ৳{(p.retailPrice || p.price).toLocaleString()}
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Wholesale (1-49 / 50+) */}
                      <td className="py-3 px-4 font-mono text-[11px]">
                        <div className="text-slate-700">
                          1-49: <strong className="text-slate-900">৳{(p.wholesalePrice ?? Math.round(p.price * 0.85)).toLocaleString()}</strong>
                        </div>
                        <div className="text-pink-600 font-bold">
                          50+: <strong>৳{(p.wholesalePrice50Plus ?? Math.round(p.price * 0.78)).toLocaleString()}</strong>
                        </div>
                      </td>

                      {/* Import Cost */}
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-600">
                        ৳{(p.importPrice ?? Math.round(p.price * 0.7)).toLocaleString()}
                      </td>

                      {/* Actions */}
                      <td className="py-3 px-4 text-right" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-end gap-1.5">
                          <button 
                            type="button"
                            onClick={() => setSelectedProductForPopup(p)}
                            className="p-1.5 bg-slate-50 hover:bg-pink-50 text-slate-700 hover:text-[#E91E8C] rounded-xl text-xs transition"
                            title="Inspect formulation specs"
                          >
                            <Eye size={13} />
                          </button>
                          <button 
                            type="button"
                            onClick={() => handleStartEditProduct(p)}
                            className="p-1.5 bg-slate-50 hover:bg-pink-50 text-slate-700 hover:text-[#E91E8C] rounded-xl text-xs transition"
                            title="Edit single product"
                          >
                            <Edit size={13} />
                          </button>
                          <button 
                            type="button"
                            onClick={() => handleDeleteProduct(p)}
                            className="p-1.5 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl text-xs transition"
                            title="Delete"
                          >
                            <Trash2 size={13} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* Product Details Specifications Popup Modal */}
      <AnimatePresence>
        {selectedProductForPopup && (
          <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
            <motion.div
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              className="bg-white rounded-[28px] border border-pink-100 overflow-hidden max-w-2xl w-full shadow-2xl flex flex-col justify-between max-h-[90vh]"
            >
              {/* Modal Header */}
              <div className="p-4 border-b border-pink-50 flex justify-between items-center bg-white">
                <span className="text-xs font-black text-gray-950 uppercase tracking-wider flex items-center gap-1.5">
                  <Wand2 size={14} className="text-[#E91E8C]" />
                  <span>Product Specifications & AI Profile</span>
                </span>
                <button 
                  type="button" 
                  onClick={() => setSelectedProductForPopup(null)} 
                  className="text-gray-400 hover:text-pink-600 cursor-pointer p-1 rounded-full hover:bg-pink-50 transition"
                >
                  <X size={18} />
                </button>
              </div>

              {/* Modal Body */}
              <div className="p-6 overflow-y-auto space-y-6 text-xs flex-1 bg-white">
                
                {/* Header Info Block */}
                <div className="flex flex-col sm:flex-row gap-5">
                  {/* Product Image */}
                  <div className="w-full sm:w-44 h-44 rounded-2xl overflow-hidden bg-pink-50/20 border border-pink-100/50 relative group flex-shrink-0">
                    <img 
                      src={selectedProductForPopup.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=400'} 
                      alt={selectedProductForPopup.name} 
                      className="w-full h-full object-cover" 
                      referrerPolicy="no-referrer" 
                    />
                  </div>

                  {/* Identity Detail */}
                  <div className="space-y-3 flex-1">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] uppercase font-black text-[#E91E8C] tracking-widest">{selectedProductForPopup.brand}</span>
                        {selectedProductForPopup.ml && (
                          <span className="text-[9px] px-1.5 py-0.5 bg-pink-50 text-pink-700 rounded-full font-mono font-bold border border-pink-100">{selectedProductForPopup.ml}</span>
                        )}
                        <span className="text-[9px] px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full font-bold">{selectedProductForPopup.category}</span>
                      </div>
                      <h4 className="text-base font-black text-gray-950 mt-1 leading-snug">{selectedProductForPopup.name}</h4>
                      {selectedProductForPopup.nameBN && (
                        <h5 className="text-xs font-medium text-pink-600 mt-1">{selectedProductForPopup.nameBN}</h5>
                      )}
                    </div>

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 p-3 bg-gray-50 rounded-2xl border border-gray-100/50">
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">1. Import Cost</span>
                        <span className="font-bold font-mono text-slate-700 text-xs sm:text-sm">
                          ৳{(selectedProductForPopup.importPrice ?? Math.round(selectedProductForPopup.price * 0.7)).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">2. Wholesale Market</span>
                        <span className="font-black font-mono text-indigo-700 text-xs sm:text-sm">
                          ৳{(selectedProductForPopup.wholesalePrice50Plus ?? Math.round(selectedProductForPopup.price * 0.78)).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">3. Cash Price</span>
                        <span className="font-black font-mono text-slate-800 text-xs sm:text-sm">
                          {selectedProductForPopup.cashPrice 
                            ? `৳${selectedProductForPopup.cashPrice.toLocaleString()}` 
                            : 'N/A'}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">4. Page Owner Price</span>
                        <span className="font-bold font-mono text-blue-700 text-xs sm:text-sm">
                          ৳{(selectedProductForPopup.wholesalePrice ?? Math.round(selectedProductForPopup.price * 0.85)).toLocaleString()}
                        </span>
                      </div>
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">5. Website Price</span>
                        <span className="font-black font-mono text-gray-900 text-xs sm:text-sm">৳{(selectedProductForPopup.retailPrice || selectedProductForPopup.price).toLocaleString()}</span>
                      </div>
                      <div>
                        <span className="text-[9px] text-gray-400 block uppercase font-bold">Promo Discount</span>
                        <span className="font-black font-mono text-[#E91E8C] text-xs sm:text-sm">
                          {selectedProductForPopup.discountRetailPrice || selectedProductForPopup.discountPrice 
                            ? `৳${(selectedProductForPopup.discountRetailPrice || selectedProductForPopup.discountPrice)!.toLocaleString()}` 
                            : 'No Promo'}
                        </span>
                      </div>
                      <div className="col-span-2 sm:col-span-3 pt-1 border-t border-gray-200/60 flex items-center justify-between">
                        <span className="text-[9px] text-gray-400 uppercase font-bold">Warehouse Stock</span>
                        <span className={`inline-block px-2 py-0.5 rounded text-[10px] font-mono font-black ${selectedProductForPopup.stock <= 5 ? 'bg-rose-50 text-rose-700 border border-rose-100' : 'bg-emerald-50 text-emerald-700 border border-emerald-100'}`}>
                          {selectedProductForPopup.stock} Units
                        </span>
                      </div>

                      {(selectedProductForPopup.expiryDate ||
                        selectedProductForPopup.batchNumber ||
                        selectedProductForPopup.supplier ||
                        selectedProductForPopup.lastReceivedBy ||
                        selectedProductForPopup.lastStockInReceiptNumber ||
                        selectedProductForPopup.stockInNotes ||
                        selectedProductForPopup.lastInvoiceImageUrl) && (
                        <div className="col-span-2 sm:col-span-3 pt-2 border-t border-gray-200/60 grid grid-cols-2 gap-2 text-[10px]">
                          {selectedProductForPopup.expiryDate && (
                            <div>
                              <span className="text-[9px] text-gray-400 block uppercase font-bold">Expired Date</span>
                              <span className="font-mono font-bold text-emerald-700">{selectedProductForPopup.expiryDate}</span>
                            </div>
                          )}
                          {selectedProductForPopup.batchNumber && (
                            <div>
                              <span className="text-[9px] text-gray-400 block uppercase font-bold">Batch / Lot #</span>
                              <span className="font-mono font-bold text-slate-700">{selectedProductForPopup.batchNumber}</span>
                            </div>
                          )}
                          {selectedProductForPopup.supplier && (
                            <div>
                              <span className="text-[9px] text-gray-400 block uppercase font-bold">Supplier</span>
                              <span className="font-semibold text-slate-700">{selectedProductForPopup.supplier}</span>
                            </div>
                          )}
                          {selectedProductForPopup.lastReceivedBy && (
                            <div>
                              <span className="text-[9px] text-gray-400 block uppercase font-bold">Last Received By</span>
                              <span className="font-semibold text-slate-700">{selectedProductForPopup.lastReceivedBy}</span>
                            </div>
                          )}
                          {selectedProductForPopup.lastStockInReceiptNumber && (
                            <div className="col-span-2 flex items-center justify-between bg-emerald-50/70 px-2 py-1 rounded-lg border border-emerald-100">
                              <span className="text-[9px] font-bold text-emerald-800">
                                Last POS Stock-In: #{selectedProductForPopup.lastStockInReceiptNumber}
                                {selectedProductForPopup.lastRestockedAt
                                  ? ` • ${new Date(selectedProductForPopup.lastRestockedAt).toLocaleDateString()}`
                                  : ''}
                              </span>
                              {selectedProductForPopup.lastInvoiceImageUrl && /^https?:\/\//i.test(selectedProductForPopup.lastInvoiceImageUrl) && (
                                <a
                                  href={selectedProductForPopup.lastInvoiceImageUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="text-[9px] font-bold text-sky-700 hover:underline flex items-center gap-0.5"
                                >
                                  <span>Invoice</span>
                                  <ExternalLink size={10} />
                                </a>
                              )}
                            </div>
                          )}
                          {selectedProductForPopup.stockInNotes && (
                            <div className="col-span-2">
                              <span className="text-[9px] text-gray-400 block uppercase font-bold">Intake Notes</span>
                              <p className="text-[11px] text-slate-600 leading-snug">{selectedProductForPopup.stockInNotes}</p>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Image Gallery */}
                {selectedProductForPopup.gallery && selectedProductForPopup.gallery.length > 0 && (
                  <div className="space-y-2">
                    <span className="text-[10px] uppercase font-black text-gray-400 tracking-wider block">Additional Image Gallery</span>
                    <div className="grid grid-cols-4 gap-2">
                      {selectedProductForPopup.gallery.map((img, idx) => (
                        <div key={idx} className="aspect-square rounded-xl overflow-hidden border border-pink-50 bg-pink-50/5">
                          <img src={img} className="w-full h-full object-cover" alt="" referrerPolicy="no-referrer" />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* AI generated description and discussion */}
                <div className="space-y-2">
                  <span className="text-[10px] uppercase font-black text-pink-700 tracking-wider block flex items-center gap-1">
                    <Wand2 size={11} className="text-[#E91E8C]" />
                    <span>AI Generated Discussion & Usage</span>
                  </span>
                  <div className="bg-pink-50/10 p-4 rounded-2xl border border-pink-100/30 text-gray-700 text-xs leading-relaxed max-h-48 overflow-y-auto whitespace-pre-wrap">
                    {selectedProductForPopup.discussion || 'No AI discussion or details generated yet. Use the auto-generate button to trigger the Gemini content writer.'}
                  </div>
                </div>

                {/* Metadata & SEO */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="p-3.5 bg-gray-50/50 rounded-2xl border border-gray-100 space-y-1.5">
                    <span className="text-[9px] uppercase font-black text-gray-400 tracking-wider block">Barcode / SKU</span>
                    <span className="font-mono font-bold text-gray-800 text-xs">{selectedProductForPopup.barcode || 'N/A'}</span>
                  </div>

                  <div className="p-3.5 bg-gray-50/50 rounded-2xl border border-gray-100 space-y-1.5">
                    <span className="text-[9px] uppercase font-black text-gray-400 tracking-wider block">SEO Keywords / Meta Tags</span>
                    <div className="flex flex-wrap gap-1">
                      {selectedProductForPopup.metaKeywords && selectedProductForPopup.metaKeywords.length > 0 ? (
                        selectedProductForPopup.metaKeywords.map((k, idx) => (
                          <span key={idx} className="inline-block bg-white text-gray-650 px-1.5 py-0.5 rounded text-[10px] border border-gray-200">
                            {k}
                          </span>
                        ))
                      ) : (
                        <span className="text-gray-400 italic">None registered</span>
                      )}
                    </div>
                  </div>
                </div>

              </div>

              {/* Modal Footer */}
              <div className="p-4 bg-pink-50/10 border-t border-pink-50 flex gap-2 justify-end">
                <button 
                  type="button" 
                  onClick={() => setSelectedProductForPopup(null)} 
                  className="px-5 py-2.5 bg-transparent hover:bg-pink-50 text-gray-500 hover:text-pink-750 text-xs font-bold rounded-xl cursor-pointer"
                >
                  Close Specification
                </button>
                <button
                  type="button"
                  onClick={() => {
                    handleStartEditProduct(selectedProductForPopup);
                    setSelectedProductForPopup(null);
                  }}
                  className="px-5 py-2.5 bg-[#E91E8C] hover:bg-pink-700 text-white text-xs font-extrabold rounded-xl transition cursor-pointer shadow"
                >
                  Edit Product Settings
                </button>
              </div>

            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Product Edit/Add Modal Overlay */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <form onSubmit={handleSaveProduct} className="bg-white rounded-[28px] border border-pink-100 overflow-hidden max-w-lg w-full max-h-[92vh] flex flex-col justify-between shadow-2xl">
            
            <div className="p-4 border-b border-pink-100 flex justify-between items-center bg-white">
              <span className="text-xs font-black text-gray-950 uppercase tracking-wider">
                {isAddingProduct ? "🚀 AI-Powered Product Upload" : "📝 Edit Stock & AI Properties"}
              </span>
              <button type="button" onClick={() => setEditingProduct(null)} className="text-gray-400 hover:text-pink-600 cursor-pointer">
                <X size={18} />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4 text-xs flex-1 bg-white">
              
              {/* Product English Name & Auto-Translation */}
              <div className="space-y-1">
                <label className="block text-gray-500 font-bold">Product Title (English)</label>
                <div className="flex gap-2">
                  <input 
                    type="text" 
                    required
                    placeholder="e.g. Beauty of Joseon Relief Sun Rice SPF50+"
                    value={editingProduct.name}
                    onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })}
                    className="flex-1 bg-pink-50/10 text-gray-800 px-3 py-2.5 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                  />
                  <button
                    type="button"
                    onClick={handleTranslateNameToBangla}
                    disabled={isTranslatingName || !editingProduct.name.trim()}
                    className="px-3 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] border border-pink-150 rounded-lg font-extrabold flex items-center gap-1 transition text-[10px] disabled:opacity-40"
                    title="Phonetically translate name to Bangla"
                  >
                    <Languages size={13} className={isTranslatingName ? "animate-spin" : ""} />
                    <span>{isTranslatingName ? "Translating..." : "AI Bangla"}</span>
                  </button>
                </div>
              </div>

              {/* Product Bangla Title */}
              <div>
                <label className="block text-gray-500 font-bold mb-1">Product Title (Bangla)</label>
                <input 
                  type="text" 
                  required
                  placeholder="বিউটি অব জোসিয়ন রিলিফ সান রাইস SPF50+"
                  value={editingProduct.nameBN}
                  onChange={(e) => setEditingProduct({ ...editingProduct, nameBN: e.target.value })}
                  className="w-full bg-pink-50/10 text-gray-800 px-3 py-2.5 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                />
              </div>

              {/* Main Product Image Upload / Cloudinary Select Dashboard */}
              <div className="p-4 bg-pink-50/15 border border-pink-100/40 rounded-2xl space-y-3">
                <span className="text-[10px] uppercase font-extrabold text-pink-700 tracking-wider flex items-center gap-1">
                  <ImageIcon size={12} />
                  <span>Product Main Cover Image</span>
                </span>

                <div className="flex flex-col sm:flex-row gap-4 items-center">
                  <div className="relative w-24 h-24 rounded-xl overflow-hidden shadow-md border border-pink-100 bg-gray-50 flex-shrink-0">
                    <img 
                      src={editingProduct.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'} 
                      alt="Product Cover" 
                      className="w-full h-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  </div>
                  
                  <div className="flex-1 w-full space-y-2">
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => openMediaLibrary('main')}
                        className="flex-1 bg-white hover:bg-pink-50 text-[#E91E8C] border border-[#E91E8C]/30 text-xs font-bold py-2 px-3 rounded-xl transition shadow-sm flex items-center justify-center gap-1.5"
                      >
                        <ImageIcon size={13} />
                        <span>Cloudinary Library</span>
                      </button>
                      
                      <button
                        type="button"
                        onClick={handleAnalyzeImageWithAI}
                        disabled={isAnalyzingImage || !editingProduct.image}
                        className="flex-1 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] border border-pink-200 text-xs font-bold py-2 px-3 rounded-xl transition shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-40"
                      >
                        <Wand2 size={13} className={isAnalyzingImage ? "animate-spin" : ""} />
                        <span>{isAnalyzingImage ? "Analyzing..." : "Analyze Image with AI"}</span>
                      </button>
                    </div>
                    <p className="text-[10px] text-gray-400">
                      Use the Cloudinary Library to pick from existing images or upload from your device. Click "Analyze Image with AI" to auto-extract skincare specs!
                    </p>
                  </div>
                </div>
              </div>

              {/* Barcode Identity & Inventory Foundation */}
              <div className="p-3 bg-pink-50/20 border border-pink-100 rounded-2xl space-y-3">
                <span className="text-[10px] uppercase font-black text-pink-700 tracking-wider flex items-center gap-1">
                  <Barcode size={13} />
                  <span>Barcode Identity & Inventory Control</span>
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                  <div className="sm:col-span-2">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 mb-1">
                      <label className="block text-gray-600 font-bold">
                        Physical Barcode (EAN/UPC)
                      </label>

                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          onClick={() => {
                            if (isFormCameraActive) {
                              stopFormCameraScanner();
                            } else {
                              setIsFormCameraActive(true);
                            }
                          }}
                          className="px-2.5 py-1 bg-[#E91E8C] hover:bg-[#FF4B91] text-white rounded-lg text-[10px] font-extrabold cursor-pointer transition flex items-center gap-1 shadow-sm"
                          title="Scan barcode with mobile video camera"
                        >
                          <Camera size={12} />
                          <span>{isFormCameraActive ? "Close Cam" : "📷 Live Cam"}</span>
                        </button>

                        <label
                          className={`px-2.5 py-1 ${isPhotoScanning ? 'bg-slate-400' : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700'} text-white rounded-lg text-[10px] font-extrabold cursor-pointer transition flex items-center gap-1 shadow-sm`}
                          title="Upload or snap a focused photo (Google Lens style, zero blur)"
                        >
                          <Search size={12} />
                          <span>{isPhotoScanning ? "Analyzing Photo..." : "🔍 Lens Photo Scan"}</span>
                          <input 
                            type="file" 
                            accept="image/*" 
                            capture="environment" 
                            onChange={handleGoogleLensPhotoScan}
                            className="hidden"
                            disabled={isPhotoScanning}
                          />
                        </label>
                      </div>
                    </div>

                    {/* Live Camera Viewfinder if active */}
                    {isFormCameraActive && (
                      <div className="my-2 p-3 bg-slate-900 rounded-2xl border border-pink-300 text-white space-y-2.5 shadow-lg">
                        <div className="flex flex-wrap items-center justify-between text-[10px] gap-1.5 border-b border-slate-800 pb-2">
                          <span className="font-bold text-amber-300 flex items-center gap-1">
                            <Camera size={13} />
                            <span>Live Camera Viewfinder</span>
                          </span>

                          <div className="flex items-center gap-2 flex-wrap">
                            <div className="flex items-center gap-1 bg-slate-800 px-2 py-0.5 rounded-lg border border-slate-700">
                              <span className="text-[9px] text-slate-400 font-bold">Zoom:</span>
                              {[1.0, 1.5, 2.0, 2.5].map((zVal) => (
                                <button
                                  key={zVal}
                                  type="button"
                                  onClick={() => handleZoomChange(zVal)}
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-extrabold cursor-pointer transition ${
                                    formCameraZoom === zVal 
                                      ? "bg-[#E91E8C] text-white" 
                                      : "bg-slate-700 text-slate-300 hover:bg-slate-600"
                                  }`}
                                >
                                  {zVal}x
                                </button>
                              ))}
                            </div>

                            <button
                              type="button"
                              onClick={() => applyCameraTrackConstraints("edit-form-barcode-scanner-container", { zoom: formCameraZoom, triggerFocus: true })}
                              className="px-2 py-0.5 bg-amber-500/20 text-amber-300 hover:bg-amber-500/30 rounded text-[9px] font-bold border border-amber-500/40 cursor-pointer transition flex items-center gap-1"
                              title="Force camera focus re-calibration"
                            >
                              🎯 Refocus
                            </button>

                            <button
                              type="button"
                              onClick={() => setUseFormFrontCamera(!useFormFrontCamera)}
                              className="text-[10px] text-slate-300 hover:text-white underline cursor-pointer font-semibold"
                            >
                              Cam ({useFormFrontCamera ? "Front" : "Rear"})
                            </button>
                            <button
                              type="button"
                              onClick={stopFormCameraScanner}
                              className="text-[10px] text-rose-400 hover:text-rose-300 cursor-pointer font-bold"
                            >
                              ✕ Close
                            </button>
                          </div>
                        </div>

                        <div 
                          id="edit-form-barcode-scanner-container" 
                          className="w-full h-48 bg-black rounded-xl overflow-hidden relative border border-slate-700 shadow-inner"
                        />

                        {/* Instant Google Lens Live Video Snapshot Scan Button */}
                        <button
                          type="button"
                          onClick={() => handleLiveLensSnap("edit-form-barcode-scanner-container")}
                          disabled={isPhotoScanning}
                          className="w-full bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 hover:from-blue-700 hover:to-purple-700 text-white font-extrabold text-xs py-2 px-3 rounded-xl shadow-md flex items-center justify-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                        >
                          <Search size={14} className={isPhotoScanning ? "animate-spin" : ""} />
                          <span>{isPhotoScanning ? "Scanning Live HD Frame..." : "📸 Google Lens Live Scan (Instant Snap & Decode)"}</span>
                        </button>

                        <div className="text-[10px] text-amber-200/90 bg-amber-950/50 p-2 rounded-xl border border-amber-800/40 leading-relaxed">
                          💡 <strong>Clear Scan Tip:</strong> Hold phone ~15cm away from product and use <strong>1.5x or 2.0x Zoom</strong> to avoid lens focus blur. Tap <strong>"📸 Google Lens Live Scan"</strong> for instant high-res decoding!
                        </div>

                        {formCameraError && (
                          <p className="text-[10px] text-rose-400 bg-rose-950/80 p-2 rounded-lg border border-rose-800">
                            {formCameraError}
                          </p>
                        )}
                      </div>
                    )}

                    <div className="flex gap-2">
                      <input 
                        type="text" 
                        placeholder="e.g. 8809598450123"
                        value={editingProduct.barcode || ''}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingProduct({ 
                            ...editingProduct, 
                            barcode: val,
                            barcodeNormalized: normalizeBarcode(val)
                          });
                        }}
                        className="flex-1 bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold"
                      />
                      {isAddingProduct ? (
                        <button
                          type="button"
                          onClick={() => handleIdentifyProductByBarcode(editingProduct.barcode || '')}
                          disabled={!editingProduct.barcode || isPhotoScanning}
                          className="px-3 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-lg text-xs font-bold transition shadow-sm flex items-center gap-1 disabled:opacity-40 cursor-pointer flex-shrink-0"
                          title="Search K-Beauty database & Gemini to auto-fill product details for this barcode"
                        >
                          <Search size={13} className={isPhotoScanning ? "animate-spin" : ""} />
                          <span>Find / Auto-Fill</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => {
                            if (editingProduct.barcode) {
                              const norm = normalizeBarcode(editingProduct.barcode);
                              setEditingProduct({
                                ...editingProduct,
                                barcode: norm,
                                barcodeNormalized: norm
                              });
                              setAlertMsg({ type: 'success', text: `✅ Barcode code "${norm}" set for product.` });
                              setTimeout(() => setAlertMsg(null), 3000);
                            }
                          }}
                          disabled={!editingProduct.barcode}
                          className="px-3 py-2 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] border border-pink-200 rounded-lg text-xs font-bold transition shadow-sm flex items-center gap-1 disabled:opacity-40 cursor-pointer flex-shrink-0"
                          title="Save barcode code to this product without overwriting details"
                        >
                          <Check size={13} />
                          <span>Code Set</span>
                        </button>
                      )}
                    </div>
                    {editingProduct.barcode ? (
                      <span className="text-[9px] text-gray-500 font-mono block mt-1">
                        Normalized: <strong className="text-pink-600">"{normalizeBarcode(editingProduct.barcode)}"</strong>
                      </span>
                    ) : (
                      <span className="text-[9px] text-amber-600 block mt-1 font-semibold">
                        ⚠️ No barcode assigned. Scanners will match via Product ID or manually.
                      </span>
                    )}
                  </div>

                  <div>
                    <label className="block text-gray-600 font-bold mb-1">SKU Code</label>
                    <input 
                      type="text" 
                      placeholder="e.g. BOJ-SUN-50"
                      value={editingProduct.sku || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, sku: e.target.value })}
                      className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-200 outline-none focus:border-[#E91E8C] font-mono"
                    />
                  </div>
                </div>
              </div>

              {/* 1: Warehouse Stock & Inventory Section */}
              <div className="bg-blue-50/20 p-4 rounded-2xl border border-blue-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Package size={14} className="text-blue-600" />
                    <span>Warehouse Stock & Inventory (Units)</span>
                  </span>
                  <span className="text-[10px] text-blue-600 font-semibold bg-blue-50 px-2 py-0.5 rounded-md border border-blue-100">
                    Physical Stock
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      Warehouse Stock (Units) *
                    </label>
                    <input 
                      type="number" 
                      required
                      min="0"
                      placeholder="e.g. 20"
                      value={editingProduct.stock ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, stock: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-blue-200 outline-none focus:border-blue-500 font-mono font-bold text-xs shadow-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Available physical inventory units in warehouse</span>
                  </div>

                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      Low Stock Alert Threshold (Units)
                    </label>
                    <input 
                      type="number" 
                      min="1"
                      value={editingProduct.lowStockThreshold ?? 5}
                      onChange={(e) => setEditingProduct({ ...editingProduct, lowStockThreshold: Number(e.target.value) })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-blue-200 outline-none focus:border-blue-500 font-mono font-bold text-xs shadow-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Triggers low stock alert when quantity drops below this</span>
                  </div>
                </div>
              </div>

              {/* 1B: Expired Date & POS Stock-In Batch Details (Optional — Auto-synced from POS Stock In) */}
              <div className="bg-emerald-50/25 p-4 rounded-2xl border border-emerald-200/70 space-y-3">
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Calendar size={14} className="text-emerald-600" />
                    <span>Expired Date &amp; POS Stock-In Info</span>
                  </span>
                  <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200">
                    Optional • POS Synced
                  </span>
                </div>

                {(editingProduct.lastStockInReceiptNumber || editingProduct.lastRestockedAt) && (
                  <div className="flex items-center justify-between gap-2 flex-wrap bg-white/90 px-3 py-1.5 rounded-xl border border-emerald-100 text-[10px] text-emerald-800">
                    <span className="font-bold">
                      Last POS Stock-In:{' '}
                      {editingProduct.lastStockInReceiptNumber ? `#${editingProduct.lastStockInReceiptNumber}` : 'Synced'}
                    </span>
                    {editingProduct.lastRestockedAt && (
                      <span className="font-mono text-slate-500">
                        {new Date(editingProduct.lastRestockedAt).toLocaleString()}
                      </span>
                    )}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {/* Expired Date */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-gray-700 font-extrabold text-[11px] flex items-center gap-1">
                        <Calendar size={11} className="text-emerald-600" />
                        <span>Expired Date (Optional)</span>
                      </label>
                      {editingProduct.expiryDate && (
                        <button
                          type="button"
                          onClick={() => setEditingProduct({ ...editingProduct, expiryDate: '' })}
                          className="text-[10px] text-slate-400 hover:text-rose-600 font-bold cursor-pointer"
                        >
                          Clear
                        </button>
                      )}
                    </div>
                    <input
                      type="date"
                      value={editingProduct.expiryDate || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, expiryDate: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 font-mono font-bold text-xs shadow-xs"
                    />
                    {(() => {
                      const badge = getExpiryBadgeInfo(editingProduct.expiryDate);
                      if (!badge) {
                        return <span className="text-[9px] text-gray-400 block mt-0.5">Auto-updated when receiving stock in POS</span>;
                      }
                      return (
                        <span className={`text-[9px] font-bold block mt-0.5 ${
                          badge.tone === 'expired'
                            ? 'text-rose-600'
                            : badge.tone === 'soon'
                            ? 'text-amber-600'
                            : 'text-emerald-700'
                        }`}>
                          {badge.label}
                        </span>
                      );
                    })()}
                  </div>

                  {/* Batch / Container / Invoice # */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1 flex items-center gap-1">
                      <Barcode size={11} className="text-emerald-600" />
                      <span>Batch / Lot / Invoice # (Optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="e.g. LOT-2026-KR09"
                      value={editingProduct.batchNumber || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, batchNumber: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 font-mono text-xs shadow-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Shipment batch or lot number from POS intake</span>
                  </div>

                  {/* Supplier / Distributor */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1 flex items-center gap-1">
                      <Building2 size={11} className="text-emerald-600" />
                      <span>Supplier / Distributor (Optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={200}
                      placeholder="e.g. Seoul Beauty Export Inc."
                      value={editingProduct.supplier || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, supplier: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 text-xs shadow-xs"
                    />
                  </div>

                  {/* Last Received By */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1 flex items-center gap-1">
                      <User size={11} className="text-emerald-600" />
                      <span>Last Received By (Optional)</span>
                    </label>
                    <input
                      type="text"
                      maxLength={120}
                      placeholder="e.g. Warehouse Admin / Staff name"
                      value={editingProduct.lastReceivedBy || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, lastReceivedBy: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 text-xs shadow-xs"
                    />
                  </div>
                </div>

                {/* Shipment Invoice Document URL */}
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-gray-700 font-extrabold text-[11px] flex items-center gap-1">
                      <FileText size={11} className="text-emerald-600" />
                      <span>Shipment Invoice URL (Optional)</span>
                    </label>
                    {editingProduct.lastInvoiceImageUrl && /^https?:\/\//i.test(editingProduct.lastInvoiceImageUrl.trim()) && (
                      <a
                        href={editingProduct.lastInvoiceImageUrl.trim()}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-[10px] font-bold text-sky-700 hover:underline flex items-center gap-0.5"
                      >
                        <span>View Invoice</span>
                        <ExternalLink size={10} />
                      </a>
                    )}
                  </div>
                  <input
                    type="text"
                    maxLength={1200}
                    placeholder="https://res.cloudinary.com/... (auto-filled on POS Stock-In)"
                    value={editingProduct.lastInvoiceImageUrl || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, lastInvoiceImageUrl: e.target.value })}
                    className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 font-mono text-xs shadow-xs"
                  />
                </div>

                {/* Intake Notes / Inspection Remarks */}
                <div>
                  <label className="block text-gray-700 font-extrabold text-[11px] mb-1 flex items-center gap-1">
                    <FileText size={11} className="text-emerald-600" />
                    <span>Intake Notes / Inspection Remarks (Optional)</span>
                  </label>
                  <textarea
                    rows={2}
                    maxLength={1000}
                    placeholder="e.g. Air freight shipment received in perfect condition."
                    value={editingProduct.stockInNotes || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, stockInNotes: e.target.value })}
                    className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-emerald-200 outline-none focus:border-emerald-500 text-xs shadow-xs"
                  />
                </div>
              </div>

              {/* 2: Product Pricing & Wholesale Tiers (BDT ৳) */}
              <div className="bg-pink-50/10 p-4 rounded-2xl border border-pink-100 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <DollarSign size={14} className="text-[#E91E8C]" />
                    <span>Product Pricing & Wholesale Tiers (BDT ৳)</span>
                  </span>
                  <span className="text-[10px] text-slate-400 font-semibold">Tier-based dynamic pricing</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
                  {/* 1: Import Cost */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      1. Import Cost (৳) *
                    </label>
                    <input 
                      type="number" 
                      required
                      min="0"
                      step="any"
                      placeholder="e.g. 800"
                      value={editingProduct.importPrice ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, importPrice: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Confidential purchase/import cost</span>
                  </div>

                  {/* 2: Wholesale Market Price */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      2. Wholesale Market Price (৳) *
                    </label>
                    <input 
                      type="number" 
                      required
                      min="0"
                      step="any"
                      placeholder="e.g. 900"
                      value={editingProduct.wholesalePrice50Plus ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, wholesalePrice50Plus: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Wholesale volume price (50+ units)</span>
                  </div>

                  {/* 3: Cash Price */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      3. Cash Price (৳)
                    </label>
                    <input 
                      type="number" 
                      min="0"
                      step="any"
                      placeholder="e.g. 1150 (Optional)"
                      value={editingProduct.cashPrice ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? undefined : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, cashPrice: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Instant cash / spot sale unit price</span>
                  </div>

                  {/* 4: Page Owner Price */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      4. Page Owner Price (৳) *
                    </label>
                    <input 
                      type="number" 
                      required
                      min="0"
                      step="any"
                      placeholder="e.g. 1000"
                      value={editingProduct.wholesalePrice ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, wholesalePrice: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Wholesale price for page owners (1–49 units)</span>
                  </div>

                  {/* 5: Website Price */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      5. Website Price (৳) *
                    </label>
                    <input 
                      type="number" 
                      required
                      min="0"
                      step="any"
                      placeholder="e.g. 1200"
                      value={editingProduct.retailPrice ?? editingProduct.price ?? ''}
                      onChange={(e) => {
                        const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                        setEditingProduct({ ...editingProduct, retailPrice: val, price: val });
                      }}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">Standard website customer retail price</span>
                  </div>
                </div>
              </div>

              {/* Promotional Discount Price Section */}
              <div className="bg-rose-50/20 p-4 rounded-2xl border border-rose-100/60 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Tag size={14} className="text-[#E91E8C]" />
                    <span>Discount Retail Price (৳ Promo)</span>
                  </span>
                  <span className="text-[10px] text-pink-600 font-semibold bg-pink-50 px-2 py-0.5 rounded-md border border-pink-100">
                    Promo Offer
                  </span>
                </div>

                <div>
                  <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                    Discount Retail Price (৳ Promo)
                  </label>
                  <input 
                    type="number" 
                    min="0"
                    step="any"
                    placeholder="e.g. 1100 (Optional promo discount price)"
                    value={editingProduct.discountRetailPrice ?? editingProduct.discountPrice ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Number(e.target.value);
                      setEditingProduct({ ...editingProduct, discountRetailPrice: val, discountPrice: val });
                    }}
                    className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] font-mono font-bold text-xs"
                  />
                  <span className="text-[9px] text-gray-400 block mt-0.5">
                    Leave blank if no promo discount is active. If set, must be strictly less than normal Retail Selling Price (৳).
                  </span>
                </div>
              </div>

              {/* 3: SEO Meta Title, Meta Description & Image Alt Text Section */}
              <div className="bg-indigo-50/20 p-4 rounded-2xl border border-indigo-100/70 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <Globe size={14} className="text-indigo-600" />
                    <span>SEO Meta Title, Meta Description & Image Alt Text</span>
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        if (!editingProduct) return;
                        const name = editingProduct.name || 'Korean Skincare Product';
                        const brand = editingProduct.brand || 'COSRX';
                        const category = editingProduct.category || 'Essence & Serum';
                        const autoTitle = `${name} | Korean Skin Food BD`;
                        const autoDesc = `Shop authentic ${name} by ${brand} at Korean Skin Food BD. Premium Korean skincare with proven efficacy and fast delivery across Bangladesh.`;
                        const autoAlt = `${name} bottle packaging front view`;
                        const autoDescFull = `Authentic ${name} imported directly from South Korea. Formulated to provide optimal hydration, soothing care, and skin barrier protection suitable for daily skincare routines in Bangladesh.`;
                        const autoDescBn = `দক্ষিণ কোরিয়া থেকে আমদানিকৃত ১০০% অথেন্টিক ${name}। যা ত্বকের গভীর আর্দ্রতা ও সুরক্ষা নিশ্চিত করে।`;
                        
                        setEditingProduct({
                          ...editingProduct,
                          brand: brand,
                          category: category,
                          metaTitle: autoTitle,
                          seoTitle: autoTitle,
                          metaDescription: autoDesc,
                          imageAltText: autoAlt,
                          altText: autoAlt,
                          description: editingProduct.description || autoDescFull,
                          descriptionBN: editingProduct.descriptionBN || autoDescBn,
                          routineStep: editingProduct.routineStep || 'Essence / Serum',
                          skinTypes: ['All Skin Types', 'Sensitive Skin', 'Dehydrated Skin', 'Combination Skin'],
                          concerns: ['Dehydration', 'Dullness', 'Skin Barrier Damage', 'Redness & Irritation'],
                          benefits: ['Deep Hydration', 'Moisture Retention', 'Skin Barrier Support', 'Soothing & Calming'],
                          keyIngredients: ['Centella Asiatica Extract', 'Hyaluronic Acid', 'Niacinamide', 'Panthenol']
                        });
                      }}
                      className="text-[10px] bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-2.5 py-1 rounded-lg transition shadow-sm flex items-center gap-1"
                    >
                      ✨ Auto-Generate SEO & All Fields
                    </button>
                    <span className="text-[10px] text-indigo-600 font-semibold bg-indigo-50 px-2 py-0.5 rounded-md border border-indigo-100">
                      Search & Google SEO
                    </span>
                  </div>
                </div>

                <div className="space-y-3">
                  {/* Meta Title */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-gray-700 font-extrabold text-[11px]">
                        Product Meta Title (SEO Title)
                      </label>
                      <span className="text-[10px] text-gray-400 font-mono">
                        {(editingProduct.metaTitle || editingProduct.seoTitle || '').length}/60 chars
                      </span>
                    </div>
                    <input 
                      type="text" 
                      placeholder="e.g. Buy Authentic Beauty of Joseon Relief Sun Rice Sunscreen in Bangladesh"
                      value={editingProduct.metaTitle || editingProduct.seoTitle || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, metaTitle: e.target.value, seoTitle: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-indigo-200 outline-none focus:border-indigo-600 text-xs font-medium"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      Recommended 50–60 characters for optimal Google search snippet display.
                    </span>
                  </div>

                  {/* Meta Description */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="block text-gray-700 font-extrabold text-[11px]">
                        Product Meta Description
                      </label>
                      <span className="text-[10px] text-gray-400 font-mono">
                        {(editingProduct.metaDescription || '').length}/160 chars
                      </span>
                    </div>
                    <textarea 
                      rows={2}
                      placeholder="e.g. Shop 100% authentic Beauty of Joseon Sunscreen in BD. Infused with 30% rice extract and probiotics for lightweight, non-greasy UV protection. Fast delivery across Dhaka & BD."
                      value={editingProduct.metaDescription || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, metaDescription: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-indigo-200 outline-none focus:border-indigo-600 text-xs leading-relaxed"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      Recommended 140–160 characters describing the product for search engine clicks.
                    </span>
                  </div>

                  {/* Image Alt Text */}
                  <div>
                    <label className="block text-gray-700 font-extrabold text-[11px] mb-1">
                      Image Alt Text (SEO Alt Tag)
                    </label>
                    <input 
                      type="text" 
                      placeholder="e.g. Beauty of Joseon Relief Sun Rice + Probiotics SPF50+ PA++++ 50ml bottle packaging"
                      value={editingProduct.imageAltText || (editingProduct as any).altText || ''}
                      onChange={(e) => setEditingProduct({ ...editingProduct, imageAltText: e.target.value, altText: e.target.value })}
                      className="w-full bg-white text-gray-900 px-3 py-2 rounded-xl border border-indigo-200 outline-none focus:border-indigo-600 text-xs font-medium"
                    />
                    <span className="text-[9px] text-gray-400 block mt-0.5">
                      Describes image content for Google Image Search, SEO rankings, and accessibility.
                    </span>
                  </div>
                </div>
              </div>

              {/* Brand Name, Category & size */}
              <div className="grid grid-cols-3 gap-2 bg-pink-50/5 p-3 rounded-xl border border-pink-50">
                <div>
                  <label className="block text-gray-500 font-bold mb-1">Brand Name</label>
                  <input 
                    type="text" 
                    list="korean-brands-list"
                    placeholder="e.g. COSRX, Anua"
                    value={editingProduct.brand || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, brand: e.target.value })}
                    className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                  />
                  <datalist id="korean-brands-list">
                    {availableBrandsForFilter.map((brandName) => (
                      <option key={brandName} value={brandName} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-gray-500 font-bold mb-1">Category</label>
                  <input 
                    type="text" 
                    list="product-categories-list"
                    placeholder="e.g. Cleanser, Toner, Sunscreen"
                    value={editingProduct.category || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, category: e.target.value })}
                    className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                  />
                  <datalist id="product-categories-list">
                    {dynamicCategories.filter(c => c !== 'All').map(c => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-gray-500 font-bold mb-1">Volume/Size (ml)</label>
                  <input 
                    type="text" 
                    placeholder="e.g. 50ml, 100ml"
                    value={editingProduct.ml || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, ml: e.target.value })}
                    className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                  />
                </div>
              </div>

              {/* Dynamic Taxonomy & Filter Attributes (Skin Types, Concerns, Benefits, Routine, Ingredients) */}
              <div className="p-4 bg-pink-50/20 border border-pink-100/80 rounded-2xl space-y-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider flex items-center gap-1.5">
                    <SlidersHorizontal size={14} className="text-[#E91E8C]" />
                    <span>Product Taxonomy & Store Filter Classification</span>
                  </span>
                  <span className="text-[10px] text-pink-600 font-bold bg-pink-50 px-2.5 py-0.5 rounded-full border border-pink-100">
                    Live Dynamic Tags
                  </span>
                </div>

                {/* Routine Step Selector */}
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1 flex items-center gap-1">
                    <Layers size={12} className="text-rose-500" />
                    <span>Korean Routine Step (রুটিন ধাপ)</span>
                  </label>
                  <select
                    value={editingProduct.routineStep || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, routineStep: e.target.value })}
                    className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C] text-xs font-semibold"
                  >
                    <option value="">Select Routine Step (Optional)</option>
                    {dynamicRoutineSteps.map((step) => (
                      <option key={step} value={step}>{step}</option>
                    ))}
                  </select>
                </div>

                {/* Skin Types Multi-select pills */}
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1.5 flex items-center gap-1">
                    <Droplets size={12} className="text-blue-500" />
                    <span>Skin Types Suitability (স্কিন টাইপ)</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {dynamicSkinTypes.map((st) => {
                      const isSelected = Array.isArray(editingProduct.skinTypes) && editingProduct.skinTypes.includes(st);
                      return (
                        <button
                          key={st}
                          type="button"
                          onClick={() => {
                            const cur = Array.isArray(editingProduct.skinTypes) ? editingProduct.skinTypes : [];
                            const next = isSelected ? cur.filter(x => x !== st) : [...cur, st];
                            setEditingProduct({ ...editingProduct, skinTypes: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-xs font-bold transition cursor-pointer border ${
                            isSelected
                              ? 'bg-blue-600 text-white border-blue-600 shadow-2xs'
                              : 'bg-white hover:bg-blue-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {isSelected && <Check size={11} className="inline mr-1" />}
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Skin Concerns Multi-select pills */}
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1.5 flex items-center gap-1">
                    <Target size={12} className="text-amber-500" />
                    <span>Targeted Skin Concerns (স্কিন কনসার্ন)</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-white/70 rounded-xl border border-pink-100/50">
                    {dynamicSkinConcerns.map((c) => {
                      const isSelected = Array.isArray(editingProduct.concerns) && editingProduct.concerns.includes(c);
                      return (
                        <button
                          key={c}
                          type="button"
                          onClick={() => {
                            const cur = Array.isArray(editingProduct.concerns) ? editingProduct.concerns : [];
                            const next = isSelected ? cur.filter(x => x !== c) : [...cur, c];
                            setEditingProduct({ ...editingProduct, concerns: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                            isSelected
                              ? 'bg-amber-600 text-white border-amber-600 shadow-2xs'
                              : 'bg-white hover:bg-amber-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {isSelected && <Check size={11} className="inline mr-1" />}
                          {c}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Target Benefits Multi-select pills */}
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1.5 flex items-center gap-1">
                    <Sparkles size={12} className="text-emerald-500" />
                    <span>Target Benefits (টার্গেটেড বেনিফিট)</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {dynamicTargetBenefits.map((b) => {
                      const isSelected = Array.isArray(editingProduct.benefits) && editingProduct.benefits.includes(b);
                      return (
                        <button
                          key={b}
                          type="button"
                          onClick={() => {
                            const cur = Array.isArray(editingProduct.benefits) ? editingProduct.benefits : [];
                            const next = isSelected ? cur.filter(x => x !== b) : [...cur, b];
                            setEditingProduct({ ...editingProduct, benefits: next });
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border ${
                            isSelected
                              ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                              : 'bg-white hover:bg-emerald-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {isSelected && <Check size={11} className="inline mr-1" />}
                          {b}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Key Ingredients Multi-select pills */}
                <div>
                  <label className="block text-[11px] font-extrabold text-slate-700 mb-1.5 flex items-center gap-1">
                    <Tag size={12} className="text-teal-500" />
                    <span>Key Ingredients Active Tags (প্রধান উপাদান)</span>
                  </label>
                  <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto p-1 bg-white/70 rounded-xl border border-pink-100/50">
                    {dynamicIngredients.map((i) => {
                      const isSelected = Array.isArray(editingProduct.keyIngredients) && editingProduct.keyIngredients.includes(i);
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            const cur = Array.isArray(editingProduct.keyIngredients) ? editingProduct.keyIngredients : [];
                            const next = isSelected ? cur.filter(x => x !== i) : [...cur, i];
                            setEditingProduct({ ...editingProduct, keyIngredients: next });
                          }}
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-bold transition cursor-pointer border ${
                            isSelected
                              ? 'bg-teal-600 text-white border-teal-600 shadow-2xs'
                              : 'bg-white hover:bg-teal-50 text-slate-700 border-slate-200'
                          }`}
                        >
                          {isSelected && <Check size={10} className="inline mr-1" />}
                          {i}
                        </button>
                      );
                    })}
                  </div>
                </div>

              </div>

              {/* Multiple Image Gallery for Product */}
              <div className="p-3 bg-pink-50/10 border border-pink-100/55 rounded-xl space-y-2">
                <span className="text-[10px] uppercase font-bold text-gray-700 tracking-wide flex items-center gap-1">
                  <ImageIcon size={12} />
                  <span>Product Image Gallery (Multiple Images)</span>
                </span>

                <div className="flex items-center gap-2 flex-wrap">
                  {/* Gallery Thumbnails */}
                  {(editingProduct.images || []).filter((u) => Boolean(u?.trim())).map((imgUrl, idx) => (
                    <div key={idx} className="relative w-12 h-12 rounded-lg overflow-hidden border border-pink-100 shadow-sm group">
                      <img src={imgUrl.trim()} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      <button
                        type="button"
                        onClick={() => handleRemoveGalleryImage(idx)}
                        className="absolute inset-0 bg-red-600/75 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition duration-150 rounded-lg cursor-pointer"
                        title="Remove image from gallery"
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                  ))}

                  {/* Add Dotted Square Card */}
                  <button
                    type="button"
                    onClick={() => openMediaLibrary('gallery')}
                    className="w-12 h-12 border-2 border-dashed border-pink-200 hover:border-[#E91E8C] rounded-lg flex flex-col items-center justify-center bg-white transition hover:bg-pink-50 text-pink-400 hover:text-[#E91E8C]"
                  >
                    <Plus size={16} />
                  </button>
                </div>
                <p className="text-[9px] text-gray-400">Add multiple aesthetic promotional slides or ingredient views to show on the details page.</p>
              </div>

              {/* Product Discussion / Description */}
              <div>
                <label className="block text-gray-500 font-bold mb-1">Product Description</label>
                <textarea 
                  value={editingProduct.description}
                  onChange={(e) => setEditingProduct({ ...editingProduct, description: e.target.value })}
                  placeholder="AI Auto-filled description of ingredients, skincare benefits, and application guide..."
                  rows={3}
                  className="w-full bg-pink-50/10 text-gray-800 px-3 py-2 rounded-lg border border-pink-100 outline-none focus:border-[#E91E8C]"
                />
              </div>

              {/* Catalog Readiness Score & Usage / Precautions / Texture / FAQs */}
              {(() => {
                const completeness = evaluateProductCompleteness(editingProduct);
                const faqsList = Array.isArray(editingProduct.faqs) ? editingProduct.faqs : [];
                return (
                  <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-[11px] font-black text-slate-900 uppercase tracking-wider">
                        PDP Completeness & Guidance Fields
                      </span>
                      <span
                        className={`text-[10px] font-mono font-black px-2.5 py-0.5 rounded-full border ${
                          completeness.level === 'complete'
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : completeness.level === 'good'
                              ? 'bg-amber-50 text-amber-700 border-amber-200'
                              : 'bg-rose-50 text-rose-700 border-rose-200'
                        }`}
                      >
                        {completeness.score}% ({completeness.completedCount}/{completeness.totalCount})
                      </span>
                    </div>

                    {completeness.missingFields.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        <span className="text-[10px] font-bold text-slate-500 mr-1">Missing:</span>
                        {completeness.missingFields.map((mf) => (
                          <span key={mf} className="text-[10px] font-semibold bg-amber-50 text-amber-800 border border-amber-200 px-2 py-0.5 rounded-md">
                            {mf}
                          </span>
                        ))}
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-700 mb-1">How to Use (EN)</label>
                        <textarea
                          rows={2}
                          value={editingProduct.howToUse || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, howToUse: e.target.value })}
                          placeholder="Apply gently after cleansing and toning..."
                          className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-slate-200 outline-none focus:border-[#E91E8C] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-700 mb-1">How to Use (BN)</label>
                        <textarea
                          rows={2}
                          value={editingProduct.howToUseBN || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, howToUseBN: e.target.value })}
                          placeholder="ক্লিনজিং ও টোনিংয়ের পর ত্বকে ব্যবহার করুন..."
                          className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-slate-200 outline-none focus:border-[#E91E8C] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-700 mb-1">Precautions / Patch Test Note (EN)</label>
                        <textarea
                          rows={2}
                          value={editingProduct.precautions || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, precautions: e.target.value })}
                          placeholder="Patch test for 24 hours before full application..."
                          className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-slate-200 outline-none focus:border-[#E91E8C] text-xs"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-extrabold text-slate-700 mb-1">Texture & Finish (EN)</label>
                        <input
                          type="text"
                          value={editingProduct.textureAndFinish || ''}
                          onChange={(e) => setEditingProduct({ ...editingProduct, textureAndFinish: e.target.value })}
                          placeholder="e.g. Lightweight watery gel, dewy finish"
                          className="w-full bg-white text-gray-800 px-3 py-2 rounded-lg border border-slate-200 outline-none focus:border-[#E91E8C] text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-2 pt-1 border-t border-slate-200">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-extrabold text-slate-700 uppercase">Product FAQs</span>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingProduct({
                              ...editingProduct,
                              faqs: [...faqsList, { question: '', answer: '' }],
                            })
                          }
                          className="text-[10px] font-bold text-[#E91E8C] hover:underline cursor-pointer"
                        >
                          + Add FAQ
                        </button>
                      </div>
                      {faqsList.map((faq, idx) => (
                        <div key={idx} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-start bg-white p-2 rounded-xl border border-slate-200">
                          <input
                            type="text"
                            placeholder="Question"
                            value={faq.question}
                            onChange={(e) => {
                              const next = [...faqsList];
                              next[idx] = { ...next[idx], question: e.target.value };
                              setEditingProduct({ ...editingProduct, faqs: next });
                            }}
                            className="sm:col-span-5 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                          />
                          <input
                            type="text"
                            placeholder="Answer"
                            value={faq.answer}
                            onChange={(e) => {
                              const next = [...faqsList];
                              next[idx] = { ...next[idx], answer: e.target.value };
                              setEditingProduct({ ...editingProduct, faqs: next });
                            }}
                            className="sm:col-span-6 px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              setEditingProduct({
                                ...editingProduct,
                                faqs: faqsList.filter((_, i) => i !== idx),
                              })
                            }
                            className="sm:col-span-1 p-1.5 text-rose-500 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Remove FAQ"
                          >
                            <X size={13} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Meta Data & Keywords Generated */}
              {editingProduct.generatedSeoContent && (
                <div className="p-3 bg-pink-50/10 border border-pink-100/50 rounded-xl space-y-1">
                  <span className="text-[9px] uppercase font-bold text-pink-700 block">AI Generated Search Metadata (SEO)</span>
                  <pre className="text-[10px] text-gray-600 font-mono whitespace-pre-wrap leading-tight bg-white p-2 rounded-lg border border-pink-50/80 max-h-24 overflow-y-auto">
                    {editingProduct.generatedSeoContent}
                  </pre>
                </div>
              )}

            </div>

            <div className="p-4 bg-pink-50/20 border-t border-pink-100 flex justify-end gap-2">
              <button type="button" onClick={() => setEditingProduct(null)} className="px-4 py-2 bg-transparent hover:bg-pink-50 text-gray-500 hover:text-pink-750 text-xs font-semibold rounded-lg cursor-pointer">
                Cancel
              </button>
              <button type="submit" className="px-5 py-2 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-xs font-bold rounded-xl cursor-pointer transition shadow-sm">
                Save Product
              </button>
            </div>

          </form>
        </div>
      )}

      {/* Cloudinary media library popup */}
      <MediaLibraryModal
        isOpen={isMediaModalOpen}
        onClose={() => setIsMediaModalOpen(false)}
        onSelectImage={handleSelectMediaImage}
        title={mediaPurpose === 'main' ? "Select Product Cover Image" : "Add Gallery Image Asset"}
      />

      {/* Upload Choice Selector Dialog / Wizard */}
      {showUploadSelector && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] border border-pink-100 overflow-hidden max-w-lg w-full shadow-2xl flex flex-col justify-between max-h-[92vh]">
            
            <div className="p-4 border-b border-pink-100 flex justify-between items-center bg-white">
              <span className="text-xs font-black text-gray-950 uppercase tracking-wider flex items-center gap-1.5">
                <Wand2 size={14} className="text-[#E91E8C] animate-pulse" />
                <span>AI-Powered Product Registration</span>
              </span>
              <button 
                type="button" 
                onClick={() => {
                  setShowUploadSelector(false);
                  stopCamera();
                }} 
                className="text-gray-400 hover:text-pink-600 cursor-pointer p-1 rounded-full hover:bg-pink-50 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Step 1: Selector Screen */}
            {uploadSelectorMode === 'select' && (
              <div className="p-6 space-y-5 overflow-y-auto max-h-[68vh]">
                <p className="text-xs text-gray-500 leading-relaxed text-center">
                  Select your preferred product registration method. Our integrated Gemini AI models will assist you in copywriting, categorization, and digital optimization instantly.
                </p>

                {/* Gemini Free Tier info & Token Capacity Indicator */}
                <div className="bg-pink-50/20 p-4 rounded-2xl border border-pink-100/60 space-y-2.5 shadow-sm">
                  <div className="flex items-center gap-1.5">
                    <Wand2 size={14} className="text-[#E91E8C]" />
                    <span className="text-[10px] uppercase font-black text-pink-700 tracking-wider">Gemini Workspace Engine</span>
                  </div>
                  <div className="space-y-1">
                    <div className="flex justify-between text-[10px] text-gray-500 font-bold">
                      <span>Free-Tier Rate Limits (No Credit Card/Billing Needed)</span>
                      <span className="text-[#E91E8C]">Active & Unlimited</span>
                    </div>
                    <div className="w-full bg-pink-100/40 h-2.5 rounded-full overflow-hidden">
                      <div className="bg-[#E91E8C] h-full w-[25%] rounded-full animate-pulse"></div>
                    </div>
                    <div className="flex justify-between text-[9px] text-gray-400 leading-none mt-1">
                      <span>Rate Limit: 15 Requests/Min</span>
                      <span>~2.5K tokens per upload (0.25% of 1M TPM)</span>
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-3">
                  {/* Option 1: Manual */}
                  <button
                    onClick={() => {
                      setShowUploadSelector(false);
                      handleStartAddProduct();
                    }}
                    className="group p-4 bg-white hover:bg-pink-50/15 border border-gray-150 hover:border-pink-200 rounded-2xl transition text-left flex items-start gap-3.5 cursor-pointer shadow-sm hover:shadow"
                  >
                    <div className="p-3 bg-gray-50 group-hover:bg-pink-50 rounded-xl text-gray-500 group-hover:text-[#E91E8C] transition flex-shrink-0">
                      <Edit size={16} />
                    </div>
                    <div>
                      <span className="font-bold text-gray-800 text-xs block group-hover:text-[#E91E8C] transition">Upload Manually</span>
                      <span className="text-[10px] text-gray-400 block mt-0.5 leading-relaxed">Type everything on your own using our standard forms. No API calls or tokens required.</span>
                    </div>
                  </button>

                  {/* Option 2: By Name */}
                  <button
                    onClick={() => {
                      setNameSearchQuery('');
                      setNameSuggestions([]);
                      setUploadSelectorMode('name');
                    }}
                    className="group p-4 bg-white hover:bg-pink-50/15 border border-gray-150 hover:border-pink-200 rounded-2xl transition text-left flex items-start gap-3.5 cursor-pointer shadow-sm hover:shadow"
                  >
                    <div className="p-3 bg-gray-50 group-hover:bg-pink-50 rounded-xl text-gray-500 group-hover:text-[#E91E8C] transition flex-shrink-0">
                      <Search size={16} />
                    </div>
                    <div>
                      <span className="font-bold text-gray-800 text-xs block group-hover:text-[#E91E8C] transition">Upload by Product Name</span>
                      <span className="text-[10px] text-gray-400 block mt-0.5 leading-relaxed">Type any cosmetics product. Shows a real-time skin care search database network to let you pick & auto-fill.</span>
                    </div>
                  </button>

                  {/* Option 3: By Photo / Camera */}
                  <button
                    onClick={() => {
                      setCapturedImageBase64(null);
                      setUploadSelectorMode('image');
                    }}
                    className="group p-4 bg-white hover:bg-pink-50/15 border border-gray-150 hover:border-pink-200 rounded-2xl transition text-left flex items-start gap-3.5 cursor-pointer shadow-sm hover:shadow"
                  >
                    <div className="p-3 bg-pink-50 group-hover:bg-[#E91E8C] rounded-xl text-[#E91E8C] group-hover:text-white transition flex-shrink-0">
                      <Camera size={16} />
                    </div>
                    <div>
                      <span className="font-bold text-gray-800 text-xs block group-hover:text-[#E91E8C] transition flex items-center gap-1.5">
                        <span>Upload by Product Photo / Camera</span>
                        <span className="px-1.5 py-0.5 bg-pink-100 text-[#E91E8C] text-[9px] font-black rounded uppercase">Gemini Vision AI</span>
                      </span>
                      <span className="text-[10px] text-gray-400 block mt-0.5 leading-relaxed">Take a photo or upload product packaging images. Gemini extracts brand, ingredients, bottle size (ml), BDT price, and description.</span>
                    </div>
                  </button>

                  {/* Option 4: By Barcode Scan */}
                  <button
                    onClick={() => {
                      setShowUploadSelector(false);
                      handleStartAddProduct();
                      setIsFormCameraActive(true);
                    }}
                    className="group p-4 bg-white hover:bg-pink-50/15 border border-pink-200 hover:border-[#E91E8C] rounded-2xl transition text-left flex items-start gap-3.5 cursor-pointer shadow-sm hover:shadow"
                  >
                    <div className="p-3 bg-pink-50 group-hover:bg-[#E91E8C] rounded-xl text-[#E91E8C] group-hover:text-white transition flex-shrink-0">
                      <Barcode size={16} />
                    </div>
                    <div>
                      <span className="font-bold text-gray-800 text-xs block group-hover:text-[#E91E8C] transition flex items-center gap-1.5">
                        <span>Upload by Barcode Scan</span>
                        <span className="px-1.5 py-0.5 bg-pink-100 text-[#E91E8C] text-[9px] font-black rounded uppercase">Instant Auto-Identify</span>
                      </span>
                      <span className="text-[10px] text-gray-400 block mt-0.5 leading-relaxed">Scan product EAN/UPC barcode with camera or photo. Automatically identifies brand, product name, category, BDT price, and auto-fills details!</span>
                    </div>
                  </button>
                </div>
              </div>
            )}

            {/* Step 2A: Product Name Autocomplete Mode */}
            {uploadSelectorMode === 'name' && (
              <div className="p-6 space-y-4 flex-1 overflow-y-auto max-h-[68vh]">
                <div className="flex flex-col gap-1.5 border-b border-pink-50 pb-2.5">
                  <div className="flex items-center justify-between">
                    <button 
                      type="button" 
                      onClick={() => setUploadSelectorMode('select')}
                      className="text-[#E91E8C] hover:underline font-bold text-[11px]"
                    >
                      &larr; Back to Methods
                    </button>
                    <span className="text-[10px] text-gray-400 uppercase font-bold">Name Autocomplete Network</span>
                  </div>
                  <div className="flex items-center justify-between text-[9px] bg-pink-50/40 text-[#E91E8C] font-extrabold px-2.5 py-1 rounded-lg">
                    <span>⚡ System Cost: 100% Free Tier</span>
                    <span>Tokens: ~1.2K per query (15 RPM Max)</span>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-gray-600 font-extrabold text-[11px]">Type Brand & Product Name</label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={nameSearchQuery}
                      onChange={(e) => setNameSearchQuery(e.target.value)}
                      placeholder="Type e.g. COSRX Snail, Beauty of Joseon, Anua..."
                      className="flex-1 bg-pink-50/10 text-gray-800 px-3.5 py-2.5 rounded-xl border border-pink-100 outline-none focus:border-[#E91E8C] text-xs font-medium"
                    />
                    <button
                      type="button"
                      onClick={() => handleSearchProductsByName(nameSearchQuery)}
                      disabled={isSearchingNames || nameSearchQuery.trim().length < 2}
                      className="px-4 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-[11px] font-extrabold rounded-xl cursor-pointer flex items-center justify-center gap-1.5 transition disabled:opacity-40"
                    >
                      {isSearchingNames ? (
                        <>
                          <div className="animate-spin w-3 h-3 border-2 border-white border-t-transparent rounded-full"></div>
                          <span>Searching...</span>
                        </>
                      ) : "Search"}
                    </button>
                  </div>
                </div>

                {/* Search suggestions list */}
                <div className="space-y-2.5 max-h-[40vh] overflow-y-auto pr-1">
                  {isSearchingNames ? (
                    <div className="py-12 text-center text-gray-400 space-y-2.5">
                      <div className="animate-spin inline-block w-6 h-6 border-2 border-[#E91E8C] border-t-transparent rounded-full"></div>
                      <p className="text-[11px] font-medium">Scanning network skincare database with search grounding...</p>
                    </div>
                  ) : nameSuggestions.length === 0 ? (
                    <div className="py-12 text-center text-gray-400 text-[11px] bg-pink-50/10 rounded-2xl border border-dashed border-pink-100">
                      {nameSearchQuery.trim().length < 2 
                        ? "Type skincare details above to query real-time network dropdown..." 
                        : "No exact matches found. Try searching for COSRX, Anua, Skin1004, or Beauty of Joseon."}
                    </div>
                  ) : (
                    <div className="divide-y divide-pink-50 border border-pink-100/50 rounded-2xl overflow-hidden bg-white shadow-sm">
                      {nameSuggestions.map((sug, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handleSelectNameSuggestion(sug)}
                          className="w-full text-left p-3.5 hover:bg-pink-50/20 flex flex-col gap-1 transition hover:border-[#E91E8C] border-l-4 border-l-transparent hover:border-l-[#E91E8C]"
                        >
                          <div className="flex justify-between items-center w-full">
                            <span className="text-[9px] uppercase font-bold text-[#E91E8C] bg-pink-50 px-2 py-0.5 rounded-full">{sug.brand}</span>
                            <span className="text-[9px] px-1.5 bg-gray-100 text-gray-600 rounded font-mono font-bold leading-none">{sug.ml}</span>
                          </div>
                          <span className="font-extrabold text-gray-900 text-xs mt-0.5">{sug.name}</span>
                          <span className="text-[10px] text-gray-500 line-clamp-2 mt-0.5 leading-relaxed">{sug.description}</span>
                          <div className="flex justify-between items-center w-full mt-2 border-t border-pink-50/40 pt-2">
                            <span className="text-[9px] px-2 py-0.5 bg-gray-50 rounded text-gray-500 font-extrabold">{sug.category}</span>
                            <span className="font-black text-[#E91E8C] font-mono text-xs">Suggested: ৳{sug.price}</span>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Step 2B: Product Image Upload / Camera Mode */}
            {uploadSelectorMode === 'image' && (
              <div className="p-6 space-y-4 flex-1 overflow-y-auto max-h-[68vh] text-center">
                <div className="flex flex-col gap-1.5 border-b border-pink-50 pb-2.5">
                  <div className="flex items-center justify-between">
                    <button 
                      type="button" 
                      onClick={() => {
                        setUploadSelectorMode('select');
                        setCapturedImageBase64(null);
                      }}
                      className="text-[#E91E8C] hover:underline font-bold text-[11px]"
                    >
                      &larr; Back to Methods
                    </button>
                    <span className="text-[10px] text-gray-400 uppercase font-bold">Image Recognition</span>
                  </div>
                  <div className="flex items-center justify-between text-[9px] bg-pink-50/40 text-[#E91E8C] font-extrabold px-2.5 py-1 rounded-lg">
                    <span>⚡ System Cost: 100% Free Tier</span>
                    <span>Tokens: ~2.5K per image (15 RPM Max)</span>
                  </div>
                </div>

                {!capturedImageBase64 ? (
                  <div className="space-y-4 py-4">
                    <p className="text-xs text-gray-500 leading-relaxed max-w-sm mx-auto">
                      Capture a live product image with your camera or select a photo from your file manager. Gemini AI will analyze the branding, active ingredients, size and auto-register it.
                    </p>

                    <div className="grid grid-cols-2 gap-4">
                      {/* Live Camera Option */}
                      <button
                        type="button"
                        onClick={startCamera}
                        className="py-7 bg-pink-50/40 hover:bg-pink-50 border border-pink-100 hover:border-[#E91E8C]/40 rounded-2xl transition flex flex-col items-center justify-center gap-2 cursor-pointer shadow-sm group hover:scale-[1.02] duration-200"
                      >
                        <div className="p-3 bg-white rounded-full text-[#E91E8C] shadow-sm border border-pink-50">
                          <QrCode size={20} className="text-[#E91E8C]" />
                        </div>
                        <span className="text-xs font-bold text-gray-800">Use Live Camera</span>
                        <span className="text-[9px] text-gray-400">Mobile or Desktop Cam</span>
                      </button>

                      {/* File Manager Option */}
                      <label className="py-7 bg-white hover:bg-pink-50/10 border border-gray-150 hover:border-[#E91E8C]/40 rounded-2xl transition flex flex-col items-center justify-center gap-2 cursor-pointer shadow-sm group hover:scale-[1.02] duration-200 relative">
                        <div className="p-3 bg-gray-50 rounded-full text-pink-400 group-hover:text-[#E91E8C] group-hover:bg-white shadow-sm border border-gray-100 group-hover:border-pink-50">
                          <ImageIcon size={20} />
                        </div>
                        <span className="text-xs font-bold text-gray-800">Upload Image File</span>
                        <span className="text-[9px] text-gray-400">Pick from device</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={handleImageFileChange}
                          className="hidden"
                        />
                      </label>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-5">
                    <p className="text-[11px] text-gray-500 font-medium">Ready for Gemini Image Processing. Review the snapshot below:</p>
                    
                    <div className="relative max-w-xs mx-auto aspect-square rounded-2xl overflow-hidden border border-pink-100 shadow-md">
                      {capturedImageBase64?.trim() && (
                        <img src={capturedImageBase64.trim()} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                      )}
                      <button
                        type="button"
                        onClick={() => setCapturedImageBase64(null)}
                        className="absolute top-2.5 right-2.5 p-1.5 bg-black/60 hover:bg-black/80 text-white rounded-full transition cursor-pointer"
                        title="Remove image"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="flex gap-2.5 justify-center">
                      <button
                        type="button"
                        onClick={() => setCapturedImageBase64(null)}
                        className="px-4 py-2 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] text-xs font-bold rounded-xl transition cursor-pointer"
                      >
                        Retake Snapshot
                      </button>

                      <button
                        type="button"
                        onClick={() => handleProcessImageWithGemini(capturedImageBase64)}
                        disabled={isAnalyzingCapturedImage}
                        className="px-5 py-2 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-xs font-extrabold rounded-xl transition flex items-center gap-1.5 shadow-md disabled:opacity-40 cursor-pointer"
                      >
                        <Wand2 size={13} className={isAnalyzingCapturedImage ? "animate-spin" : ""} />
                        <span>{isAnalyzingCapturedImage ? "Analyzing with Gemini..." : "Extract & Register Product"}</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Live Camera Stream Display */}
            {uploadSelectorMode === 'camera' && (
              <div className="p-6 space-y-4 text-center">
                <div className="flex items-center justify-between border-b border-pink-50 pb-2">
                  <button 
                    type="button" 
                    onClick={() => {
                      stopCamera();
                      setUploadSelectorMode('image');
                    }}
                    className="text-[#E91E8C] hover:underline font-bold text-[11px]"
                  >
                    &larr; Back to Photo Modes
                  </button>
                  <span className="text-[10px] text-gray-400 uppercase font-bold">Live Camera Feed</span>
                </div>

                <div className="relative w-full aspect-[4/3] bg-black rounded-2xl overflow-hidden border border-gray-900 shadow-lg">
                  <video
                    ref={videoRef}
                    playsInline
                    muted
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  <div className="absolute inset-0 border-[3px] border-dashed border-[#E91E8C]/40 rounded-2xl pointer-events-none"></div>
                  <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/60 text-[10px] text-white py-1 px-3 rounded-full backdrop-blur-sm pointer-events-none">
                    Center the cosmetics bottle in the camera frame
                  </div>
                </div>

                <div className="flex gap-3 justify-center">
                  <button
                    type="button"
                    onClick={() => {
                      stopCamera();
                      setUploadSelectorMode('image');
                    }}
                    className="px-4 py-2 bg-pink-50 hover:bg-pink-100 text-pink-700 text-xs font-bold rounded-xl transition cursor-pointer"
                  >
                    Cancel
                  </button>

                  <button
                    type="button"
                    onClick={capturePhoto}
                    className="px-5 py-2 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-xs font-extrabold rounded-xl transition flex items-center gap-1.5 shadow-md cursor-pointer hover:scale-[1.02] duration-150"
                  >
                    <QrCode size={14} />
                    <span>Capture Snapshot</span>
                  </button>
                </div>
              </div>
            )}

            <div className="p-4 bg-pink-50/20 border-t border-pink-100 flex justify-end">
              <button 
                type="button" 
                onClick={() => {
                  setShowUploadSelector(false);
                  stopCamera();
                }} 
                className="px-4 py-2 bg-transparent hover:bg-pink-50 text-gray-500 hover:text-pink-750 text-xs font-bold rounded-xl cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* BARCODE DATA AUDIT TOOL MODAL */}
      {isAuditModalOpen && auditResult && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] border border-pink-100 overflow-hidden max-w-2xl w-full shadow-2xl flex flex-col justify-between max-h-[90vh]">
            
            {/* Modal Header */}
            <div className="p-4 border-b border-pink-100 flex justify-between items-center bg-slate-900 text-white">
              <span className="text-xs font-black uppercase tracking-wider flex items-center gap-2 text-amber-400">
                <Barcode size={16} />
                <span>Barcode Identity & Data Audit Tool</span>
              </span>
              <button 
                type="button" 
                onClick={() => setIsAuditModalOpen(false)} 
                className="text-slate-400 hover:text-white cursor-pointer p-1 rounded-full hover:bg-slate-800 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-6 overflow-y-auto space-y-6 text-xs bg-white">
              <p className="text-gray-600 leading-relaxed text-xs">
                This diagnostic audit tool validates barcode data integrity across your Firestore database catalog to prevent camera scanner mismatches, lost leading zeros, spaces, or duplicates.
              </p>

              {/* Grid of 4 Audit Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="bg-pink-50 p-3 rounded-2xl border border-pink-100 text-center space-y-0.5">
                  <span className="text-[10px] text-gray-500 font-bold uppercase block">Total Products</span>
                  <span className="text-xl font-black text-gray-900 font-mono">{auditResult.totalProducts}</span>
                </div>

                <div className={`p-3 rounded-2xl border text-center space-y-0.5 ${
                  auditResult.missingBarcodes.length > 0 
                    ? 'bg-amber-50 border-amber-200 text-amber-900' 
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <span className="text-[10px] font-bold uppercase block">Missing Barcode</span>
                  <span className="text-xl font-black font-mono">{auditResult.missingBarcodes.length}</span>
                </div>

                <div className={`p-3 rounded-2xl border text-center space-y-0.5 ${
                  auditResult.duplicateBarcodes.length > 0 
                    ? 'bg-rose-50 border-rose-200 text-rose-900' 
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <span className="text-[10px] font-bold uppercase block">Duplicates</span>
                  <span className="text-xl font-black font-mono">{auditResult.duplicateBarcodes.length}</span>
                </div>

                <div className={`p-3 rounded-2xl border text-center space-y-0.5 ${
                  auditResult.unnormalizedBarcodes.length > 0 
                    ? 'bg-sky-50 border-sky-200 text-sky-900' 
                    : 'bg-emerald-50 border-emerald-200 text-emerald-900'
                }`}>
                  <span className="text-[10px] font-bold uppercase block">Unnormalized</span>
                  <span className="text-xl font-black font-mono">{auditResult.unnormalizedBarcodes.length}</span>
                </div>
              </div>

              {/* DUPLICATE BARCODES WARNING */}
              {auditResult.duplicateBarcodes.length > 0 && (
                <div className="p-4 bg-rose-50 border border-rose-200 rounded-2xl space-y-2">
                  <span className="font-extrabold text-rose-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <ShieldAlert size={14} className="text-rose-600" />
                    <span>Duplicate Barcode Collision Detected ({auditResult.duplicateBarcodes.length} Groups)</span>
                  </span>
                  <p className="text-[11px] text-rose-700 leading-relaxed">
                    The following products share identical barcode values. Edit these products to assign unique physical barcodes:
                  </p>
                  <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                    {auditResult.duplicateBarcodes.map((dup, idx) => (
                      <div key={idx} className="bg-white p-2.5 rounded-xl border border-rose-200 text-[11px] space-y-1">
                        <div className="font-mono font-bold text-rose-700">
                          Normalized Barcode: "{dup.normalizedBarcode}"
                        </div>
                        <ul className="list-disc list-inside text-gray-700 space-y-0.5">
                          {dup.products.map(p => (
                            <li key={p.id}>
                              <strong>{p.name}</strong> <span className="text-gray-400 font-mono">(ID: {p.id})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* UNNORMALIZED BARCODES LIST */}
              {auditResult.unnormalizedBarcodes.length > 0 && (
                <div className="p-4 bg-sky-50 border border-sky-200 rounded-2xl space-y-2">
                  <span className="font-extrabold text-sky-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <RefreshCw size={14} className="text-sky-600" />
                    <span>Unnormalized Barcodes Needing Backfill ({auditResult.unnormalizedBarcodes.length} Products)</span>
                  </span>
                  <p className="text-[11px] text-sky-700">
                    These products have unnormalized formatting (spaces, hyphens, or uncomputed <code>barcodeNormalized</code> field). Click <strong>"Backfill & Normalize Barcodes"</strong> below to automatically standardize them.
                  </p>
                  <div className="space-y-1.5 max-h-32 overflow-y-auto pr-1">
                    {auditResult.unnormalizedBarcodes.map((un, idx) => (
                      <div key={idx} className="bg-white p-2 rounded-xl border border-sky-100 flex justify-between items-center text-[10px]">
                        <span className="font-bold text-gray-800 truncate max-w-[200px]">{un.product.name}</span>
                        <div className="font-mono text-gray-600">
                          Raw: <span className="text-rose-600">"{un.raw}"</span> &rarr; Norm: <span className="text-emerald-600">"{un.normalized}"</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* MISSING BARCODES LIST */}
              {auditResult.missingBarcodes.length > 0 && (
                <div className="p-4 bg-amber-50 border border-amber-200 rounded-2xl space-y-2">
                  <span className="font-extrabold text-amber-800 uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                    <AlertCircle size={14} className="text-amber-600" />
                    <span>Products Missing Physical Barcodes ({auditResult.missingBarcodes.length})</span>
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-32 overflow-y-auto pr-1">
                    {auditResult.missingBarcodes.map(p => (
                      <div key={p.id} className="bg-white p-2 rounded-xl border border-amber-200 flex items-center justify-between text-[10px]">
                        <span className="font-bold text-gray-800 truncate">{p.name}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setIsAuditModalOpen(false);
                            handleStartEditProduct(p);
                          }}
                          className="text-[#E91E8C] font-extrabold hover:underline cursor-pointer ml-2 flex-shrink-0"
                        >
                          Edit
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* CLEAN BILL OF HEALTH BANNER */}
              {auditResult.duplicateBarcodes.length === 0 && 
               auditResult.unnormalizedBarcodes.length === 0 && 
               auditResult.missingBarcodes.length === 0 && (
                <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-center space-y-1">
                  <CheckCircle size={28} className="text-emerald-600 mx-auto" />
                  <h4 className="font-bold text-emerald-900 text-sm">100% Barcode Integrity Verified!</h4>
                  <p className="text-xs text-emerald-700">All products have unique, normalized, and valid physical barcodes in Firestore.</p>
                </div>
              )}

            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-pink-50/20 border-t border-pink-100 flex justify-between items-center gap-2">
              <button 
                type="button"
                onClick={handleBackfillAndNormalize}
                className="px-4 py-2.5 bg-slate-900 hover:bg-slate-800 text-emerald-400 text-xs font-bold rounded-xl transition flex items-center gap-1.5 shadow-sm cursor-pointer"
              >
                <RefreshCw size={13} />
                <span>Backfill & Normalize Barcodes</span>
              </button>

              <button 
                type="button" 
                onClick={() => setIsAuditModalOpen(false)} 
                className="px-5 py-2.5 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-xs font-extrabold rounded-xl cursor-pointer transition shadow-sm"
              >
                Done / Close
              </button>
            </div>

          </div>
        </div>
      )}

      {/* DELETE PRODUCT CONFIRMATION MODAL */}
      {productToDelete && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[24px] border border-red-100 overflow-hidden max-w-md w-full shadow-2xl p-6 text-center space-y-4">
            <div className="w-12 h-12 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto">
              <Trash2 size={24} />
            </div>
            <div className="space-y-1">
              <h3 className="text-base font-black text-gray-900">Delete Product?</h3>
              <p className="text-xs text-gray-500 leading-relaxed">
                Are you sure you want to delete <strong className="text-gray-900">"{productToDelete.name}"</strong>? This will permanently remove the product from your store inventory.
              </p>
            </div>
            <div className="flex gap-3 justify-center pt-2">
              <button
                type="button"
                onClick={() => setProductToDelete(null)}
                disabled={isDeleting}
                className="px-4 py-2.5 bg-gray-100 hover:bg-gray-200 text-gray-700 font-bold rounded-xl text-xs transition cursor-pointer disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDeleteProduct}
                disabled={isDeleting}
                className="px-5 py-2.5 bg-red-600 hover:bg-red-700 text-white font-extrabold rounded-xl text-xs transition shadow-md cursor-pointer flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                {isDeleting ? 'Deleting...' : 'Yes, Delete Product'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* PRODUCT REGISTRATION CONFIRMATION MODAL */}
      {isConfirmationModalOpen && confirmationProductData && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-[28px] border border-pink-100 overflow-hidden max-w-lg w-full shadow-2xl flex flex-col justify-between max-h-[92vh]">
            
            {/* Modal Header */}
            <div className="p-4 border-b border-pink-100 flex justify-between items-center bg-white">
              <span className="text-xs font-black text-gray-950 uppercase tracking-wider flex items-center gap-1.5">
                <CheckCircle size={16} className="text-[#E91E8C]" />
                <span>Product Registration Confirmation</span>
              </span>
              <button 
                type="button" 
                onClick={() => {
                  setIsConfirmationModalOpen(false);
                  setConfirmationProductData(null);
                }} 
                className="text-gray-400 hover:text-pink-600 cursor-pointer p-1 rounded-full hover:bg-pink-50 transition"
              >
                <X size={18} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 overflow-y-auto space-y-4 text-xs bg-white">
              <div className="bg-pink-50/40 p-3 rounded-2xl border border-pink-100/60 flex items-center gap-2.5">
                <Info size={16} className="text-[#E91E8C] flex-shrink-0" />
                <p className="text-[11px] text-gray-700 leading-relaxed font-medium">
                  Barcode search found product details. Please review and confirm to save to your store inventory.
                </p>
              </div>

              {/* Product Card Details */}
              <div className="flex gap-4 p-3.5 bg-gray-50/70 border border-gray-150 rounded-2xl items-start">
                <div className="w-20 h-20 rounded-xl overflow-hidden border border-pink-100 bg-white flex-shrink-0 shadow-sm">
                  <img src={confirmationProductData.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'} alt="" className="w-full h-full object-cover" referrerPolicy="no-referrer" />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[9px] uppercase font-bold text-[#E91E8C] bg-pink-50 px-2 py-0.5 rounded-full">
                      {confirmationProductData.brand}
                    </span>
                    <span className="text-[9px] font-mono font-extrabold bg-gray-200 text-gray-700 px-1.5 py-0.5 rounded">
                      {confirmationProductData.ml || '100ml'}
                    </span>
                    {confirmationProductData.barcodeNormalized && (
                      <span className="text-[9px] font-mono font-bold bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.5 rounded">
                        Barcode: {confirmationProductData.barcodeNormalized}
                      </span>
                    )}
                  </div>
                  <h4 className="font-extrabold text-gray-900 text-xs leading-snug">{confirmationProductData.name}</h4>
                  {confirmationProductData.nameBN && (
                    <p className="text-[11px] text-pink-750 font-medium">{confirmationProductData.nameBN}</p>
                  )}
                  <p className="text-[10px] text-gray-500">{confirmationProductData.category}</p>
                </div>
              </div>

              {/* Price & Stock Adjustment */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 bg-pink-50/10 p-3 rounded-2xl border border-pink-100">
                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">1. Import Cost (৳) *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={confirmationProductData.importPrice ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        importPrice: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">2. Wholesale Market Price (৳) *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={confirmationProductData.wholesalePrice50Plus ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        wholesalePrice50Plus: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">3. Cash Price (৳)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional"
                    value={confirmationProductData.cashPrice ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        cashPrice: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">4. Page Owner Price (৳) *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={confirmationProductData.wholesalePrice ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        wholesalePrice: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">5. Website Price (৳) *</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={confirmationProductData.retailPrice ?? confirmationProductData.price ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        retailPrice: val,
                        price: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">Discount Promo (৳)</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    placeholder="Optional"
                    value={confirmationProductData.discountRetailPrice ?? confirmationProductData.discountPrice ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? undefined : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        discountRetailPrice: val,
                        discountPrice: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-pink-200 outline-none focus:border-[#E91E8C] text-xs"
                  />
                </div>

                <div className="space-y-1 sm:col-span-3">
                  <label className="block text-[10px] uppercase font-extrabold text-gray-700">Warehouse Initial Stock (Units) *</label>
                  <input
                    type="number"
                    min="0"
                    value={confirmationProductData.stock ?? ''}
                    onChange={(e) => {
                      const val = e.target.value === '' ? ('' as any) : Number(e.target.value);
                      setConfirmationProductData({
                        ...confirmationProductData,
                        stock: val
                      });
                    }}
                    className="w-full bg-white text-gray-900 font-mono font-bold px-3 py-1.5 rounded-xl border border-blue-200 outline-none focus:border-blue-500 text-xs"
                  />
                </div>
              </div>

              {/* Description preview */}
              <div className="space-y-1">
                <label className="block text-[10px] uppercase font-extrabold text-gray-500">Product Description</label>
                <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 text-[11px] text-gray-600 leading-relaxed max-h-24 overflow-y-auto">
                  {confirmationProductData.description}
                </div>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 bg-pink-50/20 border-t border-pink-100 flex flex-wrap gap-2 justify-end items-center">
              <button
                type="button"
                onClick={() => {
                  setIsConfirmationModalOpen(false);
                  setIsAddingProduct(true);
                  setEditingProduct(confirmationProductData);
                  setConfirmationProductData(null);
                }}
                className="px-3.5 py-2 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] text-xs font-bold rounded-xl transition cursor-pointer flex items-center gap-1"
              >
                <Edit size={13} />
                <span>Customize Details</span>
              </button>

              <button
                type="button"
                onClick={handleConfirmSaveProduct}
                disabled={isSavingConfirmedProduct}
                className="px-5 py-2 bg-[#E91E8C] hover:bg-[#FF4B91] text-white text-xs font-extrabold rounded-xl transition flex items-center gap-1.5 shadow-md cursor-pointer disabled:opacity-50"
              >
                {isSavingConfirmedProduct ? (
                  <>
                    <div className="animate-spin w-3 h-3 border-2 border-white border-t-transparent rounded-full"></div>
                    <span>Saving to Inventory...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle size={14} />
                    <span>Confirm & Save to Inventory</span>
                  </>
                )}
              </button>
            </div>

          </div>
        </div>
      )}

      {/* Cloudinary media library popup */}
      <MediaLibraryModal
        isOpen={isMediaModalOpen}
        onClose={() => setIsMediaModalOpen(false)}
        onSelectImage={handleSelectMediaImage}
        title={mediaPurpose === 'main' ? "Select Product Cover Image" : "Add Gallery Image Asset"}
      />

      {/* Combo Package Creator & Editor Modal */}
      {isComboModalOpen && (
        <ComboPackageModal
          isOpen={isComboModalOpen}
          onClose={() => {
            setIsComboModalOpen(false);
            setComboToEdit(null);
          }}
          comboToEdit={comboToEdit}
          allProducts={products}
          onSaved={(savedCombo) => {
            refetchProducts?.();
            setAlertMsg({
              type: 'success',
              text: `🎉 Combo package "${savedCombo.name}" saved successfully!`
            });
            setTimeout(() => setAlertMsg(null), 5000);
          }}
        />
      )}

      {/* Mobile Filter Right Sidebar Drawer with Multi-select */}
      {isMobileSidebarOpen && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-xs sm:max-w-sm bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-300">
            {/* Header */}
            <div className="p-4 border-b border-pink-100 flex items-center justify-between bg-pink-50/50">
              <div className="flex items-center gap-2">
                <SlidersHorizontal size={16} className="text-[#E91E8C]" />
                <h3 className="text-sm font-black text-slate-900">Mobile Filters (ফিল্টার)</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(false)}
                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-white transition cursor-pointer"
              >
                <X size={18} />
              </button>
            </div>

            {/* Content / Filter Sections with Multi-select */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {/* Category Filter */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-[#E91E8C] flex items-center gap-1">
                  <Layers size={13} />
                  <span>Categories (ক্যাটেগরি - Multi-select)</span>
                </label>
                <div className="space-y-1 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedCategories.length === 0}
                      onChange={() => setSelectedCategories([])}
                      className="rounded text-[#E91E8C] focus:ring-[#E91E8C]"
                    />
                    <span>All Categories</span>
                  </label>
                  {dynamicCategories.filter(c => c !== 'All').map(c => (
                    <label key={c} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedCategories.includes(c)}
                        onChange={() => toggleMultiSelect(selectedCategories, c, setSelectedCategories)}
                        className="rounded text-[#E91E8C] focus:ring-[#E91E8C]"
                      />
                      <span>{c}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Brand Filter */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-[#E91E8C] flex items-center gap-1">
                  <Tag size={13} />
                  <span>Brands (ব্র্যান্ড - Multi-select)</span>
                </label>
                <div className="space-y-1 max-h-40 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={selectedBrands.length === 0}
                      onChange={() => setSelectedBrands([])}
                      className="rounded text-[#E91E8C] focus:ring-[#E91E8C]"
                    />
                    <span>All Brands</span>
                  </label>
                  {availableBrandsForFilter.map(b => (
                    <label key={b} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedBrands.includes(b)}
                        onChange={() => toggleMultiSelect(selectedBrands, b, setSelectedBrands)}
                        className="rounded text-[#E91E8C] focus:ring-[#E91E8C]"
                      />
                      <span>{b}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Skin Types */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-blue-600 flex items-center gap-1">
                  <Droplets size={13} />
                  <span>Skin Types (স্কিন টাইপ)</span>
                </label>
                <div className="space-y-1 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {dynamicSkinTypes.filter(st => st !== 'All').map(st => (
                    <label key={st} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedSkinTypes.includes(st)}
                        onChange={() => toggleMultiSelect(selectedSkinTypes, st, setSelectedSkinTypes)}
                        className="rounded text-blue-600 focus:ring-blue-500"
                      />
                      <span>{st}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Concerns */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-amber-600 flex items-center gap-1">
                  <Target size={13} />
                  <span>Skin Concerns (কনসার্ন)</span>
                </label>
                <div className="space-y-1 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {dynamicSkinConcerns.filter(c => c !== 'All').map(c => (
                    <label key={c} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedConcerns.includes(c)}
                        onChange={() => toggleMultiSelect(selectedConcerns, c, setSelectedConcerns)}
                        className="rounded text-amber-600 focus:ring-amber-500"
                      />
                      <span>{c}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Benefits */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-emerald-600 flex items-center gap-1">
                  <Sparkles size={13} />
                  <span>Target Benefits (বেনিফিট)</span>
                </label>
                <div className="space-y-1 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {dynamicTargetBenefits.filter(b => b !== 'All').map(b => (
                    <label key={b} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedBenefits.includes(b)}
                        onChange={() => toggleMultiSelect(selectedBenefits, b, setSelectedBenefits)}
                        className="rounded text-emerald-600 focus:ring-emerald-500"
                      />
                      <span>{b}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Routine Step */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-rose-600 flex items-center gap-1">
                  <Layers size={13} />
                  <span>Routine Steps (রুটিন ধাপ)</span>
                </label>
                <div className="space-y-1 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {dynamicRoutineSteps.filter(r => r !== 'All').map(r => (
                    <label key={r} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedRoutineSteps.includes(r)}
                        onChange={() => toggleMultiSelect(selectedRoutineSteps, r, setSelectedRoutineSteps)}
                        className="rounded text-rose-600 focus:ring-rose-500"
                      />
                      <span>{r}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Ingredients */}
              <div className="space-y-1.5">
                <label className="text-[11px] font-black uppercase text-teal-600 flex items-center gap-1">
                  <Tag size={13} />
                  <span>Key Ingredients (উপাদান)</span>
                </label>
                <div className="space-y-1 max-h-36 overflow-y-auto p-2 bg-slate-50 rounded-xl border border-slate-200">
                  {dynamicIngredients.filter(i => i !== 'All').map(i => (
                    <label key={i} className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedIngredients.includes(i)}
                        onChange={() => toggleMultiSelect(selectedIngredients, i, setSelectedIngredients)}
                        className="rounded text-teal-600 focus:ring-teal-500"
                      />
                      <span>{i}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Footer Actions */}
            <div className="p-4 border-t border-pink-100 bg-pink-50/40 flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  setSelectedCategories([]);
                  setSelectedBrands([]);
                  setSelectedSkinTypes([]);
                  setSelectedConcerns([]);
                  setSelectedBenefits([]);
                  setSelectedRoutineSteps([]);
                  setSelectedIngredients([]);
                  setCategoryFilter('All');
                  setBrandFilter('All');
                  setSkinTypeFilter('All');
                  setConcernFilter('All');
                  setBenefitFilter('All');
                  setRoutineStepFilter('All');
                  setIngredientFilter('All');
                }}
                className="flex-1 py-2.5 bg-white border border-pink-200 hover:bg-pink-50 text-slate-700 rounded-xl text-xs font-bold transition cursor-pointer"
              >
                Clear All
              </button>
              <button
                type="button"
                onClick={() => setIsMobileSidebarOpen(false)}
                className="flex-1 py-2.5 bg-gradient-to-r from-[#E91E8C] to-[#FF4B91] text-white rounded-xl text-xs font-black shadow-md cursor-pointer"
              >
                Apply Filters ({filteredProducts.length})
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
