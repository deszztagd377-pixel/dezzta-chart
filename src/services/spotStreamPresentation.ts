export interface SpotStreamBlockReasonInput {
  authenticated: boolean;
  selectedSymbol: string | null;
  globalLoading: boolean;
  globalControl: { enabled: boolean; canEnable: boolean } | null;
  selectedPairIsOpenInMainChart: boolean;
  enabled: boolean;
}

export function getSpotStreamBlockReason(input: SpotStreamBlockReasonInput): string {
  const symbol = input.selectedSymbol || "pair terpilih";
  if (!input.authenticated) return "Login owner diperlukan untuk meminta tiket stream Binance.";
  if (!input.selectedSymbol) return "Katalog Binance belum memuat instrumen yang diizinkan.";
  if (input.globalLoading) return "Sedang memeriksa status server Binance Spot.";
  if (!input.globalControl) return "Status server tidak tersedia; stream tetap OFF sampai status dapat diverifikasi.";
  if (!input.globalControl.enabled) return "Global Binance Spot OFF. Aktifkan GLOBAL ON setelah gerbang server menyatakan siap.";
  if (!input.globalControl.canEnable) return "Server/provider gate belum mengizinkan aktivasi stream.";
  if (!input.selectedPairIsOpenInMainChart) {
    return `Tekan OPEN IN MAIN CHART dahulu agar hanya ${symbol} yang dibuka untuk streaming.`;
  }
  if (input.enabled) {
    return `${symbol} stream ON; candle diperbarui hanya oleh kline Binance yang tervalidasi.`;
  }
  return `Siap. Tekan STREAM ON untuk meminta snapshot dan kline Binance ${symbol}.`;
}
