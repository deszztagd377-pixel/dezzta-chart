# DEZZTA CHART — Stage Status Batch 154: Exact-Head CI, WebSocket and Cloudflare Cost Audit

**Tanggal:** 2 Desember 2026  
**Branch:** `work/batch134-websocket-evidence-reconciliation`  
**PR:** [#18 — OPEN, belum di-merge](https://github.com/deszztagd377-pixel/dezzta-chart/pull/18)  
**HEAD kode yang diuji:** `a74e1fde69be4b14bec9ac607c64e79e67549992`  
**CI exact HEAD:** [Automated Tests #46827945781](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46827945781)  
**Tenggat:** 24 Desember 2026 — 22 hari kalender tersisa.

## 1. Ringkasan status

| Area | Status | Bukti dan batas |
|---|---|---|
| CI exact HEAD | 🟢 HIJAU | Run #46827945781 terminal SUCCESS; job Test and Build seluruh 45/45 langkah selesai |
| Ingress contract | 🟢 HIJAU | 8/8 tes kontrak |
| Ingress manifest | 🟢 HIJAU | 3/3 tes konfigurasi |
| Cloudflare workerd | 🟢 HIJAU | 6/6 runtime test, termasuk handshake, bidirectional frames, close propagation dan reconnect |
| Durable Objects | 🟢 HIJAU | 27/27 tes runtime |
| Frontend | 🟢 HIJAU | 35 file, 347 tes lulus; build selesai |
| Backend | 🟢 HIJAU | 1.535 lulus, 1 dilewati, 6 warning |
| Redis TLS/AOF fixture | 🟢 HIJAU | CA/hostname fixture lulus; AOF/ACL/TLS bertahan setelah container restart |
| Dependency/security scan | 🟢 HIJAU | Audit dependensi tanpa temuan yang dilaporkan; Trivy HIGH/CRITICAL dan secret pada target CI bernilai 0 |
| WebSocket source/protocol | 🟢 HIJAU | Source contract dan runtime lokal teruji; bukan bukti origin publik |
| WebSocket production acceptance | 🟢🟡 HIJAU-SEMU-KUNING | Belum ada public origin/WSS, Firebase live E2E, owner Redis, provider live, atau Android E2E |
| ZERO COST Cloudflare | 🟢🟡 HIJAU-SEMU-KUNING | Dua Worker menunjukkan usage_model standard; billing API tidak dapat dibaca |
| Stage 1 | 🟢🟡 HIJAU-SEMU-KUNING | 30/40 provisional; 10 kriteria owner-environment masih terbuka |
| Gate 10 | 🔵 TERKUNCI | 0/10; belum boleh divalidasi |
| Stage 2–6 | 🔵 TERKUNCI | Belum diotorisasi sesuai urutan gate |
| APK final | 🔵 DITAHAN | Hanya Stage 6 |

## 2. Bukti CI exact HEAD

Run #46827945781 menguji commit `a74e1fde69be4b14bec9ac607c64e79e67549992`.

Pemeriksaan langsung terhadap job dan log menunjukkan:
- Job `Test and Build`: terminal SUCCESS.
- Semua 45 langkah job selesai.
- Ingress contract: 8/8; manifest: 3/3.
- Synthetic Worker proof: 38/38.
- Miniflare/workerd: 6/6. Test kelima menjalankan handshake WebSocket, frame dua arah, close code/reason dari upstream, lalu koneksi baru setelah upstream close.
- Durable Objects: 27/27.
- Frontend: 35 file / 347 tes lulus.
- Backend: 1.535 passed, 1 skipped, 6 warnings dalam 69,70 detik.
- Redis TLS fixture menguji CA dan hostname; Redis AOF/ACL/TLS smoke membuktikan nilai canary tetap tersedia setelah container restart.
- Frontend dan backend dependency audit selesai; laporan audit dependency sementara mencatat 0 total / 0 HIGH / 0 CRITICAL.
- Trivy 0.76.2 memindai target image backend CI pada tingkat HIGH/CRITICAL; laporan JSON yang diperiksa mencatat 0 temuan pada severity tersebut dan 0 secret findings.

Peringatan yang tetap tercatat:
- ReactDOMTestUtils.act deprecated.
- Starlette TestClient/httpx deprecated.
- WebSockets legacy/Uvicorn deprecated.
- Redis container memberi peringatan memory overcommit.
Peringatan tersebut tidak mengubah kesimpulan CI terminal, tetapi tetap perlu ditangani melalui pembaruan terencana dan tes kompatibilitas, bukan upgrade acak.

Referensi: [run #46827945781](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46827945781), [commit a74e1fde](https://github.com/deszztagd377-pixel/dezzta-chart/commit/a74e1fde69be4b14bec9ac607c64e79e67549992).

## 3. Lima jalur engineering

### A. CI, supply-chain dan container
🟢 **TERVERIFIKASI PADA CI.**  
Exact-head CI selesai. Log diperiksa untuk test count, Redis fixture, backend suite, audit dependency dan container smoke. Hasil hanya berlaku untuk commit dan target yang diuji.

### B. Cloudflare ingress dan transport
🟢 **KONTRAK LOKAL TERVERIFIKASI.**  
Worker `cloudflare/production-ingress/worker.mjs`:
- hanya membuka `/health`, `/v1/auth/websocket-ticket`, dan `/ws/market-data`;
- memerlukan HTTPS origin yang dikonfigurasi;
- menolak credential pada query string, method/route yang tidak diizinkan, dan loop ke origin;
- menyaring header forwarding yang dapat dipalsukan;
- mem-proxy WebSocket melalui `fetch` dan meneruskan response upstream.

Miniflare/workerd menguji handshake, frame dua arah, upstream close code/reason `1012`, dan koneksi baru setelah upstream close. Miniflare melaporkan `wasClean=false` untuk upstream-initiated service-bound close; ini bukan bukti clean close pada browser publik atau Android.

### C. Backend identity, ticket, ACK dan replay
🟢 **KONTRAK KODE/TEST TERSEDIA.**  
FastAPI memuat pemeriksaan identity, entitlement, ticket, lease, replay dan durable ACK receipt. Namun:
- `WEBSOCKET_CONSUMER_ACK_ENABLED=false` tetap dipertahankan;
- Redis publisher/gateway OHLCV belum diikat ke startup aplikasi;
- fixture Redis CI bukan bukti host Redis milik pemilik;
- Firebase revocation/entitlement pada proyek Firebase pemilik belum diuji live.

### D. Provider dan lifecycle stream
🟢🟡 **FONDASI ADA, LIVE INGEST BELUM DITERIMA.**  
`ProviderDemandCoordinator` masih primitive offline dan belum terhubung ke `ProviderManager`. Live source membutuhkan konfigurasi kredensial/provider. Belum ada bukti sumber data yang sekaligus live, sah digunakan, dan memenuhi ZERO COST secara berkelanjutan. Pair ON/OFF tetap Stage 2 dan tidak dikerjakan pada Stage 1.

### E. Hosting, Cloudflare account dan biaya
🟢🟡 **BELUM BISA DISERTIFIKASI ZERO COST.**

Pemeriksaan Cloudflare read-only pada 2 Desember 2026:
- Worker scripts: `dezzta-chart-runner-relay` dan `dezzta-chart-wss-lifetime-probe`.
- Keduanya melaporkan `usage_model=standard`.
- Durable Object namespaces: 0.
- Named Tunnels: 0.
- DNS zones: 0.
- Billing profile/history dan subscription endpoints: HTTP 403 karena koneksi tidak memiliki scope `billing:read`.

Dokumentasi resmi menyebut Standard usage model tersedia untuk Workers Paid; Workers Paid mempunyai minimum charge USD 5/bulan per account. Temuan `standard` karena itu merupakan indikasi kuat bahwa status paket perlu dikonfirmasi, tetapi nominal tagihan aktual tidak dapat dibaca melalui koneksi ini. Jangan mengklaim akun sudah pasti gratis atau sudah pasti tertagih tanpa billing evidence.

Referensi:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/durable-objects/best-practices/websockets/
- https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/

Tidak ada resource Cloudflare dibuat/diubah, tidak ada Worker dideploy, tidak ada paket/payment method diubah, dan tidak ada deployment Vercel baru. `vercel.json` menonaktifkan deployment untuk branch kerja ini.

## 4. Stage 1 acceptance ledger

Stage 1 tetap **30/40 provisional (75%)**. Sepuluh kriteria owner-environment yang belum diterima:
1. Secret injection dan rotation pada target environment.
2. Firebase authentication, revocation dan entitlement E2E.
3. Redis TLS/ACL/persistence/recovery pada host target.
4. Database restore dan integrity pada target.
5. Encrypted off-host backup dan key custody.
6. Persistent volume dan restart recovery pada target.
7. HTTPS origin publik yang dikendalikan pemilik.
8. Public WSS browser dan Android E2E.
9. Monitoring, retention dan alert delivery.
10. Incident dan recovery drill.

CI lokal, synthetic fixtures, dan dokumentasi tidak menambah skor acceptance. Gate 10 tetap 0/10 dan terkunci. Stage 2–6 tidak dimulai sebelum Stage 1 40/40 dan otorisasi pemilik. Tidak ada pengembangan indikator atau Scanner Pair.

## 5. Arsitektur dan keputusan biaya

- Jangan menempatkan upstream provider WebSocket permanen di Durable Object dengan asumsi dapat hibernate. Dokumentasi Cloudflare menyebut outbound WebSocket tidak hibernate; setiap outbound connection hanya mencegah eviction maksimal 15 menit dan selama itu duration tetap berjalan.
- Worker ingress stateless yang mem-proxy ke origin HTTPS tetap kandidat arsitektur edge; origin publik dan provider ingress harus dibuktikan terpisah.
- FastAPI on Python Workers terdokumentasi untuk ASGI/HTTP, tetapi dokumentasi resmi yang diperiksa belum secara eksplisit menerima endpoint WebSocket FastAPI yang dipakai aplikasi ini. Wajib ada runtime proof dan audit dependensi sebelum pemilihan.
- Jangan deploy, membuat namespace, mengubah usage model, mengaktifkan billing, atau membeli domain untuk mengejar tenggat.
- Tidak ada janji zero-cost permanen sampai plan, quota, dan provider usage rights benar-benar terverifikasi.

## 6. Tenggat dan kontrol

22 hari kalender tersisa dari 2 Desember menuju 24 Desember 2026. Tenggat mencakup Stage 1–6 dan APK final, bukan hanya WebSocket atau Stage 1. Dengan sepuluh bukti owner-environment belum diterima dan infrastruktur produksi belum tersedia, tanggal selesai belum dapat dijanjikan secara jujur.

Kontrol yang dipertahankan:
- `main` tidak diubah.
- PR #18 tetap OPEN dan belum di-merge.
- Tidak ada merge, rebase, retarget, force-push, atau perubahan base tanpa otorisasi.
- Interval otomatis 10 menit tetap dibatalkan.
- Tidak ada deployment Vercel untuk validasi CI.
- Tidak ada resource Cloudflare atau biaya baru.
- ACK tetap disabled; provider live belum diaktifkan.
- Pair ON/OFF dan Scanner Pair tetap ditahan.
- APK final tetap Stage 6.

## 7. Urutan kerja berikutnya

1. Selesaikan audit runtime stateless ingress dan bukti exact-head; pertahankan test lokal sebagai bukti transport, bukan production acceptance.
2. Rekonsiliasi Firebase ticket/revocation, canonical series, Redis receipt/lease, replay dan restart recovery.
3. Selesaikan kepastian Workers Free/Paid melalui billing evidence sebelum deployment apa pun.
4. Tentukan origin dan data source yang memenuhi zero-cost, hak penggunaan, dan lifecycle tanpa mengubah kontrak keamanan.
5. Kumpulkan bukti owner-environment Stage 1; hanya setelah 40/40, minta otorisasi Gate 10.

**Kesimpulan:** source/test CI WebSocket berstatus hijau pada exact HEAD. Production WSS, Stage 1, Gate 10, dan seluruh aplikasi belum berstatus selesai.
