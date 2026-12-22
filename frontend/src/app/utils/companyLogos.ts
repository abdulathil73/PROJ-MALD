// Official company brand logo registry & offline-safe data-URL loader.
// Place company logo assets in `frontend/public/form-logos/<companyId>.<ext>` so Vite copies them
// into `dist/form-logos/` and they load in UI components, printable views, HTML forms, and jsPDF exports.

export const COMPANY_LOGO_PATHS: Record<string, string> = {
  city_sales: "/form-logos/city_sales.jpg",
};

const logoDataUrlCache = new Map<string, string | null>();

export function getCompanyLogoUrl(companyId?: string | null): string | null {
  const id = String(companyId || "").trim().toLowerCase();
  if (!id || id === "all") return null;
  return COMPANY_LOGO_PATHS[id] || null;
}

/**
 * Loads a company's logo as a base64 data URL (cached per companyId) for embedding into
 * offline HTML forms and jsPDF documents. Returns null cleanly in Node/SSR or when absent.
 */
export async function loadCompanyLogoDataUrl(companyId?: string | null): Promise<string | null> {
  const id = String(companyId || "").trim().toLowerCase();
  if (!id || id === "all") return null;
  if (logoDataUrlCache.has(id)) {
    return logoDataUrlCache.get(id) ?? null;
  }
  if (typeof fetch === "undefined" || typeof FileReader === "undefined") {
    return null;
  }

  const candidates: string[] = [];
  if (COMPANY_LOGO_PATHS[id]) {
    candidates.push(COMPANY_LOGO_PATHS[id]);
  }
  for (const ext of ["png", "jpg", "jpeg"]) {
    const p = `/form-logos/${encodeURIComponent(id)}.${ext}`;
    if (!candidates.includes(p)) candidates.push(p);
  }

  for (const url of candidates) {
    try {
      const res = await fetch(url);
      const type = res.headers.get("content-type") || "";
      if (!res.ok || !type.startsWith("image/")) continue;
      const blob = await res.blob();
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      logoDataUrlCache.set(id, dataUrl);
      return dataUrl;
    } catch {
      /* try next candidate */
    }
  }

  logoDataUrlCache.set(id, null);
  return null;
}
