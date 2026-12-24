import React, { useMemo } from 'react';
import { StoreLocationMapSection as StoreLocationMapConfig } from '../types/theme';
import { DEFAULT_HOME_THEME } from '../services/themeService';

interface StoreLocationMapSectionProps {
  theme?: StoreLocationMapConfig;
}

export const DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL =
  'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d3651.5241886894337!2d90.42494457602338!3d23.764341188239104!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x3755c7809296c737%3A0xf80d00fb5f9f93a8!2sKorean%20Skin%20Food!5e0!3m2!1sen!2sbd!4v1798040198911!5m2!1sen!2sbd';

/**
 * Safely normalizes either a direct Google Maps embed URL or a pasted <iframe> HTML string.
 * Falls back to the official Korean Skin Food embed URL if empty or invalid.
 */
export function resolveSafeGoogleMapsEmbedUrl(rawInput?: string): string {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!raw) return DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL;

  let candidate = raw;
  const srcMatch = raw.match(/src=["']([^"']+)["']/i);
  if (srcMatch && srcMatch[1]) {
    candidate = srcMatch[1].trim();
  }

  try {
    const parsed = new URL(candidate);
    const isGoogleHost =
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'www.google.com' ||
        parsed.hostname === 'maps.google.com' ||
        parsed.hostname === 'google.com');
    const isEmbedPath = parsed.pathname.startsWith('/maps/embed');
    if (isGoogleHost && isEmbedPath) {
      return parsed.toString();
    }
  } catch {
    // Fall back to default official embed URL
  }

  return DEFAULT_KOREAN_SKIN_FOOD_EMBED_URL;
}

export const StoreLocationMapSection: React.FC<StoreLocationMapSectionProps> = ({ theme }) => {
  const cfg: StoreLocationMapConfig = useMemo(
    () => ({
      ...DEFAULT_HOME_THEME.storeLocationMap,
      ...(theme || {}),
    }),
    [theme]
  );

  const embedSrc = useMemo(
    () => resolveSafeGoogleMapsEmbedUrl(cfg.embedUrl),
    [cfg.embedUrl]
  );

  if (!cfg.enabled) return null;

  const mapTitle = (cfg.shopPinLabel || 'Korean Skin Food BD').trim();

  return (
    <section
      aria-label={`${mapTitle} location map`}
      className="w-full overflow-hidden bg-slate-100"
    >
      <iframe
        title={`${mapTitle} — Google Map`}
        src={embedSrc}
        className="w-full h-[65vh] min-h-[420px] sm:h-[70vh] sm:min-h-[480px] lg:h-[560px] border-0 block"
        allowFullScreen
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
      />
    </section>
  );
};
