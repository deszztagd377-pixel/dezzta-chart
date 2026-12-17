# DEZZTA CHART — Stage 1 Work Cycle Batch 156: Pause WebSocket When Chart Tab Is Inactive

**Tanggal:** 2 Desember 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** #18 — OPEN, belum di-merge  
**Kode perubahan:** `570646de27c71ed66ab56a43f6b66a313d1c7d87`, `662cda081731c1823cb8cf35b920608de456651f`, `2d182dfc186a07428732fafcf643ad5884314bf0`  
**Target tenggat:** 24 Desember 2026 — 22 hari kalender tersisa.

## 1. Ringkasan

Ditemukan jalur konsumsi resource yang tidak perlu: komponen chart tetap mounted ketika pengguna berpindah ke Watchlist atau Settings. Sebelumnya, lifecycle stream hanya melihat status online/offline dan visibilitas halaman. Karena itu, tab Chart yang disembunyikan oleh navigasi aplikasi masih berpotensi mempertahankan lease WebSocket.

Batch 156 menambahkan sinyal `isActive` dari navigasi aplikasi ke `CandlestickChart`. Ketika tab Chart tidak aktif, effect melepas lease supervisor melalui cleanup React dan tidak membuat koneksi baru. Saat tab Chart aktif kembali, supervisor diperoleh kembali dan melakukan autentikasi/snapshot sesuai kontrak yang sudah ada.

Ini adalah pengendalian koneksi klien, bukan perubahan protokol server dan bukan bukti WSS publik.

## 2. File yang diubah

1. `src/App.tsx`: meneruskan `isActive={isChartActive}` ke chart.
2. `src/components/CandlestickChart.tsx`: menambahkan prop aktivitas tab; stream hanya boleh diperoleh saat tab Chart aktif dan lifecycle browser online/visible. Status menjelaskan bahwa stream dijeda saat tab tidak aktif.
3. `src/components/CandlestickChart.lifecycle.test.tsx`: menambah dua tes:
   - lease yang sudah aktif dilepas ketika tab Chart menjadi tidak aktif, lalu dibuat ulang saat aktif;
   - tab yang sejak awal tidak aktif tidak memperoleh supervisor sampai diaktifkan.

## 3. Alasan teknis dan dampak kuota

Sebelumnya kondisi koneksi efektif adalah:

`shouldConnect = browserOnline && pageVisible`

Setelah perubahan:

`shouldConnectForChart = chartTabActive && browserOnline && pageVisible`

Dampak yang diharapkan: ketika pengguna berada di Watchlist/Settings, chart tidak mempertahankan koneksi WebSocket yang tidak sedang dilihat. Ini mengurangi koneksi klien idle dan aktivitas heartbeat/reconnect yang berasal dari tab chart tersembunyi. Penghematan aktual belum dapat dihitung karena belum ada telemetri produksi dan belum ada public WSS.

Perubahan ini tidak mengklaim menyelesaikan batas kuota second-timeframe. Tombol izin khusus second-timeframe masih merupakan pekerjaan terpisah; interval selain sample harian tetap tidak tersedia sampai ada sumber data tervalidasi. Tidak ada data sintetis yang dibuka sebagai live feed.

## 4. Bukti dan status verifikasi

- Patch tiga file berhasil ditulis pada branch kerja.
- Commit terakhir untuk tes: `2d182dfc186a07428732fafcf643ad5884314bf0`.
- Tes baru sudah ditambahkan, tetapi hasil CI exact-HEAD untuk commit tersebut belum berhasil diambil dari endpoint status/run yang tersedia pada saat laporan dibuat. Karena itu, perubahan ini **belum dinyatakan lulus CI**.
- Run Batch 155 #46844007302 sebelumnya tetap SUCCESS pada HEAD `0304bb9`; hasil itu tidak boleh dipakai sebagai bukti untuk kode Batch 156.

## 5. Batas penerimaan

Tidak berubah:
- Stage 1: 30/40 provisional (75%).
- Kriteria owner-environment terbuka: 8, 20, 25, 30, 31, 34, 35, 36, 38, 39.
- Gate 10: 0/10, terkunci.
- Public HTTPS/WSS origin, Firebase live auth/revocation, owner Redis durability, provider runtime, dan Android E2E belum terbukti.
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false`; provider live tetap nonaktif.

## 6. Kontrol ZERO COST dan batas perubahan

- Tidak ada deployment Cloudflare atau Vercel.
- Tidak ada resource Cloudflare baru.
- Tidak ada perubahan paket/billing.
- Tidak ada domain/provider berbayar.
- `main` tidak diubah.
- PR #18 tidak di-merge.
- Interval otomatis 10 menit tetap dibatalkan.
- Tidak ada pengembangan indikator atau Scanner Pair.
- APK final tetap ditahan untuk Stage 6.

## 7. Kesimpulan

Batch 156 menutup satu celah lifecycle klien: chart tersembunyi karena navigasi aplikasi tidak lagi perlu mempertahankan lease WebSocket. Perubahan kode dan tes sudah masuk ke branch, tetapi status CI exact-HEAD belum terverifikasi. Stage 1 dan production WebSocket tidak mendapat tambahan poin penerimaan dari perubahan ini sampai CI dan bukti runtime yang sesuai tersedia.
