import { create } from 'zustand';

import { KomgaClient } from '@/api/komgaClient';
import type { UserDto } from '@/api/types';
import {
  type AuthCredentials,
  clearCredentials,
  loadCredentials,
  normalizeServerUrl,
  saveCredentials,
} from './credentials';

interface AuthState {
  credentials: AuthCredentials | null;
  client: KomgaClient | null;
  user: UserDto | null;
  isHydrated: boolean;
  isLoading: boolean;
  authError: string | null;

  hydrate: () => Promise<void>;
  login: (credentials: AuthCredentials) => Promise<UserDto>;
  logout: () => Promise<void>;
  clearAuthError: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  credentials: null,
  client: null,
  user: null,
  isHydrated: false,
  isLoading: false,
  authError: null,

  hydrate: async () => {
    try {
      const creds = await loadCredentials();
      if (!creds) {
        set({ credentials: null, client: null, user: null, isHydrated: true });
        return;
      }

      const client = new KomgaClient(creds);
      set({ credentials: creds, client, isHydrated: true, authError: null });

      // Validate in background so offline launch still keeps the user signed in
      try {
        const user = await client.getMe();
        set({ user, authError: null });
      } catch (err) {
        if (err instanceof Error && 'isAuthError' in err && (err as { isAuthError?: boolean }).isAuthError) {
          set({ authError: 'Kirjautumistiedot vanhentuivat tai ovat virheelliset.' });
        }
      }
    } catch {
      set({ credentials: null, client: null, user: null, isHydrated: true });
    }
  },

  login: async (rawCredentials) => {
    set({ isLoading: true, authError: null });
    try {
      const serverUrl = normalizeServerUrl(rawCredentials.serverUrl);
      const normalized: AuthCredentials =
        rawCredentials.authType === 'apiKey'
          ? { serverUrl, authType: 'apiKey', apiKey: rawCredentials.apiKey.trim() }
          : {
              serverUrl,
              authType: 'basic',
              email: rawCredentials.email.trim(),
              password: rawCredentials.password,
            };

      const client = new KomgaClient(normalized);
      const user = await client.getMe();
      await saveCredentials(normalized);

      set({
        credentials: normalized,
        client,
        user,
        isLoading: false,
        authError: null,
        isHydrated: true,
      });

      return user;
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Kirjautuminen Komga-palvelimeen epäonnistui.';
      set({ isLoading: false, authError: message });
      throw err;
    }
  },

  logout: async () => {
    await clearCredentials();
    set({
      credentials: null,
      client: null,
      user: null,
      authError: null,
    });
  },

  clearAuthError: () => set({ authError: null }),
}));
