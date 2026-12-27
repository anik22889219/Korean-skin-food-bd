export interface Product {
  id: string;
  name: string;
  nameBN: string;
  brand: string;
  category: string;
  skinTypes: string[];
  // Pricing Fields
  importPrice?: number;
  costPrice?: number;
  wholesalePrice?: number;
  wholesalePrice50Plus?: number;
  retailPrice?: number;
  discountRetailPrice?: number;
  cashPrice?: number;
  // Legacy compatibility fields
  price: number;
  discountPrice?: number;
  ml?: string;
  image: string;
  images?: string[];
  imageAltText?: string;
  altText?: string;
  metaTitle?: string;
  metaDescription?: string;
  seoTitle?: string;
  stock: number;
  description: string;
  descriptionBN: string;
  rating: number;
  reviewsCount: number;
  barcode: string;
  barcodeNormalized?: string;
  sku?: string;
  lowStockThreshold?: number;
  qrCodeUrl?: string;
  generatedSeoContent?: string;
  generatedSocialPost?: string;
  autoDiscountReason?: string;
  isSlowMoving?: boolean;
  noindex?: boolean;
  seoSlug?: string;
  ogImage?: string;
  ogImageAlt?: string;
  // Combo Package Fields
  isCombo?: boolean;
  comboConfig?: ComboConfig;
  // Advanced Filter Taxonomy Dimensions
  concerns?: string[];
  benefits?: string[];
  routineStep?: string;
  keyIngredients?: string[];
  expiryDate?: string;
  supplier?: string;
  batchNumber?: string;
  lastReceivedBy?: string;
  stockInNotes?: string;
  lastInvoiceImageUrl?: string;
  lastRestockedAt?: string;
  lastStockInReceiptNumber?: string;
  howToUse?: string;
  howToUseBN?: string;
  precautions?: string;
  precautionsBN?: string;
  textureAndFinish?: string;
  textureAndFinishBN?: string;
  faqs?: Array<{ question: string; answer: string }>;
}

export type TaxonomyDimensionType =
  | 'brand'
  | 'category'
  | 'skin_type'
  | 'skin_concern'
  | 'target_benefit'
  | 'routine_step'
  | 'ingredient';

export interface TaxonomyItem {
  id: string;
  type: TaxonomyDimensionType;
  name: string;
  nameBN?: string;
  slug: string;
  description?: string;
  descriptionBN?: string;
  image?: string;
  icon?: string;
  bannerImage?: string;
  displayOrder: number;
  isActive: boolean;
  isFeatured?: boolean;
  isPopular?: boolean;
  parentCategoryId?: string;
  metaTitle?: string;
  metaDescription?: string;
  keyFocusIngredients?: string[];
  routineTips?: string[];
  routineTipsBN?: string[];
  matchKeywords?: string[];
  koreanName?: string;
  shortRole?: string;
  shortRoleBN?: string;
  bestForSkinTypes?: string[];
  pairsWellWith?: string[];
  layeringCautions?: string[];
  layeringCautionsBN?: string[];
  createdAt?: string;
  updatedAt?: string;
}

export type ComboType = 'fixed' | 'customizable';

export interface ComboFixedItem {
  productId: string;
  quantity: number;
}

export interface ComboStepConfig {
  id: string;
  title: string;
  titleBN?: string;
  minSelections: number;
  maxSelections: number;
  allowedProductIds: string[];
}

export interface ComboConfig {
  type: ComboType;
  items?: ComboFixedItem[];
  steps?: ComboStepConfig[];
  pricingMode: 'fixed_price' | 'dynamic_discount';
  packagePrice?: number;
  discountPercentage?: number;
}

export interface ComboComponentDetail {
  productId: string;
  name: string;
  quantity: number;
  price?: number;
  image?: string;
  barcode?: string;
  scannedQuantity?: number;
}

export type OrderStatus = 'pending' | 'packing' | 'processing' | 'shipped' | 'delivered' | 'cancelled';

export type OrderSource = 'WEBSITE' | 'POS' | 'WHOLESALE' | 'MANUAL';

export interface OrderItem {
  productId: string;
  name: string;
  price: number;
  quantity: number;
  scannedQuantity?: number;
  barcode?: string;
  isCombo?: boolean;
  comboType?: ComboType;
  comboComponents?: ComboComponentDetail[];
  customUnitPrice?: number;
  originalUnitPrice?: number;
  isBelowCostAlert?: boolean;
  sku?: string;
  pricingType?: 'retail' | 'wholesale' | string;
  pricingTier?: string;
}

export interface CourierData {
  provider: 'steadfast';
  consignmentId: string;
  trackingCode: string;
  status: 'pending' | 'in_transit' | 'delivered' | 'cancelled' | 'returned';
  codAmount: number;
  deliveryFee: number;
  trackingUrl: string;
  createdAt: string;
}

export type PaymentStatus = 'UNPAID' | 'PARTIALLY_PAID' | 'PAID' | 'REFUNDED' | 'VOID';

export type PaymentMethodType = 'CASH' | 'BKASH' | 'NAGAD' | 'ROCKET' | 'CARD' | 'BANK_TRANSFER' | 'CREDIT_DUE' | 'COD' | 'POS_In_Person';

export interface PaymentTransaction {
  id: string;
  orderId: string;
  type: 'POS_PAYMENT' | 'POS_DUE_COLLECTION' | 'ONLINE_PAYMENT' | 'COD_SETTLEMENT' | 'REFUND' | 'WHOLESALE_PAYMENT';
  method: PaymentMethodType;
  previousDue?: number;
  remainingDue?: number;
  amount: number;
  note?: string;
  receivedBy: string;
  receivedAt: string;
  source: 'POS' | 'WEBSITE' | 'WHOLESALE' | 'MANUAL';
  idempotencyKey?: string;
  accountCode?: string; // e.g. 'CASH_REGISTER', 'BKASH_MERCHANT', 'NAGAD_MERCHANT', 'BRAC_BANK'
  customerPhone?: string;
  customerName?: string;
  metadata?: Record<string, any>;
}

export interface FinancialTransaction {
  id: string;
  transactionType: 'MONEY_IN' | 'MONEY_OUT' | 'EXPENSE' | 'COGS' | 'REFUND' | 'TRANSFER' | 'CAPITAL_IN' | 'WITHDRAWAL';
  category: 'REVENUE' | 'COGS' | 'OPERATING_EXPENSE' | 'SALARY' | 'MARKETING' | 'RENT' | 'SUPPLIER_PAYMENT' | 'COURIER_CHARGE' | 'PACKAGING' | 'CAPITAL' | 'WITHDRAWAL' | 'TAX' | 'UTILITY' | 'TRANSFER' | 'OTHER';
  previousDue?: number;
  remainingDue?: number;
  amount: number;
  date: string; // ISO or YYYY-MM-DD
  referenceType?: 'ORDER' | 'STOCK_RECEIPT' | 'SUPPLIER_INVOICE' | 'EXPENSE_VOUCHER' | 'TRANSFER' | 'CAPITAL' | 'WITHDRAWAL' | 'MANUAL';
  referenceId?: string;
  accountCode: 'CASH_REGISTER' | 'BKASH_MERCHANT' | 'NAGAD_MERCHANT' | 'CITY_BANK' | 'BRAC_BANK' | 'PETTY_CASH' | 'ACCOUNTS_RECEIVABLE' | 'GENERAL';
  targetAccountCode?: 'CASH_REGISTER' | 'BKASH_MERCHANT' | 'NAGAD_MERCHANT' | 'CITY_BANK' | 'BRAC_BANK' | 'PETTY_CASH' | 'GENERAL';
  description: string;
  performedBy: string;
  createdAt: string;
  receiptUrl?: string;
  metadata?: Record<string, any>;
}

export interface InventoryCostLayer {
  id: string;
  productId: string;
  receiptId?: string;
  quantityRemaining: number;
  unitCostBDT: number;
  batchNumber?: string;
  createdAt: string;
}

export interface WholesaleCustomer {
  totalOrders?: number;
  totalWholesalePurchase?: number;
  totalPaid?: number;
  totalDue?: number;
  id: string;
  userId?: string;
  // Personal Information
  name: string;
  phone: string;
  altPhone?: string;
  email?: string;
  logoUrl?: string;
  businessLogoUrl?: string;
  // Business Information
  businessName?: string;
  storeName?: string; // Legacy compatibility
  pageName?: string;
  businessType?: 'Retailer' | 'Online Reseller' | 'Salon / Spa' | 'Wholesaler / Distributor' | 'Super Shop' | 'Dermatology / Clinic' | 'Other' | string;
  location?: string;
  address?: string; // Legacy compatibility
  businessAddress?: string;
  facebookPageUrl?: string;
  instagramUrl?: string;
  whatsappNumber?: string;
  websiteUrl?: string;
  otherSocialInfo?: string;
  tradeLicenseNumber?: string;
  // Wholesale Account & Privileged Fields (Managed by Admin)
  wholesaleAccess?: boolean;
  creditLimit: number;
  currentDue: number;
  tier?: 'standard' | 'silver' | 'gold' | 'platinum' | string;
  defaultDiscountPct?: number;
  paymentTerms?: string;
  status: 'active' | 'suspended' | 'pending' | 'rejected';
  notes?: string;
  expectedMonthlyVolume?: string;
  privacyPolicyAccepted?: boolean;
  privacyPolicyAcceptedAt?: string;
  applicationSource?: 'become_a_wholesaler' | 'admin_manual' | string;
  isGuestApplication?: boolean;
  rejectionReason?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  totalPurchasedBDT: number;
  customerSince?: string;
  createdAt: string;
  updatedAt: string;
}

export type WholesaleCheckoutType = 'COD_DIRECT' | 'PARCEL_COURIER';

export interface WholesaleCartItem {
  product: Product;
  quantity: number;
  wholesaleUnitPrice: number; // Tier unit price based on qty (1-49 vs 50+)
  pricingTier: '1-49' | '50+';
  customCodPrice?: number; // Optional wholesaler customer price
}

export interface WholesaleCodFormData {
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  codPrice: string; // The selling price the wholesaler enters to charge their end customer
  orderNote?: string;
}

export interface WholesaleParcelFormData {
  parcelId: string;
  velouriaId: string;
  customerName: string;
  codPrice: string; // The selling price the wholesaler enters to charge their end customer
}

export interface WholesaleCheckoutFormState {
  checkoutType: WholesaleCheckoutType;
  codForm: WholesaleCodFormData;
  parcelForm: WholesaleParcelFormData;
}

export type WholesaleOrderStatus = 'pending' | 'confirmed' | 'processing' | 'ready' | 'delivered' | 'cancelled';
export type WholesaleOrderPaymentStatus = 'unpaid' | 'partial' | 'paid';

export interface WholesaleOrderCustomer {
  wholesaleCustomerId: string;
  userId: string;
  customerName: string;
  businessName: string;
  pageName: string;
  contactNumber: string;
}

export interface WholesaleOrderProduct {
  productId: string;
  productName: string;
  sku?: string;
  barcode?: string;
  image?: string;
  quantity: number;
  wholesaleTier: '1-49' | '50+' | 'tier1_49' | 'tier50_plus' | string;
  wholesaleUnitPrice: number;
  CODUnitPrice: number;
  wholesaleCost: number;
  CODValue: number;
  profit: number;
}

export interface WholesaleOrderCheckoutInfoCOD {
  checkoutType: 'COD';
  deliveryName: string;
  deliveryPhone: string;
  deliveryAddress: string;
  codPrice: number;
  orderNote?: string;
}

export interface WholesaleOrderCheckoutInfoParcel {
  checkoutType: 'PARCEL';
  parcelId: string;
  velouriaId: string;
  deliveryName: string;
  codPrice: number;
  orderNote?: string;
}

export type WholesaleOrderCheckoutInfo = WholesaleOrderCheckoutInfoCOD | WholesaleOrderCheckoutInfoParcel;

export interface WholesaleOrder {
  id: string;
  orderNumber: string;
  customer: WholesaleOrderCustomer;
  items: WholesaleOrderProduct[];
  totalUnits: number;
  totalWholesaleCost: number;
  totalCODValue: number;
  totalProfit: number;
  deliveryCharge: number;
  finalAmount: number;
  paidAmount: number;
  dueAmount: number;
  checkoutInfo: WholesaleOrderCheckoutInfo;
  status: WholesaleOrderStatus;
  paymentStatus: WholesaleOrderPaymentStatus;
  stock_deducted?: boolean;
  stockDeducted?: boolean;
  stock_restored?: boolean;
  stockRestored?: boolean;
  cancelReason?: string;
  cancelledAt?: string;
  cancelledBy?: string;
  idempotencyKey?: string;
  orderSource?: 'wholesale_portal' | 'wholesale_web' | 'POS' | string;
  notes?: string;
  createdAt: string;
  updatedAt: string;
}

export interface Order {
  id: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  customer_uid?: string;
  address: string;
  items: OrderItem[];
  totalAmount: number;
  discountAmount?: number;
  couponCode?: string;
  couponDiscount?: number;
  isFreeDelivery?: boolean;
  shippingCharge?: number;
  pointsEarned?: number;
  pointsRedeemed?: number;
  status: OrderStatus;
  order_source: OrderSource;
  stock_deducted: boolean;
  stock_restored?: boolean;
  cancelReason?: string;
  createdAt: string;
  paymentMethod: 'COD' | 'POS_In_Person' | PaymentMethodType;
  sessionType: 'Online' | 'POS';
  isPaid: boolean;
  paymentStatus?: PaymentStatus;
  totalPaid?: number;
  dueAmount?: number;
  changeAmount?: number;
  cogsAmount?: number;
  grossProfit?: number;
  notes?: string;
  paymentTransactions?: PaymentTransaction[];
  courier?: CourierData;
  attribution?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_content?: string;
    utm_term?: string;
    gclid?: string;
    fbclid?: string;
    fbp?: string;
    fbc?: string;
    creator_id?: string;
    ref?: string;
  };
  analytics?: {
    purchaseEventId?: string;
    purchaseTracked?: boolean;
    purchaseTrackedAt?: string;
  };
}

export interface StockMovement {
  id: string;
  productId: string;
  productName: string;
  orderId?: string;
  wholesaleOrderId?: string;
  orderType?: 'wholesale' | 'retail' | 'pos' | string;
  quantity: number; // Negative for sale/deduction, positive for return/restock
  type: 'sale' | 'return' | 'restock' | 'adjustment' | 'stock_in';
  source: OrderSource | string;
  createdAt: string;
  performedBy: string;
  previousStock?: number;
  newStock?: number;
  reason?: string;
  customer?: string;
  userId?: string;
  timestamp?: string;
}

export interface InventoryLog {
  id: string;
  productId: string;
  productName: string;
  type: 'stock_in' | 'sale' | 'adjustment';
  quantity: number;
  change?: number;
  previousStock: number;
  newStock: number;
  prevStock?: number;
  reason: string;
  performedBy: string;
  createdAt: string;
  timestamp?: string;
  orderId?: string;
  orderNumber?: string;
  orderType?: 'wholesale' | 'retail' | 'pos' | string;
  source?: string;
  customer?: string;
  userId?: string;
  note?: string;
}

export interface StockReceiptItem {
  productId: string;
  productName: string;
  barcode?: string;
  brand?: string;
  quantity: number;
  previousStock: number;
  newStock: number;
  importCost?: number;
  expiryDate?: string;
}

export interface StockReceipt {
  id: string;
  receiptNumber: string;
  receivedBy: string;
  supplier?: string;
  batchNumber?: string;
  notes?: string;
  totalQuantity: number;
  totalItemsCount: number;
  totalCost?: number;
  items: StockReceiptItem[];
  invoiceImageUrl?: string;
  createdAt: string;
  status: 'completed' | 'cancelled';
}

export type PosDeviceType = 'mobile' | 'tablet' | 'desktop';
export type PosAllowedRole = 'admin' | 'super_admin' | 'inventory_manager';

export interface PosSessionNotification {
  id: string;
  notificationId: string;
  type: 'POS_SESSION_STARTED';
  sessionId: string;
  userId: string;
  userName: string;
  userRole: PosAllowedRole | string;
  deviceType: PosDeviceType;
  createdAt: string;
  read?: boolean;
  readBy?: string[];
  dismissedBy?: string[];
}

export interface PosSession {
  id: string;
  sessionId?: string;
  userId?: string;
  userName?: string;
  userRole?: PosAllowedRole | string;
  deviceType?: PosDeviceType;
  status: 'active' | 'completed' | 'open' | 'closed';
  startedAt?: string;
  lastSeenAt?: string;
  name: string;
  computerJoined?: boolean;
  lastScanTime?: string;
  created_at?: string;
  updated_at?: string;
  closed_at?: string;
  operatorName?: string;
  operatorEmail?: string;
  customerName?: string;
  customerPhone?: string;
  customerAddress?: string;
  customerArea?: string;
  scannerConnected?: boolean;
  mobileScannerId?: string | null;
  mobileScannerUserId?: string | null;
  mobileScannerName?: string | null;
  scannerConnectedAt?: string | null;
  scannerLastSeenAt?: string | null;
  pendingScannerRequest?: {
    mobileScannerId: string;
    mobileScannerName: string;
    requestedAt: string;
  } | null;
  totalScannedItems?: number;
  items?: {
    productId: string;
    name: string;
    price: number;
    quantity: number;
  }[];
}

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: 'admin' | 'inventory_manager' | 'customer_support' | 'hr' | 'super_admin';
  active: boolean;
}

export interface AdPerformance {
  date: string;
  spend: number;
  clicks: number;
  purchases: number;
  roas: number;
  reach?: number;
  impressions?: number;
  ctr?: number;
  cpc?: number;
  revenue?: number;
  isMock?: boolean;
}

export type UserRole = 'customer' | 'creator' | 'admin' | 'super_admin' | 'hr' | 'inventory_manager' | 'customer_support';

export type CreatorStatus = 'pending' | 'approved' | 'suspended';

export type CreatorReelStatus = 'pending' | 'approved' | 'rejected' | 'published';

export type MetricsSource = 'facebook_api' | 'admin_verified' | 'none';

export interface CreatorLevelThreshold {
  level: number;
  name: string;
  minPoints: number;
  maxPoints: number;
}

export interface CreatorPointSettings {
  viewsPerPoint: number;
  likesPerPoint: number;
  pointsPerLikeBlock: number;
  commentsPerPoint: number;
  pointsPerComment: number;
  levels: CreatorLevelThreshold[];
  updatedAt?: string;
  updatedBy?: string;
}

export interface ReelMetricAuditLog {
  id?: string;
  auditLogId?: string;
  creatorReelId: string;
  adminId: string;
  previousPerformance?: CreatorReelPerformance;
  newPerformance?: CreatorReelPerformance;
  previousValues?: { views: number; likes: number; comments: number; points: number };
  newValues?: { views: number; likes: number; comments: number; points: number };
  reason?: string;
  timestamp: string;
}

export interface CreatorReelPerformance {
  views: number;
  likes: number;
  comments: number;
  points: number;
  viewPoints?: number;
  likePoints?: number;
  commentPoints?: number;
  metricsSource?: MetricsSource;
  metricsUpdatedAt?: string;
  facebookPostId?: string;
}

export interface CreatorReel {
  creatorReelId: string;
  creatorId: string;
  creatorUserId: string;

  videoUrl: string;
  thumbnailUrl: string;

  // Upload Provider & YouTube Metadata
  uploadProvider?: 'youtube' | 'cloudinary' | 'external';
  youtubeVideoId?: string;
  youtubePrivacyStatus?: 'private' | 'unlisted' | 'public';
  youtubeChannelId?: string;
  youtubeChannelTitle?: string;

  // Cloudinary Video Metadata (legacy)
  cloudinaryPublicId?: string;
  secureUrl?: string;
  resourceType?: 'video' | 'image';
  duration?: number;
  width?: number;
  height?: number;
  videoMetadata?: {
    format?: string;
    bytes?: number;
    aspectRatio?: string;
    fps?: number;
    [key: string]: any;
  };

  caption: string;
  description?: string;

  facebookPostUrl?: string;
  normalizedFacebookUrl?: string;
  facebookPostId?: string;
  metricsSource?: MetricsSource;
  metricsUpdatedAt?: string;

  productIds?: string[];
  productNames?: string[];

  status: CreatorReelStatus;

  adminNote?: string;

  performance: CreatorReelPerformance;

  createdAt: string;
  updatedAt: string;
  approvedAt?: string;
  publishedAt?: string;
}

export interface CreatorProfile {
  creatorId: string;
  userId: string;
  username: string;
  displayName: string;
  profileImage: string;
  bio: string;
  email: string;
  phone: string;
  facebookUrl?: string;
  instagramUrl?: string;
  niche?: string;
  shippingAddress?: string;
  socialLinks?: {
    instagram?: string;
    facebook?: string;
    tiktok?: string;
    youtube?: string;
  };
  status: CreatorStatus;
  role: 'creator';

  // Statistics
  totalReels: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalPoints: number;

  // Level
  level: number;
  levelName: string;
  levelProgress: number;
  nextLevelPoints: number;
  pointsRemaining?: number;
  nextLevelName?: string;

  // Timestamps
  createdAt: string;
  updatedAt: string;
}

export interface PublicCreatorProfile {
  creatorId: string;
  username: string;
  displayName: string;
  profileImage: string;
  bio?: string;
  level: number;
  levelName: string;
  totalPoints: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  totalReels: number;
  rank?: number;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface UserProfile {
  uid: string;
  phone?: string;
  altPhone?: string;
  email?: string;
  name: string;
  role: UserRole;
  loyaltyPoints?: number;
  photoURL?: string;
  address?: string;
  createdAt?: any;
  department?: string;
  status?: 'active' | 'suspended';
  creatorId?: string;
  wholesaleAccess?: boolean;
  logoUrl?: string;
  businessLogoUrl?: string;
  // Wholesale customer fields
  businessName?: string;
  pageName?: string;
  businessType?: string;
  location?: string;
  businessAddress?: string;
  facebookPageUrl?: string;
  instagramUrl?: string;
  whatsappNumber?: string;
  websiteUrl?: string;
  otherSocialInfo?: string;
  wholesaleStatus?: 'active' | 'suspended' | 'pending';
  customerSince?: string;
  notes?: string;
}

export interface ChatLeadItem {
  product_id: string;
  name_en: string;
  quantity: number;
  unit_price: number;
}

export interface ChatLead {
  id: string;
  customer_name: string;
  customer_phone: string;
  customer_address: string;
  items: ChatLeadItem[];
  total: number;
  conversation_summary: string;
  status: 'sent_to_whatsapp' | 'confirmed' | 'no_response' | 'cancelled';
  created_at: any; // Can be Firebase Timestamp or JS Date/ISO string
  last_updated_at: any; // Can be Firebase Timestamp or JS Date/ISO string
}

export interface ProductReview {
  id: string;
  productId: string;
  userId?: string;
  userName: string;
  userEmail?: string;
  rating: number;
  title?: string;
  comment: string;
  photos?: string[];
  isVerifiedPurchaser: boolean;
  createdAt: string;
  helpfulCount?: number;
  helpfulVoters?: string[];
  status?: 'pending' | 'approved' | 'rejected';
  moderationNote?: string;
  moderatedBy?: string;
  moderatedAt?: string;
}

export type SlackRole = 'customer' | 'admin' | 'super_admin' | 'inventory_manager' | 'customer_support';

export type SlackPermission = 
  | 'orders:read'
  | 'orders:write'
  | 'inventory:read'
  | 'inventory:write'
  | 'users:manage'
  | 'reports:view'
  | 'admin:all';

export interface SlackUser {
  slackUserId: string;
  firestoreUserId: string;
  email: string;
  role: SlackRole;
  permissions: SlackPermission[];
  slackUsername?: string;
  slackTeamId?: string;
  linkedAt: string;
  updatedAt?: string;
  name?: string;
}

export interface ProductImportPayload {
  importId: string;
  productName: string;
  brand: string;
  barcode: string;
  variant: string;
  volume: string;
  imageMatchScore: string | number;
  imageUrl?: string;
  category?: string;
  price?: number;
  stock?: number;
  description?: string;
  status: 'pending_approval' | 'approved' | 'rejected' | 're_searching';
  source?: 'barcode_scan' | 'ai_import' | 'manual_scan';
  timestamp: string;
  performedBy?: string;
  approvedBy?: string;
  approvedAt?: string;
}

export interface AuditLog {
  id: string;
  entityType: 'product_import' | 'order' | 'inventory' | 'courier' | 'support_ticket';
  action: string;
  importId?: string;
  productName?: string;
  barcode?: string;
  orderId?: string;
  ticketId?: string;
  performedBy: string;
  slackUserId?: string;
  timestamp: string;
  details?: string;
  status?: string;
}

export interface SupportThreadReply {
  id: string;
  author: string;
  authorRole: 'staff' | 'customer' | 'system';
  message: string;
  timestamp: string;
  slackUserId?: string;
}

export interface CustomerSupportTicket {
  id: string;
  ticketNumber: string;
  orderId?: string;
  customerName: string;
  customerPhone: string;
  customerEmail?: string;
  subject: string;
  description: string;
  status: 'open' | 'in_progress' | 'refund_approved' | 'closed';
  priority: 'low' | 'medium' | 'high' | 'urgent';
  assignedStaff?: string;
  assignedSlackUserId?: string;
  createdAt: string;
  updatedAt: string;
  replies: SupportThreadReply[];
  refundAmount?: number;
  refundStatus?: 'none' | 'pending' | 'approved' | 'processed';
  channelName?: string;
}

export interface SlackChannel {
  id: string;
  name: string;
  purpose: string;
  memberCount: number;
  isPrivate: boolean;
}

export interface SlashCommandPayload {
  command: '/order' | '/product' | '/stock' | '/courier' | '/report';
  text: string;
  userId: string;
  userName: string;
}

export type CouponDiscountType = 'percentage' | 'fixed_amount' | 'free_delivery';
export type CouponScope = 'all' | 'specific_products' | 'categories' | 'brands';

export interface Coupon {
  id: string;
  code: string;
  description?: string;
  discountType: CouponDiscountType;
  discountValue: number;
  minOrderAmount?: number;
  maxDiscountCap?: number;
  appliesTo: CouponScope;
  applicableProductIds?: string[];
  applicableBrands?: string[];
  applicableCategories?: string[];
  startDate?: string;
  endDate?: string;
  usageLimit?: number;
  usageCount: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  createdBy?: string;
}

export interface BulkDiscountParams {
  target: 'all' | 'brand' | 'category' | 'specific_products';
  targetValue?: string; // brand name, category name, or comma-separated IDs
  productIds?: string[];
  discountType: 'percentage' | 'fixed_amount';
  discountValue: number; // e.g., 10 for 10%, or 200 for 200 BDT off
  clearDiscount?: boolean;
}

export type WholesalePaymentMethod = 'Cash' | 'bKash' | 'Bank' | 'Other';

export interface WholesalePayment {
  id: string;
  wholesaleCustomerId: string;
  orderId?: string;
  previousDue?: number;
  remainingDue?: number;
  amount: number;
  paymentMethod: WholesalePaymentMethod;
  reference?: string;
  note?: string;
  createdBy: string;
  createdAt: string;
}

export interface GoogleBusinessReview {
  id: string;
  reviewName?: string;
  source?: 'google_business_api' | 'google_places_api';
  authorName: string;
  authorPhotoUrl?: string;
  rating: number;
  relativeTimeDescription: string;
  text: string;
  publishTime?: string;
  updateTime?: string;
  profileUrl?: string;
  isVerifiedCustomer?: boolean;
  productPurchased?: string;
  likesCount?: number;
  isLocalGuide?: boolean;
  reply?: {
    text: string;
    replyDate: string;
  };
}

export interface GoogleBusinessLocationOption {
  accountName: string;
  accountDisplayName: string;
  locationName: string;
  title: string;
  address: string;
  placeId?: string;
  mapsUri?: string;
  newReviewUri?: string;
  phoneNumber?: string;
  latitude?: number;
  longitude?: number;
}

export interface GoogleBusinessProfileData {
  businessName: string;
  googleMapsUrl: string;
  writeReviewUrl: string;
  shareUrl: string;
  placeId?: string;
  kgmid?: string;
  address: string;
  city?: string;
  country?: string;
  phoneNumber?: string;
  latitude?: number;
  longitude?: number;
  overallRating: number;
  totalReviewsCount: number;
  ratingBreakdown: {
    fiveStar: number;
    fourStar: number;
    threeStar: number;
    twoStar: number;
    oneStar: number;
  };
  reviews: GoogleBusinessReview[];
  lastSyncedAt: string;
  status: 'active' | 'synced' | 'verified' | 'disconnected';
  connectionMethod?: 'google_business_oauth' | 'google_places_api' | 'none';
  connectedAccountName?: string;
  connectedLocationName?: string;
  connectedEmail?: string;
  groundingSource?: string;
  groundingChunks?: Array<{
    maps?: {
      uri?: string;
      title?: string;
      placeAnswerSources?: any;
    };
    web?: {
      uri?: string;
      title?: string;
    };
  }>;
}

export interface YouTubeShortItem {
  videoId: string;
  title: string;
  customTitle?: string;
  description?: string;
  thumbnailUrl: string;
  videoUrl: string;
  embedUrl: string;
  channelId: string;
  channelTitle?: string;
  publishedAt: string;
  durationSeconds: number;
  viewsCount: number;
  likesCount: number;
  commentsCount: number;
  privacyStatus?: 'public' | 'unlisted' | 'private';
  isVisible: boolean;
  isPinned: boolean;
  displayOrder: number;
  taggedProductIds: string[];
  metricsSyncedAt: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface YouTubeShortsDisplaySettings {
  enabled: boolean;
  title: string;
  subtitle: string;
  viewAllLinkText: string;
  viewAllLinkUrl: string;
  maxDisplayCount: number;
  autoPlayCarousel: boolean;
  carouselSlideIntervalSeconds?: number;
  autoSyncEnabled: boolean;
  autoSyncIntervalMinutes: number;
  maxShortDurationSeconds: number;
  lastSyncedAt?: string | null;
  lastSyncCount?: number;
  lastSyncedChannelId?: string | null;
  lastSyncedChannelTitle?: string | null;
  updatedAt?: string;
}

export interface YouTubeSyncResult {
  success: boolean;
  channelId: string;
  channelTitle: string;
  channelThumbnail?: string;
  fetchedCount: number;
  createdCount: number;
  updatedCount: number;
  totalStored: number;
  syncedAt: string;
  sourceMethod?: 'oauth_uush' | 'oauth_uploads' | 'apikey_uush' | 'apikey_uploads' | 'rss_shorts';
  shorts?: YouTubeShortItem[];
  error?: string;
}

export interface PageSeoFaqItem {
  question: string;
  answer: string;
}

export type SeoPageCategoryType =
  | 'core'
  | 'shop_filter'
  | 'brand'
  | 'guide'
  | 'ingredient'
  | 'concern'
  | 'product'
  | 'custom';

export interface PageSeoConfig {
  id: string;
  path: string;
  pageType: SeoPageCategoryType;
  label: string;
  metaTitle: string;
  metaDescription: string;
  ogImage?: string;
  ogImageAlt?: string;
  keywords?: string[];
  canonicalUrl?: string;
  ogType?: 'website' | 'product' | 'article';
  noindex?: boolean;
  faqs?: PageSeoFaqItem[];
  showFaqsOnPage?: boolean;
  customJsonLd?: string;
  updatedAt?: string;
  updatedBy?: string;
}



