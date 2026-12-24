import express from 'express';
import { verifyAdminAuth } from '../../middleware/auth';
import {
  getFirestoreCollectionWithToken,
  getFirestoreDocWithToken,
  setFirestoreDocWithToken,
} from '../../config/firebase';

const router = express.Router();

export interface DeliveryAreaPinRecord {
  id: string;
  areaName: string;
  district: string;
  zone: 'inside_dhaka' | 'outside_dhaka';
  lat: number;
  lng: number;
  orderCount: number;
  lastOrderAt: string;
  geocodedAt: string;
}

export interface DeliveryMapSummaryRecord {
  updatedAt: string;
  totalOrdersMapped: number;
  areas: DeliveryAreaPinRecord[];
}

interface AreaRule {
  canonical: string;
  district: string;
  zone: 'inside_dhaka' | 'outside_dhaka';
  keywords: string[];
}

// Canonical Bangladesh neighborhoods (Dhaka) and districts/cities (Nationwide) for PII-safe bucketing.
// Coordinates are NEVER hardcoded here — they are always resolved via Google Maps Platform APIs.
const BANGLADESH_AREA_RULES: AreaRule[] = [
  // Dhaka City Neighborhoods
  { canonical: 'Banani', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['banani', 'বনানী'] },
  { canonical: 'Gulshan', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['gulshan', 'গুলশান'] },
  { canonical: 'Baridhara', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['baridhara', 'বারিধারা', 'baridhara dohs'] },
  { canonical: 'Bashundhara R/A', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['bashundhara', 'basundhara', 'বসুন্ধরা'] },
  { canonical: 'Dhanmondi', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['dhanmondi', 'ধানমন্ডি', 'ধানমণ্ডি'] },
  { canonical: 'Uttara', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['uttara', 'উত্তরা'] },
  { canonical: 'Mirpur', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['mirpur', 'মিরপুর', 'pallabi', 'পল্লবী', 'kazipara', 'shewrapara'] },
  { canonical: 'Mohammadpur', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['mohammadpur', 'mohamadpur', 'মোহাম্মদপুর', 'lalmatia', 'লালমাটিয়া'] },
  { canonical: 'Badda', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['badda', 'বাড্ডা', 'aftabnagar', 'আফতাবনগর', 'banasree', 'বনশ্রী', 'rampura', 'রামপুরা'] },
  { canonical: 'Mohakhali', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['mohakhali', 'মহাখালী', 'niketan', 'নিকেতন'] },
  { canonical: 'Tejgaon', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['tejgaon', 'তেজগাঁও', 'farmgate', 'ফার্মগেট', 'panthapath', 'পান্থপথ'] },
  { canonical: 'Motijheel', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['motijheel', 'মতিঝিল', 'paltan', 'পল্টন', 'kakrail', 'কাকরাইল', 'shantinagar', 'শান্তিনগর', 'malibagh', 'মালিবাগ', 'moghbazar', 'মগবাজার'] },
  { canonical: 'Khilgaon', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['khilgaon', 'খিলগাঁও', 'basabo', 'বাসাবো', 'mugda', 'মুগদা'] },
  { canonical: 'Wari & Old Dhaka', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['wari', 'ওয়ারী', 'lalbagh', 'লালবাগ', 'chawkbazar', 'চকবাজার', 'sutrapur', 'সূত্রাপুর', 'old dhaka', 'পুরান ঢাকা', 'azimpur', 'আজিমপুর'] },
  { canonical: 'Jatrabari', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['jatrabari', 'যাত্রাবাড়ী', 'demra', 'ডেমরা', 'shanir akhra'] },
  { canonical: 'Cantonment & Nikunja', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['cantonment', 'ক্যান্টনমেন্ট', 'nikunja', 'নিকুঞ্জ', 'khilkhet', 'খিলক্ষেত'] },
  { canonical: 'Shyamoli & Adabor', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['shyamoli', 'শ্যামলী', 'adabor', 'আদাবর', 'kallyanpur', 'কল্যাণপুর'] },
  { canonical: 'Shahbagh & New Market', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['shahbagh', 'shahbag', 'শাহবাগ', 'new market', 'নিউ মার্কেট', 'elephant road', 'এলিফ্যান্ট রোড', 'kalabagan', 'কলাবাগান', 'green road'] },
  { canonical: 'Keraniganj', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['keraniganj', 'কেরানীগঞ্জ'] },
  { canonical: 'Savar', district: 'Dhaka', zone: 'outside_dhaka', keywords: ['savar', 'সাভার', 'ashulia', 'আশুলিয়া'] },

  // Major Cities & Districts Nationwide
  { canonical: 'Chattogram', district: 'Chattogram', zone: 'outside_dhaka', keywords: ['chattogram', 'chittagong', 'ctg', 'চট্টগ্রাম', 'agrabad', 'nasirabad', 'halishahar', 'patenga'] },
  { canonical: 'Sylhet', district: 'Sylhet', zone: 'outside_dhaka', keywords: ['sylhet', 'সিলেট', 'zindabazar', 'amberkhana'] },
  { canonical: 'Rajshahi', district: 'Rajshahi', zone: 'outside_dhaka', keywords: ['rajshahi', 'রাজশাহী'] },
  { canonical: 'Khulna', district: 'Khulna', zone: 'outside_dhaka', keywords: ['khulna', 'খুলনা'] },
  { canonical: 'Barishal', district: 'Barishal', zone: 'outside_dhaka', keywords: ['barishal', 'barisal', 'বরিশাল'] },
  { canonical: 'Rangpur', district: 'Rangpur', zone: 'outside_dhaka', keywords: ['rangpur', 'রংপুর'] },
  { canonical: 'Mymensingh', district: 'Mymensingh', zone: 'outside_dhaka', keywords: ['mymensingh', 'ময়মনসিংহ', 'ময়মনসিংহ'] },
  { canonical: 'Cumilla', district: 'Cumilla', zone: 'outside_dhaka', keywords: ['cumilla', 'comilla', 'কুমিল্লা'] },
  { canonical: 'Gazipur', district: 'Gazipur', zone: 'outside_dhaka', keywords: ['gazipur', 'গাজীপুর', 'tongi', 'টঙ্গী'] },
  { canonical: 'Narayanganj', district: 'Narayanganj', zone: 'outside_dhaka', keywords: ['narayanganj', 'নারায়ণগঞ্জ', 'নারায়ণগঞ্জ'] },
  { canonical: 'Bogura', district: 'Bogura', zone: 'outside_dhaka', keywords: ['bogura', 'bogra', 'বগুড়া', 'বগুড়া'] },
  { canonical: 'Cox\'s Bazar', district: 'Cox\'s Bazar', zone: 'outside_dhaka', keywords: ['cox\'s bazar', 'coxs bazar', 'coxsbazar', 'কক্সবাজার'] },
  { canonical: 'Jashore', district: 'Jashore', zone: 'outside_dhaka', keywords: ['jashore', 'jessore', 'যশোর'] },
  { canonical: 'Dinajpur', district: 'Dinajpur', zone: 'outside_dhaka', keywords: ['dinajpur', 'দিনাজপুর'] },
  { canonical: 'Tangail', district: 'Tangail', zone: 'outside_dhaka', keywords: ['tangail', 'টাঙ্গাইল'] },
  { canonical: 'Feni', district: 'Feni', zone: 'outside_dhaka', keywords: ['feni', 'ফেনী'] },
  { canonical: 'Noakhali', district: 'Noakhali', zone: 'outside_dhaka', keywords: ['noakhali', 'নোয়াখালী', 'নোয়াখালী'] },
  { canonical: 'Brahmanbaria', district: 'Brahmanbaria', zone: 'outside_dhaka', keywords: ['brahmanbaria', 'ব্রাহ্মণবাড়িয়া', 'ব্রাহ্মণবাড়িয়া'] },
  { canonical: 'Pabna', district: 'Pabna', zone: 'outside_dhaka', keywords: ['pabna', 'পাবনা'] },
  { canonical: 'Kushtia', district: 'Kushtia', zone: 'outside_dhaka', keywords: ['kushtia', 'কুষ্টিয়া', 'কুষ্টিয়া'] },
  { canonical: 'Faridpur', district: 'Faridpur', zone: 'outside_dhaka', keywords: ['faridpur', 'ফরিদপুর'] },
  { canonical: 'Narsingdi', district: 'Narsingdi', zone: 'outside_dhaka', keywords: ['narsingdi', 'নরসিংদী'] },
  { canonical: 'Manikganj', district: 'Manikganj', zone: 'outside_dhaka', keywords: ['manikganj', 'মানিকগঞ্জ'] },
  { canonical: 'Munshiganj', district: 'Munshiganj', zone: 'outside_dhaka', keywords: ['munshiganj', 'মুন্সীগঞ্জ'] },
  { canonical: 'Kishoreganj', district: 'Kishoreganj', zone: 'outside_dhaka', keywords: ['kishoreganj', 'কিশোরগঞ্জ'] },
  { canonical: 'Jamalpur', district: 'Jamalpur', zone: 'outside_dhaka', keywords: ['jamalpur', 'জামালপুর'] },
  { canonical: 'Netrokona', district: 'Netrokona', zone: 'outside_dhaka', keywords: ['netrokona', 'নেত্রকোনা'] },
  { canonical: 'Sherpur', district: 'Sherpur', zone: 'outside_dhaka', keywords: ['sherpur', 'শেরপুর'] },
  { canonical: 'Moulvibazar', district: 'Moulvibazar', zone: 'outside_dhaka', keywords: ['moulvibazar', 'maulvibazar', 'মৌলভীবাজার'] },
  { canonical: 'Habiganj', district: 'Habiganj', zone: 'outside_dhaka', keywords: ['habiganj', 'হবিগঞ্জ'] },
  { canonical: 'Sunamganj', district: 'Sunamganj', zone: 'outside_dhaka', keywords: ['sunamganj', 'সুনামগঞ্জ'] },
  { canonical: 'Chandpur', district: 'Chandpur', zone: 'outside_dhaka', keywords: ['chandpur', 'চাঁদপুর'] },
  { canonical: 'Lakshmipur', district: 'Lakshmipur', zone: 'outside_dhaka', keywords: ['lakshmipur', 'laxmipur', 'লক্ষ্মীপুর'] },
  { canonical: 'Rangamati', district: 'Rangamati', zone: 'outside_dhaka', keywords: ['rangamati', 'রাঙ্গামাটি'] },
  { canonical: 'Bandarban', district: 'Bandarban', zone: 'outside_dhaka', keywords: ['bandarban', 'বান্দরবান'] },
  { canonical: 'Khagrachari', district: 'Khagrachari', zone: 'outside_dhaka', keywords: ['khagrachari', 'khagrachhari', 'খাগড়াছড়ি'] },
  { canonical: 'Sirajganj', district: 'Sirajganj', zone: 'outside_dhaka', keywords: ['sirajganj', 'সিরাজগঞ্জ'] },
  { canonical: 'Natore', district: 'Natore', zone: 'outside_dhaka', keywords: ['natore', 'নাটোর'] },
  { canonical: 'Naogaon', district: 'Naogaon', zone: 'outside_dhaka', keywords: ['naogaon', 'নওগাঁ'] },
  { canonical: 'Chapainawabganj', district: 'Chapainawabganj', zone: 'outside_dhaka', keywords: ['chapainawabganj', 'nawabganj', 'চাঁপাইনবাবগঞ্জ'] },
  { canonical: 'Joypurhat', district: 'Joypurhat', zone: 'outside_dhaka', keywords: ['joypurhat', 'জয়পুরহাট'] },
  { canonical: 'Satkhira', district: 'Satkhira', zone: 'outside_dhaka', keywords: ['satkhira', 'সাতক্ষীরা'] },
  { canonical: 'Bagerhat', district: 'Bagerhat', zone: 'outside_dhaka', keywords: ['bagerhat', 'বাগেরহাট'] },
  { canonical: 'Jhenaidah', district: 'Jhenaidah', zone: 'outside_dhaka', keywords: ['jhenaidah', 'ঝিনাইদহ'] },
  { canonical: 'Magura', district: 'Magura', zone: 'outside_dhaka', keywords: ['magura', 'মাগুরা'] },
  { canonical: 'Narail', district: 'Narail', zone: 'outside_dhaka', keywords: ['narail', 'নড়াইল'] },
  { canonical: 'Chuadanga', district: 'Chuadanga', zone: 'outside_dhaka', keywords: ['chuadanga', 'চুয়াডাঙ্গা'] },
  { canonical: 'Meherpur', district: 'Meherpur', zone: 'outside_dhaka', keywords: ['meherpur', 'মেহেরপুর'] },
  { canonical: 'Bhola', district: 'Bhola', zone: 'outside_dhaka', keywords: ['bhola', 'ভোলা'] },
  { canonical: 'Patuakhali', district: 'Patuakhali', zone: 'outside_dhaka', keywords: ['patuakhali', 'পটুয়াখালী'] },
  { canonical: 'Pirojpur', district: 'Pirojpur', zone: 'outside_dhaka', keywords: ['pirojpur', 'পিরোজপুর'] },
  { canonical: 'Jhalokati', district: 'Jhalokati', zone: 'outside_dhaka', keywords: ['jhalokati', 'ঝালকাঠি'] },
  { canonical: 'Barguna', district: 'Barguna', zone: 'outside_dhaka', keywords: ['barguna', 'বরগুনা'] },
  { canonical: 'Kurigram', district: 'Kurigram', zone: 'outside_dhaka', keywords: ['kurigram', 'কুড়িগ্রাম'] },
  { canonical: 'Gaibandha', district: 'Gaibandha', zone: 'outside_dhaka', keywords: ['gaibandha', 'গাইবান্ধা'] },
  { canonical: 'Nilphamari', district: 'Nilphamari', zone: 'outside_dhaka', keywords: ['nilphamari', 'নীলফামারী'] },
  { canonical: 'Lalmonirhat', district: 'Lalmonirhat', zone: 'outside_dhaka', keywords: ['lalmonirhat', 'লালমনিরহাট'] },
  { canonical: 'Thakurgaon', district: 'Thakurgaon', zone: 'outside_dhaka', keywords: ['thakurgaon', 'ঠাকুরগাঁও'] },
  { canonical: 'Panchagarh', district: 'Panchagarh', zone: 'outside_dhaka', keywords: ['panchagarh', 'পঞ্চগড়'] },
  { canonical: 'Gopalganj', district: 'Gopalganj', zone: 'outside_dhaka', keywords: ['gopalganj', 'গোপালগঞ্জ'] },
  { canonical: 'Madaripur', district: 'Madaripur', zone: 'outside_dhaka', keywords: ['madaripur', 'মাদারীপুর'] },
  { canonical: 'Shariatpur', district: 'Shariatpur', zone: 'outside_dhaka', keywords: ['shariatpur', 'শরীয়তপুর'] },
  { canonical: 'Rajbari', district: 'Rajbari', zone: 'outside_dhaka', keywords: ['rajbari', 'রাজবাড়ী'] },
  // Generic Dhaka City fallback (checked AFTER specific Dhaka neighborhoods)
  { canonical: 'Dhaka City', district: 'Dhaka', zone: 'inside_dhaka', keywords: ['dhaka', 'ঢাকা'] },
];

function getMapsApiKey(): string {
  return (
    process.env.GOOGLE_PLACES_API_KEY?.trim() ||
    process.env.GOOGLE_API_KEY?.trim() ||
    ''
  );
}

function slugifyAreaId(areaName: string): string {
  return areaName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'area';
}

/**
 * Strips all customer PII (house, road, flat, phone numbers) and extracts ONLY a canonical
 * neighborhood or city bucket in Bangladesh.
 */
function extractAnonymizedBangladeshArea(
  rawAddress?: string,
  explicitArea?: string
): { areaName: string; district: string; zone: 'inside_dhaka' | 'outside_dhaka' } | null {
  const combined = `${explicitArea || ''} ${rawAddress || ''}`.trim();
  if (!combined) return null;

  const lower = combined.toLowerCase();
  // Skip walk-in counter orders with no delivery address
  if (
    (lower.includes('in-store checkout counter') || lower === 'walk-in') &&
    !explicitArea
  ) {
    return null;
  }

  for (const rule of BANGLADESH_AREA_RULES) {
    for (const kw of rule.keywords) {
      if (lower.includes(kw)) {
        return {
          areaName: rule.canonical,
          district: rule.district,
          zone: rule.zone,
        };
      }
    }
  }

  // Fallback for explicit Dhaka tag inside address
  if (lower.includes('inside dhaka')) {
    return { areaName: 'Dhaka City', district: 'Dhaka', zone: 'inside_dhaka' };
  }

  return null;
}

function isQuotaError(status: number, body: any): boolean {
  if (status === 429) return true;
  const raw = JSON.stringify(body || {}).toUpperCase();
  return raw.includes('RESOURCE_EXHAUSTED') || raw.includes('OVER_QUERY_LIMIT') || raw.includes('OVER_DAILY_LIMIT');
}

interface GeocodeAreaResult {
  ok: boolean;
  lat?: number;
  lng?: number;
  formattedAddress?: string;
  quotaExceeded?: boolean;
}

/**
 * Resolves a Bangladesh area name to coordinates using Google Maps Platform
 * Places API (New) with Geocoding REST API fallback.
 */
async function geocodeAreaWithGoogleMaps(
  areaName: string,
  district: string,
  apiKey: string
): Promise<GeocodeAreaResult> {
  const query = areaName.toLowerCase() === district.toLowerCase()
    ? `${areaName}, Bangladesh`
    : `${areaName}, ${district}, Bangladesh`;

  // 1. Try Places API (New) searchText
  try {
    const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location',
      },
      body: JSON.stringify({
        textQuery: query,
        regionCode: 'BD',
        languageCode: 'en',
        maxResultCount: 1,
      }),
    });
    const placesJson: any = await placesRes.json().catch(() => ({}));
    if (isQuotaError(placesRes.status, placesJson)) {
      return { ok: false, quotaExceeded: true };
    }
    const loc = placesJson?.places?.[0]?.location;
    if (placesRes.ok && typeof loc?.latitude === 'number' && typeof loc?.longitude === 'number') {
      return {
        ok: true,
        lat: Number(loc.latitude.toFixed(6)),
        lng: Number(loc.longitude.toFixed(6)),
        formattedAddress: placesJson.places[0].formattedAddress,
      };
    }
  } catch {
    // Fall through to Geocoding API
  }

  // 2. Fallback to Geocoding API
  try {
    const geoUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(query)}&region=bd&language=en&key=${encodeURIComponent(apiKey)}`;
    const geoRes = await fetch(geoUrl);
    const geoJson: any = await geoRes.json().catch(() => ({}));
    if (isQuotaError(geoRes.status, geoJson)) {
      return { ok: false, quotaExceeded: true };
    }
    const loc = geoJson?.results?.[0]?.geometry?.location;
    if (geoRes.ok && geoJson?.status === 'OK' && typeof loc?.lat === 'number' && typeof loc?.lng === 'number') {
      return {
        ok: true,
        lat: Number(loc.lat.toFixed(6)),
        lng: Number(loc.lng.toFixed(6)),
        formattedAddress: geoJson.results[0].formatted_address,
      };
    }
  } catch {
    // Ignore transient failure
  }

  return { ok: false, quotaExceeded: false };
}

const MAX_COORD_CACHE_AGE_MS = 29 * 24 * 60 * 60 * 1000; // <30 days per GMP Terms

function isCoordinateCacheFresh(geocodedAt?: string): boolean {
  if (!geocodedAt) return false;
  const ts = new Date(geocodedAt).getTime();
  if (Number.isNaN(ts)) return false;
  return Date.now() - ts < MAX_COORD_CACHE_AGE_MS;
}

const publicShopCoordsCache = new Map<string, { lat: number; lng: number; ts: number }>();

/**
 * GET /api/store-map/public-shop-coords?address=...
 * Public fallback to resolve the storefront's saved address via modern server-side
 * Places API (New) / Geocoding REST API when numeric coordinates aren't saved yet.
 */
router.get('/api/store-map/public-shop-coords', async (req, res) => {
  const rawAddress = typeof req.query.address === 'string' ? req.query.address.trim() : '';
  if (!rawAddress || rawAddress.length > 240) {
    return res.status(400).json({ success: false, error: 'Invalid address query.' });
  }

  const cacheKey = rawAddress.toLowerCase();
  const cached = publicShopCoordsCache.get(cacheKey);
  if (cached && Date.now() - cached.ts < 24 * 60 * 60 * 1000) {
    return res.json({ success: true, data: { lat: cached.lat, lng: cached.lng } });
  }

  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.status(404).json({ success: false, error: 'Maps API key unavailable.' });
  }

  const result = await geocodeAreaWithGoogleMaps(rawAddress, 'Bangladesh', apiKey);
  if (result.quotaExceeded) {
    return res.status(429).json({
      success: false,
      code: 'RESOURCE_EXHAUSTED',
      error: 'Google Maps Platform API quota exceeded.',
    });
  }
  if (!result.ok || typeof result.lat !== 'number' || typeof result.lng !== 'number') {
    return res.status(404).json({ success: false, error: 'Could not resolve shop address.' });
  }

  publicShopCoordsCache.set(cacheKey, { lat: result.lat, lng: result.lng, ts: Date.now() });
  return res.json({ success: true, data: { lat: result.lat, lng: result.lng } });
});

/**
 * POST /api/store-map/resolve-shop
 * Resolves verified shop coordinates, formatted address, Place ID, and Google Maps URI
 * via Google Places API (New) or Geocoding API.
 */
router.post('/api/store-map/resolve-shop', verifyAdminAuth, async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.status(400).json({
      success: false,
      error: 'Google Maps API key is not configured on the server.',
    });
  }

  const rawAddress = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
  const rawPlaceId = typeof req.body?.placeId === 'string' ? req.body.placeId.trim() : '';
  const rawQuery = typeof req.body?.query === 'string' ? req.body.query.trim() : '';

  if (!rawAddress && !rawPlaceId && !rawQuery) {
    return res.status(400).json({
      success: false,
      error: 'Please provide a store address, search query, or Google Place ID.',
    });
  }

  try {
    // 1. Direct Place Details lookup if we have a Place ID
    if (rawPlaceId && rawPlaceId.startsWith('ChIJ')) {
      const detailsRes = await fetch(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(rawPlaceId)}`,
        {
          headers: {
            'X-Goog-Api-Key': apiKey,
            'X-Goog-FieldMask':
              'id,displayName,formattedAddress,location,googleMapsUri,nationalPhoneNumber,rating,userRatingCount',
          },
        }
      );
      const detailsJson: any = await detailsRes.json().catch(() => ({}));
      if (isQuotaError(detailsRes.status, detailsJson)) {
        return res.status(429).json({
          success: false,
          code: 'RESOURCE_EXHAUSTED',
          error: 'Google Maps Platform API quota exceeded.',
        });
      }
      if (detailsRes.ok && detailsJson?.location) {
        return res.json({
          success: true,
          data: {
            businessName: detailsJson.displayName?.text || '',
            address: detailsJson.formattedAddress || rawAddress,
            latitude: detailsJson.location.latitude,
            longitude: detailsJson.location.longitude,
            placeId: detailsJson.id || rawPlaceId,
            googleMapsUrl: detailsJson.googleMapsUri || '',
            phoneNumber: detailsJson.nationalPhoneNumber || '',
            rating: typeof detailsJson.rating === 'number' ? detailsJson.rating : undefined,
            userRatingCount:
              typeof detailsJson.userRatingCount === 'number'
                ? detailsJson.userRatingCount
                : undefined,
          },
        });
      }
    }

    // 2. Places API (New) text search for the address / business query
    const searchQuery = rawQuery || rawAddress;
    const placesRes = await fetch('https://places.googleapis.com/v1/places:searchText', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask':
          'places.id,places.displayName,places.formattedAddress,places.location,places.googleMapsUri,places.nationalPhoneNumber,places.rating,places.userRatingCount',
      },
      body: JSON.stringify({
        textQuery: searchQuery.toLowerCase().includes('bangladesh')
          ? searchQuery
          : `${searchQuery}, Bangladesh`,
        regionCode: 'BD',
        languageCode: 'en',
        maxResultCount: 1,
      }),
    });
    const placesJson: any = await placesRes.json().catch(() => ({}));
    if (isQuotaError(placesRes.status, placesJson)) {
      return res.status(429).json({
        success: false,
        code: 'RESOURCE_EXHAUSTED',
        error: 'Google Maps Platform API quota exceeded.',
      });
    }

    const topPlace = placesJson?.places?.[0];
    if (placesRes.ok && topPlace?.location) {
      return res.json({
        success: true,
        data: {
          businessName: topPlace.displayName?.text || '',
          address: rawAddress || topPlace.formattedAddress || '',
          formattedAddress: topPlace.formattedAddress || '',
          latitude: topPlace.location.latitude,
          longitude: topPlace.location.longitude,
          placeId: topPlace.id || '',
          googleMapsUrl: topPlace.googleMapsUri || '',
          phoneNumber: topPlace.nationalPhoneNumber || '',
          rating: typeof topPlace.rating === 'number' ? topPlace.rating : undefined,
          userRatingCount:
            typeof topPlace.userRatingCount === 'number' ? topPlace.userRatingCount : undefined,
        },
      });
    }

    // 3. Fallback to Geocoding API
    const geoUrl = `https://maps.googleapis.com/maps/api/geocode/json?address=${encodeURIComponent(
      searchQuery.toLowerCase().includes('bangladesh') ? searchQuery : `${searchQuery}, Bangladesh`
    )}&region=bd&language=en&key=${encodeURIComponent(apiKey)}`;
    const geoRes = await fetch(geoUrl);
    const geoJson: any = await geoRes.json().catch(() => ({}));
    if (isQuotaError(geoRes.status, geoJson)) {
      return res.status(429).json({
        success: false,
        code: 'RESOURCE_EXHAUSTED',
        error: 'Google Maps Platform API quota exceeded.',
      });
    }
    const geoTop = geoJson?.results?.[0];
    if (geoRes.ok && geoJson?.status === 'OK' && geoTop?.geometry?.location) {
      return res.json({
        success: true,
        data: {
          businessName: '',
          address: rawAddress || geoTop.formatted_address || '',
          formattedAddress: geoTop.formatted_address || '',
          latitude: geoTop.geometry.location.lat,
          longitude: geoTop.geometry.location.lng,
          placeId: geoTop.place_id || '',
          googleMapsUrl: geoTop.place_id
            ? `https://www.google.com/maps/place/?q=place_id:${encodeURIComponent(geoTop.place_id)}`
            : '',
          phoneNumber: '',
        },
      });
    }

    return res.status(404).json({
      success: false,
      error: `Could not resolve coordinates for "${searchQuery}". Please check the address or enter coordinates manually.`,
    });
  } catch (err: any) {
    console.error('[StoreMap] resolve-shop error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to resolve shop location.',
    });
  }
});

/**
 * POST /api/store-map/geocode-area
 * Resolves an anonymized Bangladesh neighborhood or city name for manual admin pins.
 */
router.post('/api/store-map/geocode-area', verifyAdminAuth, async (req, res) => {
  const apiKey = getMapsApiKey();
  if (!apiKey) {
    return res.status(400).json({
      success: false,
      error: 'Google Maps API key is not configured on the server.',
    });
  }

  const rawArea = typeof req.body?.areaName === 'string' ? req.body.areaName.trim() : '';
  if (!rawArea || rawArea.length > 100) {
    return res.status(400).json({
      success: false,
      error: 'Please enter a valid neighborhood or city name in Bangladesh.',
    });
  }

  const matched = extractAnonymizedBangladeshArea(rawArea, rawArea);
  const areaName = matched?.areaName || rawArea;
  const district = matched?.district || (rawArea.toLowerCase().includes('dhaka') ? 'Dhaka' : rawArea);
  const zone: 'inside_dhaka' | 'outside_dhaka' = matched?.zone || 'outside_dhaka';

  const result = await geocodeAreaWithGoogleMaps(areaName, district, apiKey);
  if (!result.ok || typeof result.lat !== 'number' || typeof result.lng !== 'number') {
    if (result.quotaExceeded) {
      return res.status(429).json({
        success: false,
        code: 'RESOURCE_EXHAUSTED',
        error: 'Google Maps Platform API quota exceeded.',
      });
    }
    return res.status(404).json({
      success: false,
      error: `Could not locate "${rawArea}" in Bangladesh. Try a city or Dhaka neighborhood name.`,
    });
  }

  return res.json({
    success: true,
    data: {
      id: `manual-${slugifyAreaId(areaName)}-${Date.now().toString(36)}`,
      areaName,
      district,
      zone,
      lat: result.lat,
      lng: result.lng,
    },
  });
});

/**
 * POST /api/store-map/sync-orders
 * Aggregates all non-cancelled real store orders into anonymized neighborhood/city buckets,
 * resolves centroids via Google Maps Platform APIs, and writes to site_settings/delivery_map_summary.
 */
router.post('/api/store-map/sync-orders', verifyAdminAuth, async (req, res) => {
  const apiKey = getMapsApiKey();
  const idToken = (req as any).idToken;

  try {
    const [orders, existingSummary] = await Promise.all([
      getFirestoreCollectionWithToken('orders', idToken),
      getFirestoreDocWithToken('site_settings', 'delivery_map_summary', idToken),
    ]);

    const existingMap = new Map<string, DeliveryAreaPinRecord>();
    if (existingSummary && Array.isArray(existingSummary.areas)) {
      for (const a of existingSummary.areas) {
        if (a?.id && typeof a.lat === 'number' && typeof a.lng === 'number') {
          existingMap.set(a.id, a);
        }
      }
    }

    const buckets = new Map<
      string,
      {
        id: string;
        areaName: string;
        district: string;
        zone: 'inside_dhaka' | 'outside_dhaka';
        orderCount: number;
        lastOrderAt: string;
      }
    >();

    let totalOrdersMapped = 0;

    for (const order of orders) {
      const status = String(order?.status || '').toLowerCase();
      if (status === 'cancelled' || status === 'canceled' || status === 'returned') {
        continue;
      }
      const extracted = extractAnonymizedBangladeshArea(order?.address, order?.deliveryArea);
      if (!extracted) continue;

      const id = slugifyAreaId(extracted.areaName);
      totalOrdersMapped += 1;
      const orderDate = typeof order?.createdAt === 'string' ? order.createdAt : new Date().toISOString();

      const current = buckets.get(id);
      if (current) {
        current.orderCount += 1;
        if (orderDate > current.lastOrderAt) {
          current.lastOrderAt = orderDate;
        }
      } else {
        buckets.set(id, {
          id,
          areaName: extracted.areaName,
          district: extracted.district,
          zone: extracted.zone,
          orderCount: 1,
          lastOrderAt: orderDate,
        });
      }
    }

    // Sort by highest order count first and cap at 60 areas for fast map rendering & Firestore bounds
    const sortedBuckets = Array.from(buckets.values())
      .sort((a, b) => b.orderCount - a.orderCount)
      .slice(0, 60);

    const areas: DeliveryAreaPinRecord[] = [];
    let quotaHit = false;
    const nowIso = new Date().toISOString();

    for (const b of sortedBuckets) {
      const cached = existingMap.get(b.id);
      if (
        cached &&
        typeof cached.lat === 'number' &&
        typeof cached.lng === 'number' &&
        isCoordinateCacheFresh(cached.geocodedAt)
      ) {
        areas.push({
          id: b.id,
          areaName: b.areaName,
          district: b.district,
          zone: b.zone,
          lat: cached.lat,
          lng: cached.lng,
          orderCount: b.orderCount,
          lastOrderAt: b.lastOrderAt,
          geocodedAt: cached.geocodedAt,
        });
        continue;
      }

      if (!apiKey || quotaHit) continue;

      const geo = await geocodeAreaWithGoogleMaps(b.areaName, b.district, apiKey);
      if (!geo.ok || typeof geo.lat !== 'number' || typeof geo.lng !== 'number') {
        if (geo.quotaExceeded) quotaHit = true;
        continue;
      }
      areas.push({
        id: b.id,
        areaName: b.areaName,
        district: b.district,
        zone: b.zone,
        lat: geo.lat,
        lng: geo.lng,
        orderCount: b.orderCount,
        lastOrderAt: b.lastOrderAt,
        geocodedAt: nowIso,
      });
    }

    const summary: DeliveryMapSummaryRecord = {
      updatedAt: nowIso,
      totalOrdersMapped,
      areas,
    };

    await setFirestoreDocWithToken('site_settings', 'delivery_map_summary', summary, idToken, false);

    if (quotaHit && areas.length === 0) {
      return res.status(429).json({
        success: false,
        code: 'RESOURCE_EXHAUSTED',
        error: 'Google Maps Platform API quota exceeded while geocoding order areas.',
      });
    }

    return res.json({
      success: true,
      data: summary,
      quotaLimited: quotaHit,
      message:
        areas.length > 0
          ? `Synced ${totalOrdersMapped} real order(s) across ${areas.length} anonymized area(s) in Bangladesh.`
          : 'Order sync completed. No orders with mappable delivery addresses were found yet.',
    });
  } catch (err: any) {
    console.error('[StoreMap] sync-orders error:', err);
    return res.status(500).json({
      success: false,
      error: err?.message || 'Failed to sync customer order locations.',
    });
  }
});

/**
 * POST /api/store-map/record-order
 * Lightweight incremental area counter called after staff POS/admin order creation.
 * Zero PII is ever stored — only canonical area name + count.
 */
router.post('/api/store-map/record-order', verifyAdminAuth, async (req, res) => {
  const apiKey = getMapsApiKey();
  const idToken = (req as any).idToken;
  const rawAddress = typeof req.body?.address === 'string' ? req.body.address : '';
  const rawArea = typeof req.body?.area === 'string' ? req.body.area : '';

  const extracted = extractAnonymizedBangladeshArea(rawAddress, rawArea);
  if (!extracted) {
    return res.json({ success: true, skipped: true });
  }

  try {
    const existing = await getFirestoreDocWithToken('site_settings', 'delivery_map_summary', idToken);
    const currentAreas: DeliveryAreaPinRecord[] = Array.isArray(existing?.areas) ? existing.areas : [];
    const totalOrdersMapped = Number(existing?.totalOrdersMapped || 0) + 1;
    const areaId = slugifyAreaId(extracted.areaName);
    const nowIso = new Date().toISOString();

    const idx = currentAreas.findIndex((a) => a.id === areaId);
    if (idx >= 0) {
      currentAreas[idx] = {
        ...currentAreas[idx],
        orderCount: Number(currentAreas[idx].orderCount || 0) + 1,
        lastOrderAt: nowIso,
      };
    } else if (apiKey && currentAreas.length < 60) {
      const geo = await geocodeAreaWithGoogleMaps(extracted.areaName, extracted.district, apiKey);
      if (!geo.ok || typeof geo.lat !== 'number' || typeof geo.lng !== 'number') {
        if (geo.quotaExceeded) {
          return res.status(429).json({
            success: false,
            code: 'RESOURCE_EXHAUSTED',
            error: 'Google Maps Platform API quota exceeded.',
          });
        }
      } else {
        currentAreas.push({
          id: areaId,
          areaName: extracted.areaName,
          district: extracted.district,
          zone: extracted.zone,
          lat: geo.lat,
          lng: geo.lng,
          orderCount: 1,
          lastOrderAt: nowIso,
          geocodedAt: nowIso,
        });
      }
    }

    currentAreas.sort((a, b) => b.orderCount - a.orderCount);
    const summary: DeliveryMapSummaryRecord = {
      updatedAt: nowIso,
      totalOrdersMapped,
      areas: currentAreas,
    };

    await setFirestoreDocWithToken('site_settings', 'delivery_map_summary', summary, idToken, false);
    return res.json({ success: true, data: summary });
  } catch (err: any) {
    console.warn('[StoreMap] record-order warning:', err?.message || err);
    return res.json({ success: false, error: err?.message || 'Could not record delivery area.' });
  }
});

export default router;
