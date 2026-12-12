import { isPublicFaviconHost } from "./hostClassification.ts";

/** A page's own favicon, only when the page is on this machine or its network. */
function localFaviconUrlForPage(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || rawUrl.length > 4096) return null;
  try {
    const pageUrl = new URL(rawUrl);
    if (pageUrl.protocol !== "http:" && pageUrl.protocol !== "https:") return null;
    if (isPublicFaviconHost(pageUrl.hostname)) return null;
    return new URL("/favicon.ico", pageUrl.origin).href;
  } catch {
    return null;
  }
}

/** Accepts only inline images a provider event carries, so showing one fetches nothing. */
function inlineFaviconUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || rawUrl.length > 4096) return null;
  try {
    const url = new URL(rawUrl);
    return url.protocol === "data:" ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * Enclave never loads an icon from the internet: a tool activity shows an inline icon or a local
 * page's own favicon, and callers fall back to a generic glyph otherwise.
 */
export function toolActivityFaviconUrl(
  icon: {
    readonly pageUrl: string;
    readonly faviconUrl?: string | undefined;
    readonly faviconUrlDark?: string | undefined;
  },
  appearance: "light" | "dark",
  _size = 32,
): string | null {
  return (
    (appearance === "dark" ? inlineFaviconUrl(icon.faviconUrlDark) : null) ??
    inlineFaviconUrl(icon.faviconUrl) ??
    localFaviconUrlForPage(icon.pageUrl)
  );
}
