import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  setDoc,
  updateDoc,
  deleteDoc,
  query,
  orderBy,
  where,
  serverTimestamp,
  writeBatch
} from 'firebase/firestore';
import { db, auth, sanitizeForFirestore } from './firebase';
import { TaxonomyItem, TaxonomyDimensionType, Product } from '../types';
import { KOREAN_BRANDS } from '../data/brands';
import { CANONICAL_CATEGORIES } from '../hooks/queries/categories';
import { CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG } from '../data/skinConcerns';
import { INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG } from '../data/ingredientLibrary';
import { queryClient } from '../lib/queryClient';
import { queryKeys } from '../lib/queryKeys';
import {
  bumpCatalogMeta,
  getCatalogMeta,
  isLikelyCrawler,
  isStaffLiveRoute,
  isTimestampNewer,
  loadStaticCatalogSnapshot,
} from './catalogSnapshotClient';

const TAXONOMIES_COLLECTION = 'taxonomies';
const LOCAL_STORAGE_KEY = 'ksf_taxonomies_cache_v1';
const LOCAL_STORAGE_TS_KEY = 'ksf_taxonomies_cache_v1_ts';
const TAXONOMIES_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const TAXONOMIES_MAX_DOCS = 250;

enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
  };
}

function handleFirestoreError(error: unknown, operationType: OperationType, path: string | null) {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
    },
    operationType,
    path,
  };
  console.error('[TaxonomyService Firestore Error]:', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

// Generate a clean SEO slug from name
export function generateTaxonomySlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

// Built-in Default Seeds for Korean Beauty
export const DEFAULT_TAXONOMIES_SEEDS: Array<Omit<TaxonomyItem, 'id' | 'createdAt' | 'updatedAt'>> = [
  // --- BRANDS ---
  ...KOREAN_BRANDS.map((brandName, idx) => ({
    type: 'brand' as TaxonomyDimensionType,
    name: brandName,
    nameBN: '',
    slug: generateTaxonomySlug(brandName),
    description: `Authentic Korean skincare and beauty essentials from ${brandName}.`,
    displayOrder: idx + 1,
    isActive: true,
    isFeatured: ['COSRX', 'Beauty of Joseon', 'Anua', 'SKIN1004', 'SOME BY MI', 'AHC', 'rom&nd', 'The Ordinary'].includes(brandName),
    isPopular: ['COSRX', 'Beauty of Joseon', 'Anua', 'SKIN1004', 'Medicube', 'I\'m From'].includes(brandName)
  })),

  // --- CATEGORIES ---
  {
    type: 'category',
    name: 'Cleanser',
    nameBN: 'ক্লিনজার',
    slug: 'cleanser',
    description: 'Gentle water, foam, and oil cleansers to remove impurities.',
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'category',
    name: 'Toner',
    nameBN: 'টোনার',
    slug: 'toner',
    description: 'Hydrating, exfoliating, and skin balancing Korean toners.',
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'category',
    name: 'Serum & Essence',
    nameBN: 'সিরাম ও এসেন্স',
    slug: 'serum-essence',
    description: 'High-potency active serums, ampoules, and nutrient-rich essences.',
    displayOrder: 3,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'category',
    name: 'Cream & Moisturizer',
    nameBN: 'ক্রিম ও ময়েশ্চারাইজার',
    slug: 'cream-moisturizer',
    description: 'Barrier-repairing, deeply nourishing hydration creams and gels.',
    displayOrder: 4,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'category',
    name: 'Sunscreen',
    nameBN: 'সানস্ক্রিন',
    slug: 'sunscreen',
    description: 'Lightweight, broad-spectrum UV protection without white cast.',
    displayOrder: 5,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'category',
    name: 'Lip Care',
    nameBN: 'লিপ কেয়ার',
    slug: 'lip-care',
    description: 'Nourishing sleeping lip masks, balms, and tints.',
    displayOrder: 6,
    isActive: true
  },
  {
    type: 'category',
    name: 'Eye Care',
    nameBN: 'আই কেয়ার',
    slug: 'eye-care',
    description: 'Firming eye creams, gels, and under-eye patches for dark circles.',
    displayOrder: 7,
    isActive: true
  },
  {
    type: 'category',
    name: 'Mask & Pack',
    nameBN: 'মাস্ক ও প্যাক',
    slug: 'mask-pack',
    description: 'Hydrating sheet masks, clay wash-off packs, and sleeping masks.',
    displayOrder: 8,
    isActive: true
  },
  {
    type: 'category',
    name: 'Exfoliator',
    nameBN: 'এক্সফোলিয়েটর',
    slug: 'exfoliator',
    description: 'Gentle chemical AHA/BHA/PHA exfoliants and peeling gels.',
    displayOrder: 9,
    isActive: true
  },
  {
    type: 'category',
    name: 'Body & Hair Care',
    nameBN: 'বডি ও হেয়ার কেয়ার',
    slug: 'body-hair-care',
    description: 'Nourishing hair oils, scalp treatments, and body washes.',
    displayOrder: 10,
    isActive: true
  },
  {
    type: 'category',
    name: 'Spot Treatment',
    nameBN: 'স্পট ট্রিটমেন্ট',
    slug: 'spot-treatment',
    description: 'Targeted pimple patches, blemish creams, and calming treatments.',
    displayOrder: 11,
    isActive: true
  },
  {
    type: 'category',
    name: 'Makeup & Tone-Up',
    nameBN: 'মেকআপ ও টোন-আপ',
    slug: 'makeup-tone-up',
    description: 'Natural brightening tone-up creams, cushions, and lip tints.',
    displayOrder: 12,
    isActive: true
  },

  // --- SKIN TYPES ---
  {
    type: 'skin_type',
    name: 'All Skin Types',
    nameBN: 'সব ধরণের ত্বক',
    slug: 'all-skin-types',
    description: 'Formulated to be safe and effective for all skin conditions.',
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Oily Skin',
    nameBN: 'তৈলাক্ত ত্বক',
    slug: 'oily-skin',
    description: 'Lightweight, non-greasy formulations that regulate excess sebum.',
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Dry Skin',
    nameBN: 'শুষ্ক ত্বক',
    slug: 'dry-skin',
    description: 'Intense moisture lock and barrier lipid replenishment.',
    displayOrder: 3,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Combination Skin',
    nameBN: 'মিশ্র ত্বক',
    slug: 'combination-skin',
    description: 'Balances oily T-zone while hydrating normal to dry cheeks.',
    displayOrder: 4,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Sensitive Skin',
    nameBN: 'সংবেদনশীল ত্বক',
    slug: 'sensitive-skin',
    description: 'Hypoallergenic, fragrance-free, calming relief for reactive skin.',
    displayOrder: 5,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Acne-Prone Skin',
    nameBN: 'ব্রণ-প্রবণ ত্বক',
    slug: 'acne-prone-skin',
    description: 'Non-comedogenic care that soothes active breakouts and clears pores.',
    displayOrder: 6,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_type',
    name: 'Normal Skin',
    nameBN: 'স্বাভাবিক ত্বক',
    slug: 'normal-skin',
    description: 'Maintains optimal hydration balance and natural skin glow.',
    displayOrder: 7,
    isActive: true
  },

  // --- SKIN CONCERNS ---
  {
    type: 'skin_concern',
    name: 'Acne & Blemishes',
    nameBN: 'ব্রণ ও ফুসকুড়ি',
    slug: 'acne-blemishes',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['acne-blemishes'].matchKeywords,
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_concern',
    name: 'Hyperpigmentation & Dark Spots',
    nameBN: 'পিগমেন্টেশন ও কালো দাগ',
    slug: 'hyperpigmentation-dark-spots',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['hyperpigmentation-dark-spots'].matchKeywords,
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_concern',
    name: 'Sun Damage & Tanning',
    nameBN: 'রোদে পোড়া ভাব ও ট্যান',
    slug: 'sun-damage-tanning',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['sun-damage-tanning'].matchKeywords,
    displayOrder: 3,
    isActive: true
  },
  {
    type: 'skin_concern',
    name: 'Redness & Rosacea',
    nameBN: 'লালচে ভাব ও রোসেসিয়া',
    slug: 'redness-rosacea',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['redness-rosacea'].matchKeywords,
    displayOrder: 4,
    isActive: true
  },
  {
    type: 'skin_concern',
    name: 'Damaged Skin Barrier',
    nameBN: 'দুর্বল স্কিন ব্যারিয়ার',
    slug: 'damaged-skin-barrier',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['damaged-skin-barrier'].matchKeywords,
    displayOrder: 5,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'skin_concern',
    name: 'Fine Lines & Wrinkles',
    nameBN: 'বয়সের ছাপ ও বলিরেখা',
    slug: 'fine-lines-wrinkles',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['fine-lines-wrinkles'].matchKeywords,
    displayOrder: 6,
    isActive: true
  },
  {
    type: 'skin_concern',
    name: 'Dullness & Uneven Texture',
    nameBN: 'নিষ্প্রাণ ও খসখসে ত্বক',
    slug: 'dullness-uneven-texture',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dullness-uneven-texture'].matchKeywords,
    displayOrder: 7,
    isActive: true
  },
  {
    type: 'skin_concern',
    name: 'Large & Clogged Pores',
    nameBN: 'বড় ও বন্ধ পোরস',
    slug: 'large-clogged-pores',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['large-clogged-pores'].matchKeywords,
    displayOrder: 8,
    isActive: true
  },
  {
    type: 'skin_concern',
    name: 'Dryness & Dehydration',
    nameBN: 'শুষ্কতা ও পানিশূন্যতা',
    slug: 'dryness-dehydration',
    description: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].summary,
    descriptionBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].summaryBN,
    keyFocusIngredients: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].keyFocusIngredients,
    routineTips: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].routineTips,
    routineTipsBN: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].routineTipsBN,
    matchKeywords: CONCERN_DEFAULT_ENRICHMENTS_BY_SLUG['dryness-dehydration'].matchKeywords,
    displayOrder: 9,
    isActive: true
  },

  // --- TARGET BENEFITS ---
  {
    type: 'target_benefit',
    name: 'Brightening & Glass Skin',
    nameBN: 'উজ্জ্বলতা ও গ্লাস স্কিন',
    slug: 'brightening-glass-skin',
    description: 'Imparts healthy radiance and translucent crystal glow.',
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'target_benefit',
    name: 'Deep Hydration & Plumping',
    nameBN: 'গভীর আর্দ্রতা ও ময়েশ্চার',
    slug: 'deep-hydration-plumping',
    description: 'Quenches inner dryness and leaves skin bouncy and hydrated.',
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'target_benefit',
    name: 'Anti-Aging & Firming',
    nameBN: 'অ্যান্টি-এজিং ও টানটান ভাব',
    slug: 'anti-aging-firming',
    description: 'Improves skin elasticity and lifts sagging contours.',
    displayOrder: 3,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'target_benefit',
    name: 'Calming & Soothing',
    nameBN: 'শান্ত ও প্রশমিত ত্বক',
    slug: 'calming-soothing',
    description: 'Instant relief for irritated, burning, or sensitive skin.',
    displayOrder: 4,
    isActive: true
  },
  {
    type: 'target_benefit',
    name: 'Sun Protection (SPF 50+)',
    nameBN: 'সান প্রটেকশন (SPF ৫০+)',
    slug: 'sun-protection',
    description: 'Maximum defense against UVA and UVB rays.',
    displayOrder: 5,
    isActive: true
  },
  {
    type: 'target_benefit',
    name: 'Pore Tightening & Sebum Control',
    nameBN: 'পোরস টাইটনিং ও তেল নিয়ন্ত্রণ',
    slug: 'sebum-control-pore-tightening',
    description: 'Keeps face shine-free and controls midday oiliness.',
    displayOrder: 6,
    isActive: true
  },
  {
    type: 'target_benefit',
    name: 'Gentle Exfoliation',
    nameBN: 'মৃদু এক্সফোলিয়েশন',
    slug: 'gentle-exfoliation',
    description: 'Daily smooth renewal without stripping essential moisture.',
    displayOrder: 7,
    isActive: true
  },

  // --- ROUTINE STEPS ---
  {
    type: 'routine_step',
    name: '1. Oil Cleanser',
    nameBN: '১. অয়েল ক্লিনজার / বাম',
    slug: 'step-oil-cleanser',
    description: 'First cleanse to melt waterproof sunscreen, makeup, and sebum.',
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'routine_step',
    name: '2. Water Cleanser',
    nameBN: '২. ওয়াটার / ফোম ক্লিনজার',
    slug: 'step-water-cleanser',
    description: 'Second cleanse to wash away water-based sweat and dust.',
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'routine_step',
    name: '3. Exfoliator',
    nameBN: '৩. এক্সফোলিয়েটর / স্ক্রাব',
    slug: 'step-exfoliator',
    description: '1-2 times weekly chemical or physical exfoliation.',
    displayOrder: 3,
    isActive: true
  },
  {
    type: 'routine_step',
    name: '4. Toner',
    nameBN: '৪. টোনার / স্কিন প্যাড',
    slug: 'step-toner',
    description: 'Preps skin pH and lays the initial hydration reservoir.',
    displayOrder: 4,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'routine_step',
    name: '5. Essence',
    nameBN: '৫. এসেন্স',
    slug: 'step-essence',
    description: 'Lightweight cellular hydration and fermentation nutrients.',
    displayOrder: 5,
    isActive: true
  },
  {
    type: 'routine_step',
    name: '6. Serum & Ampoule',
    nameBN: '৬. সিরাম ও অ্যাম্পুল',
    slug: 'step-serum-ampoule',
    description: 'High concentration actives targeting specific skin needs.',
    displayOrder: 6,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'routine_step',
    name: '7. Sheet Mask',
    nameBN: '৭. শিট মাস্ক',
    slug: 'step-sheet-mask',
    description: 'Intense 15-minute moisture lock and soothing soak.',
    displayOrder: 7,
    isActive: true
  },
  {
    type: 'routine_step',
    name: '8. Eye Cream',
    nameBN: '৮. আই ক্রিম / প্যাচ',
    slug: 'step-eye-cream',
    description: 'Delicate care for fragile periorbital eye area.',
    displayOrder: 8,
    isActive: true
  },
  {
    type: 'routine_step',
    name: '9. Moisturizer',
    nameBN: '৯. ময়েশ্চারাইজার / লোশন',
    slug: 'step-moisturizer',
    description: 'Seals in all preceding treatment layers and repairs barrier.',
    displayOrder: 9,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'routine_step',
    name: '10. Sunscreen / Night Mask',
    nameBN: '১০. সানস্ক্রিন / স্লিপিং প্যাক',
    slug: 'step-sunscreen-night-mask',
    description: 'Morning UV defense or overnight deep sleeping repair.',
    displayOrder: 10,
    isActive: true,
    isFeatured: true
  },

  // --- KEY INGREDIENTS ---
  {
    type: 'ingredient',
    name: 'Centella Asiatica (Cica)',
    nameBN: 'সেন্টেলা এশিয়াটিকা (সিকা)',
    slug: 'centella-asiatica-cica',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['centella-asiatica-cica'].matchKeywords,
    displayOrder: 1,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Niacinamide (Vitamin B3)',
    nameBN: 'নায়াসিনামাইড (ভিটামিন বি৩)',
    slug: 'niacinamide',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['niacinamide'].matchKeywords,
    displayOrder: 2,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Snail Secretion Filtrate',
    nameBN: 'স্নেইল মিউসিন (মিউসিন এক্সট্রাক্ট)',
    slug: 'snail-mucin',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['snail-mucin'].matchKeywords,
    displayOrder: 3,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Hyaluronic Acid',
    nameBN: 'হায়ালুরনিক অ্যাসিড',
    slug: 'hyaluronic-acid',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['hyaluronic-acid'].matchKeywords,
    displayOrder: 4,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Salicylic Acid (BHA)',
    nameBN: 'স্যালিসিলিক অ্যাসিড (BHA)',
    slug: 'salicylic-acid-bha',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['salicylic-acid-bha'].matchKeywords,
    displayOrder: 5,
    isActive: true
  },
  {
    type: 'ingredient',
    name: 'Retinol & Retinal',
    nameBN: 'রেটিনল ও রেটিনাল (ভিটামিন এ)',
    slug: 'retinol-retinal',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['retinol-retinal'].matchKeywords,
    displayOrder: 6,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Rice Bran & Ferments',
    nameBN: 'রাইস এক্সট্রাক্ট ও ফারমেন্টস',
    slug: 'rice-extract-ferments',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['rice-extract-ferments'].matchKeywords,
    displayOrder: 7,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Heartleaf (Houttuynia Cordata)',
    nameBN: 'হার্টলিফ এক্সট্রাক্ট',
    slug: 'heartleaf',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['heartleaf'].matchKeywords,
    displayOrder: 8,
    isActive: true,
    isFeatured: true
  },
  {
    type: 'ingredient',
    name: 'Ceramide NP/AP/EOP',
    nameBN: 'সিরামাইডস',
    slug: 'ceramides',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['ceramides'].matchKeywords,
    displayOrder: 9,
    isActive: true
  },
  {
    type: 'ingredient',
    name: 'Vitamin C (Ascorbic Acid)',
    nameBN: 'ভিটামিন সি (অ্যাসকরবিক অ্যাসিড)',
    slug: 'vitamin-c',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['vitamin-c'].matchKeywords,
    displayOrder: 10,
    isActive: true
  },
  {
    type: 'ingredient',
    name: 'Propolis & Royal Jelly',
    nameBN: 'প্রোপোলিস ও হানি এক্সট্রাক্ট',
    slug: 'propolis-honey',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['propolis-honey'].matchKeywords,
    displayOrder: 11,
    isActive: true
  },
  {
    type: 'ingredient',
    name: 'PDRN / Salmon DNA',
    nameBN: 'পিডিআরএন / সালমন ডিএনএ',
    slug: 'pdrn-salmon-dna',
    koreanName: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].koreanName,
    shortRole: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].shortRole,
    shortRoleBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].shortRoleBN,
    description: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].summary,
    descriptionBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].summaryBN,
    bestForSkinTypes: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].bestForSkinTypes,
    pairsWellWith: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].pairsWellWith,
    layeringCautions: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].layeringCautions,
    layeringCautionsBN: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].layeringCautionsBN,
    matchKeywords: INGREDIENT_DEFAULT_ENRICHMENTS_BY_SLUG['pdrn-salmon-dna'].matchKeywords,
    displayOrder: 12,
    isActive: true,
    isFeatured: true
  }
];

class TaxonomyService {
  private cache: TaxonomyItem[] = [];
  private isInitialized = false;
  private subscribers: Array<(items: TaxonomyItem[]) => void> = [];
  private unsubscribeFirestore: (() => void) | null = null;

  constructor() {
    this.loadFromLocalStorage();
    this.initRealtimeSubscription();
  }

  private normalizeTaxonomyItem(raw: any, docId?: string): TaxonomyItem {
    const safeName =
      typeof raw?.name === 'string' && raw.name.trim()
        ? raw.name.trim()
        : typeof raw?.title === 'string' && raw.title.trim()
          ? raw.title.trim()
          : typeof raw?.label === 'string' && raw.label.trim()
            ? raw.label.trim()
            : String(docId || raw?.id || 'Unnamed');
    const safeSlug =
      typeof raw?.slug === 'string' && raw.slug.trim()
        ? raw.slug.trim()
        : generateTaxonomySlug(safeName);
    return {
      ...raw,
      id: String(docId || raw?.id || ''),
      name: safeName,
      slug: safeSlug,
      isActive: raw?.isActive !== false,
    } as TaxonomyItem;
  }

  private loadFromLocalStorage(): void {
    if (typeof window === 'undefined') return;
    try {
      const saved = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) {
          this.cache = parsed
            .filter((item) => item && typeof item === 'object')
            .map((item) => this.normalizeTaxonomyItem(item));
          this.isInitialized = true;
        }
      }
    } catch (e) {
      console.warn('[TaxonomyService] Failed to load local cache:', e);
    }
  }

  private snapshotHydrated = false;
  private initPromise: Promise<TaxonomyItem[]> | null = null;

  private getLocalTimestampMs(): number {
    if (typeof window === 'undefined' || !window.localStorage) return 0;
    try {
      return Number(localStorage.getItem(LOCAL_STORAGE_TS_KEY) || '0');
    } catch {
      return 0;
    }
  }

  private saveToLocalStorage(items: TaxonomyItem[], tsMs = Date.now()): void {
    if (typeof window === 'undefined') return;
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(items));
      localStorage.setItem(LOCAL_STORAGE_TS_KEY, String(tsMs));
    } catch (e) {
      console.warn('[TaxonomyService] Failed to save local cache:', e);
    }
  }

  private isLocalCacheFresh(): boolean {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    try {
      const ts = Number(localStorage.getItem(LOCAL_STORAGE_TS_KEY) || '0');
      return this.cache.length > 0 && ts > 0 && Date.now() - ts < TAXONOMIES_CACHE_TTL_MS;
    } catch {
      return false;
    }
  }

  private notifySubscribers(): void {
    const items = [...this.cache];
    this.subscribers.forEach((cb) => {
      try {
        cb(items);
      } catch (err) {
        console.error('[TaxonomyService] Subscriber callback error:', err);
      }
    });
  }

  public subscribe(callback: (items: TaxonomyItem[]) => void): () => void {
    this.subscribers.push(callback);
    // Immediately invoke with current cache
    if (this.cache.length > 0 || this.isInitialized) {
      callback([...this.cache]);
    }

    return () => {
      this.subscribers = this.subscribers.filter((cb) => cb !== callback);
    };
  }

  private initRealtimeSubscription(): void {
    if (typeof window === 'undefined') return;
    void this.fetchTaxonomies(undefined, false);
  }

  private generateDefaultItemsWithIds(): TaxonomyItem[] {
    return DEFAULT_TAXONOMIES_SEEDS.map((seed, idx) => ({
      ...seed,
      id: `default_${seed.type}_${seed.slug || idx}`,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }));
  }

  public async fetchTaxonomies(type?: TaxonomyDimensionType, forceRefresh = false): Promise<TaxonomyItem[]> {
    if (!forceRefresh && this.snapshotHydrated && this.isInitialized && this.cache.length > 0 && this.isLocalCacheFresh()) {
      return type ? this.cache.filter((i) => i.type === type) : [...this.cache];
    }

    if (this.initPromise && !forceRefresh) {
      const items = await this.initPromise;
      return type ? items.filter((i) => i.type === type) : [...items];
    }

    const work = (async (): Promise<TaxonomyItem[]> => {
      try {
        // 1. Hydrate from build-time static snapshot first (0 Firestore reads)
        if (!this.snapshotHydrated && typeof window !== 'undefined') {
          this.snapshotHydrated = true;
          const snapshot = await loadStaticCatalogSnapshot();
          if (snapshot?.taxonomies && Array.isArray(snapshot.taxonomies) && snapshot.taxonomies.length > 0) {
            const localTs = this.getLocalTimestampMs();
            const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
            if (this.cache.length === 0 || isTimestampNewer(snapshot.generatedAt, localIso)) {
              const items = snapshot.taxonomies
                .filter((item: any) => item && typeof item === 'object')
                .map((item: any) => this.normalizeTaxonomyItem(item, item?.id));
              items.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
              this.cache = items;
              this.isInitialized = true;
              this.saveToLocalStorage(items, Date.parse(snapshot.generatedAt) || Date.now());
              this.notifySubscribers();
            }
          }
        }

        if (isLikelyCrawler()) {
          if (this.cache.length === 0) {
            this.cache = this.generateDefaultItemsWithIds();
            this.isInitialized = true;
          }
          return this.cache;
        }

        // 2. Check catalog_meta version stamp before reading all taxonomies
        if (!forceRefresh && !isStaffLiveRoute() && this.cache.length > 0) {
          const meta = await getCatalogMeta();
          const localTs = this.getLocalTimestampMs();
          const localIso = localTs > 0 ? new Date(localTs).toISOString() : null;
          if (this.isLocalCacheFresh() && !isTimestampNewer(meta?.taxonomiesUpdatedAt, localIso)) {
            return this.cache;
          }
        }

        // 3. One-time bounded query (uses indexed taxonomies.displayOrder)
        const collRef = collection(db, TAXONOMIES_COLLECTION);
        const q = query(collRef, orderBy('displayOrder', 'asc'), limit(TAXONOMIES_MAX_DOCS));
        const snapshot = await getDocs(q);
        if (!snapshot.empty) {
          const items: TaxonomyItem[] = snapshot.docs.map((d) =>
            this.normalizeTaxonomyItem(d.data(), d.id)
          );

          items.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));

          this.cache = items;
          this.isInitialized = true;
          this.saveToLocalStorage(items);
          this.notifySubscribers();

          return items;
        } else {
          // Fallback to default seeds in memory (explicit admin action triggers seeding)
          const fallback = this.generateDefaultItemsWithIds();
          this.cache = fallback;
          this.isInitialized = true;
          this.saveToLocalStorage(fallback);
          this.notifySubscribers();
          return fallback;
        }
      } catch (err) {
        console.warn('[TaxonomyService] Fetch error, returning cached seeds:', err);
        const fallback = this.cache.length > 0 ? this.cache : this.generateDefaultItemsWithIds();
        return fallback;
      } finally {
        this.initPromise = null;
      }
    })();

    if (!forceRefresh) this.initPromise = work;
    const result = await work;
    return type ? result.filter((i) => i.type === type) : [...result];
  }

  public async ensureTaxonomyItemExists(type: TaxonomyDimensionType, name: string): Promise<void> {
    if (!name || !name.trim()) return;
    const trimmed = name.trim();
    const candidateSlug = generateTaxonomySlug(trimmed);
    const candidateBase = trimmed.replace(/\s*\([^)]*\)\s*/g, '').trim().toLowerCase();
    const existing = this.getTaxonomiesSync(type);
    const found = existing.find((i) => {
      const existingName = (typeof i.name === 'string' ? i.name : '').toLowerCase().trim();
      const existingBase = existingName.replace(/\s*\([^)]*\)\s*/g, '').trim();
      const existingSlug = (typeof i.slug === 'string' ? i.slug : '').toLowerCase().trim();
      return (
        existingName === trimmed.toLowerCase() ||
        (candidateSlug && existingSlug === candidateSlug) ||
        (candidateBase && existingBase === candidateBase)
      );
    });
    if (!found && candidateSlug) {
      await this.createTaxonomyItem({
        type,
        name: trimmed,
        slug: candidateSlug,
        description: `Auto-registered from product catalog`,
        descriptionBN: `প্রোডাক্ট ক্যাটালগ থেকে স্বয়ংক্রিয়ভাবে যুক্ত`,
        displayOrder: existing.length + 1,
        isActive: true,
        isFeatured: false,
        isPopular: false
      }).catch(err => console.warn('[TaxonomyService] Auto-create taxonomy error:', err));
    }
  }

  public getTaxonomiesSync(type?: TaxonomyDimensionType): TaxonomyItem[] {
    const list = this.cache.length > 0 ? this.cache : this.generateDefaultItemsWithIds();
    return type ? list.filter((i) => i.type === type) : list;
  }

  public async createTaxonomyItem(
    itemData: Omit<TaxonomyItem, 'id' | 'createdAt' | 'updatedAt'>
  ): Promise<TaxonomyItem> {
    const slug = itemData.slug?.trim() || generateTaxonomySlug(itemData.name);
    const id = `${itemData.type}_${slug}_${Date.now()}`;
    const now = new Date().toISOString();

    const newItem: TaxonomyItem = {
      ...itemData,
      id,
      slug,
      createdAt: now,
      updatedAt: now,
    };

    try {
      const docRef = doc(db, TAXONOMIES_COLLECTION, id);
      await setDoc(
        docRef,
        sanitizeForFirestore({
          ...newItem,
          serverCreatedAt: serverTimestamp(),
          serverUpdatedAt: serverTimestamp(),
        })
      );

      // Optimistically update local cache
      this.cache = [...this.cache, newItem].sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
      this.saveToLocalStorage(this.cache);
      this.notifySubscribers();
      void bumpCatalogMeta(['taxonomiesUpdatedAt']);

      return newItem;
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, `${TAXONOMIES_COLLECTION}/${id}`);
      throw error;
    }
  }

  public async updateTaxonomyItem(id: string, updates: Partial<TaxonomyItem>): Promise<void> {
    const now = new Date().toISOString();
    const cleanUpdates = {
      ...updates,
      updatedAt: now,
    };

    try {
      const docRef = doc(db, TAXONOMIES_COLLECTION, id);
      const existing = this.cache.find((i) => i.id === id);
      const merged = {
        ...(existing || {}),
        ...cleanUpdates,
        id,
        serverUpdatedAt: serverTimestamp(),
      };
      await setDoc(docRef, sanitizeForFirestore(merged), { merge: true });

      // Update local cache
      this.cache = this.cache.map((item) => (item.id === id ? { ...item, ...cleanUpdates } : item));
      this.saveToLocalStorage(this.cache);
      this.notifySubscribers();
      void bumpCatalogMeta(['taxonomiesUpdatedAt']);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `${TAXONOMIES_COLLECTION}/${id}`);
      throw error;
    }
  }

  public async deleteTaxonomyItem(id: string): Promise<void> {
    try {
      const docRef = doc(db, TAXONOMIES_COLLECTION, id);
      await deleteDoc(docRef);

      // Update local cache
      this.cache = this.cache.filter((item) => item.id !== id);
      this.saveToLocalStorage(this.cache);
      this.notifySubscribers();
      void bumpCatalogMeta(['taxonomiesUpdatedAt']);
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `${TAXONOMIES_COLLECTION}/${id}`);
      throw error;
    }
  }

  public async reorderTaxonomies(orderedIds: string[]): Promise<void> {
    try {
      const batch = writeBatch(db);
      const updatedCache = [...this.cache];

      orderedIds.forEach((id, index) => {
        const item = updatedCache.find((i) => i.id === id);
        if (item) {
          item.displayOrder = index + 1;
          const docRef = doc(db, TAXONOMIES_COLLECTION, id);
          batch.set(
            docRef,
            sanitizeForFirestore({
              ...item,
              displayOrder: index + 1,
              serverUpdatedAt: serverTimestamp(),
            }),
            { merge: true }
          );
        }
      });

      await batch.commit();

      this.cache = updatedCache.sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0));
      this.saveToLocalStorage(this.cache);
      this.notifySubscribers();
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, TAXONOMIES_COLLECTION);
      throw error;
    }
  }

  public async seedDefaultTaxonomies(): Promise<{ createdCount: number }> {
    try {
      const batch = writeBatch(db);
      let count = 0;
      const now = new Date().toISOString();

      for (const seed of DEFAULT_TAXONOMIES_SEEDS) {
        const id = `${seed.type}_${seed.slug}`;
        const docRef = doc(db, TAXONOMIES_COLLECTION, id);
        batch.set(
          docRef,
          sanitizeForFirestore({
            ...seed,
            id,
            createdAt: now,
            updatedAt: now,
            serverCreatedAt: serverTimestamp(),
            serverUpdatedAt: serverTimestamp(),
          }),
          { merge: true }
        );
        count++;
      }

      await batch.commit();
      void bumpCatalogMeta(['taxonomiesUpdatedAt']);
      await this.fetchTaxonomies(undefined, true);
      return { createdCount: count };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, TAXONOMIES_COLLECTION);
      throw error;
    }
  }

  public async batchAssignTaxonomyToProducts(
    dimensionType: TaxonomyDimensionType,
    taxonomyName: string,
    productIds: string[]
  ): Promise<{ modifiedCount: number }> {
    if (!productIds || productIds.length === 0) return { modifiedCount: 0 };

    try {
      const batch = writeBatch(db);
      const uniqueIds = Array.from(new Set(productIds));
      const prodsSnap = await Promise.all(
        uniqueIds.map((id) => getDoc(doc(db, 'products', id)))
      );
      let modified = 0;

      prodsSnap.forEach((docSnap) => {
        if (!docSnap.exists()) return;
        const currentData = docSnap.data() as Product;
        const updates: Partial<Product> = {};

        switch (dimensionType) {
          case 'brand':
            updates.brand = taxonomyName;
            break;
          case 'category':
            updates.category = taxonomyName;
            break;
          case 'routine_step':
            updates.routineStep = taxonomyName;
            break;
          case 'skin_type': {
            const current = Array.isArray(currentData.skinTypes) ? currentData.skinTypes : [];
            if (!current.some(s => typeof s === 'string' && s.toLowerCase() === taxonomyName.toLowerCase())) {
              updates.skinTypes = [...current, taxonomyName];
            }
            break;
          }
          case 'skin_concern': {
            const current = Array.isArray(currentData.concerns) ? currentData.concerns : [];
            if (!current.some(c => typeof c === 'string' && c.toLowerCase() === taxonomyName.toLowerCase())) {
              updates.concerns = [...current, taxonomyName];
            }
            break;
          }
          case 'target_benefit': {
            const current = Array.isArray(currentData.benefits) ? currentData.benefits : [];
            if (!current.some(b => typeof b === 'string' && b.toLowerCase() === taxonomyName.toLowerCase())) {
              updates.benefits = [...current, taxonomyName];
            }
            break;
          }
          case 'ingredient': {
            const current = Array.isArray(currentData.keyIngredients) ? currentData.keyIngredients : [];
            if (!current.some(i => typeof i === 'string' && i.toLowerCase() === taxonomyName.toLowerCase())) {
              updates.keyIngredients = [...current, taxonomyName];
            }
            break;
          }
        }

        if (Object.keys(updates).length > 0) {
          const docRef = doc(db, 'products', docSnap.id);
          batch.update(docRef, { ...updates, updatedAt: new Date().toISOString() });
          modified++;
        }
      });

      if (modified > 0) {
        await batch.commit();
        queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
        queryClient.invalidateQueries({ queryKey: queryKeys.taxonomies.all });
      }

      return { modifiedCount: modified };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products');
      throw error;
    }
  }

  public async batchUnassignTaxonomyFromProducts(
    dimensionType: TaxonomyDimensionType,
    taxonomyName: string,
    productIds: string[]
  ): Promise<{ modifiedCount: number }> {
    if (!productIds || productIds.length === 0) return { modifiedCount: 0 };

    try {
      const batch = writeBatch(db);
      const uniqueIds = Array.from(new Set(productIds));
      const prodsSnap = await Promise.all(
        uniqueIds.map((id) => getDoc(doc(db, 'products', id)))
      );
      let modified = 0;

      prodsSnap.forEach((docSnap) => {
        if (!docSnap.exists()) return;
        const currentData = docSnap.data() as Product;
        const updates: Partial<Product> = {};

        switch (dimensionType) {
          case 'brand':
            if (currentData.brand?.toLowerCase() === taxonomyName.toLowerCase()) {
              updates.brand = '';
            }
            break;
          case 'category':
            if (currentData.category?.toLowerCase() === taxonomyName.toLowerCase()) {
              updates.category = 'Other';
            }
            break;
          case 'routine_step':
            if (currentData.routineStep?.toLowerCase() === taxonomyName.toLowerCase()) {
              updates.routineStep = '';
            }
            break;
          case 'skin_type': {
            const current = Array.isArray(currentData.skinTypes) ? currentData.skinTypes : [];
            updates.skinTypes = current.filter(s => typeof s === 'string' && s.toLowerCase() !== taxonomyName.toLowerCase());
            break;
          }
          case 'skin_concern': {
            const current = Array.isArray(currentData.concerns) ? currentData.concerns : [];
            updates.concerns = current.filter(c => typeof c === 'string' && c.toLowerCase() !== taxonomyName.toLowerCase());
            break;
          }
          case 'target_benefit': {
            const current = Array.isArray(currentData.benefits) ? currentData.benefits : [];
            updates.benefits = current.filter(b => typeof b === 'string' && b.toLowerCase() !== taxonomyName.toLowerCase());
            break;
          }
          case 'ingredient': {
            const current = Array.isArray(currentData.keyIngredients) ? currentData.keyIngredients : [];
            updates.keyIngredients = current.filter(i => typeof i === 'string' && i.toLowerCase() !== taxonomyName.toLowerCase());
            break;
          }
        }

        if (Object.keys(updates).length > 0) {
          const docRef = doc(db, 'products', docSnap.id);
          batch.update(docRef, { ...updates, updatedAt: new Date().toISOString() });
          modified++;
        }
      });

      if (modified > 0) {
        await batch.commit();
        queryClient.invalidateQueries({ queryKey: queryKeys.products.all });
        queryClient.invalidateQueries({ queryKey: queryKeys.taxonomies.all });
      }

      return { modifiedCount: modified };
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, 'products');
      throw error;
    }
  }
}

export const taxonomyService = new TaxonomyService();
