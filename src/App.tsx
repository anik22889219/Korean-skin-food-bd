import React, { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useParams, useNavigate, useLocation } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './lib/queryClient';
import { AuthProvider, useAuth } from './context/AuthContext';
import { CartProvider } from './context/CartContext';
import { WholesaleCartProvider } from './context/WholesaleCartContext';
import { MainLayout } from './components/MainLayout';
import { StoreCatalog } from './components/StoreCatalog';
import { ProtectedRoute } from './components/ProtectedRoute';
import { AdminRoute } from './components/AdminRoute';
import { CreatorRoute } from './components/CreatorRoute';
import { productService } from './services/productService';
import { posService } from './services/posService';
import { Order } from './types';
import { analytics } from './services/analyticsService';

// Helper to lazily load named exports cleanly
function lazyNamed<T extends Record<string, any>, K extends keyof T>(
  loader: () => Promise<T>,
  exportName: K
) {
  return lazy(() => loader().then((m) => ({ default: m[exportName] as React.ComponentType<any> })));
}

// Public & Customer Routes (lazy-loaded to keep initial bundle small and fast)
const ShopCategoryPage = lazyNamed(() => import('./components/ShopCategoryPage'), 'ShopCategoryPage');
const ProductDetail = lazyNamed(() => import('./components/ProductDetail'), 'ProductDetail');
const Login = lazyNamed(() => import('./components/Login'), 'Login');
const Profile = lazyNamed(() => import('./components/Profile'), 'Profile');
const WholesaleProfilePage = lazyNamed(() => import('./components/WholesaleProfilePage'), 'WholesaleProfilePage');
const WholesaleDashboard = lazyNamed(() => import('./components/WholesaleDashboard'), 'WholesaleDashboard');
const BecomeAWholesalerPage = lazyNamed(() => import('./components/BecomeAWholesalerPage'), 'BecomeAWholesalerPage');
const WholesaleCheckoutPage = lazyNamed(() => import('./components/WholesaleCheckoutPage'), 'WholesaleCheckoutPage');
const CheckoutPage = lazyNamed(() => import('./components/CheckoutPage'), 'CheckoutPage');
const ThankYouPage = lazyNamed(() => import('./components/ThankYouPage'), 'ThankYouPage');
const AboutUs = lazyNamed(() => import('./components/AboutUs'), 'AboutUs');
const ContactUs = lazyNamed(() => import('./components/ContactUs'), 'ContactUs');
const PrivacyPolicy = lazyNamed(() => import('./components/PrivacyPolicy'), 'PrivacyPolicy');
const TermsOfService = lazyNamed(() => import('./components/TermsOfService'), 'TermsOfService');
const DataDeletion = lazyNamed(() => import('./components/DataDeletion'), 'DataDeletion');
const BrandLandingPage = lazyNamed(() => import('./components/BrandLandingPage'), 'BrandLandingPage');
const BrandsIndexPage = lazyNamed(() => import('./components/BrandsIndexPage'), 'BrandsIndexPage');
const SkincareGuidesIndex = lazyNamed(() => import('./components/SkincareGuidesIndex'), 'SkincareGuidesIndex');
const SkincareGuideDetail = lazyNamed(() => import('./components/SkincareGuideDetail'), 'SkincareGuideDetail');
const AuthenticityCenter = lazyNamed(() => import('./components/AuthenticityCenter'), 'AuthenticityCenter');
const IngredientLibraryPage = lazyNamed(() => import('./components/IngredientLibraryPage'), 'IngredientLibraryPage');
const SkinConcernLibraryPage = lazyNamed(() => import('./components/SkinConcernLibraryPage'), 'SkinConcernLibraryPage');
const SkinProfileQuizPage = lazyNamed(() => import('./components/SkinProfileQuizPage'), 'SkinProfileQuizPage');
const RoutineBuilderPage = lazyNamed(() => import('./components/RoutineBuilderPage'), 'RoutineBuilderPage');
const NotFoundPage = lazyNamed(() => import('./components/NotFoundPage'), 'NotFoundPage');
const GoogleBusinessOAuthCallback = lazyNamed(
  () => import('./components/GoogleBusinessOAuthCallback'),
  'GoogleBusinessOAuthCallback'
);

// Creator Portal Routes
const CreatorLayout = lazyNamed(() => import('./components/CreatorLayout'), 'CreatorLayout');
const CreatorDashboard = lazyNamed(() => import('./components/CreatorDashboard'), 'CreatorDashboard');
const CreatorProfilePage = lazyNamed(() => import('./components/CreatorProfilePage'), 'CreatorProfilePage');
const CreatorReelsPage = lazyNamed(() => import('./components/CreatorReelsPage'), 'CreatorReelsPage');
const CreatorReelUploadPage = lazyNamed(() => import('./components/CreatorReelUploadPage'), 'CreatorReelUploadPage');
const CreatorLeaderboardPage = lazyNamed(() => import('./components/CreatorLeaderboardPage'), 'CreatorLeaderboardPage');
const BecomeCreatorPage = lazyNamed(() => import('./components/BecomeCreatorPage'), 'BecomeCreatorPage');

// Admin & POS Routes
const AdminLayout = lazyNamed(() => import('./components/AdminLayout'), 'AdminLayout');
const AdminDashboardHome = lazyNamed(() => import('./components/AdminDashboardHome'), 'AdminDashboardHome');
const ProductManagement = lazyNamed(() => import('./components/ProductManagement'), 'ProductManagement');
const AdminComboPackages = lazyNamed(() => import('./components/AdminComboPackages'), 'AdminComboPackages');
const AdminTaxonomyManagement = lazyNamed(() => import('./components/AdminTaxonomyManagement'), 'AdminTaxonomyManagement');
const AdminTestimonials = lazyNamed(() => import('./components/AdminTestimonials'), 'AdminTestimonials');
const AdminSEO = lazyNamed(() => import('./components/AdminSEO'), 'AdminSEO');
const AdminSEOPages = lazyNamed(() => import('./components/AdminSEOPages'), 'AdminSEOPages');
const AdminBlogs = lazyNamed(() => import('./components/AdminBlogs'), 'AdminBlogs');
const AdminSocial = lazyNamed(() => import('./components/AdminSocial'), 'AdminSocial');
const AdminChatLeads = lazyNamed(() => import('./components/AdminChatLeads'), 'AdminChatLeads');
const AdminThemeEditor = lazyNamed(() => import('./components/AdminThemeEditor'), 'AdminThemeEditor');
const AdminOrders = lazyNamed(() => import('./components/AdminOrders'), 'AdminOrders');
const AdminDiscounts = lazyNamed(() => import('./components/AdminDiscounts'), 'AdminDiscounts');
const AdminSlackSettings = lazyNamed(() => import('./components/AdminSlackSettings'), 'AdminSlackSettings');
const AdminMetaCatalog = lazyNamed(() => import('./components/AdminMetaCatalog'), 'AdminMetaCatalog');
const AdminPinterest = lazyNamed(() => import('./components/AdminPinterest'), 'AdminPinterest');
const AdminAIAgents = lazyNamed(() => import('./components/AdminAIAgents'), 'AdminAIAgents');
const AdminWholesaleManagement = lazyNamed(() => import('./components/AdminWholesaleManagement'), 'AdminWholesaleManagement');
const WholesaleCustomerDetailsPage = lazyNamed(
  () => import('./components/WholesaleCustomerDetailsPage'),
  'WholesaleCustomerDetailsPage'
);
const UserManagement = lazyNamed(() => import('./components/UserManagement'), 'UserManagement');
const AdminCreators = lazyNamed(() => import('./components/AdminCreators'), 'AdminCreators');
const AdminReportsPage = lazyNamed(() => import('./components/AdminReportsPage'), 'AdminReportsPage');
const AdminBusinessFinance = lazy(() => import('./components/AdminBusinessFinance'));
const AdminPaymentsDue = lazy(() => import('./components/AdminPaymentsDue'));
const AdminAnalyticsHealth = lazyNamed(() => import('./components/AdminAnalyticsHealth'), 'AdminAnalyticsHealth');
const AdminShipments = lazyNamed(() => import('./components/AdminShipments'), 'AdminShipments');
const PosRegister = lazy(() => import('./components/PosRegister'));
const PosScan = lazy(() => import('./components/PosScan'));

const RouteFallback: React.FC = () => (
  <div className="min-h-[40vh] flex items-center justify-center p-8">
    <div className="w-8 h-8 rounded-full border-2 border-pink-200 border-t-[#C81E78] animate-spin" />
  </div>
);

// Centralized SPA Route Tracker for Meta Pixel PageView and GA4 page_view
const RouteTracker: React.FC = () => {
  const location = useLocation();

  useEffect(() => {
    analytics.trackPageView(location.pathname + location.search);
  }, [location.pathname, location.search]);

  return null;
};

// Reset window scroll position to the very top whenever the route or search query changes
const ScrollToTop: React.FC = () => {
  const { pathname, search, hash } = useLocation();

  useEffect(() => {
    // Disable browser automatic scroll restoration to avoid starting from scrolled positions
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }

    if (hash) {
      const targetId = hash.replace('#', '');
      const element = document.getElementById(targetId);
      if (element) {
        element.scrollIntoView({ behavior: 'smooth' });
        return;
      }
    }

    window.scrollTo({
      top: 0,
      left: 0,
      behavior: 'instant'
    });
    if (document.documentElement) {
      document.documentElement.scrollTop = 0;
    }
    if (document.body) {
      document.body.scrollTop = 0;
    }
  }, [pathname, search, hash]);

  return null;
};

// Wrapper for in-store QR scanning to consume useParams and AuthContext cleanly
const PosScanRouteWrapper: React.FC = () => {
  const { sessionId } = useParams<{ sessionId: string }>();
  const navigate = useNavigate();
  const { profile } = useAuth();
  
  return (
    <div className="min-h-screen bg-[#FFF5F8] text-gray-800 font-sans">
      <PosScan 
        sessionId={sessionId || ''} 
        onBack={() => navigate('/')} 
        currentUser={profile} 
        onLoginStaff={(email, role) => {
          console.log('[PosScan] Simulated staff login overlay:', email, role);
        }}
      />
    </div>
  );
};

// Wrapper for the Business Finance Dashboard to pass real-time orders
const AdminBusinessFinanceRouteWrapper: React.FC = () => {
  const [orders, setOrders] = React.useState<Order[]>(() => posService.getOrders());
  
  React.useEffect(() => {
    const unsub = posService.subscribe((updatedOrders) => {
      setOrders(updatedOrders);
    });
    return () => unsub();
  }, []);

  return <AdminBusinessFinance orders={orders} />;
};

// Wrapper for the Customer Due Payments Dashboard to pass real-time orders
const AdminPaymentsDueRouteWrapper: React.FC = () => {
  const [orders, setOrders] = React.useState<Order[]>(() => posService.getOrders());
  
  React.useEffect(() => {
    const unsub = posService.subscribe((updatedOrders) => {
      setOrders(updatedOrders);
    });
    return () => unsub();
  }, []);

  return <AdminPaymentsDue orders={orders} />;
};

// Wrapper for the POS Register simulator to pass products
const PosRegisterRouteWrapper: React.FC = () => {
  const navigate = useNavigate();
  const products = productService.getProducts();
  
  return <PosRegister onBack={() => navigate('/admin')} products={products} />;
};

// Smart entry route for /wholesale: approved wholesalers see dashboard, everyone else sees Become a Wholesaler
const WholesaleEntryRoute: React.FC = () => {
  const { user, profile, loading } = useAuth();
  if (loading || (user && !profile)) {
    return <RouteFallback />;
  }
  if (user && profile?.wholesaleAccess === true) {
    return <WholesaleDashboard />;
  }
  return <BecomeAWholesalerPage />;
};

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <CartProvider>
          <WholesaleCartProvider>
            <BrowserRouter>
              <ScrollToTop />
              <RouteTracker />
              <Suspense fallback={<RouteFallback />}>
                <Routes>
                  {/* PUBLIC SHOP PAGES */}
                  <Route path="/" element={<MainLayout />}>
                    <Route index element={<StoreCatalog />} />
                    <Route path="shop" element={<ShopCategoryPage />} />
                    <Route path="become-a-creator" element={<BecomeCreatorPage />} />
                    <Route path="creator/apply" element={<BecomeCreatorPage />} />
                    <Route path="about-us" element={<AboutUs />} />
                    <Route path="contact-us" element={<ContactUs />} />
                    <Route path="privacy-policy" element={<PrivacyPolicy />} />
                    <Route path="privacy" element={<Navigate to="/privacy-policy" replace />} />
                    <Route path="terms-of-service" element={<TermsOfService />} />
                    <Route path="terms" element={<Navigate to="/terms-of-service" replace />} />
                    <Route path="data-deletion" element={<DataDeletion />} />
                    <Route path="user-data-deletion" element={<Navigate to="/data-deletion" replace />} />
                    <Route path="product/:id" element={<ProductDetail />} />
                    <Route path="brands" element={<BrandsIndexPage />} />
                    <Route path="brand/:brandSlug" element={<BrandLandingPage />} />
                    <Route path="guides" element={<SkincareGuidesIndex />} />
                    <Route path="guide/:slug" element={<SkincareGuideDetail />} />
                    <Route path="authenticity" element={<AuthenticityCenter />} />
                    <Route path="ingredients" element={<IngredientLibraryPage />} />
                    <Route path="ingredient/:slug" element={<IngredientLibraryPage />} />
                    <Route path="concerns" element={<SkinConcernLibraryPage />} />
                    <Route path="concern/:slug" element={<SkinConcernLibraryPage />} />
                    <Route path="skin-quiz" element={<SkinProfileQuizPage />} />
                    <Route path="routine-builder" element={<RoutineBuilderPage />} />
                    <Route path="login" element={<Login />} />
                    <Route path="checkout" element={<CheckoutPage />} />
                    <Route path="thank-you" element={<ThankYouPage />} />
                    <Route path="thank-you/:orderId" element={<ThankYouPage />} />
                    <Route path="become-a-wholesaler" element={<BecomeAWholesalerPage />} />
                    <Route path="wholesale" element={<WholesaleEntryRoute />} />
                    <Route path="wholesale/checkout" element={<WholesaleCheckoutPage />} />
                    <Route path="wholesale/cart" element={<WholesaleCheckoutPage />} />
                    <Route path="404" element={<NotFoundPage />} />
                    
                    {/* CUSTOMER PORTAL - REQUIRES GOOGLE AUTH */}
                    <Route element={<ProtectedRoute />}>
                      <Route path="profile" element={<Profile />} />
                      <Route path="wholesale/profile" element={<WholesaleProfilePage />} />
                    </Route>

                    {/* CREATOR SYSTEM ROUTES */}
                    <Route path="creator" element={<CreatorRoute />}>
                      <Route element={<CreatorLayout />}>
                        <Route index element={<Navigate to="dashboard" replace />} />
                        <Route path="dashboard" element={<CreatorDashboard />} />
                        <Route path="profile" element={<CreatorProfilePage />} />
                        <Route path="reels" element={<CreatorReelsPage />} />
                        <Route path="reels/upload" element={<CreatorReelUploadPage />} />
                        <Route path="leaderboard" element={<CreatorLeaderboardPage />} />
                      </Route>
                    </Route>

                    {/* CATCH-ALL ROUTE WITHIN MAIN LAYOUT */}
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>

                  {/* OAUTH CALLBACK HANDLERS */}
                  <Route path="api/google-business/oauth/callback" element={<GoogleBusinessOAuthCallback />} />

                  {/* IN-STORE POS LIVE SCAN (PUBLICLY ACCESSIBLE URL FOR MOBILE CAMERAS) */}
                  <Route path="pos/scan" element={<PosScanRouteWrapper />} />
                  <Route path="pos/scan/:sessionId" element={<PosScanRouteWrapper />} />

                  {/* ADMIN DASHBOARD HUB - ADMINS/SUPER_ADMINS ONLY */}
                  <Route element={<AdminRoute />}>
                    <Route path="admin" element={<AdminLayout />}>
                      <Route index element={<AdminDashboardHome />} />
                      <Route path="business-finance" element={<AdminBusinessFinanceRouteWrapper />} />
                      <Route path="finance" element={<AdminBusinessFinanceRouteWrapper />} />
                      <Route path="payments-due" element={<AdminPaymentsDueRouteWrapper />} />
                      <Route path="dues" element={<AdminPaymentsDueRouteWrapper />} />
                      <Route path="reports" element={<AdminReportsPage />} />
                      <Route path="analytics" element={<AdminAnalyticsHealth />} />
                      <Route path="tracking" element={<AdminAnalyticsHealth />} />
                      <Route path="analytics-health" element={<AdminAnalyticsHealth />} />
                      <Route path="creators" element={<AdminCreators />} />
                      <Route path="users" element={<UserManagement />} />
                      <Route path="wholesale" element={<AdminWholesaleManagement />} />
                      <Route path="wholesale/:customerId" element={<WholesaleCustomerDetailsPage />} />
                      <Route path="orders" element={<AdminOrders />} />
                      <Route path="discounts" element={<AdminDiscounts />} />
                      <Route path="theme-editor" element={<AdminThemeEditor />} />
                      <Route path="pos" element={<PosRegisterRouteWrapper />} />
                      <Route path="shipments" element={<AdminShipments />} />
                      <Route path="products" element={<ProductManagement />} />
                      <Route path="combos" element={<AdminComboPackages />} />
                      <Route path="combo-packages" element={<AdminComboPackages />} />
                      <Route path="taxonomies" element={<AdminTaxonomyManagement />} />
                      <Route path="categories" element={<AdminTaxonomyManagement />} />
                      <Route path="filters" element={<AdminTaxonomyManagement />} />
                      <Route path="testimonials" element={<AdminTestimonials />} />
                      <Route path="customer-review" element={<AdminTestimonials />} />
                      <Route path="customer-reviews" element={<AdminTestimonials />} />
                      <Route path="reviews" element={<AdminTestimonials />} />
                      <Route path="seo" element={<AdminSEO />} />
                      <Route path="seo/pages" element={<AdminSEOPages />} />
                      <Route path="blogs" element={<AdminBlogs />} />
                      <Route path="meta-catalog" element={<AdminMetaCatalog />} />
                      <Route path="facebook-catalog" element={<AdminMetaCatalog />} />
                      <Route path="pinterest" element={<AdminPinterest />} />
                      <Route path="social" element={<AdminSocial />} />
                      <Route path="chat-leads" element={<AdminChatLeads />} />
                      <Route path="slack" element={<AdminSlackSettings />} />
                      <Route path="ai-agents" element={<AdminAIAgents />} />
                    </Route>
                  </Route>

                  {/* GLOBAL WILDCARD CATCHALL */}
                  <Route path="*" element={<NotFoundPage />} />
                </Routes>
              </Suspense>
            </BrowserRouter>
          </WholesaleCartProvider>
        </CartProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
