const NOTICE_PREFIX = "Katalog Binance belum tersinkron: ";
const MAX_NOTICE_LENGTH = 240;

export function getSpotCatalogBootstrapNotice(error: unknown): string {
  const rawDetail = error instanceof Error ? error.message : "";
  const normalizedDetail = rawDetail.trim()
    ? rawDetail.replace(/\s+/g, " ").trim()
    : "Permintaan sinkronisasi katalog gagal.";
  const safeDetail = normalizedDetail
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, "Bearer [REDACTED]")
    .replace(/\b(authorization|token|secret|password)\s*[:=]\s*[^\s,;]+/gi, "$1=[REDACTED]");
  return NOTICE_PREFIX + safeDetail.slice(0, Math.max(0, MAX_NOTICE_LENGTH - NOTICE_PREFIX.length));
}
