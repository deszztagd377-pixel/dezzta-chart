# DEZZTA CHART — Stage Status & Engineering Evidence
**Tanggal pencatatan:** 30 November 2026 (UTC)  
**Target proyek:** 24 Desember 2026  
**Sisa waktu kalender:** 24 hari  
**Branch aktif:** `work/batch134-websocket-evidence-reconciliation`  
**HEAD saat pencatatan:** `393cf513af4aa1a69ace8366578867e97d7ed41a`  
**PR terkait:** #18 — OPEN, belum di-merge

Dokumen ini adalah catatan status tahap dan bukti engineering. Dokumen ini bukan instruksi merge, bukan persetujuan deployment, dan bukan perubahan target penerimaan.

## 1. Ringkasan status

| Area | Status | Bukti | Batas klaim |
|---|---|---|---|
| GitHub Actions CI #2889 | 🟢 HIJAU | Run #2889 selesai SUCCESS, 44/44 langkah, SHA sama dengan HEAD | Membuktikan workflow pada commit ini, bukan penerimaan produksi |
| FastAPI WebSocket POC test suite | 🟢 HIJAU | 13/13 unittest lulus pada job CI | Belum membuktikan koneksi publik bertahan 270 detik |
| POC message/session isolation | 🟢 HIJAU | Pengujian koneksi bersamaan, session ID berbeda, sequence independen | Berlaku untuk test runtime FastAPI |
| POC payload boundaries | 🟢 HIJAU | ID 64 karakter diterima; 65 ditolak; payload JSON non-object ditolak | Tidak menggantikan fuzz/load test |
| Backend container + Redis smoke | 🟢 HIJAU | Langkah smoke test container, shared Redis guard, dan persistent volume lulus | Fixture CI, bukan Redis milik lingkungan produksi |
| Cloudflare Worker/DO local proof | 🟢 HIJAU | Langkah pengujian Worker pada pinned local workerd dan suite proof lulus | Bukan bukti public WSS atau namespace produksi |
| POC public 270-second runtime | 🟢🟡 HIJAU-SEMU-KUNING | Batas konfigurasi 270 detik diuji; pengukuran sesi publik independen belum tersedia | POC belum 100% |
| Cloudflare public ingress | 🟢🟡 HIJAU-SEMU-KUNING | Arsitektur dan proof lokal tersedia | DNS/Tunnel/DO owner environment belum diterima sebagai produksi |
| Redis/ACK production durability | 🟢🟡 HIJAU-SEMU-KUNING | Kode, kontrak, fixture, dan smoke test tersedia | Owner Redis TLS/ACL/persistence/restore belum dibuktikan |
| Android WebSocket lifecycle acceptance | 🟢🟡 HIJAU-SEMU-KUNING | Client source dan test suite tersedia | Belum ada penerimaan perangkat Android fisik |
| APK debug pipeline | 🟢 HIJAU | Workflow debug/preview tersedia | Bukan APK final release |
| APK final release | DITAHAN — STAGE 6 | Tidak ada final release dibuat | Hanya dikerjakan pada Stage 6 |

## 2. Perubahan kode Batch 135

Commit: `393cf513af4aa1a69ace8366578867e97d7ed41a`  
Pesan commit: `test(ws-poc): cover concurrent session isolation and payload boundaries`

File yang berubah:
- `poc/vercel_ws/test_poc.py`

Tiga pengujian tambahan:
1. Dua koneksi WebSocket bersamaan harus memiliki session ID berbeda dan sequence masing-masing dimulai dari 1.
2. Message ID sepanjang 64 karakter diterima; 65 karakter ditolak dengan close code 1003.
3. Payload JSON non-object (`null`, array, string, angka) ditolak dengan close code 1003.

### Hasil CI

- Run: [GitHub Actions #2889](https://github.com/deszztagd377-pixel/dezzta-chart/actions/runs/46437151574)
- SHA: `393cf513af4aa1a69ace8366578867e97d7ed41a`
- Kesimpulan: **SUCCESS**
- Job: **44/44 langkah selesai**
- Log POC: **13 tests**, selesai dalam 0.077 detik, hasil `OK`.

## 3. Lima jalur engineering yang diperiksa

### Jalur A — FastAPI POC
- Ping/pong correlation.
- Session identity.
- Rate limiting.
- Idle timeout.
- Binary frame rejection.
- Payload size and shape validation.
- Bounded 270-second probe configuration.
- POC suite: 13 tests lulus.

**Status:** 🟢 untuk source dan automated test. 🟢🟡 untuk runtime publik 270 detik.

### Jalur B — WebSocket client
- Source client dan lifecycle test diperiksa.
- Reconnect, close, heartbeat, dan ACK perlu tetap diuji terhadap server publik yang benar-benar aktif.
- Test frontend tidak dianggap sebagai pengganti uji Android fisik.

**Status:** 🟢🟡 — implementasi dan test tersedia; penerimaan perangkat belum lengkap.

### Jalur C — Cloudflare
- Cloudflare tetap target ingress utama.
- Worker/DO proof diuji dalam runtime lokal yang dipatok.
- Inventaris sebelumnya mencatat Worker yang sudah ada, tetapi belum ada bukti owner production namespace, Tunnel, dan DNS zone yang dibutuhkan untuk penerimaan public WSS.
- Tidak ada resource Cloudflare yang dibuat atau diubah pada batch ini.

**Status:** 🟢 untuk local proof; 🟢🟡 untuk public production ingress.

### Jalur D — Redis, ACK, dan durability
- Backend container berhasil dibangun.
- Smoke test menggunakan shared Redis guard dan persistent volume lulus.
- Dependency audit dan image scan pada workflow lulus.
- Hasil fixture CI tidak boleh disebut sebagai bukti Redis production milik pemilik aplikasi.
- Penerimaan produksi masih memerlukan bukti TLS/ACL, restart persistence, reconnect, replay, dan restore.

**Status:** 🟢 untuk CI; 🟢🟡 untuk owner production acceptance.

### Jalur E — Android dan APK
- Workflow Android debug/preview tersedia.
- APK final tidak dibuat.
- Tidak ada permintaan untuk menjalankan perintah terminal pada perangkat pemilik.
- Uji lifecycle fisik (background/foreground, jaringan terputus, proses dihentikan, reconnect, dan state recovery) tetap menjadi acceptance Stage 6.

**Status:** 🟢 untuk pipeline debug; 🟢🟡 untuk perangkat fisik; final release tetap Stage 6.

## 4. Status tahap dan gerbang

### Stage 1 — Foundation / Security / Data Integrity

- Posisi terakhir yang disahkan dalam checkpoint: **30/40 kriteria (75%) provisional**.
- 10 kriteria masih memerlukan bukti penerimaan.
- Penambahan tiga POC tests pada Batch 135 tidak otomatis menambah skor Stage 1 karena belum mengubah bukti kriteria Stage 1 yang belum terpenuhi.
- Stage 1 belum boleh dinyatakan 40/40.

**Status:** 🟢🟡 — 30 kriteria sudah tercatat; 10 kriteria menunggu bukti.

### Gate 10
- Belum divalidasi.
- Validasi dilakukan setelah Stage 1 mencapai 40/40 dan persetujuan pemilik proyek.

**Status:** TERTUTUP — menunggu Stage 1 40/40.

### Stage 2–5
- Belum dibuka.
- Pengembangan indikator tetap ditahan sesuai urutan tahap.

### Stage 6
- APK final release, signing, checksum, dan release acceptance hanya dikerjakan di Stage 6.
- Tidak ada final APK pada Batch 135.

## 5. POC 100% dan WebSocket production 100% — definisi penerimaan

POC hanya dapat dinyatakan 100% setelah seluruh hal berikut dibuktikan:
- Semua automated protocol tests lulus.
- Endpoint publik dapat diakses dari luar lingkungan CI.
- Sesi WebSocket publik bertahan sesuai target pengujian 270 detik.
- Heartbeat, ping/pong, idle timeout, close code, dan reconnect terukur.
- Hasil uji dapat dikaitkan dengan versi deployment dan commit yang sama.
- Tidak menggunakan deployment berulang yang menghabiskan kuota hanya untuk mengulang tes.

WebSocket production hanya dapat dinyatakan 100% setelah:
- Public WSS ingress Cloudflare tersedia dan tervalidasi.
- Authentication/ticket/entitlement diuji end-to-end pada environment pemilik.
- Redis TLS/ACL, persistence, reconnect, ACK, replay, dan restore tervalidasi.
- Load, backpressure, quota, dan observability diuji.
- Android lifecycle acceptance selesai.
- Tidak ada jalur sintetis yang disamarkan sebagai data produksi.

## 6. Biaya dan perubahan infrastruktur

Pada Batch 135:
- Tidak ada deployment Vercel baru.
- Tidak ada upgrade paket.
- Tidak ada resource Cloudflare baru.
- Tidak ada perubahan DNS atau Tunnel.
- Tidak ada aktivasi production ACK.
- Tidak ada merge PR.
- Tidak ada perubahan ke branch `main`.

**Catatan biaya:** zero-cost adalah batas anggaran, bukan jaminan kapasitas tanpa batas. Free-tier memiliki kuota; setiap jalur WebSocket harus memiliki budget request, CPU, storage/write, dan koneksi sebelum public activation. Jika proyeksi melewati kuota gratis, desain harus melakukan batching, coalescing, backpressure, atau membatasi concurrency sebelum aktivasi.

## 7. Urutan kerja berikutnya

1. Selesaikan bukti runtime publik POC tanpa deployment Vercel tambahan.
2. Selesaikan adapter/protokol WebSocket Cloudflare dan validasi auth/ticket pada environment yang tersedia.
3. Selesaikan penerimaan Redis/ACK/replay dan perhitungan kuota berbasis beban terukur.
4. Lengkapi bukti Stage 1 sampai 40/40.
5. Minta persetujuan pemilik proyek untuk validasi Gate 10.
6. Setelah Gate 10 tervalidasi, lanjut Stage 2–5 sesuai urutan.
7. Stage 6: final APK dan release acceptance.

## 8. Batas perubahan yang tetap berlaku

- PR #18 tetap OPEN dan tidak di-merge.
- Branch `main` tidak diubah.
- Tidak ada deployment produksi.
- Tidak ada resource berbayar.
- Tidak ada aktivasi public ACK.
- Tidak ada pengembangan indikator pada Stage 1.
- Tidak ada APK final sebelum Stage 6.
- Interval 10 menit tetap dibatalkan.

---
Dokumen ini mencatat hasil dan batas bukti per 30 November 2026. Status harus diperbarui hanya setelah bukti baru benar-benar tersedia.
