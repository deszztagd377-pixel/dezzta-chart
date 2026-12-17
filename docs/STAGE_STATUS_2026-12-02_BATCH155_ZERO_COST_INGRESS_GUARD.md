# DEZZTA CHART — Stage Status Batch 155: Exact-Head CI and Zero-Cost Ingress Guard

**Tanggal:** 2 Desember 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18 — OPEN, belum di-merge](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**HEAD kode:** `0304bb9fc13e27a256f474ac3fbfe29312737637`  
**CI exact HEAD:** [Automated Tests #46844007302](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46844007302)  
**Tenggat:** 24 Desember 2026 — 22 hari kalender tersisa.

## 1. Ringkasan keputusan

| Jalur | Status | Bukti / batas |
|---|---|---|
| Exact-head CI | 🟢 HIJAU | Run #46844007302 terminal SUCCESS; 45/45 langkah job selesai |
| Ingress contract | 🟢 HIJAU | 8/8 tes Node lulus |
| Ingress manifest | 🟢 HIJAU | 3/3 tes konfigurasi lulus |
| Synthetic Worker proof | 🟢 HIJAU | 38/38 tes lulus |
| Cloudflare workerd | 🟢 HIJAU | 6/6 tes runtime lulus |
| Durable Objects | 🟢 HIJAU | 27/27 tes runtime lulus |
| Frontend | 🟢 HIJAU | 35 file / 347 tes lulus; build selesai |
| Backend | 🟢 HIJAU | 1.535 lulus, 1 dilewati, 6 warning |
| Redis TLS/AOF/ACL + container smoke | 🟢 HIJAU | Fixture CI lulus; AOF, TLS-only, ACL, volume dan restart diperiksa |
| Ingress observability cost guard | 🟢 HIJAU | Manifest baru mematikan Observability secara default; tes konfigurasi mengunci perilaku ini |
| Public production WSS | 🟢🟡 HIJAU-SEMU-KUNING | Source dan runtime lokal terbukti; origin publik, deployment, dan Android E2E belum tersedia |
| Cloudflare zero-cost account | 🟢🟡 HIJAU-SEMU-KUNING | API menunjukkan usage model `standard`; billing endpoints tidak dapat dibaca |
| Stage 1 | 🟢🟡 HIJAU-SEMU-KUNING | Tetap 30/40 provisional; sepuluh bukti owner-environment belum diterima |
| Gate 10 | 🔵 TERKUNCI | 0/10; belum divalidasi |
| Stage 2–6 | 🔵 TERKUNCI | Menunggu Stage 1 40/40 dan izin eksplisit |
| APK final | 🔵 DITAHAN | Tetap hanya di Stage 6 |

## 2. Perubahan kode pada Batch 155

Commit ini hanya mengubah dua file di branch kerja:

1. `cloudflare/production-ingress/wrangler.jsonc` — `observability.enabled=false`.
2. `cloudflare/production-ingress/wrangler.node-test.mjs` — menambahkan tes agar konfigurasi Observability nonaktif dan tidak ada binding/secret yang tersisip ke manifest.

**Tidak ada deployment.** Perubahan ini tidak mengubah dua Worker yang sudah terpasang di akun Cloudflare. Tujuannya adalah mencegah Worker ingress baru mengirim log/trace sebelum ada persetujuan dan batas biaya yang terverifikasi. Observability hanya boleh diaktifkan kembali setelah kebutuhan, volume, retensi, dan konsekuensi billing disetujui.

## 3. Hasil CI exact HEAD

Run [#46844007302](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46844007302) menguji SHA `0304bb9fc13e27a256f474ac3fbfe29312737637`. Job `Test and Build` terminal SUCCESS, seluruh 45/45 langkah selesai.

Rincian hasil yang dibaca dari log job:

- Ingress proxy contract: 8/8.
- Ingress manifest: 3/3.
- Synthetic Worker proof: 38/38.
- Miniflare/workerd: 6/6. Pengujian mencakup handshake 101, frame dua arah, upstream close code/reason, dan koneksi baru setelah upstream restart.
- Durable Objects: 27/27.
- Frontend: 35 file / 347 tes lulus.
- Backend: 1.535 passed, 1 skipped, 6 warnings dalam 76,50 detik.
- Redis TLS fixture: validasi CA/hostname dan koneksi TLS.
- Redis container smoke: TLS-only listener, ACL, AOF data sesudah restart, penolakan akses tanpa autentikasi/password yang salah/perintah SET di luar ACL.
- Backend container smoke: health, reconnect, non-root UID/GID, volume ownership, SQLite integrity/restart persistence, dan HTTP rate-limit check.
- Dependency audit, frontend secret scan, build frontend, image scan dan upload laporan selesai.

Peringatan yang tetap terlihat pada log backend: deprecation WebSockets legacy/Uvicorn, Starlette TestClient/httpx, serta peringatan runtime Redis memory-overcommit pada container CI. Run terminal SUCCESS tidak menghapus kebutuhan pembaruan kompatibilitas terencana. Hasil CI hanya berlaku untuk commit dan fixture yang diuji.

## 4. Enam jalur kerja paralel yang telah diperiksa

### A. CI, supply chain, dan container
🟢 **TERVERIFIKASI PADA RUN EXACT HEAD.**  
Semua 45 langkah job terminal SUCCESS. Frontend/backend tests, secret scans, dependency audit, container build, smoke, dan image scan selesai. CI menggunakan fixture; ini bukan bukti host produksi.

### B. Cloudflare ingress dan WebSocket transport
🟢 **KONTRAK TRANSPORT LOKAL TERVERIFIKASI.**  
`cloudflare/production-ingress/worker.mjs` adalah Worker proxy stateless yang:
- membatasi route ke `/health`, `/v1/auth/websocket-ticket`, dan `/ws/market-data`;
- mensyaratkan origin HTTPS publik yang valid;
- menolak credential pada query string dan request yang tidak sesuai;
- memblokir ingress loop dan menyaring header forwarding yang dapat dipalsukan;
- meneruskan WebSocket handshake serta response upstream.

Miniflare/workerd berhasil menguji handshake dan frame dua arah terhadap **service fixture sintetis**. Itu membuktikan jalur kode Worker di runtime workerd, bukan public WSS ke backend milik pemilik. Origin fixture tidak boleh dilaporkan sebagai market-data production.

### C. FastAPI, Redis publisher/gateway, ACK dan replay
🟢🟡 **KONTRAK KODE ADA; RUNTIME PEMILIK BELUM TERHUBUNG.**  
Backend memiliki Redis publisher/gateway runtime factory dengan validasi TLS, ACL, snapshot, receipt, dan checkpoint. Factory masih memerlukan callback owner untuk verifikasi snapshot/install; aplikasi tidak otomatis membuat callback atau mengaktifkan runtime tersebut.

- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` tetap dipertahankan.
- Redis CI fixture bukan Redis persisten milik pemilik.
- `ProviderDemandCoordinator` masih memakai adapter offline fixture; belum menjadi demand manager untuk provider produksi.
- Firebase sign-in, token expiry/revocation, entitlement dan Android ticket E2E belum dibuktikan pada konfigurasi tanpa billing.

### D. Provider dan sumber data
🟢🟡 **PROVIDER LIVE TETAP NONAKTIF.**  
Konfigurasi production menolak Databento credentials/live access di bawah kebijakan ZERO MONEY. Belum ada provider live lain yang sudah diverifikasi sekaligus memiliki hak penggunaan yang sesuai dan biaya berkelanjutan nol. Jangan mengaktifkan provider atau mengklaim live market feed. Batas proyek tetap chart edukasi/paper simulation; tidak ada broker execution, trading signal, atau pengembangan Scanner Pair pada Stage 1.

### E. Cloudflare account, origin dan biaya
🟢🟡 **ZERO COST BELUM DAPAT DISERTIFIKASI.** Pemeriksaan API read-only terbaru:

- Worker scripts: `dezzta-chart-runner-relay` dan `dezzta-chart-wss-lifetime-probe` — total 2.
- Default account `usage_model=standard`; kedua Worker juga melaporkan `usage_model=standard`.
- `dezzta-chart-runner-relay`: Observability aktif, invocation logs aktif, sampling 100%, `persist=false`; traces nonaktif.
- Named Cloudflare Tunnels: 0.
- DNS zones: 0.
- Worker `dezzta-chart-production-ingress`: belum ada pada daftar Worker terpasang.
- Billing profile/history: HTTP 403 karena koneksi tidak memiliki scope `billing:read`.

Dokumentasi resmi menyatakan Standard usage model tersedia untuk Workers Paid dan Workers Paid mempunyai minimum USD 5 per account per bulan. Ini **indikasi kuat yang wajib direkonsiliasi**, bukan bukti invoice atau status subscription aktual. Jangan mengklaim akun gratis ataupun sudah ditagih sebelum dashboard/invoice terbukti.

Sumber resmi:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/billing/understand/usage-based-billing/

Tidak ada Worker baru dideploy, tidak ada paket/usage model diubah, tidak ada domain dibeli, dan tidak ada billing setting yang disentuh.

### F. Android, APK dan operasi pemilik
🟢🟡 **PIPELINE REPOSITORY ADA; UJI FISIK TERBARU BELUM ADA.**  
CI memeriksa read-only Android host preflight dan immutable preview publisher. Itu bukan uji WebView pada perangkat pemilik. Tidak ada APK final yang dibuat/dikirim pada Batch 155. APK final tetap Stage 6. Tidak ada perintah terminal yang diminta dari pemilik.

## 5. Mengapa WebSocket belum dapat disebut 100%

Implementasi transport dan tes runtime lokal sudah ada, tetapi penerimaan produksi mensyaratkan bukti eksternal yang berbeda:

1. Origin HTTPS publik milik pemilik dan Worker ingress yang benar-benar dideploy.
2. WSS handshake dari origin nyata, bukan service fixture.
3. Firebase live ticket, expiry/revocation dan entitlement denial.
4. Redis owner-host dengan TLS CA/hostname, ACL, persistence, restart dan recovery.
5. Snapshot transfer, signed receipt dan durable per-gateway ACK.
6. Android WebView foreground/background, network switch, reconnect, resnapshot dan proses restart.
7. Pengukuran resource/kuota pada konfigurasi yang telah dipastikan tidak menimbulkan biaya.

Worker ingress memerlukan `PRODUCTION_ORIGIN_URL`. Saat ini tidak ada named Tunnel atau DNS zone, dan Worker ingress belum terpasang. Mengisi origin contoh atau mengarahkan ke fixture tidak akan menutup syarat ini.

## 6. Stage 1 acceptance ledger

Skor **tidak berubah: 30/40 provisional (75%)**. CI dan dokumentasi tidak menambah poin owner acceptance.

Kriteria yang masih terbuka:

| Kriteria | Bukti owner yang masih diperlukan | Status |
|---:|---|---|
| 8 | Secret injection, permission, rotation dan pemeriksaan log/build pada host nyata | 🟢🟡 |
| 20 | Firebase sign-in, expiry/revocation, entitlement denial dan Android/web reconnect tanpa billing | 🟢🟡 |
| 25 | Redis TLS/ACL/private bind/persistence/restart pada hardware pemilik | 🟢🟡 |
| 30 | Restore database aplikasi ke target baru dan readback data aplikasi | 🟢🟡 |
| 31 | Encrypted off-host backup, key custody terpisah dan restore drill | 🟢🟡 |
| 34 | Persistent volume, permission, restart, disk pressure dan recovery | 🟢🟡 |
| 35 | Backend di host pemilik, HTTPS health, startup dan secret injection | 🟢🟡 |
| 36 | Public WSS, Firebase authorization, browser dan Android E2E | 🟢🟡 |
| 38 | Metrics/log retention, access control, disk budget, dashboard dan alert | 🟢🟡 |
| 39 | Alert lokal tanpa biaya, incident owner, acknowledgement dan recovery drill | 🟢🟡 |

**Gate 10: 0/10 dan terkunci.** Stage 2–6 belum dimulai/diotorisasi. Setelah Stage 1 mencapai 40/40, tetap menunggu izin eksplisit sebelum Gate 10 dan Stage 2.

## 7. Deadline dan kontrol biaya

Dari 2 Desember ke 24 Desember tersisa **22 hari kalender**. Tenggat mencakup Stage 1–6 dan APK final. Dengan sepuluh bukti owner-environment belum diterima, origin produksi belum tersedia, dan billing scope belum terbaca, tanggal 24 Desember adalah target agresif, bukan hasil yang bisa dijamin sekarang.

Kontrol yang tetap berlaku:
- `main` tidak diubah.
- PR #18 tetap OPEN/unmerged.
- Tidak ada merge, rebase, retarget, force-push atau perubahan base tanpa izin.
- Tidak ada deployment Vercel untuk tes.
- Tidak ada Cloudflare resource mutation atau deployment.
- Interval 10 menit tetap dibatalkan.
- Tidak ada layanan berbayar, domain berbayar, provider data berbayar, atau billing upgrade.
- Observability pada manifest ingress baru nonaktif.
- ACK tetap disabled dan provider live tetap nonaktif.
- Tidak ada indikator/Scanner Pair pada Stage 1.
- APK final tetap Stage 6.

## 8. Urutan kerja Stage 1 berikutnya

1. Menyelesaikan audit keamanan Worker proxy dan validasi manifest; jangan deploy sebelum billing/origin terverifikasi.
2. Melengkapi callback snapshot verifier/installer dan bukti source/gateway runtime pada arsitektur owner-host tanpa layanan berbayar.
3. Memeriksa integrasi ProviderDemandCoordinator tanpa mengaktifkan provider live atau market-data feed.
4. Menutup identity/ticket/revocation contract tests dan menyiapkan paket bukti Firebase tanpa billing.
5. Menyusun prosedur restore/backup/volume/alert yang dapat diuji dari perangkat Android pemilik tanpa perintah PC.
6. Mengumpulkan bukti fisik untuk sepuluh kriteria Stage 1; setelah 40/40, menunggu otorisasi Gate 10.

**Kesimpulan:** exact-head CI dan kontrak WebSocket lokal berstatus hijau. Production WSS, Stage 1, Gate 10, dan keseluruhan aplikasi belum selesai. Status hijau tidak akan diberikan untuk bukti yang belum ada.
