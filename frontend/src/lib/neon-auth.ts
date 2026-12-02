import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

const NEON_AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL || '').trim().replace(/\/+$/, '');
const JWT_CACHE_KEY = 'cloudpulse_neon_jwt';

export const isNeonAuthConfigured = Boolean(NEON_AUTH_URL);

export const neonAuthClient = NEON_AUTH_URL
  ? createAuthClient(NEON_AUTH_URL, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

interface TokenResponse {
  data?: { token?: string } | null;
}

interface SessionResponse {
  data?: { session?: { token?: string } | null } | null;
}

function looksLikeJwt(token: string | null | undefined): token is string {
  if (!token || typeof token !== 'string') return false;
  const parts = token.split('.');
  return parts.length === 3 && parts.every((p) => p.length > 0);
}

function getJwtExpMs(token: string): number | null {
  try {
    const payloadSegment = token.split('.')[1];
    const base64 = payloadSegment.replace(/-/g, '+').replace(/_/g, '/');
    const payload = JSON.parse(atob(base64)) as { exp?: number };
    return typeof payload.exp === 'number' ? payload.exp * 1000 : null;
  } catch {
    return null;
  }
}

export function cacheNeonJwtToken(token: string | null): void {
  try {
    if (typeof sessionStorage === 'undefined') return;
    if (!token) {
      sessionStorage.removeItem(JWT_CACHE_KEY);
      return;
    }
    sessionStorage.setItem(JWT_CACHE_KEY, token);
  } catch {
    // Ignore storage access errors
  }
}

function getCachedNeonJwtToken(): string | null {
  try {
    if (typeof sessionStorage === 'undefined') return null;
    const raw = sessionStorage.getItem(JWT_CACHE_KEY);
    if (!looksLikeJwt(raw)) return null;
    const expMs = getJwtExpMs(raw);
    if (expMs !== null && expMs <= Date.now() + 10_000) {
      sessionStorage.removeItem(JWT_CACHE_KEY);
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

export async function getNeonJwtToken(): Promise<string | null> {
  if (!neonAuthClient) return null;

  const client = neonAuthClient as unknown as {
    token?: () => Promise<TokenResponse>;
    getSession?: () => Promise<SessionResponse>;
  };

  // 1. Always resolve session FIRST: after Google OAuth redirects back with
  //    ?neon_auth_session_verifier=..., ONLY /get-session exchanges that verifier
  //    into a session and extracts set-auth-jwt (and strips the query param).
  if (typeof client.getSession === 'function') {
    try {
      const sessionRes = await client.getSession();
      const sessionToken = sessionRes?.data?.session?.token;
      if (looksLikeJwt(sessionToken)) {
        cacheNeonJwtToken(sessionToken);
        return sessionToken;
      }
    } catch {
      // Fall through to /token and cache
    }
  }

  // 2. Fallback to /token when getSession succeeded with an opaque session token
  //    or when third-party cookies are active and set-auth-jwt header was omitted.
  if (typeof client.token === 'function') {
    try {
      const res = await client.token();
      const jwt = res?.data?.token;
      if (looksLikeJwt(jwt)) {
        cacheNeonJwtToken(jwt);
        return jwt;
      }
    } catch {
      // Ignore if /token fails without third-party cookie
    }
  }

  // 3. Fallback to unexpired session-cached JWT if third-party cookies were
  //    blocked after initial OAuth callback exchange.
  return getCachedNeonJwtToken();
}
