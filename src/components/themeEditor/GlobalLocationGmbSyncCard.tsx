import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  LocateFixed,
  Share2,
  Loader2,
  Store,
} from 'lucide-react';
import { GlobalThemeSettings } from '../../types/theme';
import { GoogleBusinessProfileData } from '../../types';
import { googleBusinessService } from '../../services/googleBusinessService';
import { deliveryMapService } from '../../services/deliveryMapService';
import { themeService } from '../../services/themeService';

interface GlobalLocationGmbSyncCardProps {
  globalTheme: GlobalThemeSettings;
  onChange: (updater: (prev: GlobalThemeSettings) => GlobalThemeSettings) => void;
}

export const GlobalLocationGmbSyncCard: React.FC<GlobalLocationGmbSyncCardProps> = ({
  globalTheme,
  onChange,
}) => {
  const [gmbProfile, setGmbProfile] = useState<GoogleBusinessProfileData>(() =>
    googleBusinessService.getProfileData()
  );
  const [busyAction, setBusyAction] = useState<'gmb' | 'resolve' | 'sync_all' | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    let mounted = true;
    googleBusinessService
      .getProfile()
      .then((profile) => {
        if (mounted && profile) setGmbProfile(profile);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  const isGmbConnected =
    gmbProfile.status === 'verified' && gmbProfile.connectionMethod !== 'none';

  const handlePullFromGmb = async () => {
    setBusyAction('gmb');
    setFeedback(null);
    try {
      const latest = await googleBusinessService.getProfile();
      setGmbProfile(latest);

      const addressCandidate =
        (latest.address && latest.address.trim()) ||
        (globalTheme.contactAddress || '').trim();
      const placeIdCandidate =
        (latest.placeId && latest.placeId.trim()) ||
        (globalTheme.googleBusinessPlaceId || '').trim();

      let lat = latest.latitude;
      let lng = latest.longitude;
      let resolvedMapsUrl = latest.googleMapsUrl || globalTheme.googleMapsUrl;
      let resolvedPlaceId = placeIdCandidate;
      let resolvedAddress = addressCandidate;

      // Resolve verified coordinates via Google Places / Geocoding API if GMB profile didn't store lat/lng yet
      if (typeof lat !== 'number' || typeof lng !== 'number') {
        const res = await deliveryMapService.resolveShopLocation({
          placeId: placeIdCandidate || undefined,
          address: addressCandidate || undefined,
          query:
            placeIdCandidate
              ? undefined
              : `${latest.businessName || globalTheme.siteTitle || 'Korean Skin Food BD'} ${addressCandidate}`.trim(),
        });
        if (res.success && res.data) {
          lat = res.data.latitude;
          lng = res.data.longitude;
          if (res.data.googleMapsUrl) resolvedMapsUrl = res.data.googleMapsUrl;
          if (res.data.placeId) resolvedPlaceId = res.data.placeId;
          if (!resolvedAddress && res.data.formattedAddress) {
            resolvedAddress = res.data.formattedAddress;
          }
        }
      }

      onChange((prev) => ({
        ...prev,
        ...(resolvedAddress ? { contactAddress: resolvedAddress } : {}),
        ...(typeof lat === 'number' ? { storeLatitude: lat } : {}),
        ...(typeof lng === 'number' ? { storeLongitude: lng } : {}),
        ...(resolvedPlaceId ? { googleBusinessPlaceId: resolvedPlaceId } : {}),
        ...(resolvedMapsUrl ? { googleMapsUrl: resolvedMapsUrl } : {}),
      }));

      await themeService.syncStoreLocationAcrossThemes({
        address: resolvedAddress,
        latitude: lat,
        longitude: lng,
        placeId: resolvedPlaceId,
        googleMapsUrl: resolvedMapsUrl,
        overwriteAllPages: true,
      });

      setFeedback({
        type: 'success',
        text:
          typeof lat === 'number' && typeof lng === 'number'
            ? `Synced location (${lat.toFixed(5)}, ${lng.toFixed(5)}) and GMB details across Footer, Homepage Map & Contact pages.`
            : 'Synced GMB address & link across Theme Editor pages.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to pull store location from Google Business Profile.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleResolveFromAddress = async () => {
    const addr = (globalTheme.contactAddress || '').trim();
    const pid = (globalTheme.googleBusinessPlaceId || '').trim();
    if (!addr && !pid) {
      setFeedback({
        type: 'error',
        text: 'Please enter a Store Address or Google Place ID first.',
      });
      return;
    }

    setBusyAction('resolve');
    setFeedback(null);
    try {
      const res = await deliveryMapService.resolveShopLocation({
        address: addr || undefined,
        placeId: pid || undefined,
      });
      if (!res.success || !res.data) {
        setFeedback({
          type: 'error',
          text: res.error || 'Could not resolve coordinates for this address.',
        });
        return;
      }

      const { latitude, longitude, placeId, googleMapsUrl } = res.data;
      onChange((prev) => ({
        ...prev,
        storeLatitude: latitude,
        storeLongitude: longitude,
        googleBusinessPlaceId: placeId || prev.googleBusinessPlaceId,
        googleMapsUrl: googleMapsUrl || prev.googleMapsUrl,
      }));

      await themeService.syncStoreLocationAcrossThemes({
        address: addr || res.data.formattedAddress,
        latitude,
        longitude,
        placeId: placeId || pid,
        googleMapsUrl: googleMapsUrl || globalTheme.googleMapsUrl,
        overwriteAllPages: true,
      });

      setFeedback({
        type: 'success',
        text: `Verified shop pin at ${latitude.toFixed(5)}, ${longitude.toFixed(5)} and synced to Homepage Map & GMB link.`,
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Failed to resolve coordinates.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSyncToAllPages = async () => {
    const addr = (globalTheme.contactAddress || '').trim();
    if (!addr) {
      setFeedback({ type: 'error', text: 'Please enter your store address first.' });
      return;
    }
    setBusyAction('sync_all');
    setFeedback(null);
    try {
      await themeService.syncStoreLocationAcrossThemes({
        address: addr,
        latitude: globalTheme.storeLatitude,
        longitude: globalTheme.storeLongitude,
        placeId: globalTheme.googleBusinessPlaceId,
        googleMapsUrl: globalTheme.googleMapsUrl,
        overwriteAllPages: true,
      });
      setFeedback({
        type: 'success',
        text: 'Saved store address propagated to Footer, Homepage Map, Contact Us, Privacy Policy, Terms & Invoices.',
      });
    } catch (err: any) {
      setFeedback({
        type: 'error',
        text: err?.message || 'Could not propagate store address.',
      });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="bg-white p-6 rounded-2xl border border-pink-100 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-pink-50 pb-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-pink-50 text-[#E91E8C] flex items-center justify-center shrink-0">
            <Store size={18} />
          </div>
          <div>
            <h3 className="text-sm font-black text-slate-900">
              Store Location &amp; Google Business Profile (GMB) Sync
            </h3>
            <p className="text-[11px] text-slate-500">
              Single source of truth for Footer, Homepage Map Pin, Contact Us, Legal Pages &amp; Invoices.
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`text-[10px] font-extrabold uppercase px-2.5 py-1 rounded-lg border ${
              isGmbConnected
                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}
          >
            {isGmbConnected ? 'GMB Connected' : 'GMB Not Linked Yet'}
          </span>
          <Link
            to="/admin/testimonials"
            className="text-[11px] font-bold text-[#E91E8C] hover:underline whitespace-nowrap"
          >
            Manage GMB →
          </Link>
        </div>
      </div>

      {/* Saved Store Address + GMB Profile Link */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Official Store Address (Synced Sitewide &amp; Homepage Map)
          </label>
          <input
            type="text"
            value={globalTheme.contactAddress || ''}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, contactAddress: e.target.value }))
            }
            placeholder="e.g., House 14, Road 11, Banani, Dhaka 1213, Bangladesh"
            className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-[#E91E8C] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Google Business Profile / Maps URL
          </label>
          <input
            type="url"
            value={globalTheme.googleMapsUrl || ''}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, googleMapsUrl: e.target.value }))
            }
            placeholder="https://maps.google.com/?cid=... or https://share.google/..."
            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Google Place ID (Optional — Links directly to GMB)
          </label>
          <input
            type="text"
            value={globalTheme.googleBusinessPlaceId || ''}
            onChange={(e) =>
              onChange((prev) => ({ ...prev, googleBusinessPlaceId: e.target.value }))
            }
            placeholder="ChIJ..."
            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Shop Pin Latitude
          </label>
          <input
            type="number"
            step="0.000001"
            value={globalTheme.storeLatitude ?? ''}
            onChange={(e) => {
              const val = e.target.value.trim();
              onChange((prev) => ({
                ...prev,
                storeLatitude: val === '' ? undefined : Number(val),
              }));
            }}
            placeholder="Auto-resolved via Google Maps"
            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1">
            Shop Pin Longitude
          </label>
          <input
            type="number"
            step="0.000001"
            value={globalTheme.storeLongitude ?? ''}
            onChange={(e) => {
              const val = e.target.value.trim();
              onChange((prev) => ({
                ...prev,
                storeLongitude: val === '' ? undefined : Number(val),
              }));
            }}
            placeholder="Auto-resolved via Google Maps"
            className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-mono tabular-nums text-slate-800 focus:ring-2 focus:ring-[#E91E8C] outline-none"
          />
        </div>
      </div>

      {/* Action Toolbar */}
      <div className="flex flex-wrap items-center gap-2.5 pt-1">
        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handlePullFromGmb}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#E91E8C] hover:bg-pink-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {busyAction === 'gmb' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <RefreshCw size={14} />
          )}
          <span>Pull from GMB Profile</span>
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleResolveFromAddress}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {busyAction === 'resolve' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <LocateFixed size={14} />
          )}
          <span>Resolve Coordinates from Address</span>
        </button>

        <button
          type="button"
          disabled={busyAction !== null}
          onClick={handleSyncToAllPages}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-pink-50 hover:bg-pink-100 border border-pink-200 text-[#E91E8C] text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer whitespace-nowrap"
        >
          {busyAction === 'sync_all' ? (
            <Loader2 size={14} className="animate-spin" />
          ) : (
            <Share2 size={14} />
          )}
          <span>Sync Address to All Pages</span>
        </button>

        {globalTheme.googleMapsUrl && (
          <a
            href={globalTheme.googleMapsUrl}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 text-slate-600 hover:text-[#E91E8C] text-xs font-bold transition-colors whitespace-nowrap"
          >
            <ExternalLink size={13} />
            <span>Open GMB</span>
          </a>
        )}
      </div>

      {feedback && (
        <div
          className={`flex items-start gap-2 rounded-xl p-3 text-xs font-semibold border ${
            feedback.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 size={15} className="shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {isGmbConnected && gmbProfile.address && (
        <div className="bg-slate-50 border border-slate-200/80 rounded-xl p-3 text-[11px] text-slate-600 flex items-start gap-2">
          <MapPin size={14} className="text-[#E91E8C] shrink-0 mt-0.5" />
          <div>
            <span className="font-bold text-slate-800">Connected GMB Listing: </span>
            <span>{gmbProfile.businessName} — {gmbProfile.address}</span>
          </div>
        </div>
      )}
    </div>
  );
};
