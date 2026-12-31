import fs from 'fs';
import path from 'path';
import { initializeApp, deleteApp } from 'firebase/app';
import { getFirestore, collection, getDocs, terminate } from 'firebase/firestore';
import firebaseConfigJson from '../firebase-applet-config.json';
import { INITIAL_PRODUCTS } from '../src/data/allProducts';
import { BRAND_SEO_PROFILES } from '../src/data/brandProfiles';
import { INITIAL_SKINCARE_GUIDES } from '../src/data/skincareGuides';
import { INGREDIENT_LIBRARY } from '../src/data/ingredientLibrary';
import { SKIN_CONCERN_LIBRARY } from '../src/data/skinConcerns';
import { getProductPath, getProductSlugOrId, isCleanProductSlug } from '../src/utils/productSlug';
import { encodeSeoPageDocId, normalizeSeoPath } from '../src/utils/seoPath';

interface SeoMetaPayload {
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage: string;
  ogImageWidth?: number;
  ogImageHeight?: number;
  ogImageType?: string;
  ogImageAlt?: string;
  ogType?: string;
  noindex?: boolean;
  productMeta?: {
    brand?: string;
    availability?: 'in stock' | 'out of stock';
    priceAmount?: number;
    priceCurrency?: string;
    retailerItemId?: string;
  };
  jsonLd?: Record<string, any> | Array<Record<string, any>>;
}

const rawBaseUrl = (
  process.env.SITE_URL ||
  process.env.VITE_SITE_URL ||
  process.env.APP_URL ||
  'https://koreanskinfood.com'
)
  .trim()
  .replace(/\/+$/, '');
const SITE_URL = /^https?:\/\//i.test(rawBaseUrl) ? rawBaseUrl : `https://${rawBaseUrl}`;
const DEFAULT_OG_IMAGE = `${SITE_URL}/og-banner.jpg`;

const PROJECT_ID =
  process.env.VITE_FIREBASE_PROJECT_ID ||
  (firebaseConfigJson as any).projectId ||
  'gen-lang-client-0633897500';
const API_KEY =
  process.env.VITE_FIREBASE_API_KEY ||
  (firebaseConfigJson as any).apiKey ||
  '';
const DATABASE_ID =
  process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
  (firebaseConfigJson as any).firestoreDatabaseId ||
  'ai-studio-koreanskinfoodbd-59297321-4843-435b-aad0-f55eda410cd4';

function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripHtml(value: unknown): string {
  if (!value) return '';
  return String(value)
    .replace(/<[^>]*>?/gm, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function slugifySegment(value: string): string {
  return String(value || '')
    .toLowerCase()
    .trim()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function isSafeRouteSegment(segment: string): boolean {
  if (!segment || segment.length > 160) return false;
  if (segment.includes('/') || segment.includes('\\') || segment.includes('..')) return false;
  if (/[<>:"|?*\x00-\x1F]/.test(segment)) return false;
  return true;
}

function decodeFirestoreValue(val: any): any {
  if (!val || typeof val !== 'object') return undefined;
  if ('stringValue' in val) return val.stringValue;
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return val.timestampValue;
  if ('arrayValue' in val) {
    const values = val.arrayValue?.values;
    return Array.isArray(values) ? values.map(decodeFirestoreValue) : [];
  }
  if ('mapValue' in val) {
    const fields = val.mapValue?.fields || {};
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  return undefined;
}

function decodeFirestoreDocument(docObj: any): Record<string, any> {
  const namePath = String(docObj?.name || '');
  const docId = namePath.split('/').pop() || '';
  const fields = docObj?.fields || {};
  const decoded: Record<string, any> = { id: docId };
  for (const [k, v] of Object.entries(fields)) {
    decoded[k] = decodeFirestoreValue(v);
  }
  if (!decoded.id) decoded.id = docId;
  return decoded;
}

const PRODUCT_SEO_FIELDS = [
  'id', 'name', 'brand', 'ml', 'seoSlug', 'seoTitle', 'metaTitle', 'metaDescription',
  'description', 'price', 'retailPrice', 'discountPrice', 'discountRetailPrice',
  'stock', 'ogImage', 'image', 'images', 'ogImageAlt', 'imageAltText', 'altText',
  'sku', 'barcode', 'category', 'noindex', 'updated_at', 'isDeleted', 'deleted', 'status',
];

const SEO_OVERRIDE_FIELDS = [
  'id', 'path', 'metaTitle', 'metaDescription', 'ogImage', 'ogImageAlt',
  'canonicalUrl', 'ogType', 'noindex',
];

const CATALOG_READ_TOKEN = process.env.FIRESTORE_CATALOG_READ_TOKEN || '';
const REQUIRE_LIVE_CATALOG = process.env.CI === 'true' || process.env.REQUIRE_LIVE_CATALOG === 'true';

function normalizeSdkValue(val: any): any {
  if (val === null || val === undefined) return val;
  if (typeof val === 'object') {
    if (typeof val.toDate === 'function') {
      try {
        return val.toDate().toISOString();
      } catch {
        return undefined;
      }
    }
    if (Array.isArray(val)) return val.map(normalizeSdkValue);
    const out: Record<string, any> = {};
    for (const [k, v] of Object.entries(val)) {
      out[k] = normalizeSdkValue(v);
    }
    return out;
  }
  return val;
}

async function fetchPublicCollectionViaRest(collectionName: string, maxPages = 30): Promise<any[]> {
  const docs: any[] = [];
  let pageToken = '';
  const baseEndpoint = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
    PROJECT_ID
  )}/databases/${encodeURIComponent(DATABASE_ID)}/documents/${encodeURIComponent(collectionName)}`;

  for (let page = 0; page < maxPages; page++) {
    let json: any;
    let lastError = 'unknown error';
    for (let attempt = 0; attempt < 3; attempt++) {
      const qs = new URLSearchParams({ pageSize: '300' });
      if (pageToken) qs.set('pageToken', pageToken);
      try {
        const res = await fetch(`${baseEndpoint}?${qs.toString()}`, {
          signal: AbortSignal.timeout(20000),
          ...(CATALOG_READ_TOKEN ? { headers: { Authorization: `Bearer ${CATALOG_READ_TOKEN}` } } : {}),
        });
        if (res.ok) {
          json = await res.json();
          break;
        }
        const errorBody: any = await res.json().catch(() => ({}));
        const reason = String(errorBody?.error?.status || '').replace(/[^A-Z_]/g, '');
        lastError = `HTTP ${res.status} ${reason}`;
        if (res.status !== 429 && res.status < 500) break;
      } catch (err: any) {
        lastError = String(err?.name || 'FetchError').replace(/[^A-Za-z_]/g, '');
      }
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
    if (!json) throw new Error(`${collectionName}: ${lastError} (page ${page + 1})`);
    if (Array.isArray(json.documents)) {
      for (const d of json.documents) docs.push(decodeFirestoreDocument(d));
    }
    if (!json.nextPageToken) return docs;
    pageToken = json.nextPageToken;
  }
  throw new Error(`${collectionName}: pagination limit reached; refusing incomplete catalog`);
}

async function fetchPublicCollectionViaSdk(db: ReturnType<typeof getFirestore>, collectionName: string): Promise<any[]> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  try {
    const snap = await Promise.race([
      getDocs(collection(db, collectionName)),
      new Promise<never>((_, reject) => {
        timeoutId = setTimeout(() => reject(new Error(`${collectionName}: Firestore SDK timeout`)), 20000);
      }),
    ]);
    return snap.docs.map((docSnap) => {
      const data = normalizeSdkValue(docSnap.data()) || {};
      return {
        ...data,
        id: data.id || docSnap.id,
      };
    });
  } finally {
    if (timeoutId) clearTimeout(timeoutId);
  }
}

async function fetchPublicCollections(): Promise<{
  products: any[];
  articles: any[];
  seoPages: any[];
  brands: any[];
  taxonomies: any[];
  youtubeShorts: any[];
  siteSettings: any[];
  settings: any[];
}> {
  const sdkConfig = {
    ...(firebaseConfigJson as Record<string, any>),
    projectId: PROJECT_ID,
    ...(API_KEY ? { apiKey: API_KEY } : {}),
  };

  let app: ReturnType<typeof initializeApp> | null = null;
  let db: ReturnType<typeof getFirestore> | null = null;

  try {
    app = initializeApp(sdkConfig, `seo-prerender-${Date.now()}`);
    db = getFirestore(app, DATABASE_ID);
  } catch (err: any) {
    console.warn('[Prerender SEO] Firestore SDK init failed:', err?.message || err);
  }

  const safeFetch = async (name: string) => {
    try {
      let data: any[] | null = null;
      if (db) {
        try {
          data = await fetchPublicCollectionViaSdk(db, name);
        } catch (sdkErr: any) {
          if (CATALOG_READ_TOKEN) {
            data = await fetchPublicCollectionViaRest(name);
          } else {
            throw sdkErr;
          }
        }
      } else if (CATALOG_READ_TOKEN) {
        data = await fetchPublicCollectionViaRest(name);
      } else {
        throw new Error('Firestore client unavailable');
      }
      console.log(`[Prerender SEO] ${name}: ${data.length} live documents`);
      return data;
    } catch (err: any) {
      console.warn(`[Prerender SEO] ${name} fetch failed: ${err?.message || 'unknown error'}`);
      if (name === 'products' && REQUIRE_LIVE_CATALOG) throw err;
      return [];
    }
  };

  try {
    const [products, articles, seoPages, brands, taxonomies, youtubeShorts, siteSettings, settings] =
      await Promise.all([
        safeFetch('products'),
        safeFetch('educational_articles'),
        safeFetch('seo_pages'),
        safeFetch('brands'),
        safeFetch('taxonomies'),
        safeFetch('youtube_shorts'),
        safeFetch('site_settings'),
        safeFetch('settings'),
      ]);
    return { products, articles, seoPages, brands, taxonomies, youtubeShorts, siteSettings, settings };
  } finally {
    if (db) {
      await terminate(db).catch(() => {});
    }
    if (app) {
      await deleteApp(app).catch(() => {});
    }
  }
}

const SAFE_PUBLIC_SETTING_KEYS = new Set([
  'containerId',
  'measurementId',
  'pixelId',
  'appId',
  'apiVersion',
  'testEventCode',
]);

function stripSensitiveFields(val: any): any {
  if (val === null || val === undefined) return val;
  if (Array.isArray(val)) return val.map(stripSensitiveFields);
  if (typeof val !== 'object') {
    if (typeof val === 'string' && val.startsWith('data:') && val.length > 2048) {
      return '';
    }
    return val;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (/token|secret|password|key/i.test(k) && !SAFE_PUBLIC_SETTING_KEYS.has(k)) {
      continue;
    }
    if (/^oauth/i.test(k)) {
      continue;
    }
    out[k] = stripSensitiveFields(v);
  }
  return out;
}

function sanitizeTrackingSettingsForSnapshot(raw: any): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  const cleaned = stripSensitiveFields(raw);
  if (cleaned.metaCapi && typeof cleaned.metaCapi === 'object') {
    cleaned.metaCapi = {
      ...cleaned.metaCapi,
      accessToken: '',
    };
  }
  return cleaned;
}

function sanitizeGmbForSnapshot(raw: any): Record<string, any> | null {
  if (!raw || typeof raw !== 'object') return null;
  return stripSensitiveFields(raw);
}

function sanitizeDocForSnapshot(docObj: any): any {
  if (!docObj || typeof docObj !== 'object') return docObj;
  if (Array.isArray(docObj)) return docObj.map(sanitizeDocForSnapshot);
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(docObj)) {
    if (typeof v === 'string' && v.startsWith('data:') && v.length > 2048) {
      out[k] = '';
    } else if (v && typeof v === 'object') {
      out[k] = sanitizeDocForSnapshot(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Optimizes Cloudinary URLs into a guaranteed 1200x630 JPEG with clean white padding so
 * Facebook, WhatsApp, Messenger, LinkedIn, Telegram, and X/Twitter always render the product image
 * (including when the original upload is WebP, PNG, or square).
 */
function buildSocialOgImage(rawImage?: string): {
  url: string;
  width?: number;
  height?: number;
  type?: string;
} {
  const clean = typeof rawImage === 'string' ? rawImage.trim() : '';
  if (!clean) {
    return { url: DEFAULT_OG_IMAGE, type: 'image/jpeg' };
  }

  const absolute = /^https?:\/\//i.test(clean)
    ? clean
    : `${SITE_URL}${clean.startsWith('/') ? clean : `/${clean}`}`;

  const cloudinaryMatch = absolute.match(
    /^(https?:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/i
  );
  if (cloudinaryMatch) {
    const prefix = cloudinaryMatch[1].replace(/^http:/i, 'https:');
    let rest = cloudinaryMatch[2];
    // Strip existing leading transformation segment if present before version (v12345/)
    const versionIdx = rest.search(/(?:^|\/)v\d+\//);
    if (versionIdx > 0) {
      rest = rest.slice(versionIdx + 1);
    }
    // Convert .webp / .avif / .png extension to .jpg for universal social scraper compatibility
    rest = rest.replace(/\.(webp|avif|png)(\?.*)?$/i, '.jpg$2');
    return {
      url: `${prefix}c_pad,w_1200,h_630,b_white,f_jpg,q_auto:good/${rest}`,
      width: 1200,
      height: 630,
      type: 'image/jpeg'
    };
  }

  const lower = absolute.toLowerCase();
  const inferredType = lower.endsWith('.png')
    ? 'image/png'
    : lower.endsWith('.webp')
      ? 'image/webp'
      : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
        ? 'image/jpeg'
        : undefined;

  return { url: absolute, type: inferredType };
}

function injectMetaIntoHtml(baseHtml: string, meta: SeoMetaPayload): string {
  const robots = meta.noindex
    ? 'noindex, nofollow'
    : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';
  const imageAlt = meta.ogImageAlt || meta.title;
  const ogType = meta.ogType || 'website';

  const lines: string[] = [
    '<!-- Pre-rendered SEO & OpenGraph Metadata (Social Crawler Ready) -->',
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}" />`,
    `<meta name="robots" content="${robots}" />`,
    `<link rel="canonical" href="${escapeHtml(meta.canonicalUrl)}" />`,
    `<meta property="og:site_name" content="Korean Skin Food BD" />`,
    `<meta property="og:locale" content="en_US" />`,
    `<meta property="og:type" content="${escapeHtml(ogType)}" />`,
    `<meta property="og:url" content="${escapeHtml(meta.canonicalUrl)}" />`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}" />`,
    `<meta property="og:image" content="${escapeHtml(meta.ogImage)}" />`
  ];

  if (meta.ogImage.startsWith('https://')) {
    lines.push(`<meta property="og:image:secure_url" content="${escapeHtml(meta.ogImage)}" />`);
  }
  if (meta.ogImageType) {
    lines.push(`<meta property="og:image:type" content="${escapeHtml(meta.ogImageType)}" />`);
  }
  if (meta.ogImageWidth) {
    lines.push(`<meta property="og:image:width" content="${meta.ogImageWidth}" />`);
  }
  if (meta.ogImageHeight) {
    lines.push(`<meta property="og:image:height" content="${meta.ogImageHeight}" />`);
  }
  lines.push(`<meta property="og:image:alt" content="${escapeHtml(imageAlt)}" />`);

  if (meta.productMeta) {
    if (meta.productMeta.brand) {
      lines.push(
        `<meta property="product:brand" content="${escapeHtml(meta.productMeta.brand)}" />`
      );
    }
    if (meta.productMeta.availability) {
      lines.push(
        `<meta property="product:availability" content="${escapeHtml(meta.productMeta.availability)}" />`
      );
    }
    lines.push(`<meta property="product:condition" content="new" />`);
    if (typeof meta.productMeta.priceAmount === 'number' && meta.productMeta.priceAmount > 0) {
      lines.push(
        `<meta property="product:price:amount" content="${meta.productMeta.priceAmount}" />`
      );
      lines.push(
        `<meta property="product:price:currency" content="${escapeHtml(meta.productMeta.priceCurrency || 'BDT')}" />`
      );
    }
    if (meta.productMeta.retailerItemId) {
      lines.push(
        `<meta property="product:retailer_item_id" content="${escapeHtml(meta.productMeta.retailerItemId)}" />`
      );
    }
  }

  lines.push(`<meta name="twitter:card" content="summary_large_image" />`);
  lines.push(`<meta name="twitter:title" content="${escapeHtml(meta.title)}" />`);
  lines.push(`<meta name="twitter:description" content="${escapeHtml(meta.description)}" />`);
  lines.push(`<meta name="twitter:image" content="${escapeHtml(meta.ogImage)}" />`);
  lines.push(`<meta name="twitter:image:alt" content="${escapeHtml(imageAlt)}" />`);

  if (meta.jsonLd) {
    const safeJson = JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c');
    lines.push(`<script id="seo-json-ld" type="application/ld+json">${safeJson}</script>`);
  }

  let cleanHtml = baseHtml
    .replace(/<!--\s*Pre-rendered SEO & OpenGraph Metadata \(Social Crawler Ready\)\s*-->/gi, '')
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\s+name=["']description["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']robots["'][^>]*>/gi, '')
    .replace(/<link\s+rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta\s+property=["']product:[^"']+["'][^>]*>/gi, '')
    .replace(/<meta\s+name=["']twitter:[^"']+["'][^>]*>/gi, '')
    .replace(/<script\s+id=["']seo-json-ld["'][^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/\n(?:[ \t]*\r?\n){2,}/g, '\n');

  const injectedBlock = `\n    ${lines.join('\n    ')}\n  `;
  return cleanHtml.replace('</head>', `${injectedBlock}</head>`);
}

function writeHtmlFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, content, 'utf-8');
}

function applySeoOverride(baseMeta: SeoMetaPayload, override: any | null): SeoMetaPayload {
  if (!override) return baseMeta;
  const resolvedOg = override.ogImage ? buildSocialOgImage(override.ogImage) : null;
  let canonicalUrl = baseMeta.canonicalUrl;
  if (override.canonicalUrl && typeof override.canonicalUrl === 'string' && override.canonicalUrl.trim()) {
    const c = override.canonicalUrl.trim();
    canonicalUrl = /^https?:\/\//i.test(c) ? c : `${SITE_URL}${c.startsWith('/') ? c : `/${c}`}`;
  }

  return {
    ...baseMeta,
    title: override.metaTitle?.trim() || baseMeta.title,
    description: override.metaDescription?.trim() || baseMeta.description,
    canonicalUrl,
    ogImage: resolvedOg?.url || baseMeta.ogImage,
    ogImageWidth: resolvedOg ? resolvedOg.width : baseMeta.ogImageWidth,
    ogImageHeight: resolvedOg ? resolvedOg.height : baseMeta.ogImageHeight,
    ogImageType: resolvedOg ? resolvedOg.type : baseMeta.ogImageType,
    ogImageAlt: override.ogImageAlt?.trim() || baseMeta.ogImageAlt,
    ogType: override.ogType || baseMeta.ogType,
    noindex: typeof override.noindex === 'boolean' ? override.noindex : baseMeta.noindex
  };
}

async function main() {
  const distDir = path.resolve(process.cwd(), 'dist');
  const indexHtmlPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexHtmlPath)) {
    if (REQUIRE_LIVE_CATALOG) throw new Error('dist/index.html missing');
    console.warn('[Prerender SEO] dist/index.html not found, skipping prerender.');
    return;
  }

  const baseHtml = fs.readFileSync(indexHtmlPath, 'utf-8');

  // 1. Load live public data from Firestore (gracefully falls back to local data if offline)
  let liveProducts: any[] = [];
  let liveArticles: any[] = [];
  let liveSeoPages: any[] = [];
  let liveBrands: any[] = [];
  let liveTaxonomies: any[] = [];
  let liveYoutubeShorts: any[] = [];
  let liveSiteSettings: any[] = [];
  let liveSettings: any[] = [];

  try {
    const liveData = await fetchPublicCollections().catch((e) => {
      console.warn('[Prerender SEO] Firestore fetch skipped (offline/sandbox):', e?.message || e);
      return {
        products: [],
        articles: [],
        seoPages: [],
        brands: [],
        taxonomies: [],
        youtubeShorts: [],
        siteSettings: [],
        settings: [],
      };
    });
    liveProducts = liveData.products;
    liveArticles = liveData.articles;
    liveSeoPages = liveData.seoPages;
    liveBrands = liveData.brands;
    liveTaxonomies = liveData.taxonomies;
    liveYoutubeShorts = liveData.youtubeShorts;
    liveSiteSettings = liveData.siteSettings;
    liveSettings = liveData.settings;
  } catch (err: any) {
    console.warn('[Prerender SEO] Firestore fetch skipped (offline/sandbox):', err?.message || err);
  }

  if (REQUIRE_LIVE_CATALOG && liveProducts.length === 0) {
    throw new Error('Live Firestore product catalog is unavailable; blocking an incomplete Hosting deployment.');
  }

  // Build lookup map of seo_pages overrides by normalized docId
  const seoOverrideMap = new Map<string, any>();
  for (const page of liveSeoPages) {
    if (page?.id) seoOverrideMap.set(String(page.id), page);
    if (page?.path) {
      seoOverrideMap.set(encodeSeoPageDocId(normalizeSeoPath(String(page.path))), page);
    }
  }
  const getOverrideForPath = (routePath: string) =>
    seoOverrideMap.get(encodeSeoPageDocId(normalizeSeoPath(routePath))) || null;

  // Merge live Firestore products with bundled INITIAL_PRODUCTS (live wins)
  const productMap = new Map<string, any>();
  for (const p of INITIAL_PRODUCTS) {
    productMap.set(p.id, p);
  }
  for (const p of liveProducts) {
    if (p?.id) productMap.set(p.id, p);
  }
  const activeProducts = Array.from(productMap.values()).filter(
    (p) => p && p.id && !p.isDeleted && !p.deleted && p.status !== 'deleted'
  );

  let productFilesWritten = 0;
  const discoveredBrandNames = new Set<string>();
  const sitemapUrls: Array<{ loc: string; lastmod: string; priority: string; changefreq: string }> =
    [];
  const todayIso = new Date().toISOString().split('T')[0];

  // 2. Pre-render every product route (/product/<seoSlug>.html and /product/<id>.html)
  for (const product of activeProducts) {
    const brandName = String(product.brand || 'Korean Skin Food BD').trim();
    if (brandName && brandName.toLowerCase() !== 'korean skin food bd') {
      discoveredBrandNames.add(brandName);
    }

    const sizeSuffix =
      product.ml && String(product.ml).trim() && !String(product.name || '').includes(String(product.ml).trim())
        ? ` ${String(product.ml).trim()}`
        : '';
    const title =
      (product.seoTitle || product.metaTitle)?.trim() ||
      `${product.name}${sizeSuffix} | Price in Bangladesh | Korean Skin Food BD`;

    const rawDesc =
      product.metaDescription?.trim() ||
      stripHtml(product.description) ||
      `Shop authentic ${product.name} in Bangladesh at Korean Skin Food BD. Explore ingredients, skin benefits, and fast nationwide delivery.`;
    const description = rawDesc.length > 260 ? `${rawDesc.slice(0, 257).trim()}...` : rawDesc;

    const regularPrice =
      typeof product.price === 'number' && product.price > 0
        ? product.price
        : Number(product.retailPrice || 0);
    const salePrice =
      typeof product.discountPrice === 'number' && product.discountPrice > 0
        ? product.discountPrice
        : typeof product.discountRetailPrice === 'number' && product.discountRetailPrice > 0
          ? product.discountRetailPrice
          : regularPrice;
    const activePrice = salePrice > 0 ? salePrice : regularPrice;
    const inStock = Number(product.stock ?? 0) > 0;

    const productPath = getProductPath(product);
    const canonicalUrl = `${SITE_URL}${productPath}`;
    const primaryRawImg =
      product.ogImage ||
      product.image ||
      (Array.isArray(product.images) && product.images[0]) ||
      DEFAULT_OG_IMAGE;
    const socialImg = buildSocialOgImage(primaryRawImg);
    const imageAlt =
      product.ogImageAlt ||
      product.imageAltText ||
      product.altText ||
      `${product.name} - ${brandName} authentic Korean skincare in Bangladesh`;

    const brandSlug = slugifySegment(brandName);
    const productSchema: Record<string, any> = {
      '@context': 'https://schema.org',
      '@type': 'Product',
      '@id': `${canonicalUrl}#product`,
      name: product.name,
      image: [socialImg.url, product.image, ...(Array.isArray(product.images) ? product.images : [])].filter(
        Boolean
      ),
      description: stripHtml(product.description) || description,
      sku: product.sku || product.barcode || product.id,
      brand: { '@type': 'Brand', name: brandName },
      offers: {
        '@type': 'Offer',
        url: canonicalUrl,
        priceCurrency: 'BDT',
        price: activePrice,
        priceValidUntil: '2028-12-31',
        availability: inStock ? 'https://schema.org/InStock' : 'https://schema.org/OutOfStock',
        itemCondition: 'https://schema.org/NewCondition',
        seller: { '@type': 'Organization', name: 'Korean Skin Food BD' }
      }
    };

    const breadcrumbSchema = {
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: `${SITE_URL}/` },
        {
          '@type': 'ListItem',
          position: 2,
          name: product.category || 'Skincare',
          item: `${SITE_URL}/shop?category=${encodeURIComponent(product.category || 'All')}`
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: brandName,
          item: `${SITE_URL}/brand/${brandSlug}`
        },
        { '@type': 'ListItem', position: 4, name: product.name, item: canonicalUrl }
      ]
    };

    const baseMeta: SeoMetaPayload = {
      title,
      description,
      canonicalUrl,
      ogImage: socialImg.url,
      ogImageWidth: socialImg.width,
      ogImageHeight: socialImg.height,
      ogImageType: socialImg.type,
      ogImageAlt: imageAlt,
      ogType: 'product',
      noindex: Boolean(product.noindex),
      productMeta: {
        brand: brandName,
        availability: inStock ? 'in stock' : 'out of stock',
        priceAmount: activePrice,
        priceCurrency: 'BDT',
        retailerItemId: product.sku || product.barcode || product.id
      },
      jsonLd: [productSchema, breadcrumbSchema]
    };

    const finalMeta = applySeoOverride(baseMeta, getOverrideForPath(productPath));
    const renderedHtml = injectMetaIntoHtml(baseHtml, finalMeta);

    const primarySegment = getProductSlugOrId(product);
    if (isSafeRouteSegment(primarySegment)) {
      writeHtmlFile(path.join(distDir, 'product', `${primarySegment}.html`), renderedHtml);
      productFilesWritten++;
    }

    // Also emit alias file by product.id if seoSlug differs from id so legacy/ID links get rich OG previews too
    if (
      isCleanProductSlug(product.seoSlug) &&
      product.id &&
      product.id !== primarySegment &&
      isSafeRouteSegment(product.id)
    ) {
      writeHtmlFile(path.join(distDir, 'product', `${product.id}.html`), renderedHtml);
      productFilesWritten++;
    }

    if (!finalMeta.noindex) {
      const lastmod =
        typeof product.updated_at === 'string' && product.updated_at.length >= 10
          ? product.updated_at.slice(0, 10)
          : todayIso;
      sitemapUrls.push({ loc: canonicalUrl, lastmod, priority: '0.8', changefreq: 'weekly' });
    }
  }

  // 3. Pre-render brand pages (/brand/<slug>.html)
  const brandSlugMap = new Map<string, { name: string; description: string; image?: string }>();
  for (const [slug, profile] of Object.entries(BRAND_SEO_PROFILES)) {
    brandSlugMap.set(slug, {
      name: profile.name,
      description:
        profile.description ||
        `Explore authentic ${profile.name} Korean skincare products in Bangladesh at Korean Skin Food BD.`
    });
  }
  for (const b of liveBrands) {
    const slug = slugifySegment(b?.slug || b?.name || b?.id || '');
    if (slug && !brandSlugMap.has(slug)) {
      brandSlugMap.set(slug, {
        name: b.name || slug,
        description:
          b.description ||
          `Explore authentic ${b.name || slug} skincare products in Bangladesh at Korean Skin Food BD.`,
        image: b.logo || b.image
      });
    }
  }
  for (const bName of discoveredBrandNames) {
    const slug = slugifySegment(bName);
    if (slug && !brandSlugMap.has(slug)) {
      brandSlugMap.set(slug, {
        name: bName,
        description: `Shop authentic ${bName} Korean skincare products in Bangladesh at Korean Skin Food BD with nationwide Cash on Delivery.`
      });
    }
  }

  let brandFilesWritten = 0;
  for (const [slug, info] of brandSlugMap.entries()) {
    if (!isSafeRouteSegment(slug)) continue;
    const routePath = `/brand/${slug}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const socialImg = buildSocialOgImage(info.image || DEFAULT_OG_IMAGE);
    const finalMeta = applySeoOverride(
      {
        title: `${info.name} in Bangladesh | Korean Skin Food BD`,
        description: info.description,
        canonicalUrl,
        ogImage: socialImg.url,
        ogImageWidth: socialImg.width,
        ogImageHeight: socialImg.height,
        ogImageType: socialImg.type,
        ogImageAlt: `${info.name} Korean Skincare in Bangladesh`,
        ogType: 'website'
      },
      getOverrideForPath(routePath)
    );
    writeHtmlFile(path.join(distDir, 'brand', `${slug}.html`), injectMetaIntoHtml(baseHtml, finalMeta));
    brandFilesWritten++;
    sitemapUrls.push({ loc: canonicalUrl, lastmod: todayIso, priority: '0.7', changefreq: 'weekly' });
  }

  // 4. Pre-render educational guides (/guide/<slug>.html)
  const guideMap = new Map<string, any>();
  for (const g of INITIAL_SKINCARE_GUIDES) {
    guideMap.set(g.slug.toLowerCase(), g);
  }
  for (const a of liveArticles) {
    const slug = String(a?.slug || a?.id || '').trim().toLowerCase();
    if (slug && !a.isDeleted && a.status !== 'draft') {
      guideMap.set(slug, a);
    }
  }

  let guideFilesWritten = 0;
  for (const [slug, guide] of guideMap.entries()) {
    if (!isSafeRouteSegment(slug)) continue;
    const routePath = `/guide/${slug}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const socialImg = buildSocialOgImage(guide.ogImage || guide.heroImage || guide.image || DEFAULT_OG_IMAGE);
    const finalMeta = applySeoOverride(
      {
        title: `${guide.seoTitle || guide.title} | Korean Skin Food BD`,
        description:
          guide.metaDescription ||
          guide.excerpt ||
          `Read ${guide.title} on Korean Skin Food BD — practical K-Beauty routines and ingredient education for Bangladesh.`,
        canonicalUrl,
        ogImage: socialImg.url,
        ogImageWidth: socialImg.width,
        ogImageHeight: socialImg.height,
        ogImageType: socialImg.type,
        ogImageAlt: guide.title,
        ogType: 'article'
      },
      getOverrideForPath(routePath)
    );
    writeHtmlFile(path.join(distDir, 'guide', `${slug}.html`), injectMetaIntoHtml(baseHtml, finalMeta));
    guideFilesWritten++;
    sitemapUrls.push({ loc: canonicalUrl, lastmod: todayIso, priority: '0.7', changefreq: 'monthly' });
  }

  // 5. Pre-render ingredients & skin concerns
  let eduFilesWritten = 0;
  for (const ing of INGREDIENT_LIBRARY) {
    if (!isSafeRouteSegment(ing.slug)) continue;
    const routePath = `/ingredient/${ing.slug}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const finalMeta = applySeoOverride(
      {
        title: `${ing.name} in Korean Skincare | Korean Skin Food BD`,
        description: ing.summary,
        canonicalUrl,
        ogImage: DEFAULT_OG_IMAGE,
        ogImageType: 'image/jpeg',
        ogType: 'article'
      },
      getOverrideForPath(routePath)
    );
    writeHtmlFile(
      path.join(distDir, 'ingredient', `${ing.slug}.html`),
      injectMetaIntoHtml(baseHtml, finalMeta)
    );
    eduFilesWritten++;
    sitemapUrls.push({ loc: canonicalUrl, lastmod: todayIso, priority: '0.6', changefreq: 'monthly' });
  }

  for (const con of SKIN_CONCERN_LIBRARY) {
    if (!isSafeRouteSegment(con.slug)) continue;
    const routePath = `/concern/${con.slug}`;
    const canonicalUrl = `${SITE_URL}${routePath}`;
    const finalMeta = applySeoOverride(
      {
        title: `Korean Skincare for ${con.title} | Korean Skin Food BD`,
        description: con.summary,
        canonicalUrl,
        ogImage: DEFAULT_OG_IMAGE,
        ogImageType: 'image/jpeg',
        ogType: 'website'
      },
      getOverrideForPath(routePath)
    );
    writeHtmlFile(
      path.join(distDir, 'concern', `${con.slug}.html`),
      injectMetaIntoHtml(baseHtml, finalMeta)
    );
    eduFilesWritten++;
    sitemapUrls.push({ loc: canonicalUrl, lastmod: todayIso, priority: '0.6', changefreq: 'monthly' });
  }

  // 6. Pre-render key storefront static pages
  const staticPages: Array<{ route: string; title: string; description: string; priority: string }> = [
    {
      route: '/shop',
      title: 'Shop Authentic Korean Skincare in Bangladesh | Korean Skin Food BD',
      description:
        'Shop 100% authentic Korean skincare in Bangladesh. Explore cleansers, toners, serums, sunscreens, and moisturizers with fast nationwide delivery.',
      priority: '0.9'
    },
    {
      route: '/brands',
      title: 'Official Korean Skincare Brands in Bangladesh | Korean Skin Food BD',
      description: 'Explore trusted Korean skincare brands available in Bangladesh at Korean Skin Food BD.',
      priority: '0.8'
    },
    {
      route: '/guides',
      title: 'Korean Skincare Guides & Routines | Korean Skin Food BD',
      description:
        'Read practical Korean skincare guides, sunscreen comparisons, and barrier care routines tailored for Bangladesh.',
      priority: '0.8'
    },
    {
      route: '/ingredients',
      title: 'Korean Skincare Ingredient Library | Korean Skin Food BD',
      description:
        'Explore key K-Beauty active ingredients including Snail Mucin, Centella Asiatica, Niacinamide, Panthenol, and Ceramides.',
      priority: '0.7'
    },
    {
      route: '/concerns',
      title: 'Shop by Skin Concern | Korean Skin Food BD',
      description:
        'Explore gentle Korean skincare routines by skin concern: hydration, oil control, acne care, barrier repair, and uneven tone.',
      priority: '0.7'
    },
    {
      route: '/authenticity',
      title: 'Authenticity & Sourcing Standards | Korean Skin Food BD',
      description:
        'Learn how Korean Skin Food BD verifies batch codes, expiry dates, and supplier documentation for authentic Korean skincare in Bangladesh.',
      priority: '0.7'
    },
    {
      route: '/skin-quiz',
      title: 'Skin Profile Quiz | Korean Skin Food BD',
      description:
        'Answer 5 quick questions to identify your skin type and discover tailored Korean skincare routines.',
      priority: '0.7'
    },
    {
      route: '/routine-builder',
      title: 'AM & PM Skincare Routine Builder | Korean Skin Food BD',
      description:
        'Build a balanced morning and evening Korean skincare routine with layering tips and active compatibility guidance.',
      priority: '0.7'
    },
    {
      route: '/about-us',
      title: 'About Us | Korean Skin Food BD',
      description:
        'Learn about Korean Skin Food BD, our authentic K-Beauty sourcing standards, and our team in Dhaka, Bangladesh.',
      priority: '0.6'
    },
    {
      route: '/contact-us',
      title: 'Contact Us | Korean Skin Food BD',
      description:
        'Reach Korean Skin Food BD customer support in Dhaka for skincare advice, orders, and wholesale inquiries.',
      priority: '0.6'
    },
    {
      route: '/privacy-policy',
      title: 'Privacy Policy | Korean Skin Food BD',
      description:
        'Read how Korean Skin Food BD collects, uses, and protects your personal information in Bangladesh.',
      priority: '0.4'
    },
    {
      route: '/terms-of-service',
      title: 'Terms of Service | Korean Skin Food BD',
      description: 'Review the terms and conditions for shopping and using Korean Skin Food BD services.',
      priority: '0.4'
    },
    {
      route: '/data-deletion',
      title: 'User Data Deletion Instructions | Korean Skin Food BD',
      description:
        'Official instructions for requesting removal of your account or Facebook Login data from Korean Skin Food BD.',
      priority: '0.4'
    },
    {
      route: '/become-a-creator',
      title: 'Become a K-Beauty Creator | Korean Skin Food BD',
      description:
        'Join the Korean Skin Food BD creator program to review authentic Korean skincare and earn rewards.',
      priority: '0.6'
    }
  ];

  for (const sp of staticPages) {
    const canonicalUrl = `${SITE_URL}${sp.route}`;
    const finalMeta = applySeoOverride(
      {
        title: sp.title,
        description: sp.description,
        canonicalUrl,
        ogImage: DEFAULT_OG_IMAGE,
        ogImageType: 'image/jpeg',
        ogType: 'website'
      },
      getOverrideForPath(sp.route)
    );
    const outFile = path.join(distDir, `${sp.route.slice(1)}.html`);
    writeHtmlFile(outFile, injectMetaIntoHtml(baseHtml, finalMeta));
    sitemapUrls.push({ loc: canonicalUrl, lastmod: todayIso, priority: sp.priority, changefreq: 'weekly' });
  }

  // Update homepage dist/index.html with complete OG URL & any homepage seo_pages override
  const homeMeta = applySeoOverride(
    {
      title: 'Korean Skin Food BD | Authentic Korean Skincare in Bangladesh',
      description:
        'Shop authentic Korean skincare products in Bangladesh at Korean Skin Food BD. Explore trusted Korean beauty brands, skincare essentials, product information and convenient nationwide delivery.',
      canonicalUrl: `${SITE_URL}/`,
      ogImage: DEFAULT_OG_IMAGE,
      ogImageType: 'image/jpeg',
      ogImageAlt: 'Korean Skin Food BD - Authentic Korean Skincare in Bangladesh',
      ogType: 'website'
    },
    getOverrideForPath('/')
  );
  writeHtmlFile(indexHtmlPath, injectMetaIntoHtml(baseHtml, homeMeta));

  // 7. Also refresh dist/sitemap.xml with all live products if we fetched live products
  if (liveProducts.length > 0) {
    const allSitemapEntries = [
      { loc: `${SITE_URL}/`, lastmod: todayIso, priority: '1.0', changefreq: 'daily' },
      ...sitemapUrls
    ];
    const xmlItems = allSitemapEntries
      .map(
        (u) => `  <url>
    <loc>${escapeHtml(u.loc)}</loc>
    <lastmod>${escapeHtml(u.lastmod)}</lastmod>
    <changefreq>${u.changefreq}</changefreq>
    <priority>${u.priority}</priority>
  </url>`
      )
      .join('\n');
    const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${xmlItems}\n</urlset>\n`;
    fs.writeFileSync(path.join(distDir, 'sitemap.xml'), sitemapXml, 'utf-8');

    // 8. Emit sanitized build-time static storefront snapshot (0 Firestore reads for visitors & crawlers)
    const siteSettingsMap = new Map<string, any>();
    for (const docItem of liveSiteSettings) {
      if (docItem?.id) siteSettingsMap.set(String(docItem.id), docItem);
    }
    const settingsMap = new Map<string, any>();
    for (const docItem of liveSettings) {
      if (docItem?.id) settingsMap.set(String(docItem.id), docItem);
    }

    const publicShorts = liveYoutubeShorts.filter(
      (s: any) => s && s.isVisible !== false && s.privacyStatus !== 'private'
    );

    const snapshotPayload = {
      version: 1,
      generatedAt: new Date().toISOString(),
      products: liveProducts.map(sanitizeDocForSnapshot),
      taxonomies: liveTaxonomies.map(sanitizeDocForSnapshot),
      seoPages: liveSeoPages.map(sanitizeDocForSnapshot),
      articles: liveArticles.map(sanitizeDocForSnapshot),
      youtubeShorts: publicShorts.map(sanitizeDocForSnapshot),
      youtubeShortsSettings: settingsMap.has('youtube_shorts_display')
        ? sanitizeDocForSnapshot(settingsMap.get('youtube_shorts_display'))
        : null,
      themes: {
        home: siteSettingsMap.has('theme_home')
          ? sanitizeDocForSnapshot(siteSettingsMap.get('theme_home'))
          : null,
        global: siteSettingsMap.has('theme_global')
          ? sanitizeDocForSnapshot(siteSettingsMap.get('theme_global'))
          : null,
        shop: siteSettingsMap.has('theme_shop')
          ? sanitizeDocForSnapshot(siteSettingsMap.get('theme_shop'))
          : null,
        pages: siteSettingsMap.has('theme_pages')
          ? sanitizeDocForSnapshot(siteSettingsMap.get('theme_pages'))
          : null,
      },
      deliveryMapSummary: siteSettingsMap.has('delivery_map_summary')
        ? sanitizeDocForSnapshot(siteSettingsMap.get('delivery_map_summary'))
        : null,
      trackingSettings: settingsMap.has('tracking')
        ? sanitizeTrackingSettingsForSnapshot(settingsMap.get('tracking'))
        : null,
      googleBusinessProfile: settingsMap.has('google_business_profile')
        ? sanitizeGmbForSnapshot(settingsMap.get('google_business_profile'))
        : null,
    };

    const snapshotPath = path.join(distDir, 'catalog-snapshot.json');
    const snapshotJson = JSON.stringify(snapshotPayload);
    fs.writeFileSync(snapshotPath, snapshotJson, 'utf-8');
    console.log(
      `[Prerender SEO] Wrote dist/catalog-snapshot.json (${(Buffer.byteLength(snapshotJson, 'utf-8') / 1024).toFixed(1)} kB)`
    );
  }

  console.log(
    `[Prerender SEO] Generated static OG/SEO HTML pages: ${productFilesWritten} product files (${activeProducts.length} active products, ${liveProducts.length} live from Firestore), ${brandFilesWritten} brands, ${guideFilesWritten} guides, ${eduFilesWritten} ingredients/concerns, ${staticPages.length} static pages.`
  );
}

main()
  .catch((err) => {
    console.error('[Prerender SEO] Unexpected error:', err);
    if (REQUIRE_LIVE_CATALOG) process.exitCode = 1;
  });
