import React, { useState, useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { WholesaleCustomer } from '../types';
import {
  wholesaleService,
  isValidPhoneNumber,
  isValidUrl
} from '../services/wholesaleService';
import {
  Building2,
  User,
  Phone,
  Mail,
  MapPin,
  Globe,
  Facebook,
  Instagram,
  MessageSquare,
  FileText,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  Clock,
  Package,
  Truck,
  BadgeCheck,
  Store,
  Sparkles,
  FileCheck2,
  Loader2,
  XCircle,
  Lock
} from 'lucide-react';

const DISTRICTS = [
  'Dhaka',
  'Chattogram',
  'Sylhet',
  'Rajshahi',
  'Khulna',
  'Barishal',
  'Rangpur',
  'Mymensingh'
];

const BUSINESS_TYPES = [
  { value: 'Retailer', label: 'Retail Store / Physical Outlet' },
  { value: 'Online Reseller', label: 'Online / Facebook F-Commerce Page' },
  { value: 'Salon / Spa', label: 'Salon / Beauty Spa' },
  { value: 'Wholesaler / Distributor', label: 'Wholesale Sub-Distributor' },
  { value: 'Super Shop', label: 'Super Shop / Chain Outlet' },
  { value: 'Dermatology / Clinic', label: 'Dermatology / Aesthetic Clinic' },
  { value: 'Other', label: 'Other Business Format' }
];

const MONTHLY_VOLUME_OPTIONS = [
  'Under ৳50,000 / month',
  '৳50,000 – ৳1,50,000 / month',
  '৳1,50,000 – ৳5,00,000 / month',
  '৳5,00,000+ / month'
];

const WHO_CAN_APPLY = [
  {
    title: 'Retail Cosmetics Shops',
    desc: 'Physical beauty stores and shopping mall counters seeking reliable Korean skincare stock.'
  },
  {
    title: 'Online & F-Commerce Pages',
    desc: 'Verified Facebook, Instagram, and e-commerce resellers scaling authentic K-Beauty sales.'
  },
  {
    title: 'Beauty Salons & Spas',
    desc: 'Professional estheticians, makeup studios, and spa chains needing genuine backbar & retail units.'
  },
  {
    title: 'Regional Sub-Distributors',
    desc: 'District wholesalers supplying multi-store beauty retailers across Bangladesh.'
  },
  {
    title: 'Super Shops & Pharmacies',
    desc: 'Modern trade outlets and dermocosmetic pharmacy chains requiring consistent batch supply.'
  },
  {
    title: 'Dermatology & Skin Clinics',
    desc: 'Aesthetic clinics recommending verified K-Beauty barrier care, sunscreens, and serums.'
  }
];

const FAQS = [
  {
    q: 'What is the Minimum Order Quantity (MOQ) for wholesale orders?',
    a: 'Approved partners enjoy flexible B2B ordering starting from Tier 1 (1–49 mixed or single units at wholesale reseller pricing) and deeper discounts at Tier 2 (50+ units per SKU). No heavy upfront container commitment is required.'
  },
  {
    q: 'How long does Wholesale Partner verification take?',
    a: 'Every application is reviewed directly by our Super Admin onboarding team within 24 to 48 business hours. Once approved, your Wholesale Portal and tiered pricing activate immediately.'
  },
  {
    q: 'Are all products 100% authentic Korean imports?',
    a: 'Yes. Every batch is sourced directly from authorized Korean brand distributors with verifiable batch codes, expiry tracking, and customs clearance — zero counterfeit or grey-market stock.'
  },
  {
    q: 'What delivery and payment methods are supported?',
    a: 'We support direct store delivery across Dhaka, nationwide courier / parcel fulfillment (including Steadfast & Sundarban), Cash on Delivery (COD) direct dispatch, and approved credit ledger facilities for verified partners.'
  },
  {
    q: 'Why do I need to accept the Wholesale Privacy Policy before applying?',
    a: 'To protect our verified partners and prevent counterfeit resale, we verify each applicant’s store, contact number, and business channels. Accepting our Privacy Policy confirms your consent to confidential verification and B2B partner terms.'
  }
];

export function BecomeAWholesalerPage() {
  const { user, profile, signInWithGoogle, isSuperAdmin } = useAuth();
  const formSectionRef = useRef<HTMLDivElement>(null);
  const detailsSectionRef = useRef<HTMLDivElement>(null);

  const [existingRecord, setExistingRecord] = useState<WholesaleCustomer | null>(null);
  const [loadingStatus, setLoadingStatus] = useState(false);
  const [showReapplyForm, setShowReapplyForm] = useState(false);

  // Multi-step application state
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submittedRequest, setSubmittedRequest] = useState<WholesaleCustomer | null>(null);
  const [openFaqIdx, setOpenFaqIdx] = useState<number | null>(0);
  const [signingIn, setSigningIn] = useState(false);

  const [formData, setFormData] = useState({
    name: '',
    phone: '',
    altPhone: '',
    whatsappNumber: '',
    email: '',
    businessName: '',
    pageName: '',
    businessType: 'Retailer',
    location: 'Dhaka',
    businessAddress: '',
    tradeLicenseNumber: '',
    expectedMonthlyVolume: '৳50,000 – ৳1,50,000 / month',
    facebookPageUrl: '',
    instagramUrl: '',
    websiteUrl: '',
    otherSocialInfo: '',
    notes: '',
    privacyPolicyAccepted: false
  });

  // Prefill from logged-in user profile and fetch existing wholesale request/account status
  useEffect(() => {
    let active = true;
    const syncUser = async () => {
      if (!user) {
        setExistingRecord(null);
        return;
      }

      setFormData((prev) => ({
        ...prev,
        name: prev.name || profile?.name || user.displayName || '',
        email: prev.email || profile?.email || user.email || '',
        phone: prev.phone || profile?.phone || ''
      }));

      setLoadingStatus(true);
      try {
        const record = await wholesaleService.getWholesaleCustomer(user.uid);
        if (!active) return;
        setExistingRecord(record);
        if (record) {
          setFormData((prev) => ({
            ...prev,
            name: record.name || prev.name,
            phone: record.phone || prev.phone,
            altPhone: record.altPhone || prev.altPhone,
            whatsappNumber: record.whatsappNumber || prev.whatsappNumber,
            email: record.email || prev.email,
            businessName: record.businessName || record.storeName || prev.businessName,
            pageName: record.pageName || prev.pageName,
            businessType: record.businessType || prev.businessType,
            location: record.location || prev.location,
            businessAddress: record.businessAddress || record.address || prev.businessAddress,
            tradeLicenseNumber: record.tradeLicenseNumber || prev.tradeLicenseNumber,
            expectedMonthlyVolume: record.expectedMonthlyVolume || prev.expectedMonthlyVolume,
            facebookPageUrl: record.facebookPageUrl || prev.facebookPageUrl,
            instagramUrl: record.instagramUrl || prev.instagramUrl,
            websiteUrl: record.websiteUrl || prev.websiteUrl,
            otherSocialInfo: record.otherSocialInfo || prev.otherSocialInfo,
            notes: record.notes || prev.notes
          }));
        }
      } catch (err) {
        console.warn('[BecomeAWholesaler] Could not check existing status:', err);
      } finally {
        if (active) setLoadingStatus(false);
      }
    };

    syncUser();
    return () => {
      active = false;
    };
  }, [user, profile]);

  const isApprovedPartner = Boolean(
    profile?.wholesaleAccess ||
      existingRecord?.wholesaleAccess ||
      existingRecord?.status === 'active'
  );
  const isPendingRequest = !isApprovedPartner && existingRecord?.status === 'pending';
  const isRejectedRequest = !isApprovedPartner && existingRecord?.status === 'rejected';
  const isSuspendedAccount = !isApprovedPartner && existingRecord?.status === 'suspended';

  const scrollToForm = () => {
    formSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToDetails = () => {
    detailsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleChange = (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>
  ) => {
    const { name, value, type } = e.target;
    setErrorMessage(null);
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData((prev) => ({ ...prev, [name]: checked }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const validateStep1 = (): boolean => {
    setErrorMessage(null);
    if (!formData.name.trim() || formData.name.trim().length < 2) {
      setErrorMessage('Please enter your full name (at least 2 characters).');
      return false;
    }
    if (!formData.phone.trim()) {
      setErrorMessage('Primary contact phone number is required.');
      return false;
    }
    if (!isValidPhoneNumber(formData.phone.trim())) {
      setErrorMessage('Please enter a valid Bangladeshi or international phone number (e.g. 01712345678).');
      return false;
    }
    if (formData.altPhone.trim() && !isValidPhoneNumber(formData.altPhone.trim())) {
      setErrorMessage('Alternative contact phone format is invalid.');
      return false;
    }
    if (formData.email.trim()) {
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(formData.email.trim())) {
        setErrorMessage('Please enter a valid email address.');
        return false;
      }
    }
    return true;
  };

  const validateStep2 = (): boolean => {
    setErrorMessage(null);
    if (!formData.businessName.trim() || formData.businessName.trim().length < 2) {
      setErrorMessage('Business or Store Name is required.');
      return false;
    }
    if (!formData.location.trim() || formData.location.trim().length < 2) {
      setErrorMessage('Please specify your District / City.');
      return false;
    }
    if (!formData.businessAddress.trim() || formData.businessAddress.trim().length < 4) {
      setErrorMessage('Full Store or Delivery Address is required.');
      return false;
    }
    return true;
  };

  const validateStep3 = (): boolean => {
    setErrorMessage(null);
    if (formData.facebookPageUrl.trim() && !isValidUrl(formData.facebookPageUrl.trim())) {
      setErrorMessage('Please enter a valid Facebook Page URL (e.g. https://facebook.com/yourpage).');
      return false;
    }
    if (formData.instagramUrl.trim() && !isValidUrl(formData.instagramUrl.trim())) {
      setErrorMessage('Please enter a valid Instagram URL.');
      return false;
    }
    if (formData.websiteUrl.trim() && !isValidUrl(formData.websiteUrl.trim())) {
      setErrorMessage('Please enter a valid Website URL.');
      return false;
    }
    if (!formData.privacyPolicyAccepted) {
      setErrorMessage('Please check the box to confirm you accept our Wholesale Privacy Policy & Partner Terms.');
      return false;
    }
    return true;
  };

  const handleNext = () => {
    if (step === 1 && validateStep1()) {
      setStep(2);
    } else if (step === 2 && validateStep2()) {
      setStep(3);
    }
  };

  const handleBack = () => {
    setErrorMessage(null);
    if (step === 3) setStep(2);
    else if (step === 2) setStep(1);
  };

  const handleGoogleSignIn = async () => {
    setSigningIn(true);
    setErrorMessage(null);
    try {
      await signInWithGoogle();
    } catch (err: any) {
      setErrorMessage(err?.message || 'Sign-in was cancelled or failed. You can still submit as a guest.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (step !== 3) {
      handleNext();
      return;
    }
    if (!validateStep1()) {
      setStep(1);
      return;
    }
    if (!validateStep2()) {
      setStep(2);
      return;
    }
    if (!validateStep3()) {
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);
    try {
      const created = await wholesaleService.submitWholesaleApplication({
        userId: user?.uid || null,
        name: formData.name,
        phone: formData.phone,
        altPhone: formData.altPhone,
        whatsappNumber: formData.whatsappNumber || formData.phone,
        email: formData.email,
        businessName: formData.businessName,
        pageName: formData.pageName,
        businessType: formData.businessType,
        location: formData.location,
        businessAddress: formData.businessAddress,
        tradeLicenseNumber: formData.tradeLicenseNumber,
        expectedMonthlyVolume: formData.expectedMonthlyVolume,
        facebookPageUrl: formData.facebookPageUrl,
        instagramUrl: formData.instagramUrl,
        websiteUrl: formData.websiteUrl,
        otherSocialInfo: formData.otherSocialInfo,
        notes: formData.notes,
        privacyPolicyAccepted: formData.privacyPolicyAccepted
      });

      setSubmittedRequest(created);
      setExistingRecord(created);
      setShowReapplyForm(false);
    } catch (err: any) {
      setErrorMessage(err?.message || 'Could not submit your wholesale application. Please try again.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const canShowForm =
    !submittedRequest &&
    !isApprovedPartner &&
    !isPendingRequest &&
    !isSuspendedAccount &&
    (!isRejectedRequest || showReapplyForm);

  return (
    <div className="min-h-screen bg-[#FDFBFC] text-slate-900">
      {/* Editorial Hero */}
      <section className="relative border-b border-rose-100/80 bg-gradient-to-b from-[#FFF5F9] via-white to-[#FDFBFC]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 pb-14 sm:pt-16 sm:pb-20">
          <div className="max-w-3xl">
            <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#C81E78] mb-3">
              B2B Partner Program · Korean Skin Food BD
            </p>
            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-slate-900 leading-[1.12]">
              Become an Official Korean Skincare Wholesaler
            </h1>
            <p className="mt-4 text-base sm:text-lg text-slate-600 leading-relaxed max-w-2xl">
              Source 100% authentic Korean skincare directly for your retail store, salon, pharmacy, or online page with tiered bulk pricing, transparent B2B ledger tracking, and nationwide courier fulfillment.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row gap-3">
              {isApprovedPartner ? (
                <>
                  <Link
                    to="/wholesale"
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#C81E78] hover:bg-[#a91663] text-white font-bold text-sm shadow-sm transition-colors min-h-[48px]"
                  >
                    <span>Open Wholesale Dashboard</span>
                    <ArrowRight size={17} />
                  </Link>
                  <Link
                    to="/wholesale/checkout"
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-sm transition-colors min-h-[48px]"
                  >
                    <span>Go to B2B Checkout</span>
                  </Link>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={scrollToForm}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-[#C81E78] hover:bg-[#a91663] text-white font-bold text-sm shadow-sm transition-colors cursor-pointer min-h-[48px]"
                  >
                    <span>Apply to Become a Wholesaler</span>
                    <ArrowRight size={17} />
                  </button>
                  <button
                    type="button"
                    onClick={scrollToDetails}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 font-bold text-sm transition-colors cursor-pointer min-h-[48px]"
                  >
                    <span>View Tiers &amp; Eligibility</span>
                  </button>
                </>
              )}
            </div>

            {/* Clean Inline Trust Strip */}
            <div className="mt-9 pt-6 border-t border-slate-200/80 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs sm:text-sm text-slate-700 font-semibold">
              <div className="flex items-center gap-2.5">
                <BadgeCheck size={18} className="text-[#C81E78] shrink-0" />
                <span>100% Authentic Direct Korean Imports</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Package size={18} className="text-[#C81E78] shrink-0" />
                <span>Tiered Bulk Rates (1–49 &amp; 50+ Units)</span>
              </div>
              <div className="flex items-center gap-2.5">
                <Truck size={18} className="text-[#C81E78] shrink-0" />
                <span>Nationwide Delivery, COD &amp; Parcel</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Main Content Container */}
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        {/* Account Status Banner if user is logged in and already has an active / pending / rejected record */}
        {loadingStatus && (
          <div className="p-5 bg-white border border-slate-200 rounded-2xl flex items-center gap-3 text-sm text-slate-600">
            <Loader2 size={18} className="animate-spin text-[#C81E78]" />
            <span>Checking your Wholesale Partner status...</span>
          </div>
        )}

        {!loadingStatus && isApprovedPartner && (
          <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
            <div className="flex items-start gap-4">
              <div className="w-12 h-12 rounded-xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                <CheckCircle2 size={24} />
              </div>
              <div>
                <h2 className="text-lg sm:text-xl font-black text-slate-900">
                  Your Wholesale Partner Account is Active
                </h2>
                <p className="text-sm text-slate-700 mt-1">
                  {existingRecord?.businessName ? `${existingRecord.businessName} · ` : ''}
                  You have full access to wholesale tiered pricing, B2B checkout, and live order/ledger statements.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap gap-2.5 shrink-0">
              <Link
                to="/wholesale"
                className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold transition-colors"
              >
                Open Wholesale Dashboard
              </Link>
              {isSuperAdmin && (
                <Link
                  to="/admin/wholesale"
                  className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-sm font-bold transition-colors"
                >
                  Manage Requests (Admin)
                </Link>
              )}
            </div>
          </div>
        )}

        {/* Program Details & Pricing Tiers */}
        <section ref={detailsSectionRef} id="wholesale-details" className="scroll-mt-24 space-y-10">
          <div className="max-w-2xl">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#C81E78] mb-2">
              Program Structure
            </p>
            <h2 className="text-2xl sm:text-3xl font-black tracking-tight text-slate-900">
              Built for Retail Stores, Online Resellers &amp; Distributors
            </h2>
            <p className="mt-2.5 text-sm sm:text-base text-slate-600">
              Wholesale access is exclusively verified and activated by our Super Admin team to protect partner margins and product authenticity across Bangladesh.
            </p>
          </div>

          {/* Wholesale Pricing Tiers */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-7 flex flex-col justify-between shadow-xs">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Tier 1 · Standard Wholesale
                </p>
                <h3 className="text-xl font-black text-slate-900 mt-1.5">
                  1 – 49 Units Bulk Pricing
                </h3>
                <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                  Ideal for growing F-commerce stores, beauty salons, and physical boutiques looking to stock curated Korean skincare without high inventory lock-in.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-700">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-[#C81E78] shrink-0 mt-0.5" />
                    <span>Direct B2B wholesale rates on individual &amp; assorted SKUs</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-[#C81E78] shrink-0 mt-0.5" />
                    <span>Direct COD dropship &amp; courier parcel dispatch support</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-[#C81E78] shrink-0 mt-0.5" />
                    <span>Dedicated partner dashboard with downloadable PDF invoices</span>
                  </li>
                </ul>
              </div>
              <p className="mt-6 pt-4 border-t border-slate-100 text-xs font-semibold text-slate-500">
                Verification: Business / Page review · 24–48 hr approval
              </p>
            </div>

            <div className="bg-slate-900 text-white border border-slate-800 rounded-2xl p-6 sm:p-7 flex flex-col justify-between shadow-sm">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-rose-300">
                  Tier 2 · High-Volume Partner
                </p>
                <h3 className="text-xl font-black text-white mt-1.5">
                  50+ Units &amp; Sub-Distributor Rates
                </h3>
                <p className="text-sm text-slate-300 mt-2 leading-relaxed">
                  Designed for super shops, regional distributors, and established retail chains ordering in carton volume with maximum margin protection.
                </p>
                <ul className="mt-5 space-y-2.5 text-sm text-slate-200">
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>Deepest 50+ unit wholesale pricing tier unlocked automatically</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>Priority allocation on new Korean shipments &amp; bestseller restocks</span>
                  </li>
                  <li className="flex items-start gap-2.5">
                    <CheckCircle2 size={16} className="text-rose-400 shrink-0 mt-0.5" />
                    <span>Optional credit limit facility &amp; date-range ledger PDF statements</span>
                  </li>
                </ul>
              </div>
              <p className="mt-6 pt-4 border-t border-slate-800 text-xs font-semibold text-slate-400">
                Verification: Super Admin direct approval · Custom credit terms available
              </p>
            </div>
          </div>

          {/* Who Can Apply */}
          <div>
            <h3 className="text-lg sm:text-xl font-black text-slate-900 mb-5">
              Who Can Apply
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {WHO_CAN_APPLY.map((item) => (
                <div
                  key={item.title}
                  className="bg-white border border-slate-200/90 rounded-2xl p-5 space-y-1.5"
                >
                  <div className="flex items-center gap-2 text-slate-900 font-bold text-sm">
                    <Store size={16} className="text-[#C81E78] shrink-0" />
                    <span>{item.title}</span>
                  </div>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>

          {/* 3-Step Approval Process */}
          <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8">
            <h3 className="text-lg sm:text-xl font-black text-slate-900 mb-6">
              How Wholesale Approval Works
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-2">
                <span className="text-xs font-black tracking-widest text-[#C81E78]">STEP 01</span>
                <h4 className="text-base font-bold text-slate-900">Submit Partner Application</h4>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Complete the 3-step form below with your contact info, store/page details, social links, and Privacy Policy acceptance.
                </p>
              </div>
              <div className="space-y-2">
                <span className="text-xs font-black tracking-widest text-[#C81E78]">STEP 02</span>
                <h4 className="text-base font-bold text-slate-900">Super Admin Review</h4>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Our Super Admin verifies your store or online page and configures your wholesale pricing tier &amp; account status within 24–48 hours.
                </p>
              </div>
              <div className="space-y-2">
                <span className="text-xs font-black tracking-widest text-[#C81E78]">STEP 03</span>
                <h4 className="text-base font-bold text-slate-900">Start Ordering at B2B Rates</h4>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Once approved, sign in to access live wholesale unit prices, place COD/parcel orders, and track your payment ledger.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Application Form Section */}
        <section
          ref={formSectionRef}
          id="wholesale-application-form"
          className="scroll-mt-24"
        >
          <div className="max-w-3xl mx-auto">
            {/* Success Confirmation State */}
            {submittedRequest && (
              <div className="bg-white border border-emerald-200 rounded-2xl p-6 sm:p-10 shadow-sm text-center space-y-5">
                <div className="w-16 h-16 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-600 flex items-center justify-center mx-auto">
                  <CheckCircle2 size={34} />
                </div>
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-widest text-emerald-700">
                    Application Submitted
                  </p>
                  <h2 className="text-2xl sm:text-3xl font-black text-slate-900">
                    Wholesale Request Received
                  </h2>
                  <p className="text-sm sm:text-base text-slate-600 max-w-xl mx-auto">
                    Thank you, <span className="font-bold text-slate-900">{submittedRequest.name}</span>. Your wholesale application for{' '}
                    <span className="font-bold text-slate-900">{submittedRequest.businessName}</span> is now in our Super Admin review queue.
                  </p>
                </div>

                <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left max-w-md mx-auto space-y-2 text-xs sm:text-sm">
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Request Reference</span>
                    <span className="font-mono font-bold text-slate-900 break-all">{submittedRequest.id}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Status</span>
                    <span className="font-bold text-amber-700">Pending Super Admin Review</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Contact Phone</span>
                    <span className="font-semibold text-slate-800">{submittedRequest.phone}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-500">Privacy Policy</span>
                    <span className="font-semibold text-emerald-700">Accepted</span>
                  </div>
                </div>

                <p className="text-xs text-slate-500">
                  We will review your details within 24–48 business hours and notify you via phone or WhatsApp once activated.
                </p>

                <div className="pt-2 flex flex-wrap items-center justify-center gap-3">
                  <Link
                    to="/shop"
                    className="px-6 py-3 rounded-xl bg-[#C81E78] hover:bg-[#a91663] text-white text-sm font-bold transition-colors"
                  >
                    Browse Catalog
                  </Link>
                  <Link
                    to="/contact-us"
                    className="px-6 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-bold transition-colors"
                  >
                    Contact Support
                  </Link>
                </div>
              </div>
            )}

            {/* Existing Pending Request State */}
            {!submittedRequest && isPendingRequest && existingRecord && (
              <div className="bg-white border border-amber-200 rounded-2xl p-6 sm:p-9 shadow-sm space-y-5">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-amber-50 border border-amber-200 text-amber-600 flex items-center justify-center shrink-0">
                    <Clock size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-700">
                      Pending Verification
                    </p>
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
                      Your Wholesale Application is Under Review
                    </h2>
                    <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
                      We have received your application for{' '}
                      <span className="font-bold text-slate-900">
                        {existingRecord.businessName || existingRecord.name}
                      </span>
                      . Our Super Admin team verifies every request manually and will activate your Wholesale Portal access shortly.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs sm:text-sm">
                  <div>
                    <span className="text-slate-500 block">Applicant</span>
                    <span className="font-bold text-slate-900">{existingRecord.name}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Business / Store</span>
                    <span className="font-bold text-slate-900">{existingRecord.businessName || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Phone</span>
                    <span className="font-semibold text-slate-800">{existingRecord.phone || 'N/A'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">Location</span>
                    <span className="font-semibold text-slate-800">{existingRecord.location || 'N/A'}</span>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3">
                  <Link
                    to="/shop"
                    className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors"
                  >
                    Continue Exploring Store
                  </Link>
                  <Link
                    to="/contact-us"
                    className="px-5 py-2.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-bold transition-colors"
                  >
                    Need Expedited Review? Contact Us
                  </Link>
                </div>
              </div>
            )}

            {/* Existing Rejected Request State */}
            {!submittedRequest && isRejectedRequest && !showReapplyForm && existingRecord && (
              <div className="bg-white border border-rose-200 rounded-2xl p-6 sm:p-9 shadow-sm space-y-5">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center shrink-0">
                    <XCircle size={24} />
                  </div>
                  <div>
                    <p className="text-xs font-bold uppercase tracking-wider text-rose-700">
                      Previous Request Declined
                    </p>
                    <h2 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
                      Your Previous Wholesale Application Was Not Approved
                    </h2>
                    {existingRecord.rejectionReason && (
                      <p className="text-sm text-rose-800 bg-rose-50 border border-rose-200 rounded-xl p-3 mt-3">
                        <span className="font-bold">Reviewer Note:</span> {existingRecord.rejectionReason}
                      </p>
                    )}
                    <p className="text-sm text-slate-600 mt-2.5">
                      You can update your business details, social links, or trade information and submit a fresh application below.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setShowReapplyForm(true);
                    setStep(1);
                  }}
                  className="px-6 py-3 rounded-xl bg-[#C81E78] hover:bg-[#a91663] text-white text-sm font-bold transition-colors cursor-pointer"
                >
                  Update Details &amp; Re-Apply
                </button>
              </div>
            )}

            {/* Existing Suspended State */}
            {!submittedRequest && isSuspendedAccount && (
              <div className="bg-white border border-rose-200 rounded-2xl p-6 sm:p-8 shadow-sm space-y-4">
                <div className="flex items-start gap-3.5">
                  <AlertCircle size={24} className="text-rose-600 shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-lg sm:text-xl font-black text-slate-900">
                      Wholesale Account Currently Suspended
                    </h2>
                    <p className="text-sm text-slate-600 mt-1">
                      Your wholesale access is currently paused. Please contact our Super Admin support team to resolve any account or balance queries.
                    </p>
                  </div>
                </div>
                <Link
                  to="/contact-us"
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors"
                >
                  <span>Contact Support Team</span>
                  <ArrowRight size={15} />
                </Link>
              </div>
            )}

            {/* Multi-Step Wholesale Application Form */}
            {canShowForm && (
              <div className="bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
                {/* Form Header */}
                <div className="px-5 sm:px-8 py-6 border-b border-slate-200 bg-slate-50/70">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-[#C81E78]">
                        Wholesale Partner Application
                      </p>
                      <h2 className="text-xl sm:text-2xl font-black text-slate-900 mt-0.5">
                        Apply in 3 Quick Steps
                      </h2>
                    </div>
                    <span className="text-xs font-bold text-slate-500">
                      Step {step} of 3
                    </span>
                  </div>

                  {/* Step Indicator */}
                  <div className="mt-5 grid grid-cols-3 gap-2 sm:gap-3">
                    {[
                      { num: 1 as const, label: 'Contact Info', icon: User },
                      { num: 2 as const, label: 'Store Details', icon: Building2 },
                      { num: 3 as const, label: 'Social & Policy', icon: FileCheck2 }
                    ].map((s) => {
                      const Icon = s.icon;
                      const isActive = step === s.num;
                      const isDone = step > s.num;
                      return (
                        <button
                          key={s.num}
                          type="button"
                          onClick={() => {
                            if (s.num < step) {
                              setErrorMessage(null);
                              setStep(s.num);
                            }
                          }}
                          disabled={s.num > step}
                          className={`flex items-center justify-center sm:justify-start gap-2 px-3 py-2.5 rounded-xl border text-xs sm:text-sm font-bold transition-all ${
                            isActive
                              ? 'bg-[#C81E78] text-white border-[#C81E78] shadow-xs'
                              : isDone
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200 cursor-pointer hover:bg-emerald-100'
                              : 'bg-white text-slate-400 border-slate-200 cursor-not-allowed'
                          }`}
                        >
                          {isDone ? (
                            <CheckCircle2 size={15} className="shrink-0" />
                          ) : (
                            <Icon size={15} className="shrink-0" />
                          )}
                          <span className="truncate">{s.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Optional Sign-In Recommendation for Guest Applicants */}
                {!user && (
                  <div className="px-5 sm:px-8 py-3.5 bg-slate-900 text-white flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-start sm:items-center gap-2.5 text-xs sm:text-sm">
                      <Sparkles size={16} className="text-rose-300 shrink-0 mt-0.5 sm:mt-0" />
                      <span>
                        Sign in with Google so your Wholesale Portal unlocks automatically when approved — or continue as a guest.
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={signingIn}
                      className="px-4 py-2 rounded-lg bg-white hover:bg-rose-50 text-slate-900 font-bold text-xs shrink-0 transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {signingIn ? 'Signing in...' : 'Sign In with Google'}
                    </button>
                  </div>
                )}

                <form onSubmit={handleSubmit} className="p-5 sm:p-8 space-y-6">
                  {errorMessage && (
                    <div className="p-4 bg-rose-50 border border-rose-200 rounded-xl flex items-start gap-3 text-rose-800 text-sm font-medium">
                      <AlertCircle size={18} className="shrink-0 mt-0.5 text-rose-600" />
                      <span>{errorMessage}</span>
                    </div>
                  )}

                  {/* STEP 1: CONTACT INFORMATION */}
                  {step === 1 && (
                    <div className="space-y-5">
                      <div>
                        <h3 className="text-base font-black text-slate-900">
                          1. Contact Person Information
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          Tell us who manages wholesale purchasing for your business.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Full Name <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <User size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              name="name"
                              value={formData.name}
                              onChange={handleChange}
                              placeholder="e.g. Nadia Rahman"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Primary Phone <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="tel"
                              name="phone"
                              value={formData.phone}
                              onChange={handleChange}
                              placeholder="01712345678"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Alternative Phone (Optional)
                          </label>
                          <div className="relative">
                            <Phone size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="tel"
                              name="altPhone"
                              value={formData.altPhone}
                              onChange={handleChange}
                              placeholder="01812345678"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            WhatsApp Number
                          </label>
                          <div className="relative">
                            <MessageSquare size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-emerald-600" />
                            <input
                              type="tel"
                              name="whatsappNumber"
                              value={formData.whatsappNumber}
                              onChange={handleChange}
                              placeholder="Same as primary if blank"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Email Address {user ? '(Account Linked)' : '(Optional)'}
                          </label>
                          <div className="relative">
                            <Mail size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="email"
                              name="email"
                              value={formData.email}
                              onChange={handleChange}
                              placeholder="owner@yourstore.com"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 2: BUSINESS & STORE DETAILS */}
                  {step === 2 && (
                    <div className="space-y-5">
                      <div>
                        <h3 className="text-base font-black text-slate-900">
                          2. Business &amp; Store Details
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          Share your store name, business category, and delivery location.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Business / Store Name <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <Building2 size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              name="businessName"
                              value={formData.businessName}
                              onChange={handleChange}
                              placeholder="e.g. Glow Beauty House BD"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                              required
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Page Name / Shop Title (Optional)
                          </label>
                          <input
                            type="text"
                            name="pageName"
                            value={formData.pageName}
                            onChange={handleChange}
                            placeholder="e.g. Glow K-Beauty Mart"
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Business Type <span className="text-rose-500">*</span>
                          </label>
                          <select
                            name="businessType"
                            value={formData.businessType}
                            onChange={handleChange}
                            className="w-full px-3.5 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                          >
                            {BUSINESS_TYPES.map((bt) => (
                              <option key={bt.value} value={bt.value}>
                                {bt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Expected Monthly Order Volume
                          </label>
                          <select
                            name="expectedMonthlyVolume"
                            value={formData.expectedMonthlyVolume}
                            onChange={handleChange}
                            className="w-full px-3.5 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                          >
                            {MONTHLY_VOLUME_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            District / City <span className="text-rose-500">*</span>
                          </label>
                          <div className="relative">
                            <MapPin size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              name="location"
                              value={formData.location}
                              onChange={handleChange}
                              placeholder="e.g. Dhaka, Uttara"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                              required
                            />
                          </div>
                          <div className="flex flex-wrap gap-1.5 mt-2">
                            {DISTRICTS.map((city) => (
                              <button
                                key={city}
                                type="button"
                                onClick={() => setFormData((prev) => ({ ...prev, location: city }))}
                                className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors cursor-pointer ${
                                  formData.location === city
                                    ? 'bg-slate-900 text-white border-slate-900'
                                    : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
                                }`}
                              >
                                {city}
                              </button>
                            ))}
                          </div>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Full Store / Delivery Address <span className="text-rose-500">*</span>
                          </label>
                          <textarea
                            name="businessAddress"
                            rows={2}
                            value={formData.businessAddress}
                            onChange={handleChange}
                            placeholder="Shop #, Shopping Complex / Road, Area, Thana, District..."
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            required
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Trade License / TIN Number (Optional)
                          </label>
                          <div className="relative">
                            <FileText size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                            <input
                              type="text"
                              name="tradeLicenseNumber"
                              value={formData.tradeLicenseNumber}
                              onChange={handleChange}
                              placeholder="e.g. TRAD/DNCC/123456/2026"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-mono font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* STEP 3: SOCIAL CHANNELS, NOTES & PRIVACY POLICY */}
                  {step === 3 && (
                    <div className="space-y-6">
                      <div>
                        <h3 className="text-base font-black text-slate-900">
                          3. Social Channels &amp; Privacy Policy Agreement
                        </h3>
                        <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                          Adding your Facebook/Instagram page speeds up verification. Please review and accept our Wholesale Privacy Policy before submitting.
                        </p>
                      </div>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Facebook Page URL (Optional)
                          </label>
                          <div className="relative">
                            <Facebook size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-blue-600" />
                            <input
                              type="text"
                              name="facebookPageUrl"
                              value={formData.facebookPageUrl}
                              onChange={handleChange}
                              placeholder="https://facebook.com/yourstorepage"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Instagram Profile URL (Optional)
                          </label>
                          <div className="relative">
                            <Instagram size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-pink-600" />
                            <input
                              type="text"
                              name="instagramUrl"
                              value={formData.instagramUrl}
                              onChange={handleChange}
                              placeholder="https://instagram.com/yourstore"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>

                        <div>
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Website URL (Optional)
                          </label>
                          <div className="relative">
                            <Globe size={16} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                            <input
                              type="text"
                              name="websiteUrl"
                              value={formData.websiteUrl}
                              onChange={handleChange}
                              placeholder="https://yourstore.com.bd"
                              className="w-full pl-10 pr-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                            />
                          </div>
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold uppercase tracking-wider text-slate-600 mb-1.5">
                            Additional Notes / Brands You Want to Stock (Optional)
                          </label>
                          <textarea
                            name="notes"
                            rows={2}
                            value={formData.notes}
                            onChange={handleChange}
                            placeholder="e.g. Interested in COSRX, Beauty of Joseon, SKIN1004, Anua bulk cartons..."
                            className="w-full px-4 py-3 bg-slate-50 border border-slate-300 rounded-xl text-sm font-medium text-slate-900 focus:bg-white focus:outline-none focus:ring-4 focus:ring-rose-500/10 focus:border-[#C81E78] transition-all"
                          />
                        </div>
                      </div>

                      {/* Wholesale Privacy Policy & Partner Terms Box */}
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 overflow-hidden">
                        <div className="px-4 py-3 border-b border-slate-200 bg-white flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs sm:text-sm font-black text-slate-900">
                            <Lock size={15} className="text-[#C81E78]" />
                            <span>Wholesale Privacy Policy &amp; Partner Terms</span>
                          </div>
                          <Link
                            to="/privacy-policy"
                            className="text-xs font-bold text-[#C81E78] hover:underline shrink-0"
                          >
                            Full Policy
                          </Link>
                        </div>

                        <div className="p-4 max-h-44 overflow-y-auto text-xs text-slate-600 space-y-2.5 leading-relaxed">
                          <p>
                            <strong className="text-slate-900">1. Business Verification &amp; Data Use:</strong>{' '}
                            Korean Skin Food BD collects your contact number, store address, social channel links, and optional trade license strictly to verify wholesale eligibility, fulfill B2B orders, and maintain accurate tax/ledger records.
                          </p>
                          <p>
                            <strong className="text-slate-900">2. Strict Confidentiality:</strong>{' '}
                            Your business details, wholesale pricing rates, and purchase history are kept strictly confidential, are never sold or disclosed to third parties, and are reviewed exclusively by authorized Super Administrators.
                          </p>
                          <p>
                            <strong className="text-slate-900">3. Product Authenticity &amp; Brand Standards:</strong>{' '}
                            Approved partners agree to store and resell authentic Korean Skin Food BD inventory responsibly without altering batch labels, expiry dates, or misrepresenting brand authorization.
                          </p>
                          <p>
                            <strong className="text-slate-900">4. Exclusive Approval &amp; Access Governance:</strong>{' '}
                            Submitting this form creates a pending wholesale request. Wholesale catalog pricing and B2B checkout access are activated solely by our Super Admin upon verification and may be paused for policy breaches or overdue balances.
                          </p>
                          <p>
                            <strong className="text-slate-900">5. Data Rights:</strong>{' '}
                            You may request updates or deletion of your application records at any time in accordance with our{' '}
                            <Link to="/privacy-policy" className="text-[#C81E78] font-semibold underline">
                              Privacy Policy
                            </Link>{' '}
                            and{' '}
                            <Link to="/terms-of-service" className="text-[#C81E78] font-semibold underline">
                              Terms of Service
                            </Link>
                            .
                          </p>
                        </div>

                        {/* Mandatory Consent Checkbox */}
                        <div className="px-4 py-3.5 border-t border-slate-200 bg-white">
                          <label className="flex items-start gap-3 cursor-pointer select-none">
                            <input
                              type="checkbox"
                              name="privacyPolicyAccepted"
                              checked={formData.privacyPolicyAccepted}
                              onChange={handleChange}
                              className="mt-0.5 w-5 h-5 rounded border-slate-300 text-[#C81E78] focus:ring-[#C81E78] cursor-pointer shrink-0 accent-[#C81E78]"
                            />
                            <span className="text-xs sm:text-sm font-semibold text-slate-800 leading-snug">
                              I have read and agree to the{' '}
                              <Link to="/privacy-policy" className="text-[#C81E78] underline font-bold">
                                Wholesale Privacy Policy
                              </Link>{' '}
                              &amp;{' '}
                              <Link to="/terms-of-service" className="text-[#C81E78] underline font-bold">
                                Partner Terms
                              </Link>
                              , and confirm that the business details submitted are accurate.{' '}
                              <span className="text-rose-500">*</span>
                            </span>
                          </label>
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Form Navigation Footer */}
                  <div className="pt-4 border-t border-slate-200 flex items-center justify-between gap-3">
                    {step > 1 ? (
                      <button
                        type="button"
                        onClick={handleBack}
                        disabled={isSubmitting}
                        className="inline-flex items-center gap-1.5 px-4 py-3 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-sm font-bold transition-colors cursor-pointer min-h-[46px]"
                      >
                        <ArrowLeft size={16} />
                        <span>Back</span>
                      </button>
                    ) : (
                      <div />
                    )}

                    {step < 3 ? (
                      <button
                        type="button"
                        onClick={handleNext}
                        className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold transition-colors cursor-pointer min-h-[46px]"
                      >
                        <span>Continue</span>
                        <ArrowRight size={16} />
                      </button>
                    ) : (
                      <button
                        type="submit"
                        disabled={isSubmitting || !formData.privacyPolicyAccepted}
                        className="inline-flex items-center justify-center gap-2 px-6 sm:px-8 py-3 rounded-xl bg-[#C81E78] hover:bg-[#a91663] disabled:bg-slate-300 disabled:text-slate-500 disabled:cursor-not-allowed text-white text-sm font-bold shadow-sm transition-colors cursor-pointer min-h-[46px]"
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2 size={17} className="animate-spin" />
                            <span>Submitting Application...</span>
                          </>
                        ) : (
                          <>
                            <ShieldCheck size={17} />
                            <span>Submit Wholesale Request</span>
                          </>
                        )}
                      </button>
                    )}
                  </div>
                </form>
              </div>
            )}
          </div>
        </section>

        {/* Frequently Asked Questions */}
        <section className="max-w-3xl mx-auto pb-6">
          <div className="mb-6">
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-[#C81E78] mb-1.5">
              Common Questions
            </p>
            <h2 className="text-2xl font-black text-slate-900">
              Wholesale Program FAQ
            </h2>
          </div>

          <div className="space-y-3">
            {FAQS.map((item, idx) => {
              const isOpen = openFaqIdx === idx;
              return (
                <div
                  key={item.q}
                  className="bg-white border border-slate-200 rounded-2xl overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setOpenFaqIdx(isOpen ? null : idx)}
                    className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left cursor-pointer hover:bg-slate-50/70 transition-colors"
                  >
                    <span className="text-sm sm:text-base font-bold text-slate-900">
                      {item.q}
                    </span>
                    {isOpen ? (
                      <ChevronUp size={18} className="text-slate-500 shrink-0" />
                    ) : (
                      <ChevronDown size={18} className="text-slate-500 shrink-0" />
                    )}
                  </button>
                  {isOpen && (
                    <div className="px-5 pb-4 text-sm text-slate-600 leading-relaxed border-t border-slate-100 pt-3">
                      {item.a}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
