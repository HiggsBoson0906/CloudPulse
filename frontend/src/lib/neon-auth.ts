import { createAuthClient } from '@neon/auth';
import { BetterAuthReactAdapter } from '@neon/auth/react/adapters';

const NEON_AUTH_URL = (import.meta.env.VITE_NEON_AUTH_URL || '').trim().replace(/\/+$/, '');

export const isNeonAuthConfigured = Boolean(NEON_AUTH_URL);

export const neonAuthClient = NEON_AUTH_URL
  ? createAuthClient(NEON_AUTH_URL, {
      adapter: BetterAuthReactAdapter(),
    })
  : null;

interface TokenResponse {
  data?: { token?: string } | null;
}

export async function getNeonJwtToken(): Promise<string | null> {
  if (!neonAuthClient) return null;
  try {
    const client = neonAuthClient as unknown as {
      token?: () => Promise<TokenResponse>;
      getSession?: () => Promise<{ data?: { session?: { token?: string } } | null }>;
    };

    if (typeof client.token === 'function') {
      const res = await client.token();
      if (res?.data?.token) {
        return res.data.token;
      }
    }

    if (typeof client.getSession === 'function') {
      const sessionRes = await client.getSession();
      if (sessionRes?.data?.session?.token) {
        return sessionRes.data.session.token;
      }
    }

    return null;
  } catch {
    return null;
  }
}
