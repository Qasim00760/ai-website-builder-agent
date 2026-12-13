// Stock photo search: Pexels first, Unsplash as a backup. Both are free with an API key.
// With neither key set, a plain branded placeholder is used so the page still builds.
import config from '../config.js';
import { mix } from '../palette.js';

const TIMEOUT = 12_000;

async function getJson(url, headers) {
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(TIMEOUT) });
  if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
  return res.json();
}

async function pexels(query, orientation) {
  const url = `https://api.pexels.com/v1/search?query=${encodeURIComponent(query)}&per_page=12&orientation=${orientation}`;
  const data = await getJson(url, { Authorization: config.images.pexelsKey });
  return (data.photos || []).map((p) => ({
    id: `pexels-${p.id}`,
    url: `${p.src.original}?auto=compress&cs=tinysrgb&w=${orientation === 'landscape' ? 1800 : 1100}`,
    width: p.width,
    height: p.height,
    alt: p.alt || query,
    credit: p.photographer,
    creditUrl: p.photographer_url,
    source: 'Pexels',
    sourceUrl: p.url,
  }));
}

async function unsplash(query, orientation) {
  const url = `https://api.unsplash.com/search/photos?query=${encodeURIComponent(query)}&per_page=12&orientation=${orientation === 'portrait' ? 'portrait' : 'landscape'}&content_filter=high`;
  const data = await getJson(url, { Authorization: `Client-ID ${config.images.unsplashKey}`, 'Accept-Version': 'v1' });
  return (data.results || []).map((p) => ({
    id: `unsplash-${p.id}`,
    url: `${p.urls.raw}&w=${orientation === 'landscape' ? 1800 : 1100}&q=80&auto=format&fit=crop`,
    width: p.width,
    height: p.height,
    alt: p.alt_description || query,
    credit: p.user?.name,
    creditUrl: `${p.user?.links?.html}?utm_source=ai_website_builder&utm_medium=referral`,
    source: 'Unsplash',
    sourceUrl: `${p.links?.html}?utm_source=ai_website_builder&utm_medium=referral`,
  }));
}

/** A soft gradient picture in the brand colors, used when no photo service is set up. */
export function placeholderPhoto(label, colors = ['#64748b', '#e2e8f0']) {
  const [a, b] = colors;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1600" height="1000" viewBox="0 0 1600 1000"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${mix(a, b, 0.75)}"/></linearGradient></defs><rect width="1600" height="1000" fill="url(#g)"/><circle cx="1240" cy="260" r="260" fill="#ffffff" opacity=".08"/><circle cx="300" cy="860" r="340" fill="#ffffff" opacity=".06"/></svg>`;
  return {
    id: `placeholder-${label}`,
    url: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`,
    width: 1600,
    height: 1000,
    alt: label,
    credit: null,
    creditUrl: null,
    source: 'Placeholder',
    sourceUrl: null,
  };
}

export function photosReady() {
  return Boolean(config.images.pexelsKey || config.images.unsplashKey);
}

/**
 * Finds candidate photos for a query. Returns [] when nothing is found or no service is set up.
 * @returns {Promise<{photos: object[], note?: string}>}
 */
export async function searchPhotos(query, orientation = 'landscape') {
  const notes = [];
  if (config.images.pexelsKey) {
    try {
      const photos = await pexels(query, orientation);
      if (photos.length) return { photos };
    } catch (err) {
      notes.push(`Pexels: ${err.message}`);
    }
  }
  if (config.images.unsplashKey) {
    try {
      const photos = await unsplash(query, orientation);
      if (photos.length) return { photos };
    } catch (err) {
      notes.push(`Unsplash: ${err.message}`);
    }
  }
  return { photos: [], note: notes.join('; ') || 'No photo service is set up' };
}
