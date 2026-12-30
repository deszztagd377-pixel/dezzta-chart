import { getApps, initializeApp } from 'firebase/app';
import { getAuth, GoogleAuthProvider, type Auth } from 'firebase/auth';
import { getHttpApiBaseUrl } from './httpApiBaseUrl';

export interface FirebaseClientConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
}

function validFirebaseConfig(value: unknown): FirebaseClientConfig | null {
  if (typeof value !== 'object' || value === null) return null;
  const candidate = value as Record<string, unknown>;
  const { apiKey, authDomain, projectId, appId } = candidate;
  if (typeof apiKey !== 'string' || apiKey.length < 20 || apiKey.length > 256 ||
      typeof authDomain !== 'string' || !/^[a-z0-9.-]{3,253}$/i.test(authDomain) ||
      typeof projectId !== 'string' || !/^[a-z0-9-]{3,64}$/.test(projectId) ||
      typeof appId !== 'string' || appId.length < 8 || appId.length > 160 || /\\s/.test(appId)) return null;
  return { apiKey, authDomain, projectId, appId };
}

function readFirebaseConfig(): FirebaseClientConfig | null {
  return validFirebaseConfig({
    apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
    authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
    appId: import.meta.env.VITE_FIREBASE_APP_ID,
  });
}

let authInstance: Auth | null = null;

function initializeAuthFromConfig(config: FirebaseClientConfig): Auth {
  const defaultApp = getApps().find((candidate) => candidate.name === '[DEFAULT]');
  const app = defaultApp ?? initializeApp(config);
  const configKeys: (keyof FirebaseClientConfig)[] = ['apiKey', 'authDomain', 'projectId', 'appId'];
  if (configKeys.some((key) => app.options[key] !== config[key])) {
    throw new Error('Firebase default app configuration does not match the configured client project.');
  }
  authInstance = getAuth(app);
  return authInstance;
}

export function getFirebaseAuth(): Auth | null {
  if (authInstance) return authInstance;
  const config = readFirebaseConfig();
  if (!config) return null;
  return initializeAuthFromConfig(config);
}

export async function initializeFirebaseAuth(fetchImpl: typeof fetch = fetch): Promise<Auth | null> {
  if (authInstance) return authInstance;
  const buildConfig = readFirebaseConfig();
  if (buildConfig) return initializeAuthFromConfig(buildConfig);

  const endpoint = new URL('/v1/public/auth/config', getHttpApiBaseUrl());
  if (endpoint.protocol !== 'https:') throw new Error('Firebase config endpoint must use HTTPS.');
  const response = await fetchImpl(endpoint.toString(), {
    method: 'GET', headers: { Accept: 'application/json' }, cache: 'no-store',
    credentials: 'omit', redirect: 'error',
  });
  if (!response.ok) return null;
  const config = validFirebaseConfig(await response.json());
  if (!config) return null;
  return initializeAuthFromConfig(config);
}

export function createGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

export function isFirebaseConfigured(): boolean {
  return readFirebaseConfig() !== null;
}
