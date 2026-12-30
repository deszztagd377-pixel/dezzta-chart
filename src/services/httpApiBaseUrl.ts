export const DEFAULT_HTTP_API_BASE_URL =
  'https://dezzta-chart-http-ingress.deszztagd377.workers.dev';

export function getHttpApiBaseUrl(): string {
  const configured = import.meta.env.VITE_HTTP_API_BASE_URL?.trim();
  return configured || DEFAULT_HTTP_API_BASE_URL;
}
