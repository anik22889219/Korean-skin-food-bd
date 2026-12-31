import { auth, db, sanitizeForFirestore } from './firebase';
import { collection, doc, setDoc, getDoc, getDocs } from 'firebase/firestore';
import { themeService } from './themeService';
import { productService } from './productService';
import { Product } from '../types';
import { getRetailPrice } from '../utils/pricing';
import { resolveApiUrl } from './apiClient';

export interface ChatMessage {
  id: string;
  text: string;
  sender: 'user' | 'bot';
  timestamp: string;
}

export interface OrderState {
  products: { id: string; name: string; price: number; quantity: number }[];
  phone: string;
  address: string;
  isConfirmed: boolean;
}

export const FREE_DELIVERY_THRESHOLD = 2000;
export const STANDARD_DELIVERY_CHARGE = 80;

export function calculateChatbotDeliveryCharge(subtotal: number): number {
  if (subtotal <= 0) return 0;
  return subtotal >= FREE_DELIVERY_THRESHOLD ? 0 : STANDARD_DELIVERY_CHARGE;
}

// Track whether the Express /api/chatbot backend is reachable on this host.
// On static Firebase Hosting, /api/chatbot rewrites to index.html (HTML) or 404/405,
// so after detecting that once we run directly on the live Firestore client engine.
let serverChatbotAvailable: boolean | null = null;
let cachedFirestoreCatalog: Product[] = [];
let lastRecommendedProducts: Product[] = [];

const BANGLA_DIGITS: Record<string, string> = {
  '০': '0',
  '১': '1',
  '২': '2',
  '৩': '3',
  '৪': '4',
  '৫': '5',
  '৬': '6',
  '৭': '7',
  '৮': '8',
  '৯': '9',
};

function normalizeBanglaDigits(input: string): string {
  return input.replace(/[০-৯]/g, (ch) => BANGLA_DIGITS[ch] ?? ch);
}

function isLikelyEnglish(text: string): boolean {
  const hasBanglaScript = /[\u0980-\u09FF]/.test(text);
  if (hasBanglaScript) return false;
  const banglishTokens = [
    'kemon', 'koto', 'dam', 'price koto', 'ache', 'ase', 'nibo', 'kinbo', 'nite',
    'chai', 'valo', 'bhalo', 'lagbe', 'dorkar', 'amar', 'amr', 'apnar', 'apnader',
    'taka', 'tk', 'bron', 'dag', 'mesta', 'forsha', 'toilakto', 'shushko', 'teltele',
    'thikana', 'basa', 'dhonnobad', 'assalamu', 'salam', 'ha', 'haa', 'ji', 'thik',
    'korbo', 'korben', 'kivabe', 'kothay', 'kobe', 'pabo', 'parbo', 'hobe', 'na',
    'prothom', 'ditiyo', 'duita', 'ekta', 'tinta', 'paikari'
  ];
  const lower = text.toLowerCase();
  if (banglishTokens.some((tok) => new RegExp(`\\b${tok}\\b`, 'i').test(lower))) {
    return false;
  }
  return /[a-zA-Z]{2,}/.test(text);
}

async function loadLiveCatalog(): Promise<Product[]> {
  try {
    const inMemory = productService.getProducts();
    if (inMemory && inMemory.length > 0) {
      cachedFirestoreCatalog = inMemory;
      return inMemory;
    }
  } catch {
    // Fall through to direct Firestore fetch
  }

  if (cachedFirestoreCatalog.length > 0) {
    return cachedFirestoreCatalog;
  }

  try {
    const snap = await getDocs(collection(db, 'products'));
    const fetched: Product[] = [];
    snap.forEach((docSnap) => {
      const data = docSnap.data() as Product;
      fetched.push({
        ...data,
        id: docSnap.id || data.id,
      });
    });
    if (fetched.length > 0) {
      cachedFirestoreCatalog = fetched;
      return fetched;
    }
  } catch (err) {
    console.warn('[ChatbotService] Could not fetch products from Firestore:', err);
  }

  return [];
}

function formatPriceBDT(price: number): string {
  return `৳${Math.round(price).toLocaleString('en-US')}`;
}

function getProductSearchableText(p: Product): string {
  return [
    p.name,
    p.nameBN,
    p.brand,
    p.category,
    p.routineStep,
    ...(p.skinTypes || []),
    ...(p.concerns || []),
    ...(p.benefits || []),
    ...(p.keyIngredients || []),
    p.description,
    p.descriptionBN,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

interface IntentProfile {
  skinTypes: string[];
  concerns: string[];
  categories: string[];
  ingredients: string[];
}

function detectIntentProfile(text: string): IntentProfile {
  const lower = text.toLowerCase();
  const skinTypes: string[] = [];
  const concerns: string[] = [];
  const categories: string[] = [];
  const ingredients: string[] = [];

  if (/(oily|oil control|sebum|greasy|toilakto|teltele|teltel|তৈলাক্ত|তেলতেলে|তেল)/i.test(lower)) {
    skinTypes.push('oily');
  }
  if (/(dry|flaky|dehydrated|shushko|sushko|khoskhose|শুষ্ক|খসখসে|রুক্ষ)/i.test(lower)) {
    skinTypes.push('dry');
  }
  if (/(sensitive|redness|irritat|calm|sooth|সংবেদনশীল|সেনসিটিভ|লালচে|জ্বালাপোড়া)/i.test(lower)) {
    skinTypes.push('sensitive');
    concerns.push('redness', 'soothing', 'barrier');
  }
  if (/(combination|combo skin|মিশ্র)/i.test(lower)) {
    skinTypes.push('combination');
  }
  if (/(normal skin|নরমাল)/i.test(lower)) {
    skinTypes.push('normal');
  }

  if (/(acne|pimple|blemish|breakout|bron|brone|ব্রণ|ব্রন|পিম্পল|ফুসকুড়ি)/i.test(lower)) {
    concerns.push('acne', 'blemish', 'pimple', 'pore', 'tea tree', 'salicylic', 'bha', 'centella', 'heartleaf');
  }
  if (/(glow|bright|radiance|dull|whitening|fair|glass skin|উজ্জ্বল|গ্লো|ফর্সা|গ্লাস স্কিন)/i.test(lower)) {
    concerns.push('brightening', 'glow', 'radiance', 'dull', 'rice', 'niacinamide', 'vitamin c', 'snail');
  }
  if (/(dark spot|spot|pigment|melasma|hyperpigment|scar|mark|dag|mesta|দাগ|মেছতা|কালো দাগ)/i.test(lower)) {
    concerns.push('dark spot', 'pigmentation', 'brightening', 'niacinamide', 'tranexamic', 'vitamin c', 'alpha arbutin');
  }
  if (/(hydrat|moistur|plump|barrier|হাইড্রেশন|ময়েশ্চার|ময়েশ্চার|আর্দ্রতা)/i.test(lower)) {
    concerns.push('hydration', 'moisture', 'barrier', 'hyaluronic', 'snail', 'ceramide', 'birch');
  }
  if (/(anti[- ]?aging|wrinkle|fine line|firm|elastic|collagen|বয়স|রিংকেল|কোলাজেন)/i.test(lower)) {
    concerns.push('anti-aging', 'wrinkle', 'firming', 'retinol', 'peptide', 'collagen', 'ginseng', 'snail');
  }
  if (/(pore|blackhead|whitehead|sebaceous|পোর|ব্ল্যাকহেড|হোয়াইটহেড)/i.test(lower)) {
    concerns.push('pore', 'blackhead', 'bha', 'aha', 'clay', 'oil cleanser', 'heartleaf');
  }

  if (/(sunscreen|sunblock|sun cream|sun stick|spf|uv|সানস্ক্রিন|সানব্লক)/i.test(lower)) {
    categories.push('sunscreen', 'sun care', 'spf');
  }
  if (/(cleanser|face ?wash|foam|cleansing oil|cleansing balm|ক্লিনজার|ফেসওয়াশ|ফেসওয়াশ)/i.test(lower)) {
    categories.push('cleanser', 'face wash', 'cleansing');
  }
  if (/(toner|pad|টোনার)/i.test(lower)) {
    categories.push('toner');
  }
  if (/(serum|essence|ampoule|সিরাম|এসেন্স|অ্যাম্পুল)/i.test(lower)) {
    categories.push('serum', 'essence', 'ampoule');
  }
  if (/(moisturizer|cream|lotion|gel cream|emulsion|ক্রিম|ময়েশ্চারাইজার|ময়েশ্চারাইজার)/i.test(lower)) {
    categories.push('moisturizer', 'cream', 'lotion');
  }
  if (/(mask|sheet mask|sleeping mask|clay mask|মাস্ক)/i.test(lower)) {
    categories.push('mask');
  }
  if (/(eye cream|eye serum|dark circle|আই ক্রিম|ডার্ক সার্কেল)/i.test(lower)) {
    categories.push('eye');
  }
  if (/(lip|লিপ)/i.test(lower)) {
    categories.push('lip');
  }
  if (/(combo|package|set|kit|routine|কম্বো|প্যাকেজ|রুটিন)/i.test(lower)) {
    categories.push('combo');
  }

  const knownIngredients = [
    'snail', 'mucin', 'centella', 'cica', 'heartleaf', 'rice', 'niacinamide',
    'retinol', 'hyaluronic', 'ceramide', 'vitamin c', 'salicylic', 'bha', 'aha',
    'propolis', 'ginseng', 'collagen', 'tea tree', 'mugwort', 'birch', 'tranexamic',
    'azelaic', 'peptide', 'green tea', 'aloe', 'pdrn', 'glutathione'
  ];
  for (const ing of knownIngredients) {
    if (lower.includes(ing)) ingredients.push(ing);
  }

  return { skinTypes, concerns, categories, ingredients };
}

function searchCatalogProducts(
  catalog: Product[],
  queryText: string,
  profile: IntentProfile,
  maxResults = 3
): Product[] {
  if (catalog.length === 0) return [];

  const lower = queryText.toLowerCase();
  const stopWords = new Set([
    'the', 'and', 'for', 'with', 'want', 'need', 'please', 'price', 'koto', 'dam',
    'ache', 'ase', 'skin', 'product', 'products', 'korean', 'best', 'good', 'recommend',
    'order', 'buy', 'kinbo', 'nibo', 'nite', 'chai', 'amar', 'amr', 'apnar', 'give', 'show',
    'me', 'a', 'an', 'of', 'in', 'to', 'is', 'are', 'my', 'i', 'have', 'ki', 'kon', 'konta',
    'valo', 'bhalo', 'hobe', 'lagbe', 'dorkar', 'plz', 'pls', 'hi', 'hello'
  ]);

  const tokens = lower
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2 && !stopWords.has(t));

  const scored = catalog.map((p) => {
    const searchable = getProductSearchableText(p);
    const nameLower = `${p.name || ''} ${p.nameBN || ''}`.toLowerCase();
    const brandLower = (p.brand || '').toLowerCase();
    const catLower = (p.category || '').toLowerCase();
    const skinTypesLower = (p.skinTypes || []).map((s) => s.toLowerCase()).join(' ');
    const concernsLower = [...(p.concerns || []), ...(p.benefits || [])].map((c) => c.toLowerCase()).join(' ');

    let score = 0;

    // Exact brand mention
    if (brandLower.length >= 3 && lower.includes(brandLower)) {
      score += 35;
    }

    // Combo intent
    if (profile.categories.includes('combo') && p.isCombo) {
      score += 30;
    }

    // Token matches on name, brand, category, full text
    for (const tok of tokens) {
      if (nameLower.includes(tok)) score += 16;
      else if (brandLower.includes(tok)) score += 14;
      else if (catLower.includes(tok)) score += 10;
      else if (searchable.includes(tok)) score += 4;
    }

    // Structured intent profile matches
    for (const cat of profile.categories) {
      if (cat === 'combo') continue;
      if (catLower.includes(cat) || nameLower.includes(cat)) score += 22;
    }
    for (const st of profile.skinTypes) {
      if (skinTypesLower.includes(st) || searchable.includes(st)) score += 12;
    }
    for (const concern of profile.concerns) {
      if (concernsLower.includes(concern)) score += 12;
      else if (searchable.includes(concern)) score += 6;
    }
    for (const ing of profile.ingredients) {
      if (nameLower.includes(ing)) score += 18;
      else if (searchable.includes(ing)) score += 10;
    }

    // Prefer in-stock items and slightly boost higher rated items on ties
    const inStock = Number(p.stock ?? 0) > 0;
    if (score > 0) {
      if (inStock) score += 8;
      else score -= 5;
      score += Math.min(Number(p.rating || 0), 5) * 0.5;
    }

    return { product: p, score, inStock };
  });

  const matched = scored
    .filter((item) => item.score >= 10)
    .sort((a, b) => b.score - a.score);

  if (matched.length > 0) {
    return matched.slice(0, maxResults).map((m) => m.product);
  }

  return [];
}

function getPopularProducts(catalog: Product[], maxResults = 3): Product[] {
  const inStock = catalog.filter((p) => Number(p.stock ?? 0) > 0);
  const pool = inStock.length > 0 ? inStock : catalog;
  return [...pool]
    .sort((a, b) => {
      const scoreA = (Number(a.reviewsCount || 0) * 2) + (Number(a.rating || 0) * 10);
      const scoreB = (Number(b.reviewsCount || 0) * 2) + (Number(b.rating || 0) * 10);
      return scoreB - scoreA;
    })
    .slice(0, maxResults);
}

function extractPhoneNumber(text: string): string | null {
  const normalized = normalizeBanglaDigits(text);
  // Allow spaces or hyphens inside phone numbers like 01712-345678 or +880 1712 345678
  const match = normalized.match(/(?:\+?88[\s-]?)?(01[3-9](?:[\s-]?\d){8})/);
  if (match && match[1]) {
    const digits = match[1].replace(/\D/g, '');
    if (digits.length === 11 && digits.startsWith('01')) {
      return digits;
    }
  }
  return null;
}

function extractQuantity(text: string): number {
  const normalized = normalizeBanglaDigits(text).toLowerCase();
  const bnWordMap: Array<[RegExp, number]> = [
    [/\b(dui ?ta|duita|two)\b|দুইটা|দুটি|২ ?টা/i, 2],
    [/\b(tin ?ta|tinta|three)\b|তিনটা|তিনটি|৩ ?টা/i, 3],
    [/\b(char ?ta|charta|four)\b|চারটা|চারটি|৪ ?টা/i, 4],
    [/\b(pach ?ta|pachta|five)\b|পাঁচটা|পাঁচটি|৫ ?টা/i, 5],
  ];
  for (const [regex, qty] of bnWordMap) {
    if (regex.test(normalized)) return qty;
  }
  const numMatch = normalized.match(/\b([1-9])\s*(?:ta|ti|pcs?|pieces?|bottle|bottles|pack|packs|টা|টি|পিস|x)\b/i)
    || normalized.match(/[x×]\s*([1-9])\b/i);
  if (numMatch) {
    const qty = parseInt(numMatch[1], 10);
    if (qty >= 1 && qty <= 20) return qty;
  }
  return 1;
}

function isConfirmationMessage(text: string): boolean {
  const trimmed = text.trim().toLowerCase();
  return /^(yes|yep|yeah|confirm|confirmed|ok|okay|sure|done|proceed|place order|confirm order|ha|haa|han|ji|jee|ji confirm|thik ache|thk ache|sob thik ache|হ্যাঁ|হ্যা|হা|জি|জ্বি|ঠিক আছে|সব ঠিক আছে|কনফার্ম|কনফার্ম করুন|ওকে)[!.\s🌸✨]*$/i.test(trimmed)
    || /\b(confirm|কনফার্ম)\b/i.test(trimmed);
}

function isOrderIntent(text: string): boolean {
  return /(order|buy|purchase|checkout|add to cart|kinbo|nibo|nite chai|nibo eta|order korbo|order korte chai|অর্ডার|কিনব|কিনতে চাই|নিব|নিতে চাই)/i.test(text);
}

function isAddressLike(text: string): boolean {
  return /(dhaka|mirpur|uttara|dhanmondi|gulshan|banani|mohammadpur|badda|rampura|motijheel|jatrabari|wari|bashundhara|savar|gazipur|narayanganj|chittagong|chattogram|sylhet|khulna|rajshahi|barishal|barisal|rangpur|mymensingh|cumilla|comilla|bogura|bogra|jessore|jashore|tangail|feni|noakhali|cox|dinajpur|house|road|rd|sector|block|flat|lane|thana|district|upazila|village|para|bazar|bazaar|bangladesh|ঢাকা|মিরপুর|উত্তরা|ধানমন্ডি|গুলশান|বনানী|মোহাম্মদপুর|বাড্ডা|বসুন্ধরা|সাভার|গাজীপুর|নারায়ণগঞ্জ|নারায়ণগঞ্জ|চট্টগ্রাম|সিলেট|খুলনা|রাজশাহী|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|কুমিল্লা|বগুড়া|বগুড়া|বাসা|বাড়ি|বাড়ি|রোড|সেক্টর|ব্লক|ফ্ল্যাট|থানা|জেলা|পাড়া|পাড়া|বাজার)/i.test(text);
}

function cleanAddressFromMessage(text: string): string {
  // Remove phone number if user sent phone + address together
  const normalized = normalizeBanglaDigits(text);
  const withoutPhone = normalized
    .replace(/(?:\+?88[\s-]?)?01[3-9](?:[\s-]?\d){8}/g, ' ')
    .replace(/\b(phone|mobile|number|no|address|thikana|নাম্বার|মোবাইল|ঠিকানা)\s*[:=-]?/gi, ' ')
    .replace(/^[\s,.\-:/]+|[\s,.\-:/]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return withoutPhone;
}

function resolveReferencedProducts(
  lastUserText: string,
  catalog: Product[],
  currentOrderState: OrderState
): Product[] {
  const normalized = normalizeBanglaDigits(lastUserText).toLowerCase();

  // Check if user picked by index from lastRecommendedProducts (e.g. "1", "1st", "prothom ta", "2nd")
  if (lastRecommendedProducts.length > 0) {
    if (/(all|shob|sob|duita|both|সবগুলো|দুটোই|দুইটাই)/i.test(normalized)) {
      return lastRecommendedProducts.slice(0, 2);
    }
    if (/^\s*1\s*$|(\b1st\b|\bfirst\b|prothom|প্রথম|১ নং|১ নাম্বার)/i.test(normalized)) {
      return [lastRecommendedProducts[0]];
    }
    if (lastRecommendedProducts[1] && (/^\s*2\s*$|(\b2nd\b|\bsecond\b|ditiyo|দ্বিতীয়|দ্বিতীয়|২ নং|২ নাম্বার)/i.test(normalized))) {
      return [lastRecommendedProducts[1]];
    }
    if (lastRecommendedProducts[2] && (/^\s*3\s*$|(\b3rd\b|\bthird\b|tritiyo|তৃতীয়|তৃতীয়|৩ নং|৩ নাম্বার)/i.test(normalized))) {
      return [lastRecommendedProducts[2]];
    }
  }

  // Try matching directly from catalog against the message
  const profile = detectIntentProfile(lastUserText);
  const directMatches = searchCatalogProducts(catalog, lastUserText, profile, 2);
  if (directMatches.length > 0) {
    return [directMatches[0]];
  }

  // Fallback to first recently recommended product if user says generic "order korbo / nibo"
  if (lastRecommendedProducts.length > 0) {
    return [lastRecommendedProducts[0]];
  }

  // Keep existing orderState products if already chosen
  if (currentOrderState.products.length > 0) {
    return currentOrderState.products
      .map((op) => catalog.find((c) => c.id === op.id))
      .filter((p): p is Product => Boolean(p));
  }

  return [];
}

function buildOrderSummaryReply(orderState: OrderState, english: boolean): string {
  const subtotal = orderState.products.reduce((sum, p) => sum + p.price * p.quantity, 0);
  const delivery = calculateChatbotDeliveryCharge(subtotal);
  const total = subtotal + delivery;
  const itemsLine = orderState.products
    .map((p) => `${p.name} × ${p.quantity} (${formatPriceBDT(p.price * p.quantity)})`)
    .join(', ');

  if (english) {
    const deliveryText = delivery === 0 ? 'FREE 🎉' : formatPriceBDT(delivery);
    return `Thank you! Here is your order summary:\n\nItems: ${itemsLine}\nDelivery Charge: ${deliveryText}\nGrand Total: ${formatPriceBDT(total)}\nPhone: ${orderState.phone}\nAddress: ${orderState.address}\n\nDoes everything look right? Reply "confirm" or "yes" to confirm your order! 🌸`;
  }

  const deliveryText = delivery === 0 ? 'ফ্রি ডেলিভারি 🎉' : formatPriceBDT(delivery);
  return `ধন্যবাদ! আপনার অর্ডার সামারি দেখে নিন:\n\nপণ্য: ${itemsLine}\nডেলিভারি চার্জ: ${deliveryText}\nসর্বমোট: ${formatPriceBDT(total)}\nমোবাইল: ${orderState.phone}\nঠিকানা: ${orderState.address}\n\nসব তথ্য কি ঠিক আছে? অর্ডারটি নিশ্চিত করতে "হ্যাঁ" অথবা "confirm" লিখুন 🌸`;
}

/**
 * Client-side intelligent K-Beauty assistant backed by live Firestore products.
 * Runs automatically on static Firebase Hosting where Express /api/chatbot is not hosted.
 */
async function runClientSideAssistant(
  messages: ChatMessage[],
  previousOrderState?: OrderState
): Promise<{ reply: string; orderState: OrderState }> {
  const catalog = await loadLiveCatalog();
  const userMessages = messages.filter((m) => m.sender === 'user');
  const botMessages = messages.filter((m) => m.sender === 'bot');
  const lastUserText = (userMessages[userMessages.length - 1]?.text || '').trim();
  const lastBotText = (botMessages[botMessages.length - 1]?.text || '').trim();
  const english = isLikelyEnglish(lastUserText);

  const nextOrderState: OrderState = previousOrderState
    ? {
        products: [...previousOrderState.products],
        phone: previousOrderState.phone || '',
        address: previousOrderState.address || '',
        isConfirmed: Boolean(previousOrderState.isConfirmed),
      }
    : {
        products: [],
        phone: '',
        address: '',
        isConfirmed: false,
      };

  // Scan conversation for any phone number if not yet captured
  const phoneInLast = extractPhoneNumber(lastUserText);
  if (phoneInLast) {
    nextOrderState.phone = phoneInLast;
  } else if (!nextOrderState.phone) {
    for (let i = userMessages.length - 1; i >= 0; i--) {
      const found = extractPhoneNumber(userMessages[i].text);
      if (found) {
        nextOrderState.phone = found;
        break;
      }
    }
  }

  // Detect if bot previously asked for address or phone
  const botAskedForAddress = /(address|location|ঠিকানা|অ্যাড্রেস)/i.test(lastBotText) && !/(summary|সামারি)/i.test(lastBotText);
  const botAskedForPhone = /(phone|mobile|মোবাইল|নাম্বার)/i.test(lastBotText) && !/(summary|সামারি)/i.test(lastBotText);
  const botAskedForConfirm = /(confirm|কনফার্ম|নিশ্চিত করতে)/i.test(lastBotText);

  // Extract address if user provided one
  const cleanedAddressCandidate = cleanAddressFromMessage(lastUserText);
  if (
    cleanedAddressCandidate.length >= 5 &&
    !isConfirmationMessage(lastUserText) &&
    (isAddressLike(lastUserText) || (botAskedForAddress && !isOrderIntent(lastUserText)))
  ) {
    nextOrderState.address = cleanedAddressCandidate;
  }

  // 1. Handle explicit order confirmation when we already have products, phone, and address
  if (
    nextOrderState.products.length > 0 &&
    nextOrderState.phone &&
    nextOrderState.address &&
    (isConfirmationMessage(lastUserText) || (botAskedForConfirm && /^(ok|okay|ha|yes|হ্যাঁ|জি)/i.test(lastUserText.trim())))
  ) {
    nextOrderState.isConfirmed = true;
    const reply = english
      ? 'Awesome! Your order is confirmed ✨ Tap the green "Send Order via WhatsApp" button below to complete your order directly on WhatsApp. Thank you for shopping with Korean Skin Food BD! 🌸'
      : 'অসাধারণ! আপনার অর্ডারটি কনফার্ম করা হয়েছে ✨ নিচে সবুজ "Send Order via WhatsApp" বাটনে ক্লিক করে আমাদের হোয়াটসঅ্যাপে অর্ডারটি পাঠিয়ে দিন। Korean Skin Food BD-এর সাথে থাকার জন্য ধন্যবাদ! 🌸';
    return { reply, orderState: nextOrderState };
  }

  // 2. If user is mid-order (gave phone or address after bot asked)
  if (
    (phoneInLast || (botAskedForAddress && nextOrderState.address) || (botAskedForPhone && nextOrderState.phone)) &&
    (nextOrderState.products.length > 0 || lastRecommendedProducts.length > 0)
  ) {
    if (nextOrderState.products.length === 0 && lastRecommendedProducts.length > 0) {
      const p = lastRecommendedProducts[0];
      nextOrderState.products = [{
        id: p.id,
        name: p.name,
        price: getRetailPrice(p),
        quantity: 1,
      }];
    }

    if (!nextOrderState.phone) {
      return {
        reply: english
          ? 'Got your address! Now please share your active mobile number (e.g. 017XXXXXXXX) so we can prepare your order summary. 📱'
          : 'ঠিকানা পেয়েছি! এবার অনুগ্রহ করে আপনার সচল মোবাইল নাম্বারটি (যেমন: 017XXXXXXXX) দিন যেন অর্ডার সামারি তৈরি করতে পারি। 📱',
        orderState: nextOrderState,
      };
    }
    if (!nextOrderState.address) {
      return {
        reply: english
          ? 'Thank you! Now please share your full delivery address (House/Road/Area & District). 🏡'
          : 'ধন্যবাদ! এবার আপনার পূর্ণ ডেলিভারি ঠিকানাটি (বাসা/রোড/এলাকা ও জেলা) অনুগ্রহ করে জানান। 🏡',
        orderState: nextOrderState,
      };
    }

    return {
      reply: buildOrderSummaryReply(nextOrderState, english),
      orderState: nextOrderState,
    };
  }

  // 3. FAQ: Delivery / Shipping / COD
  if (/(delivery|shipping|charge|cod|cash on delivery|koto din|ডেলিভারি|চার্জ|ক্যাশ অন|কত দিন)/i.test(lastUserText) && !isOrderIntent(lastUserText)) {
    return {
      reply: english
        ? 'We offer Cash on Delivery (COD) nationwide across all 64 districts in Bangladesh! Delivery takes 1–3 working days, standard delivery charge is ৳80, and orders over ৳2,000 get FREE delivery nationwide 🎉 Would you like product recommendations for your skin type?'
        : 'আমরা বাংলাদেশের ৬৪ জেলাতেই ক্যাশ অন ডেলিভারি (COD) দিচ্ছি! ডেলিভারি সময় সাধারণত ১–৩ কার্যদিবস, ডেলিভারি চার্জ ৳৮০ এবং ৳২,০০০+ অর্ডারে সারাদেশে ফ্রি ডেলিভারি 🎉 আপনি কি আপনার ত্বকের জন্য কোনো প্রোডাক্ট খুঁজছেন?',
      orderState: nextOrderState,
    };
  }

  // 4. FAQ: Authenticity / Original Korean products
  if (/(authentic|original|fake|real|korea|import|আসল|অরিজিনাল|নকল|কোরিয়ান|কোরিয়ান)/i.test(lastUserText) && !isOrderIntent(lastUserText) && !/(price|dam|দাম|কত|serum|toner|sunscreen|cleanser|cream)/i.test(lastUserText)) {
    return {
      reply: english
        ? 'Every product at Korean Skin Food BD is 100% authentic and directly imported from South Korea ✨ You can also check our Authenticity Center page for batch verification and inspection guides. Which brand or skin concern can I help you with today?'
        : 'Korean Skin Food BD-এর প্রতিটি প্রোডাক্ট ১০০% অরিজিনাল এবং সরাসরি দক্ষিণ কোরিয়া থেকে ইমপোর্ট করা ✨ আমাদের ওয়েবসাইটের Authenticity পেজে ব্যাচ ভেরিফিকেশন গাইডও দেখতে পারবেন। আপনার ত্বকের জন্য কোন প্রোডাক্ট বা ব্র্যান্ড খুঁজছেন?',
      orderState: nextOrderState,
    };
  }

  // 5. FAQ: Wholesale / Bulk inquiry
  if (/(wholesale|paikari|bulk|reseller|হোলসেল|পাইকারি|রিসেলার)/i.test(lastUserText)) {
    return {
      reply: english
        ? 'Yes, we offer dedicated Wholesale pricing tiers (1–49 units and 50+ units) for salons, shops, and resellers! You can visit our Wholesale section after signing in, or message us directly on WhatsApp for the latest wholesale price list 🌸'
        : 'জ্বি, আমাদের শপ, সেলুন ও রিসেলারদের জন্য বিশেষ হোলসেল প্রাইসিং (১–৪৯ পিস এবং ৫০+ পিস) সুবিধা আছে! লগইন করে Wholesale সেকশন দেখতে পারেন অথবা সরাসরি আমাদের হোয়াটসঅ্যাপে নক করে হোলসেল লিস্ট নিতে পারেন 🌸',
      orderState: nextOrderState,
    };
  }

  // 6. Order intent or selecting a recommended product (e.g. "order korbo", "1st ta nibo")
  const selectingRecommended =
    lastRecommendedProducts.length > 0 &&
    (/^\s*[123]\s*$|(\b1st\b|\b2nd\b|\b3rd\b|\bfirst\b|\bsecond\b|prothom|ditiyo|প্রথম|দ্বিতীয়|দ্বিতীয়|নং|নাম্বার|এটা|ওটা|oita|eta)/i.test(lastUserText) ||
      isOrderIntent(lastUserText));

  if (selectingRecommended || isOrderIntent(lastUserText)) {
    const picked = resolveReferencedProducts(lastUserText, catalog, nextOrderState);
    if (picked.length > 0) {
      const qty = extractQuantity(lastUserText);
      picked.forEach((p) => {
        const price = getRetailPrice(p);
        const existingIdx = nextOrderState.products.findIndex((item) => item.id === p.id);
        if (existingIdx >= 0) {
          nextOrderState.products[existingIdx].quantity = qty > 1 ? qty : nextOrderState.products[existingIdx].quantity;
        } else {
          nextOrderState.products.push({
            id: p.id,
            name: p.name,
            price,
            quantity: qty,
          });
        }
      });
      nextOrderState.isConfirmed = false;

      const selectedNames = nextOrderState.products
        .map((p) => `${p.name} (${formatPriceBDT(p.price)} × ${p.quantity})`)
        .join(', ');

      if (!nextOrderState.phone) {
        return {
          reply: english
            ? `Great choice! I've noted ${selectedNames} for you ✨ To place the order, please share your mobile number (e.g. 017XXXXXXXX).`
            : `দারুণ পছন্দ! আমি ${selectedNames} নোট করেছি ✨ অর্ডারটি করার জন্য অনুগ্রহ করে আপনার সচল মোবাইল নাম্বারটি (যেমন: 017XXXXXXXX) দিন।`,
          orderState: nextOrderState,
        };
      }
      if (!nextOrderState.address) {
        return {
          reply: english
            ? `Noted ${selectedNames}! Now please share your full delivery address (House/Road/Area & District). 🏡`
            : `${selectedNames} নোট করা হয়েছে! এবার অনুগ্রহ করে আপনার পূর্ণ ডেলিভারি ঠিকানাটি (বাসা/রোড/এলাকা ও জেলা) জানান। 🏡`,
          orderState: nextOrderState,
        };
      }
      return {
        reply: buildOrderSummaryReply(nextOrderState, english),
        orderState: nextOrderState,
      };
    }

    // User wants to order but hasn't picked a product yet
    const popular = getPopularProducts(catalog, 3);
    lastRecommendedProducts = popular;
    const popularText = popular
      .map((p, idx) => `${idx + 1}) ${p.name} — ${formatPriceBDT(getRetailPrice(p))}`)
      .join('\n');

    return {
      reply: english
        ? `I'd love to help you order! Which product would you like? Here are some of our bestsellers:\n\n${popularText}\n\nJust reply with the product name or number (1, 2, or 3)! 🌸`
        : `অর্ডার করতে আমি সাহায্য করছি! আপনি কোন প্রোডাক্টটি নিতে চান? আমাদের জনপ্রিয় কিছু প্রোডাক্ট:\n\n${popularText}\n\nপ্রোডাক্টের নাম অথবা নাম্বার (১, ২ বা ৩) লিখে জানান! 🌸`,
      orderState: nextOrderState,
    };
  }

  // 7. Pure Greeting
  if (/^(hi|hello|hey|assalamu ?alaikum|salam|hlw|হাই|হ্যালো|সালাম|আসসালামু ?আলাইকুম)[!.\s🌸✨]*$/i.test(lastUserText)) {
    return {
      reply: english
        ? 'Assalamu Alaikum! Welcome to Korean Skin Food BD 🌸 Tell me your skin type (Oily, Dry, Sensitive, Combination) or the product/brand you are looking for, and I will suggest the best authentic K-Beauty match for you!'
        : 'ওয়ালাইকুম আসসালাম! Korean Skin Food BD-তে স্বাগতম 🌸 আপনার ত্বকের ধরন (তৈলাক্ত, শুষ্ক, সংবেদনশীল বা মিশ্র) অথবা কোনো নির্দিষ্ট প্রোডাক্ট/সমস্যার কথা বলুন, আমি সেরা কোরিয়ান স্কিনকেয়ার সাজেস্ট করছি!',
      orderState: nextOrderState,
    };
  }

  // 8. Live Firestore Catalog Search (by product name, brand, ingredient, category, or skin concern)
  const profile = detectIntentProfile(lastUserText);
  const matches = searchCatalogProducts(catalog, lastUserText, profile, 3);

  if (matches.length > 0) {
    lastRecommendedProducts = matches;

    const lines = matches.map((p, idx) => {
      const price = getRetailPrice(p);
      const stockLabel = Number(p.stock ?? 0) > 0
        ? (english ? 'In Stock' : 'স্টকে আছে')
        : (english ? 'Out of Stock' : 'স্টক আউট');
      return `${idx + 1}) ${p.name} — ${formatPriceBDT(price)} (${stockLabel})`;
    });

    const hasConcernContext = profile.skinTypes.length > 0 || profile.concerns.length > 0;
    const intro = english
      ? (hasConcernContext
          ? 'Based on your skin needs, here are the best matches from our live store ✨'
          : 'Here is what I found for you in our store ✨')
      : (hasConcernContext
          ? 'আপনার ত্বকের জন্য আমাদের স্টোরের সেরা কিছু প্রোডাক্ট ✨'
          : 'আমাদের স্টোরে আপনার খোঁজা প্রোডাক্টগুলো ✨');

    const outro = english
      ? 'Would you like to order any of these? Just reply with 1, 2, or 3 (or the product name) to start your order! 🌸'
      : 'এর মধ্যে কোনটি অর্ডার করতে চান? অর্ডার করতে ১, ২ বা ৩ (অথবা প্রোডাক্টের নাম) লিখে জানান! 🌸';

    return {
      reply: `${intro}\n\n${lines.join('\n')}\n\n${outro}`,
      orderState: nextOrderState,
    };
  }

  // 9. Discount / Offer / Bestseller inquiry or general helpful fallback using live products
  const popular = getPopularProducts(catalog, 3);
  lastRecommendedProducts = popular;

  if (popular.length > 0) {
    const popularLines = popular
      .map((p, idx) => `${idx + 1}) ${p.name} — ${formatPriceBDT(getRetailPrice(p))}`)
      .join('\n');

    return {
      reply: english
        ? `I'd be happy to help you find the right K-Beauty routine! Tell me your skin type (oily, dry, acne-prone, sensitive) or search a brand like COSRX, Anua, Beauty of Joseon, or Skin1004. Meanwhile, here are customer favorites:\n\n${popularLines}\n\nReply 1, 2, or 3 if you'd like to order! 🌸`
        : `আমি আপনাকে সঠিক কোরিয়ান স্কিনকেয়ার খুঁজে দিতে সাহায্য করছি! আপনার ত্বকের ধরন (তৈলাক্ত, শুষ্ক, ব্রণ, দাগ/গ্লো) বা ব্র্যান্ডের নাম (যেমন COSRX, Anua, Beauty of Joseon, Skin1004) লিখে জানান। আপাতত আমাদের জনপ্রিয় কিছু প্রোডাক্ট:\n\n${popularLines}\n\nঅর্ডার করতে চাইলে ১, ২ বা ৩ লিখুন! 🌸`,
      orderState: nextOrderState,
    };
  }

  return {
    reply: english
      ? 'Tell me your skin type (Oily, Dry, Sensitive, Acne-prone) or the product name you are looking for, and I will help you right away! 🌸'
      : 'আপনার ত্বকের ধরন (তৈলাক্ত, শুষ্ক, ব্রণ বা সংবেদনশীল) অথবা যে প্রোডাক্টটি খুঁজছেন তার নাম বলুন, আমি এখনই সাহায্য করছি! 🌸',
    orderState: nextOrderState,
  };
}

/**
 * Sends conversation messages to the server chatbot API when available,
 * and seamlessly falls back to the live Firestore client-side assistant on static hosting.
 */
export async function sendChatbotMessage(
  messages: ChatMessage[],
  currentOrderState?: OrderState
): Promise<{ reply: string; orderState: OrderState }> {
  if (serverChatbotAvailable !== false) {
    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 4500);

      const response = await fetch(resolveApiUrl('/api/chatbot'), {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        signal: controller.signal,
        body: JSON.stringify({
          messages: messages.map((m) => ({
            sender: m.sender,
            text: m.text,
          })),
        }),
      });
      clearTimeout(timeoutId);

      const contentType = response.headers.get('content-type') || '';
      if (response.ok && contentType.includes('application/json')) {
        const data = await response.json();
        if (data && !data.error && typeof data.reply === 'string' && data.reply.trim().length > 0) {
          serverChatbotAvailable = true;
          return {
            reply: data.reply,
            orderState: {
              products: Array.isArray(data?.orderState?.products)
                ? data.orderState.products
                : (currentOrderState?.products || []),
              phone: typeof data?.orderState?.phone === 'string'
                ? data.orderState.phone
                : (currentOrderState?.phone || ''),
              address: typeof data?.orderState?.address === 'string'
                ? data.orderState.address
                : (currentOrderState?.address || ''),
              isConfirmed: Boolean(data?.orderState?.isConfirmed),
            },
          };
        }
      }

      // Static hosting rewrite (text/html) or missing backend endpoint (404/405)
      if (!contentType.includes('application/json') || response.status === 404 || response.status === 405) {
        serverChatbotAvailable = false;
      }
    } catch {
      // Network/abort/static-host fallback — remember unavailability for this session
      if (serverChatbotAvailable === null) {
        serverChatbotAvailable = false;
      }
    }
  }

  // Live Firestore-backed client assistant (works reliably on Firebase Hosting)
  return runClientSideAssistant(messages, currentOrderState);
}

/**
 * Generates a clean conversation summary based on chat history and recommended products
 */
export function generateConversationSummary(messages: ChatMessage[], orderState: OrderState): string {
  const userMessages = messages.filter((m) => m.sender === 'user').map((m) => m.text.toLowerCase());
  const concerns: string[] = [];
  if (userMessages.some((m) => m.includes('oily') || m.includes('toilakto') || m.includes('তৈলাক্ত') || m.includes('তেলতেলে'))) concerns.push('Oily skin');
  if (userMessages.some((m) => m.includes('dry') || m.includes('shushko') || m.includes('শুষ্ক') || m.includes('খসখসে'))) concerns.push('Dry skin');
  if (userMessages.some((m) => m.includes('acne') || m.includes('pimple') || m.includes('bron') || m.includes('ব্রণ') || m.includes('ব্রন'))) concerns.push('Acne-prone');
  if (userMessages.some((m) => m.includes('sensitive') || m.includes('সংবেদনশীল') || m.includes('সেনসিটিভ'))) concerns.push('Sensitive skin');
  if (userMessages.some((m) => m.includes('glow') || m.includes('bright') || m.includes('উজ্জ্বল') || m.includes('গ্লো'))) concerns.push('Glowing skin');
  if (userMessages.some((m) => m.includes('pigmentation') || m.includes('spot') || m.includes('dag') || m.includes('মেছতা') || m.includes('দাগ'))) concerns.push('Pigmentation');

  const productsText = orderState.products.map((p) => p.name).join(', ');

  let summary = 'Discussed skincare routine.';
  if (concerns.length > 0) {
    summary += ` Customer has ${concerns.join(', ')}.`;
  } else {
    summary += ' Customer asked about general skincare.';
  }
  if (productsText) {
    summary += ` Recommended: ${productsText}.`;
  } else {
    summary += ' Explored various K-Beauty product recommendations.';
  }
  return summary;
}

/**
 * Saves a lead to Firestore `chat_leads` (publicly creatable per firestore.rules),
 * and optionally mirrors to `draft_orders` only if permitted (staff sessions).
 */
export async function saveLeadToFirestore(orderState: OrderState, messages: ChatMessage[] = []): Promise<any> {
  const leadId = 'LEAD-' + Math.floor(100000 + Math.random() * 900000);

  const itemsSubtotal = orderState.products.reduce((acc, p) => acc + p.price * p.quantity, 0);
  const deliveryCharge = calculateChatbotDeliveryCharge(itemsSubtotal);
  const totalAmount = itemsSubtotal + deliveryCharge;

  // 1. Save to chat_leads FIRST (firestore.rules allows `create: if true` for public customers)
  const leadRef = doc(collection(db, 'chat_leads'), leadId);
  const leadPayload = {
    id: leadId,
    customer_name: 'WhatsApp Chat Lead',
    customer_phone: orderState.phone || '',
    customer_address: orderState.address || '',
    items: orderState.products.map((p) => ({
      product_id: p.id,
      name_en: p.name,
      quantity: p.quantity,
      unit_price: p.price,
    })),
    total: totalAmount,
    conversation_summary: generateConversationSummary(messages, orderState),
    status: 'sent_to_whatsapp' as const,
    created_at: new Date(),
    last_updated_at: new Date(),
  };

  await setDoc(leadRef, sanitizeForFirestore(leadPayload));

  // 2. Best-effort mirror to draft_orders only for signed-in staff (never fails customer checkout)
  if (auth.currentUser) {
    try {
      const draftRef = doc(collection(db, 'draft_orders'), leadId);
      const draftPayload = {
        id: leadId,
        customerName: 'WhatsApp Bot Lead',
        customerPhone: orderState.phone,
        address: orderState.address,
        items: orderState.products.map((p) => ({
          productId: p.id,
          name: p.name,
          price: p.price,
          quantity: p.quantity,
        })),
        totalAmount,
        status: 'sent_to_whatsapp',
        createdAt: new Date().toISOString(),
        sessionType: 'WhatsApp Bot',
        paymentMethod: 'Cash on Delivery',
        isPaid: false,
      };
      await setDoc(draftRef, sanitizeForFirestore(draftPayload));
    } catch {
      // Non-staff users cannot write to draft_orders by design in firestore.rules
    }
  }

  return leadPayload;
}

/**
 * Helper to normalize and clean WhatsApp phone numbers to international digits
 */
export function formatWhatsAppNumber(rawNumber?: string): string {
  if (!rawNumber) return '8801755837545';
  let digits = rawNumber.replace(/\D/g, '');
  if (digits.startsWith('800')) {
    digits = '880' + digits.slice(3);
  } else if (digits.startsWith('01')) {
    digits = '880' + digits.slice(1);
  } else if (!digits.startsWith('880') && digits.length === 10 && digits.startsWith('1')) {
    digits = '880' + digits;
  }
  if (digits === '8801712345678' || digits === '01712345678' || !digits) {
    digits = '8801755837545';
  }
  return digits;
}

/**
 * Retrieves the site settings to fetch the WhatsApp number
 */
export async function fetchSiteSettings(): Promise<{ whatsappNumber: string }> {
  // 1. Try memory / local theme settings cache first for immediate zero-latency result
  try {
    const globalTheme = themeService.getGlobalTheme();
    if (globalTheme) {
      const contactNumber = globalTheme.contactPhone || (globalTheme as any).whatsappNumber;
      if (contactNumber) {
        const cleaned = formatWhatsAppNumber(contactNumber);
        if (cleaned) {
          return { whatsappNumber: cleaned };
        }
      }
    }
  } catch {
    // Continue to Firestore check
  }

  // 2. Fallback to querying Firestore site_settings safely
  try {
    const settingsRef = doc(db, 'site_settings', 'theme_global');
    const docSnap = await getDoc(settingsRef);
    if (docSnap.exists()) {
      const data = docSnap.data();
      if (data && (data.contactPhone || data.whatsappNumber)) {
        const cleaned = formatWhatsAppNumber(data.contactPhone || data.whatsappNumber);
        return { whatsappNumber: cleaned };
      }
    }
  } catch (error) {
    // Graceful offline fallback: log as warning without triggering console.error tracking
    console.warn(
      '[ChatbotService] Using default WhatsApp number (offline/cached):',
      error instanceof Error ? error.message : error
    );
  }

  // 3. Fallback to default WhatsApp number
  return { whatsappNumber: '8801755837545' };
}
