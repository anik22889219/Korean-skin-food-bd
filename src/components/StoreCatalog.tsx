import React, { useState, useEffect, useMemo, useRef } from 'react';
import { themeService } from '../services/themeService';
import { HomeThemeSettings, SectionKey, CommunityPhotoItem } from '../types/theme';
import { productService } from '../services/productService';
import { useProducts } from '../hooks/queries/products';
import { useCategories } from '../hooks/queries/categories';
import { useBrands } from '../hooks/queries/brands';
import { useTaxonomies } from '../hooks/queries/taxonomies';
import { Product } from '../types';
import { useCart } from '../context/CartContext';
import { useAuth } from '../context/AuthContext';
import { useNavigate, Link } from 'react-router-dom';
import { KOREAN_BRANDS, getUniqueBrandList, getBrandProductCounts, isSameBrand } from '../data/brands';
import { 
  ShoppingBag, Search, SlidersHorizontal, CheckCircle, X,
  Globe, Store, Zap, ShieldCheck, FileText, ChevronRight, ChevronLeft,
  ArrowRight, Play, Pause, Star, Sparkles, MapPin, Package, Truck,
  Award, Heart, RefreshCw, Send, Volume2, VolumeX, ExternalLink,
  Eye, Share2, Clock, Calendar, Filter, Tag, Camera, Maximize2, ZoomIn, Youtube
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { StoreCatalogSkeleton } from './Skeletons';
import { ProductCard } from './ProductCard';
import { ProductQuickViewModal } from './ProductQuickViewModal';
import { GoogleBusinessReviewsSection } from './GoogleBusinessReviewsSection';
import { analytics } from '../services/analyticsService';

const StoreLocationMapSection = React.lazy(() =>
  import('./StoreLocationMapSection').then((m) => ({ default: m.StoreLocationMapSection }))
);

const formatCompactNumber = (num?: number) => {
  if (num === undefined || num === null || isNaN(num)) return '0';
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M';
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K';
  return num.toString();
};
import { getRetailPrice } from '../utils/pricing';
import { SeoHead } from './SeoHead';
import { buildHomepageSeo } from '../services/seoService';
import { getYouTubeEmbedUrl as buildYouTubeEmbedUrl } from '../utils/youtubeUrl';
import { getProductPath } from '../utils/productSlug';
import { YouTubeShortItem, YouTubeShortsDisplaySettings } from '../types';
import {
  DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS,
  subscribeVisibleYouTubeShorts,
  subscribeYouTubeShortsDisplaySettings,
  triggerAutoSyncIfDue,
} from '../services/youtubeShortsService';

const CATEGORIES = [
  'All', 
  'Combo & Sets',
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
const SKIN_TYPES = ['All', 'Oily', 'Dry', 'Sensitive', 'Combination', 'Acne-Prone'];

interface YouTubeShortCardProps {
  short: YouTubeShortItem;
  products: Product[];
  shouldMountEmbed: boolean;
  onQuickViewProduct: (product: Product) => void;
}

// Shoppable YouTube Short Card (module-level memoized component so parent re-renders never remount iframes)
const YouTubeShortCard: React.FC<YouTubeShortCardProps> = React.memo(({
  short,
  products,
  shouldMountEmbed,
  onQuickViewProduct,
}) => {
  const displayTitle = short.customTitle || short.title || 'YouTube Short';
  const taggedProducts = useMemo(() => {
    return (short.taggedProductIds || [])
      .map((pid) => products.find((p) => p.id === pid))
      .filter((p): p is Product => Boolean(p));
  }, [short.taggedProductIds, products]);

  const embedSrc = useMemo(
    () =>
      buildYouTubeEmbedUrl(short.videoId, {
        autoplay: true,
        mute: true,
        loop: true,
        controls: true,
        playsinline: true,
      }),
    [short.videoId]
  );

  return (
    <div className="bg-white rounded-2xl border border-pink-100 overflow-hidden shadow-xs hover:shadow-md transition flex flex-col justify-between p-3 space-y-3 h-full">
      {/* 9:16 Portrait YouTube Short Auto-Playing Muted Embed */}
      <div className="space-y-2.5">
        <div className="relative aspect-[9/16] rounded-xl overflow-hidden bg-slate-950">
          <img
            src={short.thumbnailUrl || `https://i.ytimg.com/vi/${short.videoId}/hqdefault.jpg`}
            alt={displayTitle}
            referrerPolicy="no-referrer"
            className="absolute inset-0 w-full h-full object-cover"
          />
          {shouldMountEmbed && (
            <iframe
              src={embedSrc}
              title={displayTitle}
              loading="lazy"
              className="relative z-10 w-full h-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
            />
          )}
        </div>

        <div className="px-0.5 space-y-1">
          <a
            href={short.videoUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-extrabold text-slate-900 hover:text-[#E91E8C] transition line-clamp-2 leading-snug block"
          >
            {displayTitle}
          </a>

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 font-semibold tabular-nums">
            <span>
              {formatCompactNumber(short.viewsCount)} views · {formatCompactNumber(short.likesCount)} likes
            </span>
            <a
              href={short.videoUrl}
              target="_blank"
              rel="noreferrer"
              className="text-[#E91E8C] font-bold hover:underline flex items-center gap-1 whitespace-nowrap shrink-0"
            >
              <span>YouTube</span>
              <ExternalLink size={11} />
            </a>
          </div>
        </div>
      </div>

      {/* Shop the Video — Tagged Store Products */}
      {taggedProducts.length > 0 && (
        <div className="pt-2 border-t border-pink-100/80 space-y-1.5">
          <span className="text-[10px] font-black uppercase tracking-wider text-slate-500 flex items-center gap-1 px-0.5">
            <ShoppingBag size={11} className="text-[#E91E8C]" />
            <span>Shop the Video</span>
          </span>
          <div className="space-y-1.5">
            {taggedProducts.slice(0, 2).map((prod) => (
              <button
                key={prod.id}
                type="button"
                onClick={() => onQuickViewProduct(prod)}
                className="w-full flex items-center gap-2.5 p-1.5 rounded-xl bg-[#fff8f5] hover:bg-pink-50 transition text-left cursor-pointer group"
              >
                <img
                  src={prod.image?.trim() || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'}
                  alt={prod.name}
                  referrerPolicy="no-referrer"
                  className="w-10 h-10 rounded-lg object-cover bg-white shrink-0"
                />
                <div className="flex-1 min-w-0">
                  <p className="text-[11px] font-bold text-slate-900 truncate group-hover:text-[#E91E8C] transition">
                    {prod.name}
                  </p>
                  <p className="text-[11px] font-black text-[#E91E8C] tabular-nums">
                    ৳{getRetailPrice(prod)}
                  </p>
                </div>
                <span className="px-2 py-1 rounded-lg bg-white text-[10px] font-black text-slate-800 group-hover:bg-[#E91E8C] group-hover:text-white transition whitespace-nowrap shrink-0">
                  Shop
                </span>
              </button>
            ))}
            {taggedProducts.length > 2 && (
              <button
                type="button"
                onClick={() => onQuickViewProduct(taggedProducts[2])}
                className="w-full text-left px-1 text-[10px] font-bold text-[#E91E8C] hover:underline cursor-pointer"
              >
                +{taggedProducts.length - 2} more product(s) featured
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
});

export const StoreCatalog: React.FC = () => {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { addToCart, setIsCartOpen, language, activeTranslations } = useCart();
  
  // Theme & Query state
  const [theme, setTheme] = useState<HomeThemeSettings>(themeService.getHomeTheme());
  const { data: products = [], isLoading } = useProducts();
  const { data: categories = CATEGORIES } = useCategories();
  const { data: brandsData } = useBrands();
  const { data: brandTaxonomies = [] } = useTaxonomies('brand');
  const [brandsMarqueePaused, setBrandsMarqueePaused] = useState(false);

  // Dynamic Homepage On-Page SEO metadata & rich Organization / WebSite schemas
  const homepageSeo = useMemo(() => buildHomepageSeo(), []);

  const [quickViewProduct, setQuickViewProduct] = useState<Product | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [selectedBrand, setSelectedBrand] = useState('All');
  const [selectedSkinType, setSelectedSkinType] = useState('All');
  const [brandSearchTerm, setBrandSearchTerm] = useState('');
  const [isBrandDrawerOpen, setIsBrandDrawerOpen] = useState(false);
  const [isSearchDropdownOpen, setIsSearchDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement>(null);

  // Close catalog search dropdown on click outside
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setIsSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Available brands list combining static catalog & active store products with case deduplication
  const availableBrands = useMemo(() => {
    return brandsData?.brands || getUniqueBrandList(products);
  }, [brandsData, products]);

  // Product counts per brand for badges (case-insensitive keys)
  const brandProductCounts = useMemo(() => {
    return brandsData?.counts || getBrandProductCounts(products);
  }, [brandsData, products]);

  // Filtered brands for brand modal/search
  const filteredBrandList = useMemo(() => {
    if (!brandSearchTerm.trim()) return availableBrands;
    const term = brandSearchTerm.trim().toLowerCase();
    return availableBrands.filter(b => b.toLowerCase().includes(term));
  }, [availableBrands, brandSearchTerm]);

  // Dynamic Featured Brands list for auto-slide marquee
  const featuredBrandsList = useMemo(() => {
    // 1. First get active brands with isFeatured === true from taxonomies
    const explicitlyFeatured = (brandTaxonomies || [])
      .filter((t) => t.type === 'brand' && t.isActive !== false && t.isFeatured)
      .sort((a, b) => (a.displayOrder || 99) - (b.displayOrder || 99));

    if (explicitlyFeatured.length > 0) {
      return explicitlyFeatured;
    }

    // 2. Fallback to top Korean cosmeceutical brands if none yet toggled
    const defaultFeaturedNames = [
      'COSRX', 'Beauty of Joseon', 'Anua', 'SKIN1004', 
      'SOME BY MI', 'AHC', 'rom&nd', 'The Ordinary', 
      'Medicube', "I'm From", 'Torriden', 'Round Lab'
    ];

    return defaultFeaturedNames.map((name, idx) => {
      const matched = (brandTaxonomies || []).find(
        (t) => t.name.toLowerCase() === name.toLowerCase()
      );
      if (matched) return matched;
      return {
        id: `feat-brand-${idx}`,
        type: 'brand' as const,
        name,
        slug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        displayOrder: idx + 1,
        isActive: true,
        isFeatured: true
      };
    });
  }, [brandTaxonomies]);

  // Duplicated array for seamless continuous marquee loop
  const marqueeDisplayBrands = useMemo(() => {
    if (featuredBrandsList.length === 0) return [];
    if (featuredBrandsList.length < 8) {
      return [...featuredBrandsList, ...featuredBrandsList, ...featuredBrandsList];
    }
    return [...featuredBrandsList, ...featuredBrandsList];
  }, [featuredBrandsList]);

  // Shipping calculator state
  const [calcWeight, setCalcWeight] = useState<number | ''>(1);
  const [calcResult, setCalcResult] = useState<number | null>(750);

  // Mobile viewport detection
  const [isMobile, setIsMobile] = useState<boolean>(typeof window !== 'undefined' ? window.innerWidth < 768 : false);

  // Touch swipe gesture refs for carousels
  const touchStartX = useRef<number | null>(null);
  const touchEndX = useRef<number | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    touchStartX.current = e.touches[0].clientX;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    touchEndX.current = e.touches[0].clientX;
  };

  const handleTouchEnd = (onSwipeLeft: () => void, onSwipeRight: () => void) => {
    if (!touchStartX.current || !touchEndX.current) return;
    const distance = touchStartX.current - touchEndX.current;
    if (distance > 35) {
      onSwipeLeft();
    } else if (distance < -35) {
      onSwipeRight();
    }
    touchStartX.current = null;
    touchEndX.current = null;
  };

  useEffect(() => {
    const handleResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  // Botanical Essentials Carousel State & Scroll Handlers
  const botanicalScrollRef = useRef<HTMLDivElement>(null);
  const [beCanScrollLeft, setBeCanScrollLeft] = useState(false);
  const [beCanScrollRight, setBeCanScrollRight] = useState(true);
  const [beAutoPlay, setBeAutoPlay] = useState(true);
  const [beIsHovered, setBeIsHovered] = useState(false);

  const checkBeScroll = () => {
    if (!botanicalScrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = botanicalScrollRef.current;
    setBeCanScrollLeft(scrollLeft > 15);
    setBeCanScrollRight(scrollLeft < scrollWidth - clientWidth - 15);
  };

  const scrollBotanical = (direction: 'left' | 'right') => {
    if (!botanicalScrollRef.current) return;
    const container = botanicalScrollRef.current;
    const firstCard = container.querySelector('.botanical-carousel-card') as HTMLElement | null;
    const cardStep = firstCard ? firstCard.offsetWidth + 16 : 240;
    const numCardsToScroll = window.innerWidth < 640 ? 1 : window.innerWidth < 1024 ? 2 : 3;
    const scrollAmount = cardStep * numCardsToScroll;

    if (direction === 'right') {
      if (container.scrollLeft >= container.scrollWidth - container.clientWidth - 20) {
        container.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: scrollAmount, behavior: 'smooth' });
      }
    } else {
      if (container.scrollLeft <= 20) {
        container.scrollTo({ left: container.scrollWidth, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: -scrollAmount, behavior: 'smooth' });
      }
    }
  };

  // Auto Slide & Live Synced YouTube Shorts state for Community Live
  const [clActiveIndex, setClActiveIndex] = useState(0);
  const [clAutoPlay, setClAutoPlay] = useState(true);
  const [clIsHovered, setClIsHovered] = useState(false);
  const [loadedShortIds, setLoadedShortIds] = useState<Record<string, boolean>>({});
  const [youtubeShorts, setYoutubeShorts] = useState<YouTubeShortItem[]>([]);
  const [youtubeShortsLoaded, setYoutubeShortsLoaded] = useState(false);
  const [youtubeShortsSettings, setYoutubeShortsSettings] = useState<YouTubeShortsDisplaySettings>(
    DEFAULT_YOUTUBE_SHORTS_DISPLAY_SETTINGS
  );
  const hasTriggeredAutoSyncRef = useRef(false);

  // Auto Slide & Carousel state for Shared Journey (Community Photos)
  const sjScrollRef = useRef<HTMLDivElement>(null);
  const [sjCanScrollLeft, setSjCanScrollLeft] = useState(false);
  const [sjCanScrollRight, setSjCanScrollRight] = useState(true);
  const [sjAutoPlay, setSjAutoPlay] = useState(true);
  const [sjIsHovered, setSjIsHovered] = useState(false);
  const [selectedLightboxPhoto, setSelectedLightboxPhoto] = useState<{ photo: CommunityPhotoItem; index: number } | null>(null);

  const checkSjScroll = () => {
    if (!sjScrollRef.current) return;
    const { scrollLeft, scrollWidth, clientWidth } = sjScrollRef.current;
    setSjCanScrollLeft(scrollLeft > 15);
    setSjCanScrollRight(scrollLeft < scrollWidth - clientWidth - 15);
  };

  const scrollSharedJourney = (direction: 'left' | 'right') => {
    if (!sjScrollRef.current) return;
    const container = sjScrollRef.current;
    const firstCard = container.querySelector('.sj-carousel-card') as HTMLElement | null;
    const cardStep = firstCard ? firstCard.offsetWidth + 16 : 280;
    const numCardsToScroll = window.innerWidth < 640 ? 1 : window.innerWidth < 1024 ? 2 : 3;
    const scrollAmount = cardStep * numCardsToScroll;

    const maxScroll = container.scrollWidth - container.clientWidth;
    if (direction === 'right' && container.scrollLeft >= maxScroll - 20) {
      container.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (direction === 'left' && container.scrollLeft <= 20) {
      container.scrollTo({ left: maxScroll, behavior: 'smooth' });
    } else {
      container.scrollBy({
        left: direction === 'left' ? -scrollAmount : scrollAmount,
        behavior: 'smooth'
      });
    }
    setTimeout(checkSjScroll, 350);
  };

  // Keyboard navigation for Lightbox
  useEffect(() => {
    if (!selectedLightboxPhoto) return;
    const photos = theme.sharedJourney?.photos || [];

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSelectedLightboxPhoto(null);
      } else if (e.key === 'ArrowRight') {
        setSelectedLightboxPhoto((prev) => {
          if (!prev || photos.length === 0) return null;
          const nextIdx = (prev.index + 1) % photos.length;
          return { photo: photos[nextIdx], index: nextIdx };
        });
      } else if (e.key === 'ArrowLeft') {
        setSelectedLightboxPhoto((prev) => {
          if (!prev || photos.length === 0) return null;
          const prevIdx = (prev.index - 1 + photos.length) % photos.length;
          return { photo: photos[prevIdx], index: prevIdx };
        });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedLightboxPhoto, theme.sharedJourney?.photos]);

  const hasTrackedItemListRef = useRef(false);

  useEffect(() => {
    // Subscribe to real-time theme updates
    const unsubscribeTheme = themeService.subscribe((data) => {
      setTheme(data);
    });
    return () => {
      unsubscribeTheme();
    };
  }, []);

  // Track view item list once products are loaded
  useEffect(() => {
    if (!hasTrackedItemListRef.current && products.length > 0) {
      hasTrackedItemListRef.current = true;
      analytics.trackViewItemList(products, 'Store Catalog Home');
    }
  }, [products]);

  // Subscribe to synced YouTube Channel Shorts & display settings
  useEffect(() => {
    const unsubShorts = subscribeVisibleYouTubeShorts(
      (list) => {
        setYoutubeShorts(list);
        setYoutubeShortsLoaded(true);
      },
      () => {
        setYoutubeShortsLoaded(true);
      }
    );
    const unsubSettings = subscribeYouTubeShortsDisplaySettings((settings) => {
      setYoutubeShortsSettings(settings);
      setClAutoPlay(settings.autoPlayCarousel !== false);
    });

    return () => {
      unsubShorts();
      unsubSettings();
    };
  }, []);

  // Trigger throttled background auto-sync ONLY for authenticated staff (avoids wasted calls from public visitors on static hosting)
  useEffect(() => {
    const isStaffUser = Boolean(
      profile?.role &&
        ['admin', 'super_admin', 'inventory_manager', 'hr', 'customer_support'].includes(profile.role)
    );
    if (!isStaffUser) return;
    if (hasTriggeredAutoSyncRef.current) return;
    if (!youtubeShortsSettings.autoSyncEnabled) return;
    hasTriggeredAutoSyncRef.current = true;
    triggerAutoSyncIfDue()
      .then((res) => {
        if (res.synced && Array.isArray(res.shorts) && res.shorts.length > 0) {
          setYoutubeShorts((prev) => {
            if (prev.length === 0) return res.shorts!.filter((s) => s.isVisible !== false && s.privacyStatus !== 'private');
            const existingIds = new Set(prev.map((p) => p.videoId));
            const merged = [...prev];
            for (const s of res.shorts!) {
              if (!existingIds.has(s.videoId) && s.isVisible !== false && s.privacyStatus !== 'private') {
                merged.push(s);
              }
            }
            return merged;
          });
        }
      })
      .catch(() => {});
  }, [profile?.role, youtubeShortsSettings.autoSyncEnabled]);

  const displayedYouTubeShorts = useMemo(() => {
    const maxCount = Math.max(1, Number(youtubeShortsSettings.maxDisplayCount || 12));
    return youtubeShorts.slice(0, maxCount);
  }, [youtubeShorts, youtubeShortsSettings.maxDisplayCount]);

  const clVisibleCount = isMobile ? 1 : Math.min(3, Math.max(1, displayedYouTubeShorts.length));
  const clMaxIndex = Math.max(0, displayedYouTubeShorts.length - clVisibleCount);

  useEffect(() => {
    if (clActiveIndex > clMaxIndex) {
      setClActiveIndex(0);
    }
  }, [clMaxIndex, clActiveIndex]);

  // Sticky-mount iframes once a Short enters the visible window so sliding never destroys or reloads them
  useEffect(() => {
    if (displayedYouTubeShorts.length === 0) return;
    const startIdx = Math.min(clActiveIndex, clMaxIndex);
    const visibleWindow = displayedYouTubeShorts.slice(startIdx, startIdx + clVisibleCount);
    const hasNew = visibleWindow.some((s) => !loadedShortIds[s.videoId]);
    if (!hasNew) return;
    setLoadedShortIds((prev) => {
      const next = { ...prev };
      for (const s of visibleWindow) {
        next[s.videoId] = true;
      }
      return next;
    });
  }, [displayedYouTubeShorts, clActiveIndex, clMaxIndex, clVisibleCount, loadedShortIds]);

  // Community Live Auto Slide Timer
  const clSlideIntervalSeconds = Math.max(
    2,
    Math.min(120, Math.round(Number(youtubeShortsSettings.carouselSlideIntervalSeconds || 6)))
  );

  useEffect(() => {
    if (!clAutoPlay || clIsHovered || clMaxIndex <= 0) return;

    const timer = setInterval(() => {
      setClActiveIndex((prev) => (prev >= clMaxIndex ? 0 : prev + 1));
    }, clSlideIntervalSeconds * 1000);

    return () => clearInterval(timer);
  }, [clAutoPlay, clIsHovered, clMaxIndex, clSlideIntervalSeconds]);

  // Shared Journey Carousel Scroll Listener
  useEffect(() => {
    const container = sjScrollRef.current;
    if (!container) return;
    checkSjScroll();
    container.addEventListener('scroll', checkSjScroll, { passive: true });
    window.addEventListener('resize', checkSjScroll);
    return () => {
      container.removeEventListener('scroll', checkSjScroll);
      window.removeEventListener('resize', checkSjScroll);
    };
  }, [theme.sharedJourney?.photos]);

  // Shared Journey Auto Slide Timer across all screen sizes
  useEffect(() => {
    const photosCount = theme.sharedJourney?.photos?.length || 0;
    if (!sjAutoPlay || sjIsHovered || photosCount <= 1) return;

    const timer = setInterval(() => {
      if (!sjScrollRef.current) return;
      const container = sjScrollRef.current;
      const maxScroll = container.scrollWidth - container.clientWidth;
      if (container.scrollLeft >= maxScroll - 25) {
        container.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        const firstCard = container.querySelector('.sj-carousel-card') as HTMLElement | null;
        const cardStep = firstCard ? firstCard.offsetWidth + 16 : 280;
        container.scrollBy({ left: cardStep, behavior: 'smooth' });
      }
      checkSjScroll();
    }, 3200);

    return () => clearInterval(timer);
  }, [sjAutoPlay, sjIsHovered, theme.sharedJourney?.photos?.length]);

  // Filter products based on search and selected brand, category, and skin type
  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return products.filter((p) => {
      const matchesSearch = !q || 
        (p.name && p.name.toLowerCase().includes(q)) || 
        (p.nameBN && p.nameBN.toLowerCase().includes(q)) || 
        (p.brand && p.brand.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.description && p.description.toLowerCase().includes(q)) ||
        (p.barcode && p.barcode.includes(q));

      const matchesCategory = selectedCategory === 'All' || 
        (p.category && p.category.toLowerCase() === selectedCategory.toLowerCase());

      const matchesBrand = selectedBrand === 'All' || 
        (p.brand && isSameBrand(p.brand, selectedBrand));

      const matchesSkinType = selectedSkinType === 'All' || 
        (p.skinTypes && p.skinTypes.some(s => s.toLowerCase() === selectedSkinType.toLowerCase()));

      return matchesSearch && matchesCategory && matchesBrand && matchesSkinType;
    });
  }, [products, searchQuery, selectedCategory, selectedBrand, selectedSkinType]);

  // All matching products for instant first-letter dropdown (name prefix matches prioritized)
  const dropdownSearchProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];

    const scored: Array<{ product: Product; rank: number }> = [];
    for (const p of products) {
      const name = (p.name || '').toLowerCase();
      const nameBN = (p.nameBN || '').toLowerCase();
      const brand = (p.brand || '').toLowerCase();
      const category = (p.category || '').toLowerCase();
      const barcode = (p.barcode || '').toLowerCase();

      let rank = -1;
      if (name.startsWith(q) || nameBN.startsWith(q)) {
        rank = 0;
      } else if (
        name.split(/[\s\-_/()]+/).some((w) => w.startsWith(q)) ||
        nameBN.split(/[\s\-_/()]+/).some((w) => w.startsWith(q))
      ) {
        rank = 1;
      } else if (name.includes(q) || nameBN.includes(q)) {
        rank = 2;
      } else if (brand.startsWith(q)) {
        rank = 3;
      } else if (brand.includes(q)) {
        rank = 4;
      } else if (category.includes(q) || barcode.includes(q)) {
        rank = 5;
      }

      if (rank !== -1) {
        scored.push({ product: p, rank });
      }
    }

    scored.sort((a, b) => {
      if (a.rank !== b.rank) return a.rank - b.rank;
      return (a.product.name || '').localeCompare(b.product.name || '');
    });

    return scored.map((entry) => entry.product);
  }, [products, searchQuery]);

  // Resolve products for Botanical Essentials Carousel
  const botanicalProducts = useMemo(() => {
    const selectedIds = theme.botanicalEssentials?.selectedProductIds || [];
    if (selectedIds.length > 0) {
      const explicit = selectedIds
        .map((id) => products.find((p) => p.id === id))
        .filter((p): p is Product => !!p);
      if (explicit.length > 0) return explicit;
    }
    // Fallback: take first 12 products
    return products.slice(0, 12);
  }, [theme.botanicalEssentials?.selectedProductIds, products]);

  useEffect(() => {
    checkBeScroll();
  }, [botanicalProducts]);

  // Botanical Essentials Smooth Auto Slide Timer
  useEffect(() => {
    if (!beAutoPlay || beIsHovered || botanicalProducts.length <= 1) return;
    if (!theme.botanicalEssentials?.enabled) return;

    const timer = setInterval(() => {
      if (!botanicalScrollRef.current) return;
      const container = botanicalScrollRef.current;
      const firstCard = container.querySelector('.botanical-carousel-card') as HTMLElement | null;
      const cardStep = firstCard ? firstCard.offsetWidth + 16 : 240;

      // When reaching near the end, loop smoothly back to start
      if (container.scrollLeft >= container.scrollWidth - container.clientWidth - 20) {
        container.scrollTo({ left: 0, behavior: 'smooth' });
      } else {
        container.scrollBy({ left: cardStep, behavior: 'smooth' });
      }
    }, 3500);

    return () => clearInterval(timer);
  }, [beAutoPlay, beIsHovered, botanicalProducts.length, theme.botanicalEssentials?.enabled]);

  const handleCalculateShipping = (e: React.FormEvent) => {
    e.preventDefault();
    const w = typeof calcWeight === 'number' ? calcWeight : 1;
    // Calculation logic: Base ৳500 + ৳250 per kg
    setCalcResult(Math.round(500 + w * 250));
  };

  // Helper: Render feature icon
  const renderFeatureIcon = (iconName: string, iconColorClass: string) => {
    switch (iconName) {
      case 'language':
        return <Globe size={20} className={iconColorClass} />;
      case 'storefront':
        return <Store size={20} className={iconColorClass} />;
      case 'speed':
        return <Zap size={20} className={iconColorClass} />;
      case 'verified':
        return <ShieldCheck size={20} className={iconColorClass} />;
      case 'request_quote':
        return <FileText size={20} className={iconColorClass} />;
      default:
        return <Sparkles size={20} className={iconColorClass} />;
    }
  };

  // SECTION 1: HERO BANNER
  const renderHeroSection = () => {
    const h = theme.hero;
    if (!h || !h.enabled) return null;

    const badgeText =
      !h.badgeText || h.badgeText === 'List in Your Store'
        ? 'Korean Skincare Catalog'
        : h.badgeText;

    const hasLegacyDropshipTitle =
      h.titleLine1 === 'Import Products' ||
      h.titleHighlight === 'List in Your Store' ||
      h.titleLine2 === 'Ship Globally';

    const titleLine1 = hasLegacyDropshipTitle ? 'Shop Korean' : h.titleLine1;
    const titleHighlight = hasLegacyDropshipTitle ? 'Skincare' : h.titleHighlight;
    const titleLine2 = hasLegacyDropshipTitle ? 'in Bangladesh' : h.titleLine2;

    const hasLegacyDropshipSubtitle =
      !h.subtitle ||
      /dropshipping|global markets|your store/i.test(h.subtitle);

    const subtitle = hasLegacyDropshipSubtitle
      ? 'Explore Korean cleansers, toners, serums, moisturizers, and sunscreens with product details, skin type filters, and Cash on Delivery across Bangladesh.'
      : h.subtitle;

    const primaryButtonText =
      !h.primaryButtonText || h.primaryButtonText === 'Get Started Free'
        ? 'Shop Skincare'
        : h.primaryButtonText;

    return (
      <div 
        key="hero" 
        className="relative w-full min-h-[480px] md:min-h-[560px] overflow-hidden bg-[#fbf2ed] bg-cover bg-center bg-no-repeat border-b border-pink-100 shadow-sm transition-all duration-500"
        style={{
          backgroundImage: h.backgroundImageUrl ? `url("${h.backgroundImageUrl}")` : undefined
        }}
      >
        {/* Soft, crisp gradient overlay to showcase the background image clearly */}
        <div className="absolute inset-0 bg-gradient-to-r from-white/75 via-white/30 to-transparent pointer-events-none z-0" />
        
        {/* Subtle ambient lighting glows */}
        <div className="absolute -top-24 -left-24 w-96 h-96 bg-pink-300/15 rounded-full blur-3xl pointer-events-none" />
        <div className="absolute -bottom-24 right-10 w-96 h-96 bg-purple-300/10 rounded-full blur-3xl pointer-events-none" />

        <div className="relative z-10 w-full max-w-[1720px] mx-auto px-4 sm:px-6 md:px-8 lg:px-12 py-10 md:py-16 lg:py-20">
          <div className="max-w-4xl space-y-3 sm:space-y-4 text-center lg:text-left">
            {badgeText && (
              <div className="inline-flex items-center gap-2 bg-gradient-to-r from-[#E91E8C]/15 via-pink-500/10 to-purple-500/10 text-[#E91E8C] text-xs sm:text-sm font-black uppercase tracking-wider px-4 py-1.5 rounded-full border border-[#E91E8C]/30 shadow-xs backdrop-blur-md">
                <Sparkles size={14} className="text-[#E91E8C] animate-pulse" />
                <span>{badgeText}</span>
              </div>
            )}

            {(titleLine1 || titleHighlight || titleLine2) && (
              <h1 className="text-3xl sm:text-5xl md:text-6xl lg:text-7xl font-serif font-black text-slate-900 leading-[1.1] tracking-tight">
                {titleLine1}{' '}
                {titleHighlight && (
                  <span className="bg-gradient-to-r from-[#E91E8C] via-[#FF4B91] to-purple-600 bg-clip-text text-transparent underline decoration-pink-300 decoration-wavy decoration-2">
                    {titleHighlight}
                  </span>
                )}{' '}
                {titleLine2}
              </h1>
            )}

            {subtitle && (
              <p className="text-slate-700 text-sm sm:text-base md:text-lg font-semibold leading-relaxed max-w-3xl mx-auto lg:mx-0 !mt-2 sm:!mt-2.5">
                {subtitle}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center lg:justify-start gap-4 !mt-4 sm:!mt-5">
              <Link
                to={h.primaryButtonLink || '/shop'}
                className="px-8 py-4 bg-gradient-to-r from-[#E91E8C] to-[#C2185B] hover:from-[#FF4B91] hover:to-[#E91E8C] text-white rounded-2xl text-xs sm:text-sm font-black transition-all shadow-xl shadow-[#E91E8C]/25 hover:shadow-pink-400/40 hover:scale-[1.02] active:scale-[0.98] flex items-center gap-2.5 cursor-pointer"
              >
                <span>{primaryButtonText}</span>
                <ArrowRight size={18} />
              </Link>

              <Link
                to={h.secondaryButtonLink || '/about-us'}
                className="px-7 py-4 bg-white/95 hover:bg-white text-slate-900 rounded-2xl text-xs sm:text-sm font-extrabold transition-all border border-pink-200 shadow-md hover:shadow-lg flex items-center gap-2 cursor-pointer backdrop-blur-md"
              >
                <span>{h.secondaryButtonText}</span>
              </Link>
            </div>

            {/* Storefront Highlights Grid */}
            <div className="pt-6 grid grid-cols-2 md:grid-cols-4 gap-3 sm:gap-4 text-left border-t border-pink-200/60 mt-6 sm:mt-7">
              <div className="p-3.5 sm:p-4 bg-white/80 backdrop-blur-md rounded-2xl border border-pink-100 shadow-xs hover:border-pink-300 transition">
                <ShieldCheck size={20} className="text-[#E91E8C] mb-1.5" />
                <h4 className="text-xs sm:text-sm font-black text-slate-900">Korean Skincare Catalog</h4>
                <p className="text-[10px] sm:text-xs text-slate-600 font-medium">Cleansers, Serums & Sunscreens</p>
              </div>

              <div className="p-3.5 sm:p-4 bg-white/80 backdrop-blur-md rounded-2xl border border-pink-100 shadow-xs hover:border-pink-300 transition">
                <Truck size={20} className="text-[#E91E8C] mb-1.5" />
                <h4 className="text-xs sm:text-sm font-black text-slate-900">Cash on Delivery</h4>
                <p className="text-[10px] sm:text-xs text-slate-600 font-medium">Delivery Across Bangladesh</p>
              </div>

              <div className="p-3.5 sm:p-4 bg-white/80 backdrop-blur-md rounded-2xl border border-pink-100 shadow-xs hover:border-pink-300 transition">
                <Sparkles size={20} className="text-[#E91E8C] mb-1.5" />
                <h4 className="text-xs sm:text-sm font-black text-slate-900">Korean Brands</h4>
                <p className="text-[10px] sm:text-xs text-slate-600 font-medium">COSRX, Anua, BOJ & More</p>
              </div>

              <div className="p-3.5 sm:p-4 bg-white/80 backdrop-blur-md rounded-2xl border border-pink-100 shadow-xs hover:border-pink-300 transition">
                <CheckCircle size={20} className="text-[#E91E8C] mb-1.5" />
                <h4 className="text-xs sm:text-sm font-black text-slate-900">Product Information</h4>
                <p className="text-[10px] sm:text-xs text-slate-600 font-medium">Ingredients & Skin Type Guide</p>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  };

// Minimalist Brand Logo Wordmark renderer when custom logo image is not uploaded
const BrandLogoWordmark: React.FC<{ brandName: string }> = ({ brandName }) => {
  const name = brandName.trim();
  const lower = name.toLowerCase();

  if (lower === 'cosrx') {
    return (
      <span className="font-sans font-black tracking-widest text-white text-base sm:text-xl md:text-2xl group-hover:text-pink-100 transition-colors">
        COSRX
      </span>
    );
  }
  if (lower === 'beauty of joseon') {
    return (
      <span className="font-serif tracking-widest text-white text-xs sm:text-base md:text-lg font-bold uppercase group-hover:text-pink-100 transition-colors">
        Beauty of Joseon
      </span>
    );
  }
  if (lower === 'anua') {
    return (
      <span className="font-sans font-extrabold tracking-tight text-white text-base sm:text-xl md:text-2xl lowercase group-hover:text-pink-100 transition-colors">
        anua
      </span>
    );
  }
  if (lower === 'skin1004') {
    return (
      <span className="font-sans font-black tracking-wider text-white text-sm sm:text-lg md:text-xl group-hover:text-pink-100 transition-colors">
        SKIN<span className="text-amber-300 font-black">1004</span>
      </span>
    );
  }
  if (lower === 'some by mi') {
    return (
      <span className="font-sans font-black tracking-wider text-white text-xs sm:text-base md:text-lg uppercase group-hover:text-pink-100 transition-colors">
        SOME BY MI
      </span>
    );
  }
  if (lower === 'ahc') {
    return (
      <span className="font-serif font-black tracking-widest text-white text-base sm:text-xl md:text-2xl uppercase group-hover:text-pink-100 transition-colors">
        A H C
      </span>
    );
  }
  if (lower === 'rom&nd' || lower === 'romand') {
    return (
      <span className="font-sans font-black tracking-tight text-white text-sm sm:text-lg md:text-xl lowercase group-hover:text-pink-100 transition-colors">
        rom&nd
      </span>
    );
  }
  if (lower === 'the ordinary') {
    return (
      <span className="font-sans font-semibold tracking-tight text-white text-xs sm:text-base md:text-lg group-hover:text-pink-100 transition-colors">
        The Ordinary.
      </span>
    );
  }
  if (lower === 'medicube') {
    return (
      <span className="font-sans font-bold tracking-tight text-white text-sm sm:text-lg md:text-xl lowercase group-hover:text-pink-100 transition-colors">
        medicube
      </span>
    );
  }
  if (lower === "i'm from" || lower === 'im from') {
    return (
      <span className="font-serif italic font-bold tracking-wide text-white text-sm sm:text-lg md:text-xl group-hover:text-pink-100 transition-colors">
        I'm from
      </span>
    );
  }
  if (lower === 'round lab') {
    return (
      <span className="font-sans font-black tracking-widest text-white text-xs sm:text-base md:text-lg uppercase group-hover:text-pink-100 transition-colors">
        ROUND LAB
      </span>
    );
  }
  if (lower === 'torriden') {
    return (
      <span className="font-sans font-bold tracking-wide text-white text-sm sm:text-lg md:text-xl group-hover:text-pink-100 transition-colors">
        Torriden
      </span>
    );
  }
  if (lower === 'laneige') {
    return (
      <span className="font-serif font-bold tracking-widest text-white text-xs sm:text-base md:text-lg uppercase group-hover:text-pink-100 transition-colors">
        LANEIGE
      </span>
    );
  }
  if (lower === 'haruharu wonder') {
    return (
      <span className="font-sans font-black tracking-tight text-white text-xs sm:text-base md:text-lg group-hover:text-pink-100 transition-colors">
        haruharu WONDER
      </span>
    );
  }
  if (lower === 'tirtir') {
    return (
      <span className="font-sans font-black tracking-widest text-white text-sm sm:text-lg md:text-xl uppercase group-hover:text-pink-100 transition-colors">
        TIRTIR
      </span>
    );
  }

  return (
    <span className="font-serif font-black tracking-wider text-white text-xs sm:text-base md:text-lg uppercase group-hover:text-pink-100 transition-colors whitespace-nowrap">
      {name}
    </span>
  );
};

  // SECTION 2: FEATURED BRANDS AUTO-SLIDE LOGO MARQUEE (UNIFIED BRAND RIBBON)
  const renderFeatureIconsSection = () => {
    const fi = theme.featureIcons;
    if (fi && fi.enabled === false) return null;

    return (
      <div 
        key="featureIcons" 
        className="w-full bg-gradient-to-r from-[#E91E8C] via-[#F02A92] to-[#C2185B] py-4 sm:py-5 md:py-6 px-3 sm:px-6 rounded-none shadow-md shadow-pink-500/20 relative overflow-hidden select-none border-b border-pink-400/30"
      >
        {/* Soft edge gradient fade masks matching brand ribbon color */}
        <div className="pointer-events-none absolute left-0 top-0 bottom-0 w-12 sm:w-28 bg-gradient-to-r from-[#E91E8C] via-[#E91E8C]/80 to-transparent z-10" />
        <div className="pointer-events-none absolute right-0 top-0 bottom-0 w-12 sm:w-28 bg-gradient-to-l from-[#C2185B] via-[#C2185B]/80 to-transparent z-10" />

        {/* Auto Slide Marquee Strip of ONLY Brand Logos */}
        <div 
          className="relative w-full overflow-hidden"
          onMouseEnter={() => setBrandsMarqueePaused(true)}
          onMouseLeave={() => setBrandsMarqueePaused(false)}
        >
          <div 
            className={`flex items-center gap-6 sm:gap-10 md:gap-12 ${
              brandsMarqueePaused ? 'animate-marquee-paused' : 'animate-marquee-smooth'
            }`}
          >
            {marqueeDisplayBrands.map((brand, idx) => (
              <button
                key={`${brand.id || brand.name}-${idx}`}
                type="button"
                onClick={() => navigate(`/shop?brand=${encodeURIComponent(brand.name)}`)}
                title={brand.name}
                aria-label={brand.name}
                className="group flex items-center justify-center h-14 sm:h-16 md:h-18 px-6 sm:px-9 rounded-xl bg-transparent hover:bg-white/15 transition-all duration-300 cursor-pointer shrink-0 active:scale-95 border-0 shadow-none"
              >
                {brand.image ? (
                  <img
                    src={brand.image}
                    alt={brand.name}
                    className="max-h-10 sm:max-h-12 md:max-h-14 max-w-[150px] sm:max-w-[190px] md:max-w-[220px] object-contain drop-shadow-[0_2px_4px_rgba(0,0,0,0.22)] opacity-95 group-hover:opacity-100 group-hover:scale-105 transition-all duration-300"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <BrandLogoWordmark brandName={brand.name} />
                )}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // SECTION 3: FOUNDER STORY
  const renderFounderStorySection = () => {
    const fs = theme.founderStory;
    if (!fs || !fs.enabled) return null;

    return (
      <div key="founderStory" className="bg-[#fbf2ed] p-8 md:p-12 rounded-[32px] border border-pink-100 shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 relative">
            <div className="aspect-[4/5] rounded-3xl overflow-hidden shadow-lg border border-pink-100">
              <img
                src={fs.founderImageUrl || 'https://images.unsplash.com/photo-1573496359142-b8d87734a5a2?w=800&auto=format&fit=crop'}
                alt="Founders Story"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>
            {fs.estYear && (
              <div className="absolute top-4 left-4 bg-white/90 backdrop-blur-sm px-3.5 py-1.5 rounded-full text-xs font-black text-[#E91E8C] border border-pink-100 shadow-sm">
                {fs.estYear}
              </div>
            )}
          </div>

          <div className="lg:col-span-7 space-y-4">
            <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
              {fs.subtitle}
            </span>
            <h2 className="text-2xl sm:text-3xl font-serif font-black text-slate-900 leading-tight">
              {fs.title}
            </h2>
            <blockquote className="text-sm font-serif italic text-slate-700 border-l-2 border-[#E91E8C] pl-4 py-1 leading-relaxed">
              {fs.quote}
            </blockquote>
            <p className="text-xs text-slate-600 font-medium leading-relaxed">
              {fs.body}
            </p>
            {fs.councilLabel && (
              <span className="inline-block text-[10px] font-extrabold text-slate-400 uppercase tracking-widest pt-2">
                {fs.councilLabel}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  // SECTION 4: BOTANICAL ESSENTIALS
  const renderBotanicalEssentialsSection = () => {
    const be = theme.botanicalEssentials;
    if (!be || !be.enabled) return null;

    return (
      <div key="botanicalEssentials" className="space-y-4 sm:space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-pink-100 pb-3">
          <div>
            <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
              {be.subtitle}
            </span>
            <h2 className="text-2xl font-serif font-black text-slate-900">
              {be.title}
            </h2>
          </div>

          <div className="flex items-center gap-3">
            {/* Auto slide play/pause toggle indicator */}
            <button
              type="button"
              onClick={() => setBeAutoPlay((prev) => !prev)}
              title={beAutoPlay ? 'Auto-slide সক্রিয় (ক্লিক করে পজ করুন)' : 'Auto-slide পজ করা (ক্লিক করে চালু করুন)'}
              className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer border border-pink-100 bg-pink-50/60 hover:bg-pink-100/70"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${beAutoPlay && !beIsHovered ? 'bg-[#E91E8C] animate-pulse' : 'bg-slate-300'}`} />
              <span className={beAutoPlay ? 'text-[#E91E8C]' : 'text-slate-500'}>
                {beAutoPlay ? (beIsHovered ? 'Paused (Hover)' : 'Auto') : 'Manual'}
              </span>
            </button>

            {/* Carousel Navigation Arrows in Header */}
            <div className="flex items-center gap-1.5 bg-pink-50/80 p-1 rounded-xl border border-pink-100">
              <button
                type="button"
                onClick={() => scrollBotanical('left')}
                disabled={!beCanScrollLeft}
                aria-label="Previous products"
                className={`p-1.5 rounded-lg text-slate-700 transition cursor-pointer ${
                  !beCanScrollLeft ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white hover:text-[#E91E8C] shadow-2xs active:scale-95'
                }`}
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => scrollBotanical('right')}
                disabled={!beCanScrollRight}
                aria-label="Next products"
                className={`p-1.5 rounded-lg text-slate-700 transition cursor-pointer ${
                  !beCanScrollRight ? 'opacity-30 cursor-not-allowed' : 'hover:bg-white hover:text-[#E91E8C] shadow-2xs active:scale-95'
                }`}
              >
                <ChevronRight size={16} />
              </button>
            </div>

            <Link to="/shop" className="text-xs font-extrabold text-[#E91E8C] hover:underline flex items-center gap-1">
              <span>View Full Collection</span>
              <ChevronRight size={14} />
            </Link>
          </div>
        </div>

        {/* Botanical Essentials Carousel Track (All Display Sizes) */}
        <div
          className="relative group/botanical"
          onMouseEnter={() => setBeIsHovered(true)}
          onMouseLeave={() => setBeIsHovered(false)}
          onTouchStart={() => setBeIsHovered(true)}
          onTouchEnd={() => setBeIsHovered(false)}
        >
          {/* Floating Left Arrow (Tablet & Desktop) */}
          <button
            type="button"
            onClick={() => scrollBotanical('left')}
            disabled={!beCanScrollLeft}
            aria-label="Scroll left"
            className={`hidden md:flex absolute -left-4 lg:-left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-xl border border-pink-100 items-center justify-center text-slate-700 transition-all duration-200 cursor-pointer ${
              !beCanScrollLeft
                ? 'opacity-0 pointer-events-none'
                : 'opacity-0 group-hover/botanical:opacity-100 hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] hover:scale-110 active:scale-95'
            }`}
          >
            <ChevronLeft size={22} />
          </button>

          {/* Floating Right Arrow (Tablet & Desktop) */}
          <button
            type="button"
            onClick={() => scrollBotanical('right')}
            disabled={!beCanScrollRight}
            aria-label="Scroll right"
            className={`hidden md:flex absolute -right-4 lg:-right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-xl border border-pink-100 items-center justify-center text-slate-700 transition-all duration-200 cursor-pointer ${
              !beCanScrollRight
                ? 'opacity-0 pointer-events-none'
                : 'opacity-0 group-hover/botanical:opacity-100 hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] hover:scale-110 active:scale-95'
            }`}
          >
            <ChevronRight size={22} />
          </button>

          {/* Scrollable Container for All Screen Sizes */}
          <div
            ref={botanicalScrollRef}
            onScroll={checkBeScroll}
            className="flex gap-3 sm:gap-4 md:gap-5 overflow-x-auto scrollbar-none snap-x snap-mandatory scroll-smooth pb-4 pt-1 px-1 -mx-1"
            style={{ scrollbarWidth: 'none', msOverflowStyle: 'none' }}
          >
            {botanicalProducts.map((prod) => (
              <div
                key={prod.id}
                className="botanical-carousel-card w-[65vw] xs:w-[210px] sm:w-[230px] md:w-[240px] lg:w-[260px] xl:w-[270px] shrink-0 snap-start flex flex-col"
              >
                <ProductCard
                  product={prod}
                  onQuickView={(p) => navigate(getProductPath(p))}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  // SECTION 5: QUALITY ASSURANCE
  const renderQualityAssuranceSection = () => {
    const qa = theme.qualityAssurance;
    if (!qa || !qa.enabled) return null;

    return (
      <div key="qualityAssurance" className="bg-white p-8 md:p-12 rounded-[32px] border border-pink-100 shadow-sm space-y-8">
        <div className="max-w-2xl space-y-2">
          <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
            {qa.subtitle}
          </span>
          <h2 className="text-2xl sm:text-3xl font-serif font-black text-slate-900">
            {qa.title}
          </h2>
          <p className="text-xs text-slate-600 font-medium leading-relaxed">
            {qa.description}
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-6">
            {qa.features.map((f) => (
              <div key={f.id} className="flex items-start gap-4 p-4 bg-pink-50/20 rounded-2xl border border-pink-100/50">
                <span className="text-2xl font-serif font-black text-[#E91E8C]">
                  {f.numberStr}
                </span>
                <div>
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">{f.title}</h4>
                  <p className="text-[11px] text-slate-600 mt-1 font-medium leading-relaxed">{f.desc}</p>
                </div>
              </div>
            ))}
          </div>

          <div className="lg:col-span-6 relative">
            <div className="aspect-[4/3] rounded-3xl overflow-hidden shadow-lg border border-pink-100">
              <img
                src={qa.mainImageUrl || 'https://images.unsplash.com/photo-1586528116311-ad8dd3c8310d?w=800&auto=format&fit=crop'}
                alt="Logistics QA"
                className="w-full h-full object-cover"
                referrerPolicy="no-referrer"
              />
            </div>

            {qa.opsNoteQuote && (
              <div className="absolute bottom-4 left-4 right-4 bg-white/95 backdrop-blur-md p-4 rounded-2xl border border-pink-100 shadow-lg text-xs space-y-1">
                <span className="font-extrabold text-[#E91E8C] text-[10px] uppercase tracking-wider block">
                  {qa.opsNoteTitle || 'Operations Note'}
                </span>
                <p className="italic text-slate-700 font-serif">
                  {qa.opsNoteQuote}
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    );
  };

  // SECTION 6: VALIDATED FORMULATIONS (PRECISION SCIENCE)
  const renderValidatedFormulationsSection = () => {
    const vf = theme.validatedFormulations;
    if (!vf || !vf.enabled) return null;

    const hasActiveFilters = searchQuery.trim() || selectedCategory !== 'All' || selectedBrand !== 'All' || selectedSkinType !== 'All';

    const clearAllFilters = () => {
      setSearchQuery('');
      setSelectedCategory('All');
      setSelectedBrand('All');
      setSelectedSkinType('All');
      setBrandSearchTerm('');
    };

    const POPULAR_BRANDS_SHORTCUTS = [
      'All',
      'Anua',
      'COSRX',
      'SKIN1004',
      'Beauty of Joseon',
      'Atomy',
      'Medicube',
      'Care:Nel',
      'MISSHA',
      'AXIS-Y',
      'iUNIK',
      '3W Clinic',
      'SOME BY MI'
    ];

    return (
      <div key="validatedFormulations" className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2 border-b border-pink-100 pb-3">
          <div>
            <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
              {vf.subtitle}
            </span>
            <h2 className="text-2xl font-serif font-black text-slate-900">
              {vf.title}
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <span className="text-xs font-bold text-gray-500 bg-pink-50 px-3 py-1 rounded-full border border-pink-100">
              {filteredProducts.length} {filteredProducts.length === 1 ? 'Product' : 'Products'} Found
            </span>
          </div>
        </div>

        {/* Main Catalog Search & Filter Controls Bar */}
        <div className="bg-white p-4 rounded-2xl border border-pink-100 shadow-sm space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-center">
            
            {/* Text-Only Search Input with Instant Live Dropdown */}
            <div ref={searchContainerRef} className="relative md:col-span-4">
              <Search size={16} className="absolute left-3 top-2.5 text-pink-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setSearchQuery(val);
                  setIsSearchDropdownOpen(val.trim().length > 0);
                }}
                onFocus={() => {
                  if (searchQuery.trim().length > 0) setIsSearchDropdownOpen(true);
                }}
                placeholder="Search by product name, brand, barcode..."
                className="w-full bg-pink-50/10 border border-pink-100 rounded-xl pl-9 pr-9 py-2 text-xs outline-none focus:border-[#E91E8C]"
              />
              {searchQuery && (
                <div className="absolute right-2 top-1.5 flex items-center">
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      setIsSearchDropdownOpen(false);
                    }}
                    className="p-1 text-gray-400 hover:text-pink-600 cursor-pointer"
                    aria-label="Clear search"
                  >
                    <X size={14} />
                  </button>
                </div>
              )}

              {/* Live Search Autocomplete Dropdown — Shows ALL Matching Products */}
              {isSearchDropdownOpen && searchQuery.trim() !== '' && (
                <div className="absolute top-full left-0 right-0 mt-2 bg-white rounded-2xl shadow-xl border border-rose-100 overflow-hidden z-50 animate-fadeIn">
                  <div className="px-3.5 py-2 bg-rose-50/60 border-b border-rose-100 flex items-center justify-between text-xs text-rose-700 font-semibold">
                    <span>Matching Products ({dropdownSearchProducts.length})</span>
                    <span className="text-[10px] text-slate-400 font-medium">Click to view product</span>
                  </div>

                  {dropdownSearchProducts.length > 0 ? (
                    <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
                      {dropdownSearchProducts.map((product) => (
                        <div
                          key={product.id}
                          onClick={() => {
                            setIsSearchDropdownOpen(false);
                            navigate(getProductPath(product));
                          }}
                          className="p-2.5 hover:bg-rose-50/50 cursor-pointer transition-colors flex items-center gap-3 group"
                        >
                          <img
                            src={product.image || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=200'}
                            alt={product.name}
                            className="w-10 h-10 object-cover rounded-lg bg-slate-100 border border-slate-200 shrink-0"
                          />
                          <div className="flex-1 min-w-0">
                            <span className="text-[9px] font-bold text-rose-600 uppercase bg-rose-50 px-1 py-0.2 rounded border border-rose-100">
                              {product.brand}
                            </span>
                            <h5 className="text-xs font-bold text-slate-800 truncate group-hover:text-rose-600 transition-colors">
                              {product.name}
                            </h5>
                            <div className="flex items-center gap-2 mt-0.5">
                              <span className="text-xs font-black text-rose-600">
                                ৳{getRetailPrice(product).toLocaleString()}
                              </span>
                              <span className={`text-[9px] font-medium px-1 py-0.2 rounded ${
                                product.stock > 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                              }`}>
                                {product.stock > 0 ? `${product.stock} in stock` : 'Out of Stock'}
                              </span>
                            </div>
                          </div>
                          <Eye size={14} className="text-slate-300 group-hover:text-rose-500 shrink-0 transition-colors" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="p-4 text-center text-xs text-slate-500">
                      No products found matching "{searchQuery}"
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Category Filter Select */}
            <div className="md:col-span-3 flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-gray-500 whitespace-nowrap">Category:</span>
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="w-full bg-pink-50/20 border border-pink-100 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#E91E8C] cursor-pointer"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat === 'All' ? 'All Categories' : cat}
                  </option>
                ))}
              </select>
            </div>

            {/* Brand Filter Selector Button */}
            <div className="md:col-span-3 flex items-center gap-1.5">
              <span className="text-[11px] font-bold text-gray-500 whitespace-nowrap">Brand:</span>
              <button
                type="button"
                onClick={() => setIsBrandDrawerOpen(!isBrandDrawerOpen)}
                className={`w-full flex items-center justify-between px-3 py-2 rounded-xl text-xs font-extrabold border transition cursor-pointer ${
                  selectedBrand !== 'All'
                    ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                    : 'bg-pink-50/20 text-slate-800 border-pink-100 hover:border-pink-300'
                }`}
              >
                <div className="flex items-center gap-1.5 truncate">
                  <Tag size={13} />
                  <span className="truncate">{selectedBrand === 'All' ? 'All Brands (60+)' : selectedBrand}</span>
                </div>
                <ChevronRight size={14} className={`transform transition ${isBrandDrawerOpen ? 'rotate-90' : ''}`} />
              </button>
            </div>

            {/* Skin Type Select */}
            <div className="md:col-span-2 flex items-center gap-1.5">
              <select
                value={selectedSkinType}
                onChange={(e) => setSelectedSkinType(e.target.value)}
                className="w-full bg-pink-50/20 border border-pink-100 rounded-xl px-2.5 py-2 text-xs font-semibold text-slate-800 outline-none focus:border-[#E91E8C] cursor-pointer"
              >
                {SKIN_TYPES.map((st) => (
                  <option key={st} value={st}>
                    {st === 'All' ? 'All Skin Types' : `${st} Skin`}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Quick Brand Shortcut Pills Bar */}
          <div className="pt-2 border-t border-pink-50/60 flex items-center gap-2 overflow-x-auto no-scrollbar py-1">
            <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider whitespace-nowrap flex items-center gap-1">
              <Filter size={11} className="text-[#E91E8C]" />
              <span>Top Brands:</span>
            </span>
            {POPULAR_BRANDS_SHORTCUTS.map((bName) => {
              const count = bName === 'All' ? products.length : (brandProductCounts[bName.toLowerCase()] || 0);
              const isActive = bName === 'All' ? selectedBrand === 'All' : isSameBrand(selectedBrand, bName);
              return (
                <button
                  key={bName}
                  type="button"
                  onClick={() => setSelectedBrand(bName)}
                  className={`px-3 py-1 rounded-full text-[10px] font-bold whitespace-nowrap transition cursor-pointer flex items-center gap-1 ${
                    isActive
                      ? 'bg-[#E91E8C] text-white shadow-xs'
                      : 'bg-pink-50/40 text-gray-700 border border-pink-100/60 hover:border-pink-300 hover:text-[#E91E8C]'
                  }`}
                >
                  <span>{bName === 'All' ? 'All Brands' : bName}</span>
                  {count > 0 && (
                    <span className={`px-1.5 py-0.2 rounded-full text-[9px] font-extrabold ${isActive ? 'bg-white/20 text-white' : 'bg-pink-100 text-pink-700'}`}>
                      {count}
                    </span>
                  )}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => setIsBrandDrawerOpen(!isBrandDrawerOpen)}
              className="px-3 py-1 rounded-full text-[10px] font-black text-[#E91E8C] bg-pink-100/50 hover:bg-pink-100 whitespace-nowrap transition cursor-pointer"
            >
              {isBrandDrawerOpen ? 'Close Brand List ✕' : 'View All Brands (60+) →'}
            </button>
          </div>

          {/* Expandable Full Brand Selector Drawer */}
          {isBrandDrawerOpen && (
            <div className="bg-pink-50/20 p-4 rounded-2xl border border-pink-200/80 space-y-3 animate-fadeIn">
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-2 border-b border-pink-200/50 pb-2">
                <div className="flex items-center gap-2">
                  <Tag size={15} className="text-[#E91E8C]" />
                  <h4 className="text-xs font-black text-slate-900 uppercase tracking-wider">
                    Filter by Brand ({filteredBrandList.length} Korean Brands)
                  </h4>
                </div>

                <div className="relative w-full sm:w-64">
                  <Search size={14} className="absolute left-2.5 top-2 text-pink-400" />
                  <input
                    type="text"
                    value={brandSearchTerm}
                    onChange={(e) => setBrandSearchTerm(e.target.value)}
                    placeholder="Search 60+ Korean brand names..."
                    className="w-full bg-white border border-pink-200 rounded-lg pl-8 pr-3 py-1 text-xs outline-none focus:border-[#E91E8C]"
                  />
                  {brandSearchTerm && (
                    <button
                      type="button"
                      onClick={() => setBrandSearchTerm('')}
                      className="absolute right-2 top-1.5 text-gray-400 hover:text-pink-600"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>
              </div>

              {/* Brands Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-2 max-h-60 overflow-y-auto pr-1">
                <button
                  type="button"
                  onClick={() => {
                    setSelectedBrand('All');
                    setIsBrandDrawerOpen(false);
                  }}
                  className={`p-2 rounded-xl text-xs font-bold text-left transition border cursor-pointer flex items-center justify-between ${
                    selectedBrand === 'All'
                      ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                      : 'bg-white text-gray-800 border-pink-100 hover:border-pink-300'
                  }`}
                >
                  <span>All Brands</span>
                  <span className={`text-[10px] px-1.5 py-0.5 rounded-md ${selectedBrand === 'All' ? 'bg-white/20 text-white' : 'bg-pink-50 text-pink-600'}`}>
                    {products.length}
                  </span>
                </button>

                {filteredBrandList.map((brandName) => {
                  const pCount = brandProductCounts[brandName.toLowerCase()] || 0;
                  const isSelected = selectedBrand.toLowerCase() === brandName.toLowerCase();
                  return (
                    <button
                      key={brandName}
                      type="button"
                      onClick={() => {
                        setSelectedBrand(brandName);
                        setIsBrandDrawerOpen(false);
                      }}
                      className={`p-2 rounded-xl text-xs font-bold text-left transition border cursor-pointer flex items-center justify-between ${
                        isSelected
                          ? 'bg-[#E91E8C] text-white border-[#E91E8C]'
                          : 'bg-white text-gray-800 border-pink-100 hover:border-pink-300'
                      }`}
                    >
                      <span className="truncate mr-1">{brandName}</span>
                      {pCount > 0 && (
                        <span className={`text-[9px] px-1.5 py-0.5 rounded-md font-mono ${isSelected ? 'bg-white/20 text-white' : 'bg-pink-50 text-pink-700 font-bold'}`}>
                          {pCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Active Filters Pills & Clear Button */}
          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-pink-100/80 text-xs">
              <span className="text-[10px] font-black text-gray-400 uppercase tracking-wider">Active Filters:</span>

              {selectedBrand !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#E91E8C] text-white text-[10px] font-bold">
                  Brand: {selectedBrand}
                  <button type="button" onClick={() => setSelectedBrand('All')} className="hover:text-pink-200 cursor-pointer">
                    <X size={12} />
                  </button>
                </span>
              )}

              {selectedCategory !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-800 text-white text-[10px] font-bold">
                  Category: {selectedCategory}
                  <button type="button" onClick={() => setSelectedCategory('All')} className="hover:text-pink-200 cursor-pointer">
                    <X size={12} />
                  </button>
                </span>
              )}

              {selectedSkinType !== 'All' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-pink-600 text-white text-[10px] font-bold">
                  Skin: {selectedSkinType}
                  <button type="button" onClick={() => setSelectedSkinType('All')} className="hover:text-pink-200 cursor-pointer">
                    <X size={12} />
                  </button>
                </span>
              )}

              {searchQuery.trim() && (
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-amber-500 text-white text-[10px] font-bold">
                  Search: "{searchQuery}"
                  <button type="button" onClick={() => setSearchQuery('')} className="hover:text-amber-200 cursor-pointer">
                    <X size={12} />
                  </button>
                </span>
              )}

              <button
                type="button"
                onClick={clearAllFilters}
                className="text-[10px] font-black text-[#E91E8C] hover:underline cursor-pointer ml-auto flex items-center gap-1"
              >
                <RefreshCw size={11} />
                <span>Reset All Filters</span>
              </button>
            </div>
          )}
        </div>

        {/* Products Grid or Empty State */}
        {filteredProducts.length > 0 ? (
          <div className="grid grid-cols-2 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6 gap-3 sm:gap-4 md:gap-5">
            {filteredProducts.map((prod) => (
              <ProductCard
                key={prod.id}
                product={prod}
                onQuickView={(p) => setQuickViewProduct(p)}
              />
            ))}
          </div>
        ) : (
          <div className="bg-white p-12 rounded-3xl border border-pink-100 text-center space-y-4">
            <div className="w-16 h-16 bg-pink-50 rounded-full flex items-center justify-center mx-auto text-[#E91E8C]">
              <Search size={28} />
            </div>
            <div>
              <h3 className="text-base font-bold text-gray-900">No Products Found</h3>
              <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                We couldn't find any items matching your selected brand or category filters.
              </p>
            </div>
            <button
              type="button"
              onClick={clearAllFilters}
              className="px-5 py-2.5 bg-[#E91E8C] text-white font-bold text-xs rounded-xl shadow-sm hover:bg-[#FF4B91] transition cursor-pointer inline-flex items-center gap-1.5"
            >
              <RefreshCw size={14} />
              <span>Reset All Filters</span>
            </button>
          </div>
        )}
      </div>
    );
  };

  // SECTION 7: SHARED JOURNEY (COMMUNITY PHOTOS) - SMOOTH CAROUSEL & LIGHTBOX
  const renderSharedJourneySection = () => {
    const sj = theme.sharedJourney;
    if (!sj || !sj.enabled) return null;

    const photos = sj.photos || [];
    if (photos.length === 0) return null;

    return (
      <div 
        key="sharedJourney" 
        className="bg-[#fbf2ed] p-5 md:p-10 rounded-[32px] border border-pink-100 shadow-sm space-y-6 relative overflow-hidden select-none"
        onMouseEnter={() => setSjIsHovered(true)}
        onMouseLeave={() => setSjIsHovered(false)}
      >
        {/* Header with Title and Auto-Slide Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pink-100/80 pb-4">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
                {sj.subtitle}
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-pink-100/80 border border-pink-200 text-[10px] font-extrabold text-[#E91E8C]">
                <span className={`w-2 h-2 rounded-full ${sjAutoPlay && !sjIsHovered ? 'bg-[#E91E8C] animate-pulse' : 'bg-slate-400'}`} />
                <span>{sjAutoPlay ? (sjIsHovered ? 'Paused (Hover)' : 'Auto Sliding') : 'Slide Paused'}</span>
              </span>
            </div>
            <h2 className="text-2xl sm:text-3xl font-serif font-black text-slate-900">
              {sj.title}
            </h2>
          </div>

          <div className="flex items-center gap-3 self-end sm:self-center">
            {/* Play/Pause Auto-Slide Toggle */}
            <button
              type="button"
              onClick={() => setSjAutoPlay(!sjAutoPlay)}
              className="p-2.5 rounded-xl bg-white border border-pink-200 text-[#E91E8C] hover:bg-pink-50 transition shadow-xs cursor-pointer flex items-center gap-1.5 text-xs font-bold"
              title={sjAutoPlay ? "Pause Auto Slide" : "Start Auto Slide"}
            >
              {sjAutoPlay ? <Pause size={14} /> : <Play size={14} />}
              <span className="hidden md:inline">{sjAutoPlay ? "Pause" : "Auto Play"}</span>
            </button>

            {/* Navigation Arrows in Header */}
            <div className="flex items-center gap-1.5 bg-white p-1 rounded-2xl border border-pink-200 shadow-xs">
              <button
                type="button"
                onClick={() => scrollSharedJourney('left')}
                className={`p-2 rounded-xl text-slate-700 hover:text-[#E91E8C] hover:bg-pink-50 transition cursor-pointer ${!sjCanScrollLeft ? 'opacity-40' : ''}`}
                aria-label="Previous Photo"
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                onClick={() => scrollSharedJourney('right')}
                className={`p-2 rounded-xl text-slate-700 hover:text-[#E91E8C] hover:bg-pink-50 transition cursor-pointer ${!sjCanScrollRight ? 'opacity-40' : ''}`}
                aria-label="Next Photo"
              >
                <ChevronRight size={18} />
              </button>
            </div>
          </div>
        </div>

        {/* Carousel Track with Hover Floating Arrows */}
        <div className="relative group/sjtrack">
          {/* Floating Left Arrow (Tablet & Desktop) */}
          <button
            type="button"
            onClick={() => scrollSharedJourney('left')}
            aria-label="Previous photos"
            className="hidden md:flex absolute -left-4 lg:-left-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-xl border border-pink-100 items-center justify-center text-slate-700 transition-all duration-200 cursor-pointer opacity-0 group-hover/sjtrack:opacity-100 hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] hover:scale-110 active:scale-95"
          >
            <ChevronLeft size={22} />
          </button>

          {/* Floating Right Arrow (Tablet & Desktop) */}
          <button
            type="button"
            onClick={() => scrollSharedJourney('right')}
            aria-label="Next photos"
            className="hidden md:flex absolute -right-4 lg:-right-5 top-1/2 -translate-y-1/2 z-20 w-11 h-11 rounded-full bg-white/95 backdrop-blur-md shadow-xl border border-pink-100 items-center justify-center text-slate-700 transition-all duration-200 cursor-pointer opacity-0 group-hover/sjtrack:opacity-100 hover:bg-[#E91E8C] hover:text-white hover:border-[#E91E8C] hover:scale-110 active:scale-95"
          >
            <ChevronRight size={22} />
          </button>

          {/* Smooth Continuous Scroll Track across all display sizes */}
          <div
            ref={sjScrollRef}
            className="flex items-stretch gap-4 sm:gap-5 overflow-x-auto scrollbar-none snap-x snap-mandatory py-2 scroll-smooth"
            onMouseEnter={() => setSjIsHovered(true)}
            onMouseLeave={() => setSjIsHovered(false)}
            onTouchStart={() => setSjIsHovered(true)}
            onTouchEnd={() => setSjIsHovered(false)}
          >
            {photos.filter((p) => Boolean(p?.imageUrl?.trim())).map((p, idx) => (
              <div
                key={p.id || idx}
                onClick={() => setSelectedLightboxPhoto({ photo: p, index: idx })}
                className="sj-carousel-card shrink-0 w-[74vw] sm:w-[260px] md:w-[280px] lg:w-[310px] snap-start relative aspect-[3/4] rounded-2xl overflow-hidden shadow-sm group border border-pink-100 cursor-pointer bg-slate-900 transition-all duration-300 hover:shadow-xl hover:-translate-y-1 select-none"
                title="Click to view full image"
              >
                <img
                  src={p.imageUrl.trim()}
                  alt={p.altText || `Community photo ${idx + 1}`}
                  className="w-full h-full object-cover group-hover:scale-108 transition duration-500"
                  referrerPolicy="no-referrer"
                  loading="lazy"
                />

                {/* Dark Vignette Overlay */}
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-60 group-hover:opacity-85 transition-opacity" />

                {/* Click to Zoom Badge overlay */}
                <div className="absolute top-3 right-3 z-10 px-2.5 py-1.5 rounded-xl bg-black/60 backdrop-blur-md text-white border border-white/20 text-[10px] font-extrabold flex items-center gap-1.5 opacity-0 group-hover:opacity-100 transition-all duration-300 transform translate-y-1 group-hover:translate-y-0">
                  <Maximize2 size={12} className="text-[#FF62B2]" />
                  <span>Full View</span>
                </div>

                {/* Caption / Hover text at bottom */}
                <div className="absolute inset-x-0 bottom-0 p-4 text-white z-10 flex flex-col justify-end">
                  {p.hoverText ? (
                    <span className="text-xs sm:text-sm font-black drop-shadow-md text-pink-100 group-hover:text-white transition line-clamp-2">
                      {p.hoverText}
                    </span>
                  ) : (
                    <span className="text-xs sm:text-sm font-black drop-shadow-md text-pink-100 group-hover:text-white transition line-clamp-1">
                      {p.altText || `Community Highlight #${idx + 1}`}
                    </span>
                  )}
                  <span className="text-[10px] font-semibold text-white/75 mt-1 flex items-center gap-1">
                    <Eye size={11} className="text-[#FF62B2]" />
                    <span>Click for full screen</span>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Gallery Counter & Swipe Hint on Mobile */}
        <div className="flex items-center justify-between text-[11px] font-bold text-gray-500 pt-1 border-t border-pink-100/60">
          <span className="flex items-center gap-1.5 text-gray-600">
            <span className="w-1.5 h-1.5 rounded-full bg-[#E91E8C]" />
            <span>{photos.length} Community Highlights</span>
          </span>
          <span className="text-[10px] text-gray-400 sm:hidden">
            👈 Swipe to explore 👉
          </span>
        </div>
      </div>
    );
  };

  // SECTION 8: REACH & RELIABILITY
  const renderReachReliabilitySection = () => {
    const rr = theme.reachReliability;
    if (!rr || !rr.enabled) return null;

    return (
      <div key="reachReliability" className="bg-white p-8 md:p-12 rounded-[32px] border border-pink-100 shadow-sm space-y-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-5 space-y-4">
            <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest block">
              {rr.subtitle}
            </span>
            <h2 className="text-2xl sm:text-3xl font-serif font-black text-slate-900">
              {rr.title}
            </h2>
            <p className="text-xs text-slate-600 font-medium leading-relaxed">
              {rr.description}
            </p>

            <div className="grid grid-cols-2 gap-3 pt-2">
              {rr.stats.map((s) => (
                <div key={s.id} className="p-3 bg-pink-50/20 rounded-2xl border border-pink-100 space-y-0.5">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-wider block">{s.label}</span>
                  <span className="text-lg font-black text-[#E91E8C] block">{s.value}</span>
                  <span className="text-[10px] text-slate-600 font-bold block">{s.subValue}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-7 grid grid-cols-3 gap-3">
            <div className="aspect-[3/4] rounded-2xl overflow-hidden border border-pink-100 shadow-sm">
              <img src={rr.image1Url || 'https://images.unsplash.com/photo-1556228720-195a672e8a03?auto=format&fit=crop&q=80&w=600'} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
            <div className="aspect-[3/4] rounded-2xl overflow-hidden border border-pink-100 shadow-sm">
              <img src={rr.image2Url || 'https://images.unsplash.com/photo-1571781926291-c477ebfd024b?auto=format&fit=crop&q=80&w=600'} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
            <div className="aspect-[3/4] rounded-2xl overflow-hidden border border-pink-100 shadow-sm">
              <img src={rr.image3Url || 'https://images.unsplash.com/photo-1522337360788-8b13dee7a37e?auto=format&fit=crop&q=80&w=600'} className="w-full h-full object-cover" referrerPolicy="no-referrer" />
            </div>
          </div>
        </div>
      </div>
    );
  };

  // SECTION 9: COMMUNITY LIVE (SYNCED YOUTUBE CHANNEL SHORTS)
  const renderCommunityLiveSection = () => {
    if (!youtubeShortsSettings.enabled) return null;

    if (!youtubeShortsLoaded) {
      return (
        <div
          key="communityLive"
          className="bg-[#fbf2ed] p-5 md:p-10 rounded-[32px] border border-pink-100 shadow-sm space-y-6"
        >
          <div className="space-y-2 border-b border-pink-100/80 pb-4">
            <div className="h-3 w-40 bg-pink-100 rounded animate-pulse" />
            <div className="h-7 w-72 bg-pink-100/80 rounded animate-pulse" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="bg-white rounded-2xl border border-pink-100 p-3 space-y-3">
                <div className="aspect-[9/16] rounded-xl bg-slate-100 animate-pulse" />
                <div className="h-4 w-3/4 bg-slate-100 rounded animate-pulse" />
              </div>
            ))}
          </div>
        </div>
      );
    }

    const shorts = displayedYouTubeShorts;
    if (shorts.length === 0) return null;

    const safeActiveIndex = Math.min(clActiveIndex, clMaxIndex);
    const canSlide = clMaxIndex > 0;

    const handleNextShort = () => {
      if (!canSlide) return;
      setClActiveIndex((prev) => (prev >= clMaxIndex ? 0 : prev + 1));
    };

    const handlePrevShort = () => {
      if (!canSlide) return;
      setClActiveIndex((prev) => (prev <= 0 ? clMaxIndex : prev - 1));
    };

    const trackTransform = isMobile
      ? `translateX(calc(-${safeActiveIndex} * (100% + 1.25rem)))`
      : `translateX(calc(-${safeActiveIndex} * ((100% + 1.25rem) / 3)))`;

    const channelLinkUrl =
      youtubeShortsSettings.viewAllLinkUrl ||
      (youtubeShortsSettings.lastSyncedChannelId
        ? `https://www.youtube.com/channel/${youtubeShortsSettings.lastSyncedChannelId}/shorts`
        : '');

    return (
      <div
        key="communityLive"
        className="bg-[#fbf2ed] p-5 md:p-10 rounded-[32px] border border-pink-100 shadow-sm space-y-6 relative overflow-hidden select-none"
        onMouseEnter={() => setClIsHovered(true)}
        onMouseLeave={() => setClIsHovered(false)}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={() => handleTouchEnd(handleNextShort, handlePrevShort)}
      >
        {/* Header with Title & Carousel Controls */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-pink-100/80 pb-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 flex-wrap">
              <Youtube size={14} className="text-red-600 shrink-0" />
              <span className="text-[10px] font-black text-[#E91E8C] uppercase tracking-widest">
                {youtubeShortsSettings.subtitle || 'SHORTS & SKINCARE IN ACTION'}
              </span>
              {canSlide && (
                <span className="text-[11px] font-semibold text-slate-500">
                  · {clAutoPlay ? (clIsHovered ? 'Paused' : `Auto-sliding (${clSlideIntervalSeconds}s)`) : 'Paused'}
                </span>
              )}
            </div>
            <h2 className="text-2xl md:text-3xl font-serif font-black text-slate-900">
              {youtubeShortsSettings.title || 'Community Live — YouTube Shorts'}
            </h2>
          </div>

          <div className="flex items-center gap-2.5 self-end sm:self-center">
            {canSlide && (
              <>
                <button
                  type="button"
                  onClick={() => setClAutoPlay(!clAutoPlay)}
                  className="px-3 py-2 rounded-xl bg-white border border-pink-200 text-[#E91E8C] hover:bg-pink-50 transition shadow-xs cursor-pointer flex items-center gap-1.5 text-xs font-bold whitespace-nowrap shrink-0"
                  title={clAutoPlay ? 'Pause Auto Slide' : 'Start Auto Slide'}
                >
                  {clAutoPlay ? <Pause size={14} /> : <Play size={14} />}
                  <span className="hidden md:inline">{clAutoPlay ? 'Pause' : 'Auto Play'}</span>
                </button>

                <div className="flex items-center gap-1 bg-white p-1 rounded-2xl border border-pink-200 shadow-xs">
                  <button
                    type="button"
                    onClick={handlePrevShort}
                    className="p-2 rounded-xl text-slate-700 hover:text-[#E91E8C] hover:bg-pink-50 transition cursor-pointer"
                    aria-label="Previous Short"
                  >
                    <ChevronLeft size={18} />
                  </button>
                  <button
                    type="button"
                    onClick={handleNextShort}
                    className="p-2 rounded-xl text-slate-700 hover:text-[#E91E8C] hover:bg-pink-50 transition cursor-pointer"
                    aria-label="Next Short"
                  >
                    <ChevronRight size={18} />
                  </button>
                </div>
              </>
            )}

            {channelLinkUrl && (
              <a
                href={channelLinkUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-extrabold text-[#E91E8C] hover:underline flex items-center gap-1 ml-1 whitespace-nowrap shrink-0"
              >
                <span>{youtubeShortsSettings.viewAllLinkText || 'View Channel'}</span>
                <ChevronRight size={14} />
              </a>
            )}
          </div>
        </div>

        {/* Fixed-order Horizontal Track (never unmounts or reorders iframes on slide/hover) */}
        <div className="overflow-hidden">
          <div
            className="flex gap-5 transition-transform duration-500 ease-out will-change-transform"
            style={{ transform: trackTransform }}
          >
            {shorts.map((short) => (
              <div
                key={short.videoId}
                className="w-full md:w-[calc((100%-2.5rem)/3)] shrink-0"
              >
                <YouTubeShortCard
                  short={short}
                  products={products}
                  shouldMountEmbed={Boolean(loadedShortIds[short.videoId])}
                  onQuickViewProduct={setQuickViewProduct}
                />
              </div>
            ))}
          </div>
        </div>

        {/* Clean Carousel Progress / Dots */}
        {canSlide && (
          <div className="flex items-center justify-center gap-2 pt-1">
            {clMaxIndex + 1 <= 10 ? (
              Array.from({ length: clMaxIndex + 1 }).map((_, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setClActiveIndex(idx)}
                  className={`h-2 rounded-full transition-all duration-200 cursor-pointer ${
                    safeActiveIndex === idx
                      ? 'w-8 bg-[#E91E8C]'
                      : 'w-2 bg-pink-200 hover:bg-pink-300'
                  }`}
                  aria-label={`Go to Slide ${idx + 1}`}
                />
              ))
            ) : (
              <span className="text-xs font-bold text-slate-600 tabular-nums">
                {safeActiveIndex + 1} / {clMaxIndex + 1}
              </span>
            )}
          </div>
        )}
      </div>
    );
  };

  // Section router mapper
  const renderSectionByKey = (secKey: SectionKey) => {
    switch (secKey) {
      case 'hero':
        return renderHeroSection();
      case 'featureIcons':
        return renderFeatureIconsSection();
      case 'founderStory':
        return renderFounderStorySection();
      case 'botanicalEssentials':
        return renderBotanicalEssentialsSection();
      case 'qualityAssurance':
        return renderQualityAssuranceSection();
      case 'googleReviews':
        return <GoogleBusinessReviewsSection theme={theme.googleReviews} />;
      case 'validatedFormulations':
        return renderValidatedFormulationsSection();
      case 'sharedJourney':
        return renderSharedJourneySection();
      case 'reachReliability':
        return renderReachReliabilitySection();
      case 'communityLive':
        return renderCommunityLiveSection();
      case 'storeLocationMap':
        return (
          <React.Suspense
            fallback={
              <div className="w-full h-[65vh] min-h-[420px] sm:h-[70vh] lg:h-[560px] bg-slate-100 animate-pulse" />
            }
          >
            <StoreLocationMapSection theme={theme.storeLocationMap} />
          </React.Suspense>
        );
      default:
        return null;
    }
  };

  if (isLoading) {
    return <StoreCatalogSkeleton />;
  }

  return (
    <motion.div 
      initial={{ opacity: 0, y: 15 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -15 }}
      transition={{ duration: 0.3 }}
      className="w-full bg-[#fff8f5] space-y-10 md:space-y-12 pb-12"
    >
      <SeoHead metadata={homepageSeo} />

      {/* Dynamic Sections ordered according to theme settings */}
      {theme.sectionOrder.map((secKey) => {
        const content = renderSectionByKey(secKey);
        if (!content) return null;

        if (secKey === 'hero') {
          return (
            <div key="hero-wrapper" className="w-full">
              {content}
            </div>
          );
        }
        if (secKey === 'featureIcons') {
          return (
            <div key="featureIcons-wrapper" className="w-full -mt-10 md:-mt-12">
              {content}
            </div>
          );
        }
        if (secKey === 'storeLocationMap') {
          return (
            <div key="storeLocationMap-wrapper" className="w-full -mb-12">
              {content}
            </div>
          );
        }
        return (
          <div key={secKey} className="w-full max-w-[1720px] mx-auto px-4 md:px-8 lg:px-12">
            {content}
          </div>
        );
      })}

      {/* Quick View Modal (GA4: view_item & Meta: ViewContent) */}
      <ProductQuickViewModal
        isOpen={Boolean(quickViewProduct)}
        product={quickViewProduct}
        onClose={() => setQuickViewProduct(null)}
        onAddToCart={(product) => {
          if (profile?.wholesaleAccess) {
            navigate(getProductPath(product));
          } else {
            addToCart(product);
            setIsCartOpen(true);
          }
        }}
      />

      {/* Full Image View Lightbox Modal for Shared Journey */}
      <AnimatePresence>
        {selectedLightboxPhoto && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-black/95 backdrop-blur-md flex flex-col items-center justify-between p-3 sm:p-6"
            onClick={() => setSelectedLightboxPhoto(null)}
          >
            {/* Modal Top Bar */}
            <div 
              className="w-full max-w-5xl flex items-center justify-between z-10 text-white pb-3 border-b border-white/10"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center gap-3">
                <span className="px-3 py-1 rounded-full bg-white/10 backdrop-blur-md text-xs font-bold border border-white/20 text-pink-300">
                  {selectedLightboxPhoto.index + 1} of {theme.sharedJourney?.photos?.length || 0}
                </span>
                <span className="text-xs sm:text-sm font-bold text-white/90 truncate max-w-[200px] sm:max-w-md">
                  {selectedLightboxPhoto.photo.hoverText || selectedLightboxPhoto.photo.altText || 'Community Photo'}
                </span>
              </div>

              <div className="flex items-center gap-2">
                <span className="hidden sm:inline text-[11px] text-white/50 font-medium mr-2">
                  Use ← / → keys or Esc to close
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedLightboxPhoto(null)}
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-[#E91E8C] text-white flex items-center justify-center transition cursor-pointer backdrop-blur-md border border-white/20 active:scale-95"
                  aria-label="Close Full Image View"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* Modal Image Viewport with Previous & Next Controls */}
            <div 
              className="relative w-full max-w-5xl flex-1 flex items-center justify-center my-3 overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Previous Button inside Lightbox */}
              {(theme.sharedJourney?.photos?.length || 0) > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const photos = theme.sharedJourney?.photos || [];
                    const prevIdx = (selectedLightboxPhoto.index - 1 + photos.length) % photos.length;
                    setSelectedLightboxPhoto({ photo: photos[prevIdx], index: prevIdx });
                  }}
                  className="absolute left-2 sm:left-4 z-20 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/50 hover:bg-[#E91E8C] text-white flex items-center justify-center transition cursor-pointer backdrop-blur-md border border-white/20 active:scale-90"
                  aria-label="Previous image"
                >
                  <ChevronLeft size={26} />
                </button>
              )}

              {/* The Full Image */}
              {selectedLightboxPhoto.photo.imageUrl?.trim() && (
                <motion.img
                  key={selectedLightboxPhoto.photo.imageUrl}
                  src={selectedLightboxPhoto.photo.imageUrl.trim()}
                  alt={selectedLightboxPhoto.photo.altText || 'Full size community photo'}
                  initial={{ opacity: 0, scale: 0.92 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.92 }}
                  transition={{ duration: 0.25 }}
                  className="max-h-[75vh] sm:max-h-[82vh] max-w-full object-contain rounded-2xl shadow-2xl border border-white/10 select-none"
                />
              )}

              {/* Next Button inside Lightbox */}
              {(theme.sharedJourney?.photos?.length || 0) > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    const photos = theme.sharedJourney?.photos || [];
                    const nextIdx = (selectedLightboxPhoto.index + 1) % photos.length;
                    setSelectedLightboxPhoto({ photo: photos[nextIdx], index: nextIdx });
                  }}
                  className="absolute right-2 sm:right-4 z-20 w-11 h-11 sm:w-13 sm:h-13 rounded-full bg-black/50 hover:bg-[#E91E8C] text-white flex items-center justify-center transition cursor-pointer backdrop-blur-md border border-white/20 active:scale-90"
                  aria-label="Next image"
                >
                  <ChevronRight size={26} />
                </button>
              )}
            </div>

            {/* Modal Bottom Caption Bar */}
            <div 
              className="w-full max-w-5xl flex flex-col sm:flex-row items-center justify-between gap-2 z-10 text-white pt-2 border-t border-white/10 text-center sm:text-left"
              onClick={(e) => e.stopPropagation()}
            >
              <div>
                <p className="text-xs sm:text-sm font-semibold text-white/90">
                  {selectedLightboxPhoto.photo.hoverText || 'Korean Skin Food Authentic Community Highlight'}
                </p>
                {selectedLightboxPhoto.photo.altText && (
                  <p className="text-[11px] text-white/50 mt-0.5">
                    {selectedLightboxPhoto.photo.altText}
                  </p>
                )}
              </div>

              <a
                href={selectedLightboxPhoto.photo.imageUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-pink-200 text-xs font-bold transition border border-white/20"
              >
                <ExternalLink size={13} />
                <span>Open Original</span>
              </a>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
};
