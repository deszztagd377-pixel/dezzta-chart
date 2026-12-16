/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_HTTP_API_BASE_URL?: string;
  readonly VITE_MARKET_DATA_API_BASE_URL?: string;
  readonly VITE_BIQUOTE_API_BASE_URL?: string;
  readonly VITE_ENABLE_DEMO_MARKET_DATA?: string;
  readonly VITE_FIREBASE_API_KEY?: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN?: string;
  readonly VITE_FIREBASE_PROJECT_ID?: string;
  readonly VITE_FIREBASE_APP_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
