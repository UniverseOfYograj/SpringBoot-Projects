import { ROUTES } from '@/lib/constants';

function containsControlCharacter(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

/**
 * Validates a redirect target so login and registration flows only navigate
 * to internal same-origin relative paths and reject open-redirect payloads.
 */
export function getSafeRedirectPath(
  rawRedirect: string | null | undefined,
  fallback: string = ROUTES.HOME,
): string {
  if (!rawRedirect) return fallback;
  const candidate = rawRedirect.trim();
  if (!candidate.startsWith('/') || candidate.startsWith('//') || candidate.startsWith('/\\')) {
    return fallback;
  }
  if (containsControlCharacter(candidate)) {
    return fallback;
  }

  try {
    const parsed = new URL(candidate, 'https://railora.local');
    if (parsed.origin !== 'https://railora.local') {
      return fallback;
    }
    const decodedPathname = decodeURIComponent(parsed.pathname);
    if (
      !decodedPathname.startsWith('/') ||
      decodedPathname.startsWith('//') ||
      decodedPathname.startsWith('/\\')
    ) {
      return fallback;
    }
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return fallback;
  }
}
