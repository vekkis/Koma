import AsyncStorage from '@react-native-async-storage/async-storage';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

import { encodeBase64 } from './base64';

const STORAGE_KEY = 'koma_auth_credentials_v1';

export type AuthCredentials =
  | {
      serverUrl: string;
      authType: 'apiKey';
      apiKey: string;
    }
  | {
      serverUrl: string;
      authType: 'basic';
      email: string;
      password: string;
    };

/**
 * Normalizes a Komga server URL: trims whitespace, removes trailing slashes,
 * and validates http:// or https:// scheme.
 */
export function normalizeServerUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    throw new Error('Syötä Komga-palvelimen osoite.');
  }

  let withScheme = trimmed;
  if (!/^https?:\/\//i.test(withScheme)) {
    throw new Error(
      'Palvelimen osoitteen täytyy alkaa http:// tai https:// (esim. https://komga.example.com).'
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new Error('Palvelimen osoite ei ole kelvollinen URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Vain http:// ja https:// -osoitteet ovat tuettuja.');
  }

  return withScheme.replace(/\/+$/, '');
}

export function isInsecureHttpUrl(url: string): boolean {
  return /^http:\/\//i.test(url.trim());
}

export function buildAuthHeaders(credentials: AuthCredentials): Record<string, string> {
  if (credentials.authType === 'apiKey') {
    return {
      'X-API-Key': credentials.apiKey.trim(),
    };
  }

  const token = encodeBase64(`${credentials.email.trim()}:${credentials.password}`);
  return {
    Authorization: `Basic ${token}`,
  };
}

export async function saveCredentials(credentials: AuthCredentials): Promise<void> {
  const normalized: AuthCredentials =
    credentials.authType === 'apiKey'
      ? {
          serverUrl: normalizeServerUrl(credentials.serverUrl),
          authType: 'apiKey',
          apiKey: credentials.apiKey.trim(),
        }
      : {
          serverUrl: normalizeServerUrl(credentials.serverUrl),
          authType: 'basic',
          email: credentials.email.trim(),
          password: credentials.password,
        };

  const payload = JSON.stringify(normalized);

  if (Platform.OS === 'web') {
    await AsyncStorage.setItem(STORAGE_KEY, payload);
    return;
  }

  await SecureStore.setItemAsync(STORAGE_KEY, payload);
}

export async function loadCredentials(): Promise<AuthCredentials | null> {
  try {
    const raw =
      Platform.OS === 'web'
        ? await AsyncStorage.getItem(STORAGE_KEY)
        : await SecureStore.getItemAsync(STORAGE_KEY);

    if (!raw) {
      return null;
    }

    const parsed = JSON.parse(raw) as Partial<AuthCredentials>;
    if (!parsed.serverUrl || !parsed.authType) {
      return null;
    }

    if (parsed.authType === 'apiKey' && typeof parsed.apiKey === 'string' && parsed.apiKey) {
      return {
        serverUrl: normalizeServerUrl(parsed.serverUrl),
        authType: 'apiKey',
        apiKey: parsed.apiKey,
      };
    }

    if (
      parsed.authType === 'basic' &&
      typeof parsed.email === 'string' &&
      typeof parsed.password === 'string'
    ) {
      return {
        serverUrl: normalizeServerUrl(parsed.serverUrl),
        authType: 'basic',
        email: parsed.email,
        password: parsed.password,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export async function clearCredentials(): Promise<void> {
  if (Platform.OS === 'web') {
    await AsyncStorage.removeItem(STORAGE_KEY);
    return;
  }

  await SecureStore.deleteItemAsync(STORAGE_KEY);
}
