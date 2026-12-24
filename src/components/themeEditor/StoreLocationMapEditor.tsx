import React from 'react';
import {
  MapPin,
  ChevronDown,
  ChevronUp,
  Store,
  RotateCcw,
} from 'lucide-react';
import {
  StoreLocationMapSection,
  GlobalThemeSettings,
} from '../../types/theme';
import { DEFAULT_HOME_THEME } from '../../services/themeService';
import {
  DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL,
  resolveSafeGoogleMapsEmbedUrl,
} from '../StoreLocationMapSection';

interface StoreLocationMapEditorProps {
  section: StoreLocationMapSection | undefined;
  globalTheme: GlobalThemeSettings;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onChange: (next: StoreLocationMapSection) => void;
}

export const StoreLocationMapEditor: React.FC<StoreLocationMapEditorProps> = ({
  section,
  globalTheme,
  isExpanded,
  onToggleExpand,
  onChange,
}) => {
  const cfg: StoreLocationMapSection = {
    ...DEFAULT_HOME_THEME.storeLocationMap,
    ...(section || {}),
  };

  const updateField = <K extends keyof StoreLocationMapSection>(
    key: K,
    value: StoreLocationMapSection[K]
  ) => {
    onChange({ ...cfg, [key]: value });
  };

  const handleEmbedChange = (raw: string) => {
    const srcMatch = raw.match(/src=["']([^"']+)["']/i);
    const cleaned = srcMatch && srcMatch[1] ? srcMatch[1].trim() : raw.trim();
    updateField('embedUrl', cleaned);
  };

  const previewEmbedUrl = resolveSafeGoogleMapsEmbedUrl(cfg.embedUrl);

  return (
    <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-xs">
      {/* Accordion Header */}
      <button
        type="button"
        onClick={onToggleExpand}
        className="w-full px-5 py-4 flex items-center justify-between gap-3 hover:bg-slate-50 transition-colors text-left cursor-pointer"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl bg-pink-50 text-[#E91E8C] flex items-center justify-center shrink-0">
            <MapPin size={18} />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-black text-slate-900 truncate">
                Homepage Store Location Map
              </h3>
              <span
                className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                  cfg.enabled
                    ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                    : 'bg-slate-100 text-slate-500 border border-slate-200'
                }`}
              >
                {cfg.enabled ? 'Visible' : 'Hidden'}
              </span>
            </div>
            <p className="text-[11px] text-slate-500 truncate">
              Embedded Google Map &amp; store details section above the footer
            </p>
          </div>
        </div>
        {isExpanded ? (
          <ChevronUp size={18} className="text-slate-400 shrink-0" />
        ) : (
          <ChevronDown size={18} className="text-slate-400 shrink-0" />
        )}
      </button>

      {isExpanded && (
        <div className="px-5 pb-6 pt-3 border-t border-slate-100 space-y-5">
          {/* Enable + GMB Sync Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">Show Map Section</p>
                <p className="text-[11px] text-slate-500">Display above homepage footer</p>
              </div>
              <input
                type="checkbox"
                checked={cfg.enabled}
                onChange={(e) => updateField('enabled', e.target.checked)}
                className="w-4 h-4 accent-[#E91E8C] cursor-pointer"
              />
            </label>

            <label className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 border border-slate-200 cursor-pointer">
              <div>
                <p className="text-xs font-bold text-slate-900">Sync Store Info with GMB</p>
                <p className="text-[11px] text-slate-500">Use connected Google Business details</p>
              </div>
              <input
                type="checkbox"
                checked={cfg.syncWithGmb !== false}
                onChange={(e) => updateField('syncWithGmb', e.target.checked)}
                className="w-4 h-4 accent-[#E91E8C] cursor-pointer"
              />
            </label>
          </div>

          {/* Section Copy Fields */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Section Subtitle
              </label>
              <input
                type="text"
                value={cfg.subtitle || ''}
                onChange={(e) => updateField('subtitle', e.target.value)}
                placeholder="Visit Our Store"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Section Title
              </label>
              <input
                type="text"
                value={cfg.title || ''}
                onChange={(e) => updateField('title', e.target.value)}
                placeholder="Find Korean Skin Food BD on Google Maps"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Section Description
              </label>
              <textarea
                rows={2}
                value={cfg.description || ''}
                onChange={(e) => updateField('description', e.target.value)}
                placeholder="Visit our official Korean Skin Food store in Dhaka or open directions directly in Google Maps."
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Store Display Name
              </label>
              <input
                type="text"
                value={cfg.shopPinLabel || ''}
                onChange={(e) => updateField('shopPinLabel', e.target.value)}
                placeholder="Korean Skin Food BD"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                Opening Hours Text
              </label>
              <input
                type="text"
                value={cfg.shopHoursText || ''}
                onChange={(e) => updateField('shopHoursText', e.target.value)}
                placeholder="Open Daily · 10:00 AM – 8:00 PM"
                className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
              />
            </div>
          </div>

          {/* Google Maps Embed URL / Iframe Input */}
          <div className="space-y-2.5 pt-2 border-t border-slate-100">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5">
                <Store size={14} className="text-[#E91E8C]" />
                <span>Google Maps Embed URL (or paste full &lt;iframe&gt; code)</span>
              </label>
              <button
                type="button"
                onClick={() => updateField('embedUrl', DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL)}
                className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-600 hover:text-[#E91E8C] cursor-pointer"
              >
                <RotateCcw size={12} />
                <span>Reset Default</span>
              </button>
            </div>

            <textarea
              rows={3}
              value={cfg.embedUrl || DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL}
              onChange={(e) => handleEmbedChange(e.target.value)}
              placeholder="https://www.google.com/maps/embed?pb=..."
              className="w-full px-3.5 py-2.5 text-xs font-mono border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-pink-500/20 focus:border-[#E91E8C]"
            />

            <p className="text-[11px] text-slate-500">
              Current address displayed beside the map:{' '}
              <span className="font-semibold text-slate-700">
                {globalTheme.storeAddress || 'Configured in Global Settings'}
              </span>
            </p>

            {/* Compact Live Map Preview */}
            <div className="rounded-xl overflow-hidden border border-slate-200 h-[200px] bg-slate-50">
              <iframe
                title="Store Map Preview"
                src={previewEmbedUrl}
                className="w-full h-full border-0 block"
                loading="lazy"
                referrerPolicy="strict-origin-when-cross-origin"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
