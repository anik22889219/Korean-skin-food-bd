import React, { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { themeService, DEFAULT_HOME_THEME, DEFAULT_GLOBAL_THEME, DEFAULT_SHOP_THEME, DEFAULT_PAGES_THEME, DEFAULT_INVOICE_THEME } from '../services/themeService';
import { HomeThemeSettings, GlobalThemeSettings, ShopThemeSettings, PagesThemeSettings, PageThemeKey, SectionKey, CommunityPhotoItem, InvoiceThemeSettings } from '../types/theme';
import { productService } from '../services/productService';
import { Product, YouTubeShortItem, YouTubeShortsDisplaySettings } from '../types';
import {
  DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS,
  subscribeAllYouTubeShortsForAdmin,
  subscribeYouTubeShortsDisplaySettings,
  saveYouTubeShortsDisplaySettings,
  updateYouTubeShortAdminFields,
  syncYouTubeChannelShortsApi,
} from '../services/youtubeShortsService';
import { formatCompactNumber } from './AdminSocial';
import { MediaLibraryModal } from './MediaLibraryModal';
import { FooterLinkManager } from './themeEditor/FooterLinkManager';
import { PagesThemeEditors } from './themeEditor/PagesThemeEditors';
import { InvoiceThemeEditor } from './themeEditor/InvoiceThemeEditor';
import { GlobalLocationGmbSyncCard } from './themeEditor/GlobalLocationGmbSyncCard';
import { StoreLocationMapEditor } from './themeEditor/StoreLocationMapEditor';
import { 
  Palette, Layout, Home, Info, ShoppingBag, Phone, Save, Globe, Type,
  RotateCcw, Eye, ArrowUp, ArrowDown, EyeOff, Check, Image as ImageIcon,
  Sparkles, Layers, Sliders, ChevronDown, ChevronUp, Plus, Trash2, ExternalLink,
  Settings, Type as FontIcon, Shield, SlidersHorizontal, MessageCircle, Mail, Megaphone, Share2,
  Upload, RefreshCw, Star, Package, Search, CheckCircle, X, FileText, Award, BookOpen,
  FileCheck, LogIn, AlertTriangle, Youtube, Clock, Pin, PinOff, Play, Loader2,
  ShieldCheck, Droplets, HeartPulse, ClipboardCheck, CalendarClock, CreditCard, CheckCircle2, Trophy, Building2, User as UserIcon, Receipt
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { uploadFileToCloudinary } from '../services/cloudinaryService';
import { getProductPath } from '../utils/productSlug';

type ThemeEditorTab = 'global' | 'home' | 'shop' | 'invoice' | PageThemeKey;

interface PageDirectoryItem {
  key: ThemeEditorTab;
  name: string;
  route: string;
  Icon: React.FC<{ size?: number }>;
}

const PAGE_DIRECTORY_GROUPS: Array<{ groupTitle: string; items: PageDirectoryItem[] }> = [
  {
    groupTitle: 'Core Storefront',
    items: [
      { key: 'global', name: 'Global & Footer', route: 'Sitewide', Icon: Globe },
      { key: 'home', name: 'Home Page', route: '/', Icon: Home },
      { key: 'shop', name: 'Shop Page', route: '/shop', Icon: ShoppingBag },
      { key: 'invoice', name: 'Invoice Designer', route: 'PDF & Print', Icon: Receipt },
    ],
  },
  {
    groupTitle: 'Catalog & Editorial',
    items: [
      { key: 'productDetail', name: 'Product Detail', route: '/product/:id', Icon: Package },
      { key: 'brandsIndex', name: 'Brands Directory', route: '/brands', Icon: Award },
      { key: 'brandLanding', name: 'Brand Landing', route: '/brand/:slug', Icon: Layers },
      { key: 'guidesIndex', name: 'Skincare Guides', route: '/guides', Icon: BookOpen },
      { key: 'guideDetail', name: 'Guide Detail', route: '/guide/:slug', Icon: FileCheck },
    ],
  },
  {
    groupTitle: 'Skincare Tools & Trust',
    items: [
      { key: 'authenticity', name: 'Authenticity Center', route: '/authenticity', Icon: ShieldCheck },
      { key: 'ingredients', name: 'Ingredient Glossary', route: '/ingredients', Icon: Droplets },
      { key: 'concerns', name: 'Skin Concerns Hub', route: '/concerns', Icon: HeartPulse },
      { key: 'skinQuiz', name: 'Skin Profile Quiz', route: '/skin-quiz', Icon: ClipboardCheck },
      { key: 'routineBuilder', name: 'Routine Builder', route: '/routine-builder', Icon: CalendarClock },
    ],
  },
  {
    groupTitle: 'Checkout & Account',
    items: [
      { key: 'checkout', name: 'Checkout Page', route: '/checkout', Icon: CreditCard },
      { key: 'thankYou', name: 'Thank You Page', route: '/thank-you', Icon: CheckCircle2 },
      { key: 'profile', name: 'Customer Profile', route: '/profile', Icon: UserIcon },
      { key: 'login', name: 'Login Page', route: '/login', Icon: LogIn },
    ],
  },
  {
    groupTitle: 'Partners & Portals',
    items: [
      { key: 'becomeCreator', name: 'Become a Creator', route: '/become-a-creator', Icon: Sparkles },
      { key: 'creatorLeaderboard', name: 'Creator Leaderboard', route: '/creator/leaderboard', Icon: Trophy },
      { key: 'wholesalePortal', name: 'Wholesale Portal', route: '/wholesale', Icon: Building2 },
    ],
  },
  {
    groupTitle: 'Info, Legal & Utility',
    items: [
      { key: 'about', name: 'About Us', route: '/about-us', Icon: Info },
      { key: 'contact', name: 'Contact Us', route: '/contact-us', Icon: Phone },
      { key: 'privacy', name: 'Privacy Policy', route: '/privacy-policy', Icon: Shield },
      { key: 'terms', name: 'Terms of Service', route: '/terms-of-service', Icon: FileText },
      { key: 'notFound', name: '404 Not Found', route: '/404', Icon: AlertTriangle },
    ],
  },
];

const SECTION_LABELS: Record<SectionKey, { name: string; desc: string }> = {
  hero: { name: 'Hero Banner & Shipping Calculator', desc: 'Main title, background image, CTAs, and live shipping calculator card' },
  featureIcons: { name: 'Featured Brands Marquee & Badges (নির্বাচিত ব্র্যান্ডস মারকুই)', desc: 'Auto-sliding marquee of featured K-Beauty brands directly imported from Seoul' },
  founderStory: { name: "Founders' Story (A Legacy of Love & Light)", desc: 'Editorial story layout, founder photo, and quote' },
  botanicalEssentials: { name: 'Botanical Essentials Carousel', desc: 'Heritage favorites product showcase section' },
  qualityAssurance: { name: 'Quality Assurance (Global Standard)', desc: 'Warehouse inventory, direct logistics, and operations note' },
  googleReviews: { name: 'Google Business Reviews & Ratings', desc: 'Verified 5-star customer ratings, feedback, and Google Maps connection' },
  validatedFormulations: { name: 'Validated Formulations Grid', desc: 'Precision science product collection grid' },
  sharedJourney: { name: 'Shared Journey of Radiance (Community)', desc: '4-column community photo gallery' },
  reachReliability: { name: 'Reach & Reliability (Bridging Continents)', desc: 'Transit statistics and South Korea operations photos' },
  communityLive: { name: 'Community Live (YouTube Channel Shorts)', desc: 'Auto-synced YouTube Shorts carousel speed, visibility, and live video list' },
  storeLocationMap: { name: 'Store & Customer Delivery Map (Above Footer)', desc: 'Interactive Google Map pinning your GMB shop location & anonymized customer delivery areas' }
};

const COLOR_PRESETS = [
  { name: 'Korean Skin Food Pink', primary: '#E91E8C', secondary: '#FF62B2', bg: '#FFF5F8' },
  { name: 'Royal Velvet Rose', primary: '#C2185B', secondary: '#E91E63', bg: '#FDF2F8' },
  { name: 'Emerald Sanctuary', primary: '#059669', secondary: '#34D399', bg: '#ECFDF5' },
  { name: 'Royal Sapphire', primary: '#2563EB', secondary: '#60A5FA', bg: '#EFF6FF' },
  { name: 'Sunset Coral', primary: '#E11D48', secondary: '#FB7185', bg: '#FFF1F2' },
  { name: 'Midnight Luxury', primary: '#18181B', secondary: '#3F3F46', bg: '#FAFAFA' },
  { name: 'Amethyst Glow', primary: '#8B5CF6', secondary: '#C084FC', bg: '#F5F3FF' },
];

const HEADING_FONT_OPTIONS = [
  'Hind Siliguri',
  'Playfair Display',
  'Plus Jakarta Sans',
  'Inter',
  'Poppins',
  'Montserrat',
  'Merriweather',
  'Cinzel',
  'Lora',
  'Outfit',
  'Space Grotesk'
];

const BODY_FONT_OPTIONS = [
  'Open Sans',
  'Hind Siliguri',
  'Plus Jakarta Sans',
  'Inter',
  'Roboto',
  'Poppins',
  'Nunito',
  'Lato',
  'Work Sans'
];

export const AdminThemeEditor: React.FC = () => {
  // Active Subpage Tab across all 15 Storefront & Info modules
  const [activeTab, setActiveTab] = useState<ThemeEditorTab>('global');

  // Theme State
  const [theme, setTheme] = useState<HomeThemeSettings>(DEFAULT_HOME_THEME);
  const [globalTheme, setGlobalTheme] = useState<GlobalThemeSettings>(DEFAULT_GLOBAL_THEME);
  const [shopTheme, setShopTheme] = useState<ShopThemeSettings>(DEFAULT_SHOP_THEME);
  const [pagesTheme, setPagesTheme] = useState<PagesThemeSettings>(DEFAULT_PAGES_THEME);
  const [invoiceTheme, setInvoiceTheme] = useState<InvoiceThemeSettings>(DEFAULT_INVOICE_THEME);
  const [expandedSection, setExpandedSection] = useState<SectionKey | null>('hero');
  const [isSaving, setIsSaving] = useState(false);
  const [saveSuccess, setSaveSuccess] = useState(false);
  
  // Media Library Modal state
  const [mediaModalOpen, setMediaModalOpen] = useState(false);
  const [activeMediaTarget, setActiveMediaTarget] = useState<string | null>(null);

  // Live Preview Modal state
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);

  // Direct Device Upload states for Favicon & Logo
  const [isUploadingFavicon, setIsUploadingFavicon] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const faviconInputRef = React.useRef<HTMLInputElement>(null);
  const logoInputRef = React.useRef<HTMLInputElement>(null);

  // Shared Journey (Community Photos) Upload & Manage state
  const [uploadingSjPhotoIdx, setUploadingSjPhotoIdx] = useState<number | null>(null);
  const [isAddingSjPhoto, setIsAddingSjPhoto] = useState(false);
  const newSjPhotoInputRef = React.useRef<HTMLInputElement>(null);

  // Products list for selection
  const [allProducts, setAllProducts] = useState<Product[]>([]);
  const [beProductSearch, setBeProductSearch] = useState('');
  const [beCategoryFilter, setBeCategoryFilter] = useState('All');

  // Dynamic YouTube Shorts & Carousel state for Community Live section
  const [ytShortsSettings, setYtShortsSettings] = useState<YouTubeShortsDisplaySettings>(
    DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS
  );
  const [syncedYouTubeShorts, setSyncedYouTubeShorts] = useState<YouTubeShortItem[]>([]);
  const [ytShortsFilter, setYtShortsFilter] = useState<'showing' | 'all' | 'hidden'>('showing');
  const [ytSyncingNow, setYtSyncingNow] = useState(false);
  const [ytUpdatingVideoId, setYtUpdatingVideoId] = useState<string | null>(null);
  const [ytActionFeedback, setYtActionFeedback] = useState<string | null>(null);

  useEffect(() => {
    // Subscribe to theme service
    const unsubscribeHome = themeService.subscribe((data) => {
      setTheme(data);
    });
    const unsubscribeGlobal = themeService.subscribeGlobal((data) => {
      setGlobalTheme(data);
    });
    const unsubscribeShop = themeService.subscribeShop((data) => {
      setShopTheme(data);
    });
    const unsubscribePages = themeService.subscribePages((data) => {
      setPagesTheme(data);
    });
    const unsubscribeInvoice = themeService.subscribeInvoice((data) => {
      setInvoiceTheme(data);
    });
    const unsubscribeProducts = productService.subscribe((prods) => {
      setAllProducts(prods);
    });
    const unsubscribeYtSettings = subscribeYouTubeShortsDisplaySettings((settings) => {
      setYtShortsSettings(settings);
    });
    const unsubscribeYtShorts = subscribeAllYouTubeShortsForAdmin((shortsList) => {
      setSyncedYouTubeShorts(shortsList);
    });
    setAllProducts(productService.getProducts());
    return () => {
      unsubscribeHome();
      unsubscribeGlobal();
      unsubscribeShop();
      unsubscribePages();
      unsubscribeInvoice();
      unsubscribeProducts();
      unsubscribeYtSettings();
      unsubscribeYtShorts();
    };
  }, []);

  const visibleYouTubeShortsAll = useMemo(
    () => syncedYouTubeShorts.filter((s) => s.isVisible !== false && s.privacyStatus !== 'private'),
    [syncedYouTubeShorts]
  );

  const showingOnHomepageShorts = useMemo(() => {
    const maxCount = Math.max(1, Number(ytShortsSettings.maxDisplayCount || 12));
    return visibleYouTubeShortsAll.slice(0, maxCount);
  }, [visibleYouTubeShortsAll, ytShortsSettings.maxDisplayCount]);

  const hiddenYouTubeShorts = useMemo(
    () => syncedYouTubeShorts.filter((s) => s.isVisible === false || s.privacyStatus === 'private'),
    [syncedYouTubeShorts]
  );

  const showingVideoIdSet = useMemo(
    () => new Set(showingOnHomepageShorts.map((s) => s.videoId)),
    [showingOnHomepageShorts]
  );

  const filteredThemeYtShorts = useMemo(() => {
    if (ytShortsFilter === 'showing') return showingOnHomepageShorts;
    if (ytShortsFilter === 'hidden') return hiddenYouTubeShorts;
    return syncedYouTubeShorts;
  }, [ytShortsFilter, showingOnHomepageShorts, hiddenYouTubeShorts, syncedYouTubeShorts]);

  // Home Save handler (saves Home Theme + synced YouTube Community Live settings together)
  const handleSave = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      const mirroredHomeTheme: HomeThemeSettings = {
        ...theme,
        communityLive: {
          ...theme.communityLive,
          enabled: ytShortsSettings.enabled,
          subtitle: ytShortsSettings.subtitle,
          title: ytShortsSettings.title,
          viewAllLinkText: ytShortsSettings.viewAllLinkText,
          viewAllLinkUrl: ytShortsSettings.viewAllLinkUrl,
        },
      };
      await Promise.all([
        themeService.saveHomeTheme(mirroredHomeTheme),
        saveYouTubeShortsDisplaySettings(ytShortsSettings),
      ]);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save home theme:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleQuickSyncYouTubeShorts = async () => {
    setYtSyncingNow(true);
    setYtActionFeedback(null);
    try {
      const res = await syncYouTubeChannelShortsApi();
      setYtActionFeedback(`Synced ${res.fetchedCount} Shorts from ${res.channelTitle || 'YouTube Channel'}.`);
      setTimeout(() => setYtActionFeedback(null), 4000);
    } catch (err: any) {
      setYtActionFeedback(err?.message || 'Failed to sync YouTube Shorts.');
    } finally {
      setYtSyncingNow(false);
    }
  };

  const handleToggleThemeShortField = async (
    short: YouTubeShortItem,
    patch: Partial<Pick<YouTubeShortItem, 'isVisible' | 'isPinned'>>
  ) => {
    setYtUpdatingVideoId(short.videoId);
    try {
      await updateYouTubeShortAdminFields(short.videoId, patch);
    } catch (err: any) {
      setYtActionFeedback(err?.message || 'Failed to update YouTube Short.');
    } finally {
      setYtUpdatingVideoId(null);
    }
  };

  // Home Reset handler
  const handleReset = async () => {
    if (confirm('Are you sure you want to reset all Home Page theme settings to brand defaults?')) {
      await themeService.resetToDefault();
    }
  };

  // Global Save handler
  const handleSaveGlobal = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await themeService.saveGlobalTheme(globalTheme);
      // Keep store address, coordinates & GMB metadata synchronized across site pages & map
      if (globalTheme.contactAddress?.trim()) {
        await themeService.syncStoreLocationAcrossThemes({
          address: globalTheme.contactAddress.trim(),
          latitude: globalTheme.storeLatitude,
          longitude: globalTheme.storeLongitude,
          placeId: globalTheme.googleBusinessPlaceId,
          googleMapsUrl: globalTheme.googleMapsUrl,
        });
      }
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save global theme:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Global Reset handler
  const handleResetGlobal = async () => {
    if (confirm('Are you sure you want to reset all Global Settings (Favicon, Logo, Theme Color, Fonts, Contacts) to brand defaults?')) {
      await themeService.resetGlobalToDefault();
    }
  };

  // Direct Device Upload for Favicon
  const handleFaviconDeviceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingFavicon(true);
    try {
      const res = await uploadFileToCloudinary(file, {
        folder: 'theme_favicons',
        resourceType: 'image'
      });
      if (res?.secureUrl) {
        setGlobalTheme((prev) => ({ ...prev, faviconUrl: res.secureUrl }));
      }
    } catch (err) {
      console.error('Failed to upload favicon:', err);
      alert('Failed to upload favicon from device. Please try again.');
    } finally {
      setIsUploadingFavicon(false);
      if (e.target) e.target.value = '';
    }
  };

  // Direct Device Upload for Brand Logo
  const handleLogoDeviceUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploadingLogo(true);
    try {
      const res = await uploadFileToCloudinary(file, {
        folder: 'theme_logos',
        resourceType: 'image'
      });
      if (res?.secureUrl) {
        setGlobalTheme((prev) => ({ ...prev, logoUrl: res.secureUrl }));
      }
    } catch (err) {
      console.error('Failed to upload logo:', err);
      alert('Failed to upload logo from device. Please try again.');
    } finally {
      setIsUploadingLogo(false);
      if (e.target) e.target.value = '';
    }
  };

  // Shared Journey (Community Photos) Handlers
  const handleSjPhotoDeviceUpload = async (file: File, index: number) => {
    setUploadingSjPhotoIdx(index);
    try {
      const res = await uploadFileToCloudinary(file, {
        folder: 'theme_community',
        resourceType: 'image'
      });
      if (res?.secureUrl) {
        const newPhotos = [...(theme.sharedJourney?.photos || [])];
        newPhotos[index].imageUrl = res.secureUrl;
        setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, photos: newPhotos } });
      }
    } catch (err) {
      console.warn('Direct upload fallback to FileReader:', err);
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          const newPhotos = [...(theme.sharedJourney?.photos || [])];
          newPhotos[index].imageUrl = ev.target.result as string;
          setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, photos: newPhotos } });
        }
      };
      reader.readAsDataURL(file);
    } finally {
      setUploadingSjPhotoIdx(null);
    }
  };

  const handleAddNewSjPhoto = async (file?: File) => {
    const newId = `photo-${Date.now()}`;
    let imageUrl = 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop';

    if (file) {
      setIsAddingSjPhoto(true);
      try {
        const res = await uploadFileToCloudinary(file, {
          folder: 'theme_community',
          resourceType: 'image'
        });
        if (res?.secureUrl) {
          imageUrl = res.secureUrl;
        }
      } catch {
        const reader = new FileReader();
        reader.onload = (ev) => {
          if (ev.target?.result) {
            const newPhoto: CommunityPhotoItem = {
              id: newId,
              imageUrl: ev.target.result as string,
              altText: `Community Photo ${(theme.sharedJourney?.photos?.length || 0) + 1}`,
              hoverText: 'Authentic Customer Love'
            };
            setTheme((prev) => ({
              ...prev,
              sharedJourney: {
                ...prev.sharedJourney,
                photos: [...(prev.sharedJourney?.photos || []), newPhoto]
              }
            }));
          }
        };
        reader.readAsDataURL(file);
        setIsAddingSjPhoto(false);
        return;
      }
      setIsAddingSjPhoto(false);
    }

    const newPhoto: CommunityPhotoItem = {
      id: newId,
      imageUrl,
      altText: `Community Photo ${(theme.sharedJourney?.photos?.length || 0) + 1}`,
      hoverText: 'Authentic Customer Love'
    };

    setTheme((prev) => ({
      ...prev,
      sharedJourney: {
        ...prev.sharedJourney,
        photos: [...(prev.sharedJourney?.photos || []), newPhoto]
      }
    }));
  };

  const handleRemoveSjPhoto = (index: number) => {
    const current = theme.sharedJourney?.photos || [];
    if (current.length <= 1) {
      if (!confirm('Are you sure you want to remove this photo? At least 1 photo is recommended for the community section.')) return;
    }
    const updated = current.filter((_, i) => i !== index);
    setTheme({
      ...theme,
      sharedJourney: {
        ...theme.sharedJourney,
        photos: updated
      }
    });
  };

  const handleMoveSjPhoto = (index: number, direction: 'up' | 'down') => {
    const photos = [...(theme.sharedJourney?.photos || [])];
    const targetIdx = direction === 'up' ? index - 1 : index + 1;
    if (targetIdx < 0 || targetIdx >= photos.length) return;
    const temp = photos[index];
    photos[index] = photos[targetIdx];
    photos[targetIdx] = temp;
    setTheme({
      ...theme,
      sharedJourney: {
        ...theme.sharedJourney,
        photos
      }
    });
  };

  // Shop Save handler
  const handleSaveShop = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await themeService.saveShopTheme(shopTheme);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save shop theme:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Shop Reset handler
  const handleResetShop = async () => {
    if (confirm('Are you sure you want to reset Shop Page settings to defaults?')) {
      await themeService.resetShopToDefault();
    }
  };

  // Pages Save handler (for the 12 additional public pages)
  const handleSavePages = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await themeService.savePagesTheme(pagesTheme);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save pages theme:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Invoice Save handler
  const handleSaveInvoice = async () => {
    setIsSaving(true);
    setSaveSuccess(false);
    try {
      await themeService.saveInvoiceTheme(invoiceTheme);
      setSaveSuccess(true);
      setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      console.error('Failed to save invoice theme:', err);
    } finally {
      setIsSaving(false);
    }
  };

  // Invoice Reset handler
  const handleResetInvoice = async () => {
    if (confirm('Are you sure you want to reset all Invoice Designer settings (paper size, logo, text sizes, pagination) to defaults?')) {
      await themeService.resetInvoiceToDefault();
    }
  };

  // Single Page Reset handler
  const handleResetCurrentPage = async () => {
    if (activeTab === 'global' || activeTab === 'home' || activeTab === 'shop' || activeTab === 'invoice') return;
    if (confirm(`Reset "${activeTab}" page theme settings to defaults?`)) {
      await themeService.resetSinglePageToDefault(activeTab);
    }
  };

  const handleSaveActiveTab = () => {
    if (activeTab === 'global') return handleSaveGlobal();
    if (activeTab === 'home') return handleSave();
    if (activeTab === 'shop') return handleSaveShop();
    if (activeTab === 'invoice') return handleSaveInvoice();
    return handleSavePages();
  };

  const handleResetActiveTab = () => {
    if (activeTab === 'global') return handleResetGlobal();
    if (activeTab === 'home') return handleReset();
    if (activeTab === 'shop') return handleResetShop();
    if (activeTab === 'invoice') return handleResetInvoice();
    return handleResetCurrentPage();
  };

  const getActivePreviewPath = (): string => {
    switch (activeTab) {
      case 'global':
      case 'home':
        return '/';
      case 'shop':
        return '/shop';
      case 'invoice':
        return '/thank-you';
      case 'about':
        return '/about-us';
      case 'contact':
        return '/contact-us';
      case 'privacy':
        return '/privacy-policy';
      case 'terms':
        return '/terms-of-service';
      case 'becomeCreator':
        return '/become-a-creator';
      case 'brandsIndex':
        return '/brands';
      case 'brandLanding':
        return '/brand/cosrx';
      case 'guidesIndex':
        return '/guides';
      case 'guideDetail':
        return '/guide/korean-skincare-routine-for-beginners-in-bangladesh';
      case 'productDetail':
        return allProducts[0]?.id ? getProductPath(allProducts[0]) : '/shop';
      case 'login':
        return '/login';
      case 'notFound':
        return '/404';
      case 'authenticity':
        return '/authenticity';
      case 'ingredients':
        return '/ingredients';
      case 'concerns':
        return '/concerns';
      case 'skinQuiz':
        return '/skin-quiz';
      case 'routineBuilder':
        return '/routine-builder';
      case 'checkout':
        return '/checkout';
      case 'thankYou':
        return '/thank-you';
      case 'creatorLeaderboard':
        return '/creator/leaderboard';
      case 'wholesalePortal':
        return '/wholesale';
      case 'profile':
        return '/profile';
      default:
        return '/';
    }
  };

  // Section Order handlers
  const moveSection = (index: number, direction: 'up' | 'down') => {
    const newOrder = [...theme.sectionOrder];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newOrder.length) return;

    const temp = newOrder[index];
    newOrder[index] = newOrder[targetIndex];
    newOrder[targetIndex] = temp;

    setTheme({ ...theme, sectionOrder: newOrder });
  };

  const toggleSectionEnabled = (key: SectionKey) => {
    setTheme({
      ...theme,
      [key]: {
        ...theme[key],
        enabled: !theme[key].enabled
      }
    });
  };

  // Image selection helper
  const openMediaPicker = (targetPath: string) => {
    setActiveMediaTarget(targetPath);
    setMediaModalOpen(true);
  };

  const handleSelectMediaUrl = (url: string) => {
    if (!activeMediaTarget) return;

    if (activeMediaTarget === 'shopBannerUrl') {
      setShopTheme((prev) => ({ ...prev, heroBannerUrl: url }));
      setActiveMediaTarget(null);
      return;
    }

    if (activeMediaTarget === 'invoice.logoUrl') {
      setInvoiceTheme((prev) => ({ ...prev, logoUrl: url }));
      setActiveMediaTarget(null);
      return;
    }

    if (activeMediaTarget.startsWith('global.')) {
      const field = activeMediaTarget.replace('global.', '') as keyof GlobalThemeSettings;
      setGlobalTheme((prev) => ({ ...prev, [field]: url }));
      setActiveMediaTarget(null);
      return;
    }

    if (activeMediaTarget.startsWith('pages.')) {
      const parts = activeMediaTarget.replace('pages.', '').split('.');
      const updatedPages = JSON.parse(JSON.stringify(pagesTheme));
      let curr: any = updatedPages;
      for (let i = 0; i < parts.length - 1; i++) {
        curr = curr[parts[i]];
      }
      curr[parts[parts.length - 1]] = url;
      setPagesTheme(updatedPages);
      setActiveMediaTarget(null);
      return;
    }

    // Parse target path like "hero.backgroundImageUrl" or "sharedJourney.photos.0.imageUrl"
    const parts = activeMediaTarget.split('.');
    const updated = JSON.parse(JSON.stringify(theme));

    let curr = updated;
    for (let i = 0; i < parts.length - 1; i++) {
      curr = curr[parts[i]];
    }
    curr[parts[parts.length - 1]] = url;

    setTheme(updated);
    setActiveMediaTarget(null);
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-purple-950 to-slate-900 p-6 md:p-8 rounded-[28px] text-white shadow-xl border border-slate-800 flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
        <div>
          <div className="flex items-center gap-2 mb-2">
            <span className="bg-[#E91E8C] text-white text-[10px] font-extrabold uppercase px-3 py-0.5 rounded-full tracking-wider shadow-sm">
              Live Theme Customizer
            </span>
            <span className="text-pink-300 text-xs font-semibold">Korean Skin Food BD</span>
          </div>
          <h1 className="text-2xl md:text-3xl font-extrabold font-serif tracking-tight text-white flex items-center gap-2">
            <Palette className="text-[#E91E8C]" size={28} />
            <span>Theme Editor Deck</span>
          </h1>
          <p className="text-slate-300 text-xs mt-1 max-w-xl font-sans">
            Customize sections, typography, background banners, product collections, and layout order for your digital flagship store.
          </p>
        </div>

        {/* Global Save / Reset / Preview Actions */}
        <div className="flex flex-wrap items-center gap-2.5 w-full md:w-auto">
          <button
            onClick={() => setIsPreviewOpen(true)}
            className="flex-1 md:flex-none px-4 py-2.5 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold transition flex items-center justify-center gap-2 border border-slate-700 cursor-pointer shadow-sm"
          >
            <Eye size={15} className="text-pink-400" />
            <span>Live Preview</span>
          </button>

          <button
            onClick={handleResetActiveTab}
            title="Reset current tab theme settings to default"
            className="p-2.5 bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white rounded-xl text-xs font-bold transition border border-slate-700 cursor-pointer shadow-sm"
          >
            <RotateCcw size={15} />
          </button>

          <button
            onClick={handleSaveActiveTab}
            disabled={isSaving}
            className="flex-1 md:flex-none px-6 py-2.5 bg-[#E91E8C] hover:bg-pink-600 text-white rounded-xl text-xs font-extrabold transition flex items-center justify-center gap-2 shadow-lg shadow-pink-900/30 cursor-pointer disabled:opacity-50"
          >
            <Save size={16} />
            <span>
              {isSaving
                ? 'Saving Changes...'
                : activeTab === 'global'
                ? 'Save Global & Footer'
                : activeTab === 'home'
                ? 'Save Home Theme'
                : activeTab === 'shop'
                ? 'Save Shop Theme'
                : activeTab === 'invoice'
                ? 'Save Invoice Design'
                : 'Save Page Theme'}
            </span>
          </button>
        </div>
      </div>

      {saveSuccess && (
        <motion.div
          initial={{ opacity: 0, y: -10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          className="p-4 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-2xl text-xs font-bold flex items-center gap-2 shadow-sm"
        >
          <Check size={18} className="text-emerald-600" />
          <span>
            {activeTab === 'global'
              ? 'Global settings & dynamic Footer links saved successfully!'
              : activeTab === 'home'
              ? 'Home page theme changes saved successfully! Live homepage updated.'
              : activeTab === 'shop'
              ? 'Shop page settings saved successfully!'
              : activeTab === 'invoice'
              ? 'Invoice design saved! All Customer, POS, and Wholesale invoices updated.'
              : 'Page content & theme settings saved! Live storefront updated.'}
          </span>
        </motion.div>
      )}

      {/* All-Pages Directory Switcher (26 Modules) */}
      <div className="bg-white p-4 rounded-[24px] border border-pink-100 shadow-sm space-y-3">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2">
            <Layout size={15} className="text-[#E91E8C]" />
            <span className="text-xs font-black text-slate-900">
              All Storefront & Info Pages Directory (26 Editable Modules)
            </span>
          </div>
          <span className="text-[10px] font-mono font-bold text-slate-400">
            Active: {getActivePreviewPath()}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3">
          {PAGE_DIRECTORY_GROUPS.map((group) => (
            <div key={group.groupTitle} className="bg-pink-50/20 border border-pink-100/80 rounded-2xl p-2.5 space-y-1.5">
              <span className="text-[10px] font-black uppercase tracking-wider text-slate-400 px-2 block">
                {group.groupTitle}
              </span>
              <div className="space-y-1">
                {group.items.map((item) => {
                  const IconComp = item.Icon;
                  const isActive = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveTab(item.key)}
                      className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                        isActive
                          ? 'bg-[#E91E8C] text-white shadow-sm'
                          : 'text-slate-700 hover:text-[#E91E8C] hover:bg-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        <IconComp size={14} />
                        <span className="truncate">{item.name}</span>
                      </span>
                      <span
                        className={`text-[9px] font-mono shrink-0 ${
                          isActive ? 'text-pink-100' : 'text-slate-400'
                        }`}
                      >
                        {item.route}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* SUBPAGE: GLOBAL SETTINGS */}
      {activeTab === 'global' && (
        <div className="space-y-6">
          {/* Global Header Banner / Info */}
          <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm flex flex-col md:flex-row justify-between items-start md:items-center gap-4">
            <div>
              <div className="flex items-center gap-2 mb-1">
                <span className="bg-pink-100 text-[#E91E8C] text-[10px] font-extrabold uppercase px-2.5 py-0.5 rounded-full">
                  Global Branding & Theme System
                </span>
              </div>
              <h2 className="text-lg font-black text-slate-900 flex items-center gap-2">
                <Globe className="text-[#E91E8C]" size={20} />
                <span>গ্লোবাল সেটিং (Global Settings)</span>
              </h2>
              <p className="text-slate-500 text-xs mt-1">
                Configure site favicon, brand logo, master theme colors, font families, hotlines, and announcement bar across the entire application.
              </p>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                onClick={handleResetGlobal}
                className="px-4 py-2 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw size={14} />
                <span>Reset Defaults</span>
              </button>
              <button
                onClick={handleSaveGlobal}
                disabled={isSaving}
                className="px-5 py-2 bg-[#E91E8C] hover:bg-pink-600 text-white rounded-xl text-xs font-black transition flex items-center gap-1.5 shadow-md shadow-pink-200 cursor-pointer disabled:opacity-50"
              >
                <Save size={14} />
                <span>{isSaving ? 'Saving...' : 'Save Global Settings'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* 1. Favicon Setting */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-pink-50 text-[#E91E8C] flex items-center justify-center font-bold">
                    <Globe size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">ফেভিকন সেটিং (Favicon Setting)</h3>
                    <p className="text-[11px] text-slate-500">Browser tab icon (.ico, .png, or image link)</p>
                  </div>
                </div>
                <span className="text-[10px] bg-slate-100 text-slate-600 px-2 py-0.5 rounded-md font-bold">Tab Icon</span>
              </div>

              <div className="space-y-3">
                <label className="block text-xs font-bold text-slate-700">Favicon Image URL</label>
                
                {/* Hidden File Input for Favicon */}
                <input
                  type="file"
                  ref={faviconInputRef}
                  onChange={handleFaviconDeviceUpload}
                  accept="image/png,image/jpeg,image/x-icon,image/svg+xml,image/webp"
                  className="hidden"
                />

                <div className="flex gap-2">
                  <input
                    type="text"
                    value={globalTheme.faviconUrl}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, faviconUrl: e.target.value })}
                    placeholder="https://example.com/favicon.png"
                    className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => faviconInputRef.current?.click()}
                    disabled={isUploadingFavicon}
                    className="px-3 py-2.5 bg-pink-50 text-[#E91E8C] hover:bg-pink-100 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                    title="Upload from local device"
                  >
                    <Upload size={14} className={isUploadingFavicon ? 'animate-bounce' : ''} />
                    <span>{isUploadingFavicon ? 'Uploading...' : 'Device'}</span>
                  </button>
                  <button
                    onClick={() => openMediaPicker('global.faviconUrl')}
                    className="px-3 py-2.5 bg-slate-100 text-slate-700 hover:bg-slate-200 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <ImageIcon size={14} />
                    <span>Media</span>
                  </button>
                </div>

                {/* Browser Tab Simulation Preview */}
                <div className="mt-4 p-3 bg-slate-100 rounded-2xl border border-slate-200">
                  <span className="text-[10px] font-extrabold uppercase text-slate-400 tracking-wider block mb-2">
                    Browser Tab Preview:
                  </span>
                  <div className="max-w-xs bg-slate-200/80 p-1.5 rounded-t-xl flex items-center gap-2 border-b border-slate-300 shadow-inner">
                    <div className="bg-white px-3 py-1.5 rounded-lg flex items-center gap-2 text-xs font-bold text-slate-800 shadow-sm max-w-full truncate">
                      <img
                        src={globalTheme.faviconUrl || 'https://lh3.googleusercontent.com/aida-public/AB6AXuDV9JqR2f8TTBJG32wqldTxeJQRLC1xolU3UBXhjlG8xqiFFHmPa8s7VOmDWPNYjyf-t6OqEzaveZ7B4b0qSnfSfsjMLerSO2S0r_L5h7hWtHIb0PQcNOU9xzM5hr44aKCbKYO0mcXsLe818N0R-AA3Zj14exAmZCen73zfHV8MVDMbR9l4MQjyLLTF_Ar2OIbFnMMc-hSVV4yFDshte5KzLe5iLA2SY-A8gSFkM3MlXUpPyZu37-bDXliWJF5e0ujz-d6-bUCf01w'}
                        alt="Favicon preview"
                        className="w-4 h-4 rounded object-cover shrink-0"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = 'https://lh3.googleusercontent.com/aida-public/AB6AXuDV9JqR2f8TTBJG32wqldTxeJQRLC1xolU3UBXhjlG8xqiFFHmPa8s7VOmDWPNYjyf-t6OqEzaveZ7B4b0qSnfSfsjMLerSO2S0r_L5h7hWtHIb0PQcNOU9xzM5hr44aKCbKYO0mcXsLe818N0R-AA3Zj14exAmZCen73zfHV8MVDMbR9l4MQjyLLTF_Ar2OIbFnMMc-hSVV4yFDshte5KzLe5iLA2SY-A8gSFkM3MlXUpPyZu37-bDXliWJF5e0ujz-d6-bUCf01w';
                        }}
                      />
                      <span className="truncate">{globalTheme.siteTitle || 'Korean Skin Food BD'}</span>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Brand Logo & Header Customization */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-purple-50 text-purple-600 flex items-center justify-center font-bold">
                    <ImageIcon size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">লোগো ও হেডার ব্র্যান্ডিং (Logo Settings)</h3>
                    <p className="text-[11px] text-slate-500">Custom image logo or styled brand title & tagline</p>
                  </div>
                </div>
                <span className="text-[10px] bg-purple-100 text-purple-700 px-2 py-0.5 rounded-md font-bold">Header</span>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Logo Image URL (Optional)</label>
                  
                  {/* Hidden File Input for Brand Logo */}
                  <input
                    type="file"
                    ref={logoInputRef}
                    onChange={handleLogoDeviceUpload}
                    accept="image/png,image/jpeg,image/svg+xml,image/webp"
                    className="hidden"
                  />

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={globalTheme.logoUrl}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, logoUrl: e.target.value })}
                      placeholder="Leave blank to use Text Logo below"
                      className="flex-1 px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => logoInputRef.current?.click()}
                      disabled={isUploadingLogo}
                      className="px-3 py-2.5 bg-pink-50 text-[#E91E8C] hover:bg-pink-100 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer disabled:opacity-50"
                      title="Upload from local device"
                    >
                      <Upload size={14} className={isUploadingLogo ? 'animate-bounce' : ''} />
                      <span>{isUploadingLogo ? 'Uploading...' : 'Device'}</span>
                    </button>
                    <button
                      onClick={() => openMediaPicker('global.logoUrl')}
                      className="px-3 py-2.5 bg-purple-50 text-purple-600 hover:bg-purple-100 rounded-xl text-xs font-bold transition flex items-center gap-1 shrink-0 cursor-pointer"
                    >
                      <ImageIcon size={14} />
                      <span>Media</span>
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Brand Name / Logo Text</label>
                    <input
                      type="text"
                      value={globalTheme.logoText}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, logoText: e.target.value })}
                      placeholder="e.g. Korean Skin Food BD"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Brand Tagline</label>
                    <input
                      type="text"
                      value={globalTheme.logoTagline}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, logoTagline: e.target.value })}
                      placeholder="e.g. K-BEAUTY COSMECEUTICALS"
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                </div>

                {/* Live Logo Preview Box */}
                <div className="mt-3 p-4 bg-slate-900 rounded-2xl text-white flex items-center justify-between shadow-md">
                  <div>
                    <span className="text-[9px] uppercase tracking-wider text-pink-400 font-extrabold block mb-1">Live Header Logo Preview</span>
                    {globalTheme.logoUrl && globalTheme.logoUrl.trim() !== '' ? (
                      <img src={globalTheme.logoUrl.trim()} alt="Custom Logo" className="h-9 object-contain" />
                    ) : (
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-[#E91E8C] to-purple-600 flex items-center justify-center text-white font-extrabold text-sm">
                          K
                        </div>
                        <div>
                          <h4 className="font-extrabold text-sm text-white tracking-tight leading-none">{globalTheme.logoText || 'Korean Skin Food BD'}</h4>
                          <span className="text-[9px] text-pink-300 font-bold tracking-widest uppercase block mt-0.5">{globalTheme.logoTagline || 'K-BEAUTY COSMECEUTICALS'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                  <span className="text-xs bg-slate-800 text-slate-300 px-2.5 py-1 rounded-lg border border-slate-700 font-mono">Live</span>
                </div>
              </div>
            </div>

            {/* 3. Theme Color Scheme Engine */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4 lg:col-span-2">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-pink-50 text-[#E91E8C] flex items-center justify-center font-bold">
                    <Palette size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">থিম কালার সেটিং (Theme Color Palette)</h3>
                    <p className="text-[11px] text-slate-500">Pick primary accent, gradient highlight, background tint, and dark accents</p>
                  </div>
                </div>
                <span className="text-[10px] bg-pink-100 text-[#E91E8C] px-2.5 py-0.5 rounded-full font-extrabold uppercase">Live CSS Variables</span>
              </div>

              {/* Preset Palettes Quick Chooser */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-2">Quick Theme Preset Palettes (এক ক্লিকে কালার স্কিম থিম চেঞ্জ করুন):</label>
                <div className="flex flex-wrap gap-2">
                  {COLOR_PRESETS.map((preset) => (
                    <button
                      key={preset.name}
                      onClick={() => setGlobalTheme({
                        ...globalTheme,
                        primaryColor: preset.primary,
                        secondaryColor: preset.secondary,
                        backgroundColor: preset.bg
                      })}
                      className={`px-3 py-1.5 rounded-xl border text-xs font-bold transition flex items-center gap-2 cursor-pointer ${
                        globalTheme.primaryColor === preset.primary
                          ? 'border-[#E91E8C] bg-pink-50/80 shadow-sm text-slate-900'
                          : 'border-slate-200 hover:border-pink-300 bg-white text-slate-700'
                      }`}
                    >
                      <span className="w-3.5 h-3.5 rounded-full border border-black/10 shrink-0" style={{ backgroundColor: preset.primary }} />
                      <span>{preset.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 pt-2">
                {/* Primary Theme Color */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800">Primary Color</label>
                    <input
                      type="color"
                      value={globalTheme.primaryColor || '#E91E8C'}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, primaryColor: e.target.value })}
                      className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 overflow-hidden"
                    />
                  </div>
                  <input
                    type="text"
                    value={globalTheme.primaryColor}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, primaryColor: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
                  />
                  <span className="text-[10px] text-slate-500 block">Main buttons, badges & active states</span>
                </div>

                {/* Secondary Color */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800">Secondary / Gradient</label>
                    <input
                      type="color"
                      value={globalTheme.secondaryColor || '#FF62B2'}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, secondaryColor: e.target.value })}
                      className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 overflow-hidden"
                    />
                  </div>
                  <input
                    type="text"
                    value={globalTheme.secondaryColor}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, secondaryColor: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
                  />
                  <span className="text-[10px] text-slate-500 block">Gradients, hovers & subtle highlights</span>
                </div>

                {/* Accent / Dark Color */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800">Accent / Dark Text</label>
                    <input
                      type="color"
                      value={globalTheme.accentColor || '#0F172A'}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, accentColor: e.target.value })}
                      className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 overflow-hidden"
                    />
                  </div>
                  <input
                    type="text"
                    value={globalTheme.accentColor}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, accentColor: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
                  />
                  <span className="text-[10px] text-slate-500 block">Dark section headers & typography</span>
                </div>

                {/* Background Tint */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800">Background Tint</label>
                    <input
                      type="color"
                      value={globalTheme.backgroundColor || '#FFF5F8'}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, backgroundColor: e.target.value })}
                      className="w-7 h-7 rounded-lg cursor-pointer border-0 p-0 overflow-hidden"
                    />
                  </div>
                  <input
                    type="text"
                    value={globalTheme.backgroundColor}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, backgroundColor: e.target.value })}
                    className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-lg text-xs font-mono font-bold text-slate-800 focus:outline-none focus:ring-2 focus:ring-[#E91E8C]"
                  />
                  <span className="text-[10px] text-slate-500 block">Soft background tint for cards</span>
                </div>
              </div>

              {/* Live Swatch Preview */}
              <div className="p-4 rounded-2xl border border-pink-100 flex flex-wrap items-center justify-between gap-3" style={{ backgroundColor: globalTheme.backgroundColor || '#FFF5F8' }}>
                <div>
                  <h4 className="font-extrabold text-xs" style={{ color: globalTheme.accentColor || '#0F172A' }}>Live Palette Preview Sample</h4>
                  <p className="text-[11px]" style={{ color: globalTheme.accentColor || '#0F172A', opacity: 0.8 }}>This is how your chosen background and buttons will look to customers.</p>
                </div>
                <button
                  style={{ backgroundColor: globalTheme.primaryColor || '#E91E8C' }}
                  className="px-5 py-2 text-white rounded-xl text-xs font-extrabold shadow-md cursor-pointer transition hover:opacity-90"
                >
                  Sample Primary Button
                </button>
              </div>
            </div>

            {/* 4. Font Family & Typography */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4 lg:col-span-2">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-600 flex items-center justify-center font-bold">
                    <FontIcon size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">ফন্ট ফ্যামিলি সেটিং (Typography & Font Family)</h3>
                    <p className="text-[11px] text-slate-500">Google Fonts selection for headings and body content</p>
                  </div>
                </div>
                <span className="text-[10px] bg-blue-100 text-blue-700 px-2 py-0.5 rounded-md font-bold">Google Fonts</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Heading Font Family (শিরোনাম ফন্ট)</label>
                  <select
                    value={globalTheme.headingFont}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, headingFont: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
                  >
                    {HEADING_FONT_OPTIONS.map((font) => (
                      <option key={font} value={font}>{font}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">Body Font Family (বডি লেখা ফন্ট)</label>
                  <select
                    value={globalTheme.bodyFont}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, bodyFont: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
                  >
                    {BODY_FONT_OPTIONS.map((font) => (
                      <option key={font} value={font}>{font}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Font Specimen Card */}
              <div className="p-4 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 block">Live Font Specimen Preview:</span>
                <h3 className="text-lg font-bold text-slate-900" style={{ fontFamily: `'${globalTheme.headingFont || 'Hind Siliguri'}', 'Hind Siliguri', serif` }}>
                  {globalTheme.siteTitle || 'Korean Skin Food BD'} — প্রিমিয়াম কোরিয়ান স্কিন কেয়ার
                </h3>
                <p className="text-xs text-slate-600 leading-relaxed" style={{ fontFamily: `'${globalTheme.bodyFont || 'Open Sans'}', 'Hind Siliguri', sans-serif` }}>
                  100% Authentic Korean Cosmeceuticals directly imported from Seoul, South Korea. Pure botanical formulations verified for Bengali skin tones. ঢাকাসহ সারাদেশে দ্রুততম ক্যাশ অন ডেলিভারি।
                </p>
              </div>
            </div>

            {/* 5. Site Identity & Contact Information */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center font-bold">
                    <Shield size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">সাইট ইনফো ও যোগাযোগ (Site Info & Hotline)</h3>
                    <p className="text-[11px] text-slate-500">Store title, meta tagline, currency symbol and contact details</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">Site Title / Browser Tab Title</label>
                    <input
                      type="text"
                      value={globalTheme.siteTitle}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, siteTitle: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Currency Symbol</label>
                    <input
                      type="text"
                      value={globalTheme.currencySymbol}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, currencySymbol: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-extrabold text-slate-800 text-center focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Site Meta Tagline / Subtitle</label>
                  <input
                    type="text"
                    value={globalTheme.siteTagline}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, siteTagline: e.target.value })}
                    className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Hotline / WhatsApp Phone</label>
                    <input
                      type="text"
                      value={globalTheme.contactPhone}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, contactPhone: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Support Email Address</label>
                    <input
                      type="text"
                      value={globalTheme.contactEmail}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, contactEmail: e.target.value })}
                      className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 6. Social Media Links & Announcement Bar */}
            <div className="bg-white p-6 rounded-[24px] border border-pink-100 shadow-sm space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-gray-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center font-bold">
                    <Megaphone size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">অ্যানাউন্সমেন্ট ও সোশ্যাল লিঙ্ক (Social & Announcement)</h3>
                    <p className="text-[11px] text-slate-500">Top announcement marquee bar and official social profiles</p>
                  </div>
                </div>
              </div>

              <div className="space-y-3">
                <div className="p-3 bg-pink-50/50 rounded-2xl border border-pink-100 space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-extrabold text-slate-800 flex items-center gap-1.5">
                      <Megaphone size={14} className="text-[#E91E8C]" />
                      <span>Enable Top Announcement Bar</span>
                    </label>
                    <input
                      type="checkbox"
                      checked={globalTheme.enableAnnouncement}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, enableAnnouncement: e.target.checked })}
                      className="w-4 h-4 accent-[#E91E8C] rounded cursor-pointer"
                    />
                  </div>
                  <input
                    type="text"
                    value={globalTheme.announcementText}
                    onChange={(e) => setGlobalTheme({ ...globalTheme, announcementText: e.target.value })}
                    placeholder="e.g. ✨ FREE shipping inside Dhaka for orders over ৳2,000! ✨"
                    className="w-full px-3.5 py-2 bg-white border border-pink-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Facebook Page URL</label>
                    <input
                      type="text"
                      value={globalTheme.facebookUrl}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, facebookUrl: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Facebook Messenger Direct URL (m.me)</label>
                    <input
                      type="text"
                      value={globalTheme.messengerUrl || ''}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, messengerUrl: e.target.value })}
                      placeholder="https://m.me/651561268050601"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Instagram URL</label>
                    <input
                      type="text"
                      value={globalTheme.instagramUrl}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, instagramUrl: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Footer Store Address</label>
                    <input
                      type="text"
                      value={globalTheme.contactAddress || ''}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, contactAddress: e.target.value })}
                      placeholder="Banani Road 11, Dhaka, Bangladesh"
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">Footer Copyright / Slogan Text</label>
                    <input
                      type="text"
                      value={globalTheme.footerText}
                      onChange={(e) => setGlobalTheme({ ...globalTheme, footerText: e.target.value })}
                      className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium focus:ring-2 focus:ring-[#E91E8C] outline-none"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* 6.5. Store Location & Google Business Profile (GMB) Sync */}
            <GlobalLocationGmbSyncCard
              globalTheme={globalTheme}
              onChange={(updater) => setGlobalTheme(updater)}
            />

            {/* 7. Dynamic Footer Links & Column Manager */}
            <FooterLinkManager
              footerColumns={globalTheme.footerColumns}
              onChange={(cols) => setGlobalTheme((prev) => ({ ...prev, footerColumns: cols }))}
            />

          </div>
        </div>
      )}

      {/* SUBPAGE: HOME PAGE THEME EDITOR */}
      {activeTab === 'home' && (
        <div className="space-y-6">
          
          {/* Section Ordering & Control Overview Card */}
          <div className="bg-white p-5 rounded-[24px] border border-pink-100 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-gray-900 flex items-center gap-2">
                  <Layers size={18} className="text-[#E91E8C]" />
                  <span>Home Page Sections & Order</span>
                </h3>
                <p className="text-[11px] text-gray-500">Re-order sections using arrows or toggle visibilities on/off.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {theme.sectionOrder.map((secKey, idx) => {
                const sec = theme[secKey];
                const meta = SECTION_LABELS[secKey];
                const isExpanded = expandedSection === secKey;

                return (
                  <div
                    key={secKey}
                    className={`p-3.5 rounded-2xl border transition-all ${
                      sec.enabled
                        ? 'bg-pink-50/20 border-pink-200'
                        : 'bg-gray-50 border-gray-200 opacity-60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-[#E91E8C]/10 text-[#E91E8C] text-[10px] font-mono font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-gray-900 truncate">{meta?.name || secKey}</p>
                          <p className="text-[9px] text-gray-400 font-semibold">{sec.enabled ? 'Enabled' : 'Hidden'}</p>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {/* Move Up */}
                        <button
                          onClick={() => moveSection(idx, 'up')}
                          disabled={idx === 0}
                          title="Move Up"
                          className="p-1 text-gray-400 hover:text-[#E91E8C] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowUp size={14} />
                        </button>

                        {/* Move Down */}
                        <button
                          onClick={() => moveSection(idx, 'down')}
                          disabled={idx === theme.sectionOrder.length - 1}
                          title="Move Down"
                          className="p-1 text-gray-400 hover:text-[#E91E8C] disabled:opacity-20 cursor-pointer"
                        >
                          <ArrowDown size={14} />
                        </button>

                        {/* Toggle Enable */}
                        <button
                          onClick={() => toggleSectionEnabled(secKey)}
                          title={sec.enabled ? 'Hide Section' : 'Show Section'}
                          className={`p-1 rounded-md transition cursor-pointer ${
                            sec.enabled ? 'text-emerald-600 hover:bg-emerald-50' : 'text-gray-400 hover:bg-gray-200'
                          }`}
                        >
                          {sec.enabled ? <Eye size={14} /> : <EyeOff size={14} />}
                        </button>

                        {/* Expand Editor */}
                        <button
                          onClick={() => setExpandedSection(isExpanded ? null : secKey)}
                          className="p-1.5 bg-white rounded-lg border border-pink-100 text-[#E91E8C] text-[10px] font-bold cursor-pointer hover:bg-pink-50 transition ml-1"
                        >
                          {isExpanded ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* DETAILED SECTION EDITORS */}
          <div className="space-y-4">
            
            {/* 1. HERO BANNER EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'hero' ? null : 'hero')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    1
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Hero Section & Shipping Calculator</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Title, background image, CTAs, and dropshipping cargo rates</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.hero.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.hero.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'hero' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'hero' && (
                <div className="p-6 space-y-5 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="hero-enabled"
                      checked={theme.hero.enabled}
                      onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="hero-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Hero Section on Home Page
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Badge Text</label>
                      <input
                        type="text"
                        value={theme.hero.badgeText}
                        onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, badgeText: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Title Line 1</label>
                      <input
                        type="text"
                        value={theme.hero.titleLine1}
                        onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, titleLine1: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Title Highlight Badge</label>
                      <input
                        type="text"
                        value={theme.hero.titleHighlight}
                        onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, titleHighlight: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Title Line 2</label>
                      <input
                        type="text"
                        value={theme.hero.titleLine2}
                        onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, titleLine2: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Subtitle / Description</label>
                    <textarea
                      rows={2}
                      value={theme.hero.subtitle}
                      onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, subtitle: e.target.value } })}
                      className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Primary Button Text & Link</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={theme.hero.primaryButtonText}
                          onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, primaryButtonText: e.target.value } })}
                          placeholder="Get Started Free"
                          className="w-1/2 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                        />
                        <input
                          type="text"
                          value={theme.hero.primaryButtonLink}
                          onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, primaryButtonLink: e.target.value } })}
                          placeholder="/shop"
                          className="w-1/2 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Secondary Button Text & Link</label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={theme.hero.secondaryButtonText}
                          onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, secondaryButtonText: e.target.value } })}
                          placeholder="Learn More"
                          className="w-1/2 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                        />
                        <input
                          type="text"
                          value={theme.hero.secondaryButtonLink}
                          onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, secondaryButtonLink: e.target.value } })}
                          placeholder="/about-us"
                          className="w-1/2 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Hero Image */}
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Hero Background Image URL</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={theme.hero.backgroundImageUrl}
                        onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, backgroundImageUrl: e.target.value } })}
                        className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                      <button
                        type="button"
                        onClick={() => openMediaPicker('hero.backgroundImageUrl')}
                        className="px-4 py-2.5 bg-[#E91E8C] text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer hover:bg-pink-600 transition"
                      >
                        <ImageIcon size={14} />
                        <span>Media Library</span>
                      </button>
                    </div>
                  </div>

                  {/* Shipping Calculator Card sub-settings */}
                  <div className="bg-pink-50/20 p-4 rounded-2xl border border-pink-100 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-extrabold text-gray-900">Shipping Calculator Card Settings</span>
                      <label className="flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={theme.hero.showShippingCalculator}
                          onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, showShippingCalculator: e.target.checked } })}
                          className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                        />
                        <span className="font-bold text-xs text-gray-700">Show Card</span>
                      </label>
                    </div>

                    {theme.hero.showShippingCalculator && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2">
                        <div>
                          <label className="block text-gray-600 font-semibold mb-1">Card Title</label>
                          <input
                            type="text"
                            value={theme.hero.calculatorTitle}
                            onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, calculatorTitle: e.target.value } })}
                            className="w-full bg-white border border-pink-100 rounded-xl p-2 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-gray-600 font-semibold mb-1">Cargo Name</label>
                          <input
                            type="text"
                            value={theme.hero.cargoName}
                            onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, cargoName: e.target.value } })}
                            className="w-full bg-white border border-pink-100 rounded-xl p-2 outline-none"
                          />
                        </div>
                        <div>
                          <label className="block text-gray-600 font-semibold mb-1">Button Text</label>
                          <input
                            type="text"
                            value={theme.hero.calculateButtonText}
                            onChange={(e) => setTheme({ ...theme, hero: { ...theme.hero, calculateButtonText: e.target.value } })}
                            className="w-full bg-white border border-pink-100 rounded-xl p-2 outline-none"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 2. FEATURE ICONS EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'featureIcons' ? null : 'featureIcons')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    2
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Feature Icons Bar</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">5 service badges (sourcing, multi-store, shipping, fulfillment)</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.featureIcons.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.featureIcons.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'featureIcons' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'featureIcons' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="feat-enabled"
                      checked={theme.featureIcons.enabled}
                      onChange={(e) => setTheme({ ...theme, featureIcons: { ...theme.featureIcons, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="feat-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Feature Icons Bar
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {theme.featureIcons.items.map((item, index) => (
                      <div key={item.id} className="p-3 bg-pink-50/15 rounded-2xl border border-pink-100 space-y-2">
                        <div className="flex justify-between items-center">
                          <span className="font-bold text-gray-700">Badge #{index + 1}</span>
                          <input
                            type="checkbox"
                            checked={item.enabled}
                            onChange={(e) => {
                              const updatedItems = [...theme.featureIcons.items];
                              updatedItems[index].enabled = e.target.checked;
                              setTheme({ ...theme, featureIcons: { ...theme.featureIcons, items: updatedItems } });
                            }}
                            className="w-3.5 h-3.5 text-[#E91E8C] rounded"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] text-gray-500 font-semibold">Title</label>
                          <input
                            type="text"
                            value={item.title}
                            onChange={(e) => {
                              const updatedItems = [...theme.featureIcons.items];
                              updatedItems[index].title = e.target.value;
                              setTheme({ ...theme, featureIcons: { ...theme.featureIcons, items: updatedItems } });
                            }}
                            className="w-full bg-white border border-pink-100 rounded-lg p-1.5 outline-none font-medium"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* 3. FOUNDERS STORY EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'founderStory' ? null : 'founderStory')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    3
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Founders' Story (A Legacy of Love & Light)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Brand origins, founder quote, heritage council label</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.founderStory.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.founderStory.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'founderStory' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'founderStory' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="fs-enabled"
                      checked={theme.founderStory.enabled}
                      onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="fs-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Founders' Story Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Section Subtitle</label>
                      <input
                        type="text"
                        value={theme.founderStory.subtitle}
                        onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.founderStory.title}
                        onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Founder Quote (Italicized)</label>
                    <textarea
                      rows={2}
                      value={theme.founderStory.quote}
                      onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, quote: e.target.value } })}
                      className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                    />
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Story Paragraph</label>
                    <textarea
                      rows={2}
                      value={theme.founderStory.body}
                      onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, body: e.target.value } })}
                      className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Established Year Badge</label>
                      <input
                        type="text"
                        value={theme.founderStory.estYear}
                        onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, estYear: e.target.value } })}
                        placeholder="Est. 2014"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Signoff Council Label</label>
                      <input
                        type="text"
                        value={theme.founderStory.councilLabel}
                        onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, councilLabel: e.target.value } })}
                        placeholder="THE HERITAGE COUNCIL"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Founder Photo URL</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={theme.founderStory.founderImageUrl}
                        onChange={(e) => setTheme({ ...theme, founderStory: { ...theme.founderStory, founderImageUrl: e.target.value } })}
                        className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                      <button
                        type="button"
                        onClick={() => openMediaPicker('founderStory.founderImageUrl')}
                        className="px-4 py-2.5 bg-[#E91E8C] text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer hover:bg-pink-600 transition"
                      >
                        <ImageIcon size={14} />
                        <span>Media Library</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 4. BOTANICAL ESSENTIALS EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'botanicalEssentials' ? null : 'botanicalEssentials')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    4
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Botanical Essentials (Heritage Favorites)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Carousel product showcase section</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.botanicalEssentials.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.botanicalEssentials.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'botanicalEssentials' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'botanicalEssentials' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="be-enabled"
                      checked={theme.botanicalEssentials.enabled}
                      onChange={(e) => setTheme({ ...theme, botanicalEssentials: { ...theme.botanicalEssentials, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="be-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Botanical Essentials Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={theme.botanicalEssentials.subtitle}
                        onChange={(e) => setTheme({ ...theme, botanicalEssentials: { ...theme.botanicalEssentials, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.botanicalEssentials.title}
                        onChange={(e) => setTheme({ ...theme, botanicalEssentials: { ...theme.botanicalEssentials, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">CTA Button Text</label>
                      <input
                        type="text"
                        value={theme.botanicalEssentials.buttonText}
                        onChange={(e) => setTheme({ ...theme, botanicalEssentials: { ...theme.botanicalEssentials, buttonText: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  {/* Product Showcase Configuration */}
                  <div className="pt-4 border-t border-pink-100/80 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h4 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
                          <Package size={16} className="text-[#E91E8C]" />
                          ক্যারোসেল পণ্য নির্বাচন (Carousel Products Setup)
                        </h4>
                        <p className="text-[11px] text-slate-500">
                          {(theme.botanicalEssentials.selectedProductIds?.length || 0) > 0 
                            ? `ম্যানুয়াল মোড: ${theme.botanicalEssentials.selectedProductIds.length}টি নির্দিষ্ট পণ্য ক্যারোসেলে প্রদর্শিত হচ্ছে` 
                            : 'স্বয়ংক্রিয় মোড: ক্যাটালগের প্রথম ১২টি পণ্য স্বয়ংক্রিয়ভাবে ক্যারোসেলে স্লাইড হবে'}
                        </p>
                      </div>

                      {/* Action buttons */}
                      <div className="flex items-center gap-2">
                        {(theme.botanicalEssentials.selectedProductIds?.length || 0) > 0 && (
                          <button
                            type="button"
                            onClick={() => setTheme({
                              ...theme,
                              botanicalEssentials: {
                                ...theme.botanicalEssentials,
                                selectedProductIds: []
                              }
                            })}
                            className="px-3 py-1.5 bg-gray-100 hover:bg-gray-200 text-gray-700 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer"
                          >
                            <RotateCcw size={12} />
                            <span>রিসেট / অটো মোড</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Selected Products List (Reorderable) */}
                    {(theme.botanicalEssentials.selectedProductIds?.length || 0) > 0 ? (
                      <div className="bg-pink-50/40 p-4 rounded-2xl border border-pink-100/80 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                            <CheckCircle size={14} className="text-emerald-500" />
                            বর্তমানে নির্বাচিত পণ্য ({theme.botanicalEssentials.selectedProductIds.length})
                          </span>
                          <span className="text-[10px] text-slate-500">তীর চিহ্ন দিয়ে ক্যারোসেলের ক্রম সাজান</span>
                        </div>

                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          {theme.botanicalEssentials.selectedProductIds.map((prodId, idx) => {
                            const prod = allProducts.find(p => p.id === prodId);
                            if (!prod) return null;
                            return (
                              <div
                                key={prodId}
                                className="flex items-center justify-between gap-3 p-2.5 bg-white rounded-xl border border-pink-100 shadow-2xs text-xs"
                              >
                                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                                  <span className="w-5 h-5 rounded-full bg-pink-100 text-[#E91E8C] font-mono font-black text-[10px] flex items-center justify-center shrink-0">
                                    {idx + 1}
                                  </span>
                                  {prod.image?.trim() && (
                                    <img
                                      src={prod.image.trim()}
                                      alt={prod.name}
                                      className="w-9 h-9 rounded-lg object-cover border border-slate-100 shrink-0"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <div className="font-bold text-slate-900 truncate">{prod.name}</div>
                                    <div className="text-[10px] text-slate-500">{prod.brand} • ৳{prod.price?.toLocaleString()}</div>
                                  </div>
                                </div>

                                <div className="flex items-center gap-1 shrink-0">
                                  {/* Move Up */}
                                  <button
                                    type="button"
                                    disabled={idx === 0}
                                    onClick={() => {
                                      const ids = [...(theme.botanicalEssentials.selectedProductIds || [])];
                                      [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
                                      setTheme({
                                        ...theme,
                                        botanicalEssentials: {
                                          ...theme.botanicalEssentials,
                                          selectedProductIds: ids
                                        }
                                      });
                                    }}
                                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="Move earlier in carousel"
                                  >
                                    <ArrowUp size={14} />
                                  </button>

                                  {/* Move Down */}
                                  <button
                                    type="button"
                                    disabled={idx === theme.botanicalEssentials.selectedProductIds.length - 1}
                                    onClick={() => {
                                      const ids = [...(theme.botanicalEssentials.selectedProductIds || [])];
                                      [ids[idx + 1], ids[idx]] = [ids[idx], ids[idx + 1]];
                                      setTheme({
                                        ...theme,
                                        botanicalEssentials: {
                                          ...theme.botanicalEssentials,
                                          selectedProductIds: ids
                                        }
                                      });
                                    }}
                                    className="p-1 rounded-lg hover:bg-slate-100 text-slate-600 disabled:opacity-30 cursor-pointer"
                                    title="Move later in carousel"
                                  >
                                    <ArrowDown size={14} />
                                  </button>

                                  {/* Remove */}
                                  <button
                                    type="button"
                                    onClick={() => {
                                      const ids = (theme.botanicalEssentials.selectedProductIds || []).filter(id => id !== prodId);
                                      setTheme({
                                        ...theme,
                                        botanicalEssentials: {
                                          ...theme.botanicalEssentials,
                                          selectedProductIds: ids
                                        }
                                      });
                                    }}
                                    className="p-1 rounded-lg hover:bg-rose-50 text-rose-500 cursor-pointer ml-1"
                                    title="Remove from carousel"
                                  >
                                    <X size={14} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="p-3 bg-amber-50 rounded-xl border border-amber-200/80 text-amber-800 text-xs flex items-center gap-2">
                        <Sparkles size={16} className="text-amber-600 shrink-0" />
                        <span>বর্তমানে কোনো নির্দিষ্ট পণ্য সিলেক্ট করা নেই। স্বয়ংক্রিয়ভাবে শীর্ষ পণ্যগুলো ক্যারোসেলে প্রদর্শিত হচ্ছে। নির্দিষ্ট পণ্য যোগ করতে নিচে থেকে ক্লিক করুন:</span>
                      </div>
                    )}

                    {/* Product Search & Catalog for adding */}
                    <div className="space-y-3 pt-2">
                      <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                          <Search size={14} className="absolute left-3 top-2.5 text-gray-400" />
                          <input
                            type="text"
                            value={beProductSearch}
                            onChange={(e) => setBeProductSearch(e.target.value)}
                            placeholder="পণ্য বা ব্র্যান্ড দিয়ে সার্চ করুন..."
                            className="w-full pl-8 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs outline-none focus:border-[#E91E8C]"
                          />
                        </div>
                        <select
                          value={beCategoryFilter}
                          onChange={(e) => setBeCategoryFilter(e.target.value)}
                          className="px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold outline-none focus:border-[#E91E8C]"
                        >
                          <option value="All">All Categories</option>
                          {Array.from(new Set(allProducts.map(p => p.category).filter(Boolean))).map(c => (
                            <option key={c} value={c}>{c}</option>
                          ))}
                        </select>
                      </div>

                      {/* Filtered Product Selection Cards */}
                      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 max-h-80 overflow-y-auto pr-1">
                        {allProducts
                          .filter(p => {
                            const q = beProductSearch.trim().toLowerCase();
                            const matchesQ = !q || p.name.toLowerCase().includes(q) || (p.brand && p.brand.toLowerCase().includes(q));
                            const matchesCat = beCategoryFilter === 'All' || (p.category && p.category.toLowerCase() === beCategoryFilter.toLowerCase());
                            return matchesQ && matchesCat;
                          })
                          .slice(0, 30)
                          .map((prod) => {
                            const isSelected = (theme.botanicalEssentials.selectedProductIds || []).includes(prod.id);
                            return (
                              <div
                                key={prod.id}
                                onClick={() => {
                                  const currentIds = theme.botanicalEssentials.selectedProductIds || [];
                                  const newIds = isSelected 
                                    ? currentIds.filter(id => id !== prod.id)
                                    : [...currentIds, prod.id];
                                  setTheme({
                                    ...theme,
                                    botanicalEssentials: {
                                      ...theme.botanicalEssentials,
                                      selectedProductIds: newIds
                                    }
                                  });
                                }}
                                className={`p-2.5 rounded-xl border flex items-center gap-2.5 transition cursor-pointer ${
                                  isSelected 
                                    ? 'bg-pink-50 border-[#E91E8C] shadow-2xs' 
                                    : 'bg-white border-slate-200 hover:border-pink-200 hover:bg-pink-50/20'
                                }`}
                              >
                                {prod.image ? (
                                  <img
                                    src={prod.image}
                                    alt={prod.name}
                                    className="w-10 h-10 rounded-lg object-cover border border-slate-100 shrink-0"
                                  />
                                ) : (
                                  <div className="w-10 h-10 rounded-lg bg-pink-100 text-[#E91E8C] flex items-center justify-center shrink-0 font-bold">
                                    <Package size={16} />
                                  </div>
                                )}
                                <div className="min-w-0 flex-1">
                                  <div className="font-bold text-slate-800 text-[11px] truncate leading-tight">{prod.name}</div>
                                  <div className="text-[10px] text-slate-500 mt-0.5">{prod.brand} • ৳{prod.price?.toLocaleString()}</div>
                                </div>
                                <div className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 text-xs font-bold ${
                                  isSelected ? 'bg-[#E91E8C] text-white' : 'border border-slate-200 text-slate-400'
                                }`}>
                                  {isSelected ? <Check size={14} /> : <Plus size={14} />}
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 5. QUALITY ASSURANCE EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'qualityAssurance' ? null : 'qualityAssurance')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    5
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Quality Assurance (A Global Standard of Integrity)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Warehouse inventory precision, direct cargo logistics, and operations note</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.qualityAssurance.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.qualityAssurance.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'qualityAssurance' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'qualityAssurance' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="qa-enabled"
                      checked={theme.qualityAssurance.enabled}
                      onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="qa-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Quality Assurance Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={theme.qualityAssurance.subtitle}
                        onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.qualityAssurance.title}
                        onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Description Paragraph</label>
                    <textarea
                      rows={2}
                      value={theme.qualityAssurance.description}
                      onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, description: e.target.value } })}
                      className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                    />
                  </div>

                  {/* Main QA Image */}
                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Main Logistics Image URL</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={theme.qualityAssurance.mainImageUrl}
                        onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, mainImageUrl: e.target.value } })}
                        className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                      <button
                        type="button"
                        onClick={() => openMediaPicker('qualityAssurance.mainImageUrl')}
                        className="px-4 py-2.5 bg-[#E91E8C] text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer hover:bg-pink-600 transition"
                      >
                        <ImageIcon size={14} />
                        <span>Media Library</span>
                      </button>
                    </div>
                  </div>

                  {/* Operations Note Card */}
                  <div className="bg-pink-50/20 p-4 rounded-2xl border border-pink-100 space-y-3">
                    <span className="font-extrabold text-gray-900 block">Operations Floating Glass Note Card</span>
                    
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div>
                        <label className="block font-semibold text-gray-600 mb-1">Quote</label>
                        <input
                          type="text"
                          value={theme.qualityAssurance.opsNoteQuote}
                          onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, opsNoteQuote: e.target.value } })}
                          className="w-full bg-white border border-pink-100 rounded-xl p-2 outline-none"
                        />
                      </div>

                      <div>
                        <label className="block font-semibold text-gray-600 mb-1">Note Image URL</label>
                        <div className="flex gap-1.5">
                          <input
                            type="text"
                            value={theme.qualityAssurance.opsNoteImageUrl}
                            onChange={(e) => setTheme({ ...theme, qualityAssurance: { ...theme.qualityAssurance, opsNoteImageUrl: e.target.value } })}
                            className="flex-1 bg-white border border-pink-100 rounded-xl p-2 outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => openMediaPicker('qualityAssurance.opsNoteImageUrl')}
                            className="px-3 py-2 bg-[#E91E8C] text-white rounded-xl text-[11px] font-bold cursor-pointer"
                          >
                            Media
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* GOOGLE BUSINESS REVIEWS EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'googleReviews' ? null : 'googleReviews')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    G
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Google Business Reviews & Ratings</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Verified customer reviews & Google Maps connection</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.googleReviews?.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.googleReviews?.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'googleReviews' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'googleReviews' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="gr-enabled"
                      checked={theme.googleReviews?.enabled ?? true}
                      onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="gr-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Google Business Reviews Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">Section Subtitle</label>
                      <input
                        type="text"
                        value={theme.googleReviews?.subtitle || ''}
                        onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), subtitle: e.target.value } })}
                        placeholder="VERIFIED CUSTOMER LOVE"
                        className="w-full px-3.5 py-2 rounded-xl border border-pink-100 outline-none text-xs focus:border-[#E91E8C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">Section Title</label>
                      <input
                        type="text"
                        value={theme.googleReviews?.title || ''}
                        onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), title: e.target.value } })}
                        placeholder="Google Business Reviews & Ratings"
                        className="w-full px-3.5 py-2 rounded-xl border border-pink-100 outline-none text-xs focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">Google Business Share Link</label>
                      <input
                        type="text"
                        value={theme.googleReviews?.shareUrl || ''}
                        onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), shareUrl: e.target.value } })}
                        placeholder="https://share.google/lEQv5trQv88b0w8WT"
                        className="w-full px-3.5 py-2 rounded-xl border border-pink-100 outline-none text-xs focus:border-[#E91E8C]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-700 mb-1">Write Review URL</label>
                      <input
                        type="text"
                        value={theme.googleReviews?.writeReviewUrl || ''}
                        onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), writeReviewUrl: e.target.value } })}
                        placeholder="https://share.google/lEQv5trQv88b0w8WT"
                        className="w-full px-3.5 py-2 rounded-xl border border-pink-100 outline-none text-xs focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2 pt-2">
                    <input
                      type="checkbox"
                      id="gr-breakdown"
                      checked={theme.googleReviews?.showBreakdown ?? true}
                      onChange={(e) => setTheme({ ...theme, googleReviews: { ...(theme.googleReviews || {} as any), showBreakdown: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="gr-breakdown" className="font-bold text-gray-700 cursor-pointer">
                      Show 5-star Rating Breakdown Meter
                    </label>
                  </div>

                  <div className="mt-4 p-4 rounded-2xl bg-pink-50/70 border border-pink-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-black text-gray-900">
                        Live Google Business Profile (GMB) Reviews Active
                      </h4>
                      <p className="text-[11px] text-gray-600 mt-0.5">
                        This section displays only genuine reviews synced from your connected Google Business Profile.
                      </p>
                    </div>
                    <a
                      href="/admin/testimonials"
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#E91E8C] text-white text-[11px] font-bold rounded-xl hover:bg-[#D8157D] transition-all shrink-0"
                    >
                      Manage Customer Review & GMB
                    </a>
                  </div>
                </div>
              )}
            </div>

            {/* 6. VALIDATED FORMULATIONS EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'validatedFormulations' ? null : 'validatedFormulations')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    6
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Validated Formulations (Precision Science)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Featured products grid</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.validatedFormulations.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.validatedFormulations.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'validatedFormulations' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'validatedFormulations' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="vf-enabled"
                      checked={theme.validatedFormulations.enabled}
                      onChange={(e) => setTheme({ ...theme, validatedFormulations: { ...theme.validatedFormulations, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="vf-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Validated Formulations Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={theme.validatedFormulations.subtitle}
                        onChange={(e) => setTheme({ ...theme, validatedFormulations: { ...theme.validatedFormulations, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.validatedFormulations.title}
                        onChange={(e) => setTheme({ ...theme, validatedFormulations: { ...theme.validatedFormulations, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">CTA Button Text</label>
                      <input
                        type="text"
                        value={theme.validatedFormulations.buttonText}
                        onChange={(e) => setTheme({ ...theme, validatedFormulations: { ...theme.validatedFormulations, buttonText: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 7. SHARED JOURNEY (GALLERY) EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'sharedJourney' ? null : 'sharedJourney')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    7
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Shared Journey of Radiance (Community Gallery)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">
                      {theme.sharedJourney?.photos?.length || 0} community photos with auto-slide carousel & full-view popup
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.sharedJourney.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.sharedJourney.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'sharedJourney' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'sharedJourney' && (
                <div className="p-6 space-y-5 bg-white text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-pink-50">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="sj-enabled"
                        checked={theme.sharedJourney.enabled}
                        onChange={(e) => setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, enabled: e.target.checked } })}
                        className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                      />
                      <label htmlFor="sj-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                        Enable Community Gallery Carousel
                      </label>
                    </div>

                    <span className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-pink-50 text-[#E91E8C] border border-pink-100">
                      Total Photos: {theme.sharedJourney?.photos?.length || 0}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={theme.sharedJourney.subtitle}
                        onChange={(e) => setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.sharedJourney.title}
                        onChange={(e) => setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  {/* Add New Image Action Toolbar */}
                  <div className="p-3.5 bg-gradient-to-r from-pink-50/80 to-purple-50/50 rounded-2xl border border-pink-100 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <h4 className="text-xs font-black text-slate-800 flex items-center gap-1.5">
                        <ImageIcon size={14} className="text-[#E91E8C]" />
                        <span>কমিউনিটি ছবি ম্যানেজমেন্ট (Gallery Photos)</span>
                      </h4>
                      <p className="text-[10px] text-slate-500 mt-0.5">
                        নতুন ছবি যোগ করুন, ফাইল আপলোড করুন, অথবা ছবি ডিলিট/সাজান।
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {/* Hidden File Input for Device Upload */}
                      <input
                        ref={newSjPhotoInputRef}
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) handleAddNewSjPhoto(file);
                          if (e.target) e.target.value = '';
                        }}
                      />

                      <button
                        type="button"
                        onClick={() => newSjPhotoInputRef.current?.click()}
                        disabled={isAddingSjPhoto}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#E91E8C] hover:bg-[#d0177c] text-white text-xs font-bold transition shadow-xs cursor-pointer active:scale-95 disabled:opacity-50"
                      >
                        <Upload size={13} />
                        <span>{isAddingSjPhoto ? 'আপলোড হচ্ছে...' : '+ ডিভাইস থেকে আপলোড (+ Upload)'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleAddNewSjPhoto()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-pink-50 text-slate-800 border border-pink-200 text-xs font-bold transition shadow-2xs cursor-pointer active:scale-95"
                      >
                        <Plus size={13} className="text-[#E91E8C]" />
                        <span>+ নতুন ছবি লিংক (+ Add URL)</span>
                      </button>
                    </div>
                  </div>

                  {/* Community Photos List with Preview, Upload, Reorder & Delete */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5 pt-1">
                    {(theme.sharedJourney?.photos || []).map((photo, idx) => (
                      <div key={photo.id || idx} className="p-3.5 bg-pink-50/15 rounded-2xl border border-pink-100 space-y-3 relative group">
                        {/* Header of Item with Move & Delete Controls */}
                        <div className="flex items-center justify-between border-b border-pink-100/70 pb-2">
                          <span className="font-extrabold text-gray-800 flex items-center gap-1.5">
                            <span className="w-5 h-5 rounded-md bg-[#E91E8C] text-white flex items-center justify-center text-[10px]">
                              {idx + 1}
                            </span>
                            <span>Photo #{idx + 1}</span>
                          </span>

                          <div className="flex items-center gap-1">
                            {/* Move Up */}
                            <button
                              type="button"
                              onClick={() => handleMoveSjPhoto(idx, 'up')}
                              disabled={idx === 0}
                              className={`p-1 rounded-lg border border-pink-100 text-slate-600 hover:bg-white hover:text-[#E91E8C] transition ${
                                idx === 0 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                              title="Move Up"
                            >
                              <ArrowUp size={12} />
                            </button>

                            {/* Move Down */}
                            <button
                              type="button"
                              onClick={() => handleMoveSjPhoto(idx, 'down')}
                              disabled={idx === (theme.sharedJourney?.photos?.length || 0) - 1}
                              className={`p-1 rounded-lg border border-pink-100 text-slate-600 hover:bg-white hover:text-[#E91E8C] transition ${
                                idx === (theme.sharedJourney?.photos?.length || 0) - 1 ? 'opacity-30 cursor-not-allowed' : 'cursor-pointer'
                              }`}
                              title="Move Down"
                            >
                              <ArrowDown size={12} />
                            </button>

                            {/* Delete */}
                            <button
                              type="button"
                              onClick={() => handleRemoveSjPhoto(idx)}
                              className="p-1 rounded-lg bg-rose-50 border border-rose-100 text-rose-600 hover:bg-rose-600 hover:text-white transition cursor-pointer ml-1"
                              title="Delete Photo"
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        </div>

                        {/* Thumbnail & URL Controls */}
                        <div className="flex items-start gap-3">
                          <div className="relative w-16 h-20 sm:w-20 sm:h-24 rounded-xl overflow-hidden bg-slate-900 border border-pink-200 shrink-0 shadow-2xs">
                            <img
                              src={photo.imageUrl || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop'}
                              alt={photo.altText || `Photo ${idx + 1}`}
                              className="w-full h-full object-cover"
                              onError={(e) => {
                                (e.target as HTMLImageElement).src = 'https://images.unsplash.com/photo-1556228720-195a672e8a03?w=800&auto=format&fit=crop';
                              }}
                            />
                            {uploadingSjPhotoIdx === idx && (
                              <div className="absolute inset-0 bg-black/70 flex items-center justify-center text-white text-[9px] font-bold">
                                Uploading...
                              </div>
                            )}
                          </div>

                          <div className="flex-1 space-y-2 min-w-0">
                            <div>
                              <label className="block text-[10px] text-gray-500 font-semibold mb-1">Image URL</label>
                              <div className="flex gap-1.5">
                                <input
                                  type="text"
                                  value={photo.imageUrl}
                                  onChange={(e) => {
                                    const newPhotos = [...(theme.sharedJourney?.photos || [])];
                                    newPhotos[idx].imageUrl = e.target.value;
                                    setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, photos: newPhotos } });
                                  }}
                                  placeholder="https://..."
                                  className="flex-1 bg-white border border-pink-100 rounded-lg p-1.5 text-[11px] outline-none focus:border-[#E91E8C]"
                                />
                                <button
                                  type="button"
                                  onClick={() => openMediaPicker(`sharedJourney.photos.${idx}.imageUrl`)}
                                  className="px-2 py-1 bg-slate-800 hover:bg-black text-white rounded-lg text-[10px] font-bold cursor-pointer shrink-0"
                                >
                                  Media
                                </button>
                              </div>
                            </div>

                            {/* Direct Device File Upload for this photo */}
                            <div>
                              <label className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-pink-50 hover:bg-pink-100 text-[#E91E8C] border border-pink-200 text-[10px] font-bold cursor-pointer transition">
                                <Upload size={11} />
                                <span>{uploadingSjPhotoIdx === idx ? 'আপলোড হচ্ছে...' : 'ছবি পরিবর্তন করুন (Replace)'}</span>
                                <input
                                  type="file"
                                  accept="image/*"
                                  className="hidden"
                                  onChange={(e) => {
                                    const file = e.target.files?.[0];
                                    if (file) handleSjPhotoDeviceUpload(file, idx);
                                    if (e.target) e.target.value = '';
                                  }}
                                />
                              </label>
                            </div>
                          </div>
                        </div>

                        {/* Alt & Caption */}
                        <div className="space-y-1.5 pt-1 border-t border-pink-50">
                          <div>
                            <label className="block text-[10px] text-gray-500 font-semibold">Hover Caption / বিবরণ</label>
                            <input
                              type="text"
                              value={photo.hoverText || ''}
                              onChange={(e) => {
                                const newPhotos = [...(theme.sharedJourney?.photos || [])];
                                newPhotos[idx].hoverText = e.target.value;
                                setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, photos: newPhotos } });
                              }}
                              placeholder="e.g. 100% Genuine Care & Packaging"
                              className="w-full bg-white border border-pink-100 rounded-lg p-1.5 text-[11px] outline-none focus:border-[#E91E8C]"
                            />
                          </div>

                          <div>
                            <label className="block text-[10px] text-gray-500 font-semibold">Alt Description (SEO)</label>
                            <input
                              type="text"
                              value={photo.altText || ''}
                              onChange={(e) => {
                                const newPhotos = [...(theme.sharedJourney?.photos || [])];
                                newPhotos[idx].altText = e.target.value;
                                setTheme({ ...theme, sharedJourney: { ...theme.sharedJourney, photos: newPhotos } });
                              }}
                              placeholder="e.g. Korean Skin Food Community Customer"
                              className="w-full bg-white border border-pink-100 rounded-lg p-1.5 text-[11px] outline-none focus:border-[#E91E8C]"
                            />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Bottom Add Photo Button */}
                  <div className="pt-2 text-center">
                    <button
                      type="button"
                      onClick={() => handleAddNewSjPhoto()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-pink-50 hover:bg-pink-100 text-[#E91E8C] border border-pink-200 text-xs font-black transition cursor-pointer active:scale-95"
                    >
                      <Plus size={14} />
                      <span>+ আরও একটি ছবি যুক্ত করুন (+ Add Another Photo)</span>
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* 8. REACH & RELIABILITY EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'reachReliability' ? null : 'reachReliability')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    8
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Reach & Reliability (Bridging Continents)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">Transit & integrity stat badges, Seoul hub photos</p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${theme.reachReliability.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {theme.reachReliability.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'reachReliability' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'reachReliability' && (
                <div className="p-6 space-y-4 bg-white text-xs">
                  <div className="flex items-center gap-2 pb-3 border-b border-pink-50">
                    <input
                      type="checkbox"
                      id="rr-enabled"
                      checked={theme.reachReliability.enabled}
                      onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, enabled: e.target.checked } })}
                      className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C]"
                    />
                    <label htmlFor="rr-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                      Enable Reach & Reliability Section
                    </label>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Subtitle</label>
                      <input
                        type="text"
                        value={theme.reachReliability.subtitle}
                        onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, subtitle: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Headline</label>
                      <input
                        type="text"
                        value={theme.reachReliability.title}
                        onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, title: e.target.value } })}
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-gray-700 mb-1">Description Paragraph</label>
                    <textarea
                      rows={2}
                      value={theme.reachReliability.description}
                      onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, description: e.target.value } })}
                      className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                    />
                  </div>

                  {/* 3 Photos */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Operations Hub Image</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={theme.reachReliability.image1Url}
                          onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, image1Url: e.target.value } })}
                          className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => openMediaPicker('reachReliability.image1Url')}
                          className="px-2.5 py-2 bg-[#E91E8C] text-white rounded-xl text-[10px] font-bold"
                        >
                          Media
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Distribution Center Image</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={theme.reachReliability.image2Url}
                          onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, image2Url: e.target.value } })}
                          className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => openMediaPicker('reachReliability.image2Url')}
                          className="px-2.5 py-2 bg-[#E91E8C] text-white rounded-xl text-[10px] font-bold"
                        >
                          Media
                        </button>
                      </div>
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Leadership Team Image</label>
                      <div className="flex gap-1.5">
                        <input
                          type="text"
                          value={theme.reachReliability.image3Url}
                          onChange={(e) => setTheme({ ...theme, reachReliability: { ...theme.reachReliability, image3Url: e.target.value } })}
                          className="flex-1 bg-pink-50/10 border border-pink-100 rounded-xl p-2 outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => openMediaPicker('reachReliability.image3Url')}
                          className="px-2.5 py-2 bg-[#E91E8C] text-white rounded-xl text-[10px] font-bold"
                        >
                          Media
                        </button>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* 9. COMMUNITY LIVE (YOUTUBE CHANNEL SHORTS) EDITOR */}
            <div className="bg-white rounded-[24px] border border-pink-100 overflow-hidden shadow-sm">
              <div
                onClick={() => setExpandedSection(expandedSection === 'communityLive' ? null : 'communityLive')}
                className="p-5 bg-gradient-to-r from-pink-50/40 to-white flex items-center justify-between cursor-pointer border-b border-pink-50"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 rounded-xl bg-[#E91E8C] text-white flex items-center justify-center font-bold text-xs shadow-sm">
                    <Youtube size={16} />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-gray-900">Community Live (YouTube Channel Shorts)</h3>
                    <p className="text-[10px] text-gray-500 font-semibold">
                      Carousel slide timing, live storefront Shorts inspector & section controls
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-pink-50 text-[#E91E8C] tabular-nums">
                    {showingOnHomepageShorts.length} Live · {Math.max(2, Math.round(Number(ytShortsSettings.carouselSlideIntervalSeconds || 6)))}s Slide
                  </span>
                  <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${ytShortsSettings.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-gray-100 text-gray-500'}`}>
                    {ytShortsSettings.enabled ? 'Visible' : 'Hidden'}
                  </span>
                  {expandedSection === 'communityLive' ? <ChevronUp size={18} className="text-[#E91E8C]" /> : <ChevronDown size={18} className="text-gray-400" />}
                </div>
              </div>

              {expandedSection === 'communityLive' && (
                <div className="p-6 space-y-5 bg-white text-xs">
                  {/* Top Bar: Enable Toggle + Quick Save */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-pink-50">
                    <div className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        id="cl-enabled"
                        checked={ytShortsSettings.enabled}
                        onChange={(e) => {
                          const enabled = e.target.checked;
                          setYtShortsSettings((prev) => ({ ...prev, enabled }));
                          setTheme((prev) => ({ ...prev, communityLive: { ...prev.communityLive, enabled } }));
                        }}
                        className="w-4 h-4 text-[#E91E8C] rounded border-gray-300 focus:ring-[#E91E8C] cursor-pointer"
                      />
                      <label htmlFor="cl-enabled" className="font-extrabold text-gray-800 cursor-pointer">
                        Enable Community Live Section on Homepage
                      </label>
                    </div>

                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={isSaving}
                      className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[11px] font-black transition flex items-center gap-1.5 self-start sm:self-auto cursor-pointer disabled:opacity-50"
                    >
                      {isSaving ? <Loader2 size={13} className="animate-spin" /> : saveSuccess ? <Check size={13} /> : <Save size={13} />}
                      <span>{isSaving ? 'Saving...' : saveSuccess ? 'Saved!' : 'Save Section Settings'}</span>
                    </button>
                  </div>

                  {/* Section Titles & Channel Link */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Eyebrow Subtitle</label>
                      <input
                        type="text"
                        value={ytShortsSettings.subtitle}
                        onChange={(e) => {
                          const subtitle = e.target.value;
                          setYtShortsSettings((prev) => ({ ...prev, subtitle }));
                          setTheme((prev) => ({ ...prev, communityLive: { ...prev.communityLive, subtitle } }));
                        }}
                        placeholder="SHORTS & SKINCARE IN ACTION"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Section Headline</label>
                      <input
                        type="text"
                        value={ytShortsSettings.title}
                        onChange={(e) => {
                          const title = e.target.value;
                          setYtShortsSettings((prev) => ({ ...prev, title }));
                          setTheme((prev) => ({ ...prev, communityLive: { ...prev.communityLive, title } }));
                        }}
                        placeholder="Community Live — YouTube Shorts"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">Channel Button Label</label>
                      <input
                        type="text"
                        value={ytShortsSettings.viewAllLinkText || ''}
                        onChange={(e) => {
                          const viewAllLinkText = e.target.value;
                          setYtShortsSettings((prev) => ({ ...prev, viewAllLinkText }));
                          setTheme((prev) => ({ ...prev, communityLive: { ...prev.communityLive, viewAllLinkText } }));
                        }}
                        placeholder="View Channel"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C]"
                      />
                    </div>

                    <div>
                      <label className="block font-bold text-gray-700 mb-1">YouTube Channel / Shorts URL</label>
                      <input
                        type="text"
                        value={ytShortsSettings.viewAllLinkUrl || ''}
                        onChange={(e) => {
                          const viewAllLinkUrl = e.target.value;
                          setYtShortsSettings((prev) => ({ ...prev, viewAllLinkUrl }));
                          setTheme((prev) => ({ ...prev, communityLive: { ...prev.communityLive, viewAllLinkUrl } }));
                        }}
                        placeholder="https://www.youtube.com/@yourchannel/shorts"
                        className="w-full bg-pink-50/10 border border-pink-100 rounded-xl p-2.5 outline-none focus:border-[#E91E8C] font-mono text-[11px]"
                      />
                    </div>
                  </div>

                  {/* Dynamic Carousel Slide Timing & Count Controls */}
                  <div className="p-4 rounded-2xl bg-pink-50/25 border border-pink-100 space-y-3">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <Clock size={15} className="text-[#E91E8C]" />
                        <span className="font-extrabold text-gray-900 text-xs">
                          Carousel Slide Speed & Display Controls
                        </span>
                      </div>
                      <label className="flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={ytShortsSettings.autoPlayCarousel !== false}
                          onChange={(e) =>
                            setYtShortsSettings((prev) => ({ ...prev, autoPlayCarousel: e.target.checked }))
                          }
                          className="w-4 h-4 accent-[#E91E8C] cursor-pointer"
                        />
                        <span>Auto-Slide Carousel</span>
                      </label>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                      <div className="space-y-2">
                        <label className="block font-bold text-gray-700">
                          Slide Interval (Seconds) — কতো সেকেন্ড পর স্লাইড হবে
                        </label>
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={2}
                            max={120}
                            step={1}
                            value={ytShortsSettings.carouselSlideIntervalSeconds ?? 6}
                            onChange={(e) => {
                              const raw = Number(e.target.value);
                              const clamped = Number.isFinite(raw) ? Math.max(2, Math.min(120, Math.round(raw))) : 6;
                              setYtShortsSettings((prev) => ({
                                ...prev,
                                carouselSlideIntervalSeconds: clamped,
                              }));
                            }}
                            className="w-28 bg-white border border-pink-200 rounded-xl px-3 py-2 font-extrabold text-slate-900 outline-none focus:border-[#E91E8C] tabular-nums"
                          />
                          <span className="font-bold text-slate-600">seconds</span>
                        </div>
                        <div className="flex flex-wrap gap-1.5 pt-0.5">
                          {[3, 5, 6, 8, 10, 15, 20].map((sec) => {
                            const active = Math.round(Number(ytShortsSettings.carouselSlideIntervalSeconds || 6)) === sec;
                            return (
                              <button
                                key={sec}
                                type="button"
                                onClick={() =>
                                  setYtShortsSettings((prev) => ({
                                    ...prev,
                                    carouselSlideIntervalSeconds: sec,
                                  }))
                                }
                                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                                  active
                                    ? 'bg-[#E91E8C] text-white shadow-xs'
                                    : 'bg-white border border-pink-100 text-slate-700 hover:bg-pink-50'
                                }`}
                              >
                                {sec}s
                              </button>
                            );
                          })}
                        </div>
                        <p className="text-[11px] text-slate-500">
                          {ytShortsSettings.autoPlayCarousel !== false
                            ? `Carousel advances automatically every ${Math.max(2, Math.round(Number(ytShortsSettings.carouselSlideIntervalSeconds || 6)))} seconds (pauses when visitor hovers).`
                            : 'Auto-slide is paused; visitors use arrow buttons or swipe to advance.'}
                        </p>
                      </div>

                      <div className="space-y-2">
                        <label className="block font-bold text-gray-700">
                          Max Shorts Shown in Carousel
                        </label>
                        <select
                          value={ytShortsSettings.maxDisplayCount}
                          onChange={(e) =>
                            setYtShortsSettings((prev) => ({
                              ...prev,
                              maxDisplayCount: Number(e.target.value),
                            }))
                          }
                          className="w-full bg-white border border-pink-200 rounded-xl p-2.5 font-bold text-slate-900 outline-none focus:border-[#E91E8C]"
                        >
                          <option value={3}>3 Shorts (Single Desktop Set)</option>
                          <option value={6}>6 Shorts</option>
                          <option value={9}>9 Shorts</option>
                          <option value={12}>12 Shorts</option>
                          <option value={24}>24 Shorts</option>
                          <option value={50}>Up to 50 Shorts</option>
                          <option value={200}>All Visible Shorts</option>
                        </select>
                        <p className="text-[11px] text-slate-500">
                          Desktop shows 3 Shorts per slide; mobile shows 1 Short per slide.
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Live Synced YouTube Videos Currently Shown on Storefront */}
                  <div className="space-y-3 pt-2 border-t border-pink-100">
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-extrabold text-gray-900 text-xs">
                            Live YouTube Shorts Shown on Homepage ({showingOnHomepageShorts.length} active of {syncedYouTubeShorts.length} synced)
                          </span>
                          {ytShortsSettings.lastSyncedChannelTitle && (
                            <span className="text-[11px] font-bold text-slate-500">
                              · {ytShortsSettings.lastSyncedChannelTitle}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-gray-500 mt-0.5">
                          Videos below come directly from your synced YouTube Channel Shorts. Toggle visibility or pin priority live, or open Creators for product tagging.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={handleQuickSyncYouTubeShorts}
                          disabled={ytSyncingNow}
                          className="px-3 py-1.5 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          <RefreshCw size={12} className={ytSyncingNow ? 'animate-spin' : ''} />
                          <span>{ytSyncingNow ? 'Syncing...' : 'Sync YouTube Now'}</span>
                        </button>
                        <Link
                          to="/admin/creators"
                          className="px-3 py-1.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-[11px] font-extrabold transition flex items-center gap-1.5"
                        >
                          <SlidersHorizontal size={12} />
                          <span>Manage & Tag Products</span>
                        </Link>
                      </div>
                    </div>

                    {ytActionFeedback && (
                      <div className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-bold">
                        {ytActionFeedback}
                      </div>
                    )}

                    {/* Live / All / Hidden Filter Tabs */}
                    <div className="flex items-center gap-2 flex-wrap">
                      <button
                        type="button"
                        onClick={() => setYtShortsFilter('showing')}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                          ytShortsFilter === 'showing'
                            ? 'bg-[#E91E8C] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        Showing on Homepage ({showingOnHomepageShorts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setYtShortsFilter('all')}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                          ytShortsFilter === 'all'
                            ? 'bg-[#E91E8C] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        All Synced ({syncedYouTubeShorts.length})
                      </button>
                      <button
                        type="button"
                        onClick={() => setYtShortsFilter('hidden')}
                        className={`px-3 py-1.5 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                          ytShortsFilter === 'hidden'
                            ? 'bg-[#E91E8C] text-white'
                            : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                        }`}
                      >
                        Hidden ({hiddenYouTubeShorts.length})
                      </button>
                    </div>

                    {filteredThemeYtShorts.length === 0 ? (
                      <div className="p-6 rounded-2xl border border-dashed border-pink-200 bg-pink-50/10 text-center space-y-2">
                        <Youtube size={24} className="mx-auto text-slate-400" />
                        <p className="text-xs font-bold text-slate-700">
                          {syncedYouTubeShorts.length === 0
                            ? 'No YouTube Channel Shorts synced yet.'
                            : ytShortsFilter === 'hidden'
                            ? 'No hidden Shorts right now.'
                            : 'All synced Shorts are currently hidden.'}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Click &ldquo;Sync YouTube Now&rdquo; above or configure your channel inside Admin Creators → YouTube Shorts.
                        </p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                        {filteredThemeYtShorts.map((short, idx) => {
                          const isLiveOnHome = showingVideoIdSet.has(short.videoId);
                          const isUpdating = ytUpdatingVideoId === short.videoId;
                          const displayTitle = short.customTitle || short.title || 'YouTube Short';
                          const taggedCount = short.taggedProductIds?.length || 0;

                          return (
                            <div
                              key={short.videoId}
                              className={`p-3 rounded-2xl border transition flex gap-3 items-start ${
                                isLiveOnHome
                                  ? 'bg-pink-50/15 border-pink-200'
                                  : 'bg-slate-50/70 border-slate-200 opacity-85'
                              }`}
                            >
                              {/* 9:16 Thumbnail Preview */}
                              <a
                                href={short.videoUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="relative w-16 aspect-[9/16] rounded-xl overflow-hidden bg-slate-900 shrink-0 group block"
                                title="Open Short on YouTube"
                              >
                                <img
                                  src={short.thumbnailUrl || `https://i.ytimg.com/vi/${short.videoId}/hqdefault.jpg`}
                                  alt={displayTitle}
                                  referrerPolicy="no-referrer"
                                  className="w-full h-full object-cover group-hover:scale-105 transition duration-300"
                                />
                                <span className="absolute inset-0 bg-black/25 flex items-center justify-center opacity-0 group-hover:opacity-100 transition">
                                  <Play size={16} className="text-white fill-white" />
                                </span>
                                <span className="absolute top-1 left-1 px-1.5 py-0.5 rounded bg-black/75 text-white text-[9px] font-black tabular-nums">
                                  #{idx + 1}
                                </span>
                              </a>

                              {/* Details & Inline Actions */}
                              <div className="flex-1 min-w-0 space-y-1.5">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span
                                    className={`text-[9px] font-black uppercase px-1.5 py-0.5 rounded ${
                                      isLiveOnHome
                                        ? 'bg-emerald-100 text-emerald-800'
                                        : short.isVisible === false
                                        ? 'bg-slate-200 text-slate-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    {isLiveOnHome
                                      ? idx < 3
                                        ? 'Live · Slide #1'
                                        : 'Live in Carousel'
                                      : short.isVisible === false
                                      ? 'Hidden'
                                      : 'Over Max Limit'}
                                  </span>
                                  {short.isPinned && (
                                    <span className="text-[9px] font-black uppercase px-1.5 py-0.5 rounded bg-pink-100 text-[#E91E8C]">
                                      Pinned
                                    </span>
                                  )}
                                </div>

                                <p className="text-[11px] font-extrabold text-slate-900 line-clamp-2 leading-snug">
                                  {displayTitle}
                                </p>

                                <p className="text-[10px] font-semibold text-slate-500 tabular-nums">
                                  {formatCompactNumber(short.viewsCount)} views · {formatCompactNumber(short.likesCount)} likes
                                  {taggedCount > 0 ? ` · ${taggedCount} tagged` : ''}
                                </p>

                                <div className="flex items-center gap-1.5 pt-1 flex-wrap">
                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() =>
                                      handleToggleThemeShortField(short, { isVisible: !short.isVisible })
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                      short.isVisible !== false
                                        ? 'bg-white border border-pink-200 text-slate-700 hover:bg-pink-50'
                                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                                    }`}
                                  >
                                    {short.isVisible !== false ? <EyeOff size={11} /> : <Eye size={11} />}
                                    <span>{short.isVisible !== false ? 'Hide' : 'Show'}</span>
                                  </button>

                                  <button
                                    type="button"
                                    disabled={isUpdating}
                                    onClick={() =>
                                      handleToggleThemeShortField(short, { isPinned: !short.isPinned })
                                    }
                                    className={`px-2 py-1 rounded-lg text-[10px] font-bold transition flex items-center gap-1 cursor-pointer disabled:opacity-50 ${
                                      short.isPinned
                                        ? 'bg-[#E91E8C] text-white'
                                        : 'bg-white border border-pink-200 text-slate-700 hover:bg-pink-50'
                                    }`}
                                  >
                                    {short.isPinned ? <PinOff size={11} /> : <Pin size={11} />}
                                    <span>{short.isPinned ? 'Unpin' : 'Pin'}</span>
                                  </button>

                                  <a
                                    href={short.videoUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="px-2 py-1 rounded-lg bg-white border border-slate-200 text-slate-600 hover:text-[#E91E8C] text-[10px] font-bold flex items-center gap-1"
                                  >
                                    <ExternalLink size={10} />
                                    <span>Watch</span>
                                  </a>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* 11. STORE LOCATION & CUSTOMER DELIVERY MAP (ABOVE FOOTER) */}
            <StoreLocationMapEditor
              section={theme.storeLocationMap}
              globalTheme={globalTheme}
              isExpanded={expandedSection === 'storeLocationMap'}
              onToggleExpand={() =>
                setExpandedSection(expandedSection === 'storeLocationMap' ? null : 'storeLocationMap')
              }
              onChange={(nextMap) =>
                setTheme((prev) => ({ ...prev, storeLocationMap: nextMap }))
              }
            />

          </div>
        </div>
      )}

      {/* SUBPAGE: SHOP CATEGORY PAGE */}
      {activeTab === 'shop' && (
        <div className="bg-white p-6 md:p-8 rounded-[28px] border border-pink-100 space-y-6 shadow-sm">
          <div className="flex items-center justify-between border-b border-pink-100 pb-4">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 bg-pink-50 rounded-2xl flex items-center justify-center text-[#E91E8C]">
                <ShoppingBag size={24} />
              </div>
              <div>
                <h2 className="text-lg font-extrabold text-gray-900">Shop Category Page Theme</h2>
                <p className="text-xs text-gray-500">Customize hero titles, editorial quotes, banner image, and default pagination settings.</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleResetShop}
                className="px-3.5 py-2 rounded-xl text-xs font-bold text-gray-600 bg-gray-100 hover:bg-gray-200 transition cursor-pointer flex items-center gap-1.5"
              >
                <RotateCcw size={14} />
                <span>Reset Defaults</span>
              </button>
              <button
                type="button"
                onClick={handleSaveShop}
                disabled={isSaving}
                className="px-5 py-2 rounded-xl text-xs font-extrabold text-white bg-[#E91E8C] hover:bg-[#FF4B91] transition cursor-pointer shadow-md shadow-pink-200 flex items-center gap-1.5 disabled:opacity-50"
              >
                <Save size={14} />
                <span>{isSaving ? 'Saving...' : 'Save Changes'}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* Hero Title */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Category Page Title</label>
              <input
                type="text"
                value={shopTheme.heroTitle}
                onChange={(e) => setShopTheme({ ...shopTheme, heroTitle: e.target.value })}
                placeholder="e.g. The Apothecary"
                className="w-full bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-medium outline-none focus:border-[#E91E8C]"
              />
            </div>

            {/* Hero Subtitle */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Category Page Subtitle</label>
              <input
                type="text"
                value={shopTheme.heroSubtitle}
                onChange={(e) => setShopTheme({ ...shopTheme, heroSubtitle: e.target.value })}
                placeholder="Subtitle description..."
                className="w-full bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-medium outline-none focus:border-[#E91E8C]"
              />
            </div>

            {/* Hero Banner Background Image URL */}
            <div className="md:col-span-2 space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Hero Header Banner Image URL</label>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={shopTheme.heroBannerUrl}
                  onChange={(e) => setShopTheme({ ...shopTheme, heroBannerUrl: e.target.value })}
                  placeholder="https://..."
                  className="flex-1 bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-mono outline-none focus:border-[#E91E8C]"
                />
                <button
                  type="button"
                  onClick={() => {
                    setActiveMediaTarget('shopBannerUrl');
                    setMediaModalOpen(true);
                  }}
                  className="px-4 py-2 bg-pink-50 hover:bg-pink-100 text-[#E91E8C] text-xs font-bold rounded-xl border border-pink-200 transition cursor-pointer flex items-center gap-1.5"
                >
                  <ImageIcon size={14} />
                  <span>Media Library</span>
                </button>
              </div>
            </div>

            {/* Editorial Sidebar Quote */}
            <div className="md:col-span-2 space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Editorial Sidebar Wisdom Quote</label>
              <textarea
                rows={2}
                value={shopTheme.quoteText}
                onChange={(e) => setShopTheme({ ...shopTheme, quoteText: e.target.value })}
                placeholder='"Skin is the mirror of your soul..."'
                className="w-full bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-medium outline-none focus:border-[#E91E8C]"
              />
            </div>

            {/* Quote Author */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Quote Author / Source Label</label>
              <input
                type="text"
                value={shopTheme.quoteAuthor}
                onChange={(e) => setShopTheme({ ...shopTheme, quoteAuthor: e.target.value })}
                placeholder="e.g. Korean Skin Food Wisdom"
                className="w-full bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-medium outline-none focus:border-[#E91E8C]"
              />
            </div>

            {/* Products per page */}
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-gray-800">Products Per Page Load</label>
              <select
                value={shopTheme.itemsPerPage}
                onChange={(e) => setShopTheme({ ...shopTheme, itemsPerPage: Number(e.target.value) })}
                className="w-full bg-pink-50/20 border border-pink-200 rounded-xl px-3.5 py-2.5 text-xs font-semibold outline-none focus:border-[#E91E8C] cursor-pointer"
              >
                <option value={8}>8 Products</option>
                <option value={12}>12 Products (Recommended)</option>
                <option value={16}>16 Products</option>
                <option value={24}>24 Products</option>
              </select>
            </div>
          </div>
        </div>
      )}

      {/* SUBPAGE: UNIFIED INVOICE DESIGNER */}
      {activeTab === 'invoice' && (
        <InvoiceThemeEditor
          invoiceTheme={invoiceTheme}
          onChange={setInvoiceTheme}
          openMediaPicker={openMediaPicker}
          onSave={handleSaveInvoice}
          onReset={handleResetInvoice}
          isSaving={isSaving}
        />
      )}

      {/* SUBPAGES: DYNAMIC EDITORS FOR ALL 22 PUBLIC STOREFRONT, TOOL, PORTAL, INFO, PARTNER & LEGAL PAGES */}
      {activeTab !== 'global' && activeTab !== 'home' && activeTab !== 'shop' && activeTab !== 'invoice' && (
        <PagesThemeEditors
          activePage={activeTab}
          pagesTheme={pagesTheme}
          onChange={setPagesTheme}
          openMediaPicker={openMediaPicker}
          onSave={handleSavePages}
          onReset={handleResetCurrentPage}
          isSaving={isSaving}
        />
      )}

      {/* Cloudinary Media Library Modal */}
      <MediaLibraryModal
        isOpen={mediaModalOpen}
        onClose={() => {
          setMediaModalOpen(false);
          setActiveMediaTarget(null);
        }}
        onSelectImage={handleSelectMediaUrl}
        title="Select Theme Image Asset"
      />

      {/* Live Preview Modal */}
      {isPreviewOpen && (
        <div className="fixed inset-0 z-[120] bg-black/80 backdrop-blur-md flex flex-col p-2 md:p-6">
          <div className="bg-slate-900 text-white p-4 rounded-t-3xl flex justify-between items-center border-b border-slate-800">
            <div className="flex items-center gap-2">
              <Eye className="text-[#E91E8C]" size={20} />
              <span className="font-extrabold text-sm">Live Theme Preview ({getActivePreviewPath()})</span>
            </div>
            <div className="flex items-center gap-3">
              <a
                href={getActivePreviewPath()}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-pink-300 hover:text-white flex items-center gap-1 font-bold"
              >
                <span>Open in New Tab</span>
                <ExternalLink size={12} />
              </a>
              <button
                onClick={() => setIsPreviewOpen(false)}
                className="px-3 py-1 bg-slate-800 hover:bg-slate-700 text-white rounded-xl text-xs font-bold cursor-pointer"
              >
                Close Preview
              </button>
            </div>
          </div>
          <div className="flex-1 bg-[#fff8f5] overflow-y-auto rounded-b-3xl">
            <iframe
              key={getActivePreviewPath()}
              src={getActivePreviewPath()}
              className="w-full h-full border-none"
              title="Live Storefront Preview"
            />
          </div>
        </div>
      )}

    </div>
  );
};
