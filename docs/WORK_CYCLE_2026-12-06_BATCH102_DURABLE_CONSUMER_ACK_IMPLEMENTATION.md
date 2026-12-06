# DEZZTA CHART — Batch 102: Durable WebSocket Consumer ACK v1

**Tanggal:** 6 Desember 2026 (Asia/Jakarta)  
**Tenggat proyek:** 24 Desember 2026 — 18 hari kalender tersisa  
**Branch:** `phase-2/market-data-foundation`  
**Checkpoint dasar:** `aab78191453f967b1f59511b5b473a79c2eb846e`  
**Kode implementasi yang diuji:** `de50048704c37b5de3eeeebe054ec8e3267348dd`  
**Test-fixture timestamp follow-up:** `5bfd6345d012a0a496f1ad534f5dadae96d1acf3`  
**Disconnect cleanup ordering fix:** `de50048704c37b5de3eeeebe054ec8e3267348dd`  
**Kebijakan:** ZERO COST; tidak ada deployment, Workers Paid, layanan berbayar, billing mutation, provider berbayar, scanner implementation, atau APK final release.

## 1. Kesimpulan batch

Batch ini mengubah ACK konsumen WebSocket dari fitur yang sengaja belum diiklankan menjadi implementasi protokol v1 pada jalur FastAPI. Implementasi mencakup receipt SQLite per koneksi, ikatan ke principal hash, series hash, stream generation, sequence, digest, dan cursor global; ACK kumulatif dan duplikat idempoten; lease 90 detik yang diperbarui heartbeat; ledger delivery di server; serta fencing receipt yang tertinggal saat batas retensi SQLite maju.

**Penting:** implementasi source sudah masuk branch, tetapi status produksi belum boleh dinyatakan 100% sebelum seluruh CI pada exact head terbaru selesai dan pemeriksaan retensi jalur Redis replica diselesaikan. CI yang sempat berjalan pada commit sebelumnya dibatalkan oleh push lanjutan; jangan menganggapnya sebagai bukti final untuk exact head terbaru.

## 2. Enam workstream yang dikerjakan

### A. Research & evidence mining
- Membandingkan protokol ACK yang sudah tersedia di frontend dengan receive loop FastAPI.
- Mengonfirmasi frontend sebelumnya hanya mengirim ACK jika server mengiklankan `consumerAckProtocolVersion: 1`.
- Mengonfirmasi server sebelumnya belum mengiklankan ACK dan menolak frame ACK sebagai pesan kontrol yang tidak didukung.
- Menelusuri batas antara cursor global outbox, sequence per stream, event digest, snapshot, replay, dan generation.
- Memisahkan consumer ACK dari source-publisher relay checkpoint; keduanya bukan consumer yang sama.

### B. Architecture & logic implementation
File yang diubah:
- `backend/app/ohlcv_store.py`
- `backend/app/main.py`
- `src/services/ohlcvWebSocketClient.ts`

Perubahan:
1. Menambahkan tabel `ohlcv_consumer_ack_receipts` dan indeks expiry.
2. Menambahkan operasi register, commit, refresh, release, dan read receipt.
3. Receipt menyimpan connection ID, principal hash, series hash, stream ID, last sequence, last digest, last global cursor, expiry, dan updated timestamp.
4. Server baru mengiklankan ACK protocol v1 dan mendaftarkan receipt sebelum mengirim snapshot/replay.
5. Server mencatat setiap replay/live event yang benar-benar akan dikirim ke socket ke dalam delivery ledger.
6. ACK diterima hanya bila sequence pernah dikirim, digest cocok, dan seluruh sequence sejak ACK terakhir tersedia secara berurutan.
7. Receipt di-commit atomik dalam SQLite. ACK duplikat dengan sequence/digest/cursor yang sama bersifat idempoten.
8. Heartbeat memperbarui lease. Receipt yang sudah kedaluwarsa atau ter-fence tidak dapat dihidupkan kembali.
9. Frontend sekarang memvalidasi `committedSequence` dan `committedCursor` secara terpisah; cursor global tidak lagi disalahartikan sebagai sequence stream.
10. Pada replay, ACK final membawa replay end cursor setelah seluruh replay diterima; untuk replay kosong, receipt mulai dari replay end cursor.
11. Batas delivery ledger adalah 10.256 event, yakni 10.000 replay maksimum ditambah 256 slot untuk live handoff.

### C. Adversarial / red-team audit
Validasi yang diterapkan:
- ACK sebelum event dikirim → ditolak.
- Sequence yang tidak ada pada delivery ledger → ditolak.
- Digest tidak cocok → ditolak.
- Sequence menurun → ditolak.
- ACK kumulatif dengan sequence gap → ditolak.
- Principal, series, stream generation atau lease tidak cocok → receipt ditolak.
- Receipt melewati retention floor → consumer di-fence dan harus reconnect/resnapshot.
- Receipt store tidak tersedia → koneksi ditutup; server tidak diam-diam downgrade ke ACK palsu.
- Duplicate ACK dengan nilai identik → diterima sebagai duplicate; duplicate dengan digest/cursor berbeda → ditolak.

### D. Quantitative cost & quota
- Lease receipt: 90 detik.
- Client heartbeat default sebelumnya: 20 detik; dengan lease 90 detik tersedia ruang untuk beberapa siklus heartbeat yang terlambat.
- ACK dikirim secara coalesced oleh frontend, bukan satu ACK untuk setiap event.
- Delivery ledger dibatasi 10.256 event per koneksi.
- SQLite memakai file database yang sudah dipakai aplikasi; tidak ada database/provider/host baru yang ditambahkan.
- Tidak ada deployment Cloudflare atau Vercel. Tidak ada kuota layanan cloud yang digunakan oleh perubahan source ini.

### E. Failure-mode / edge-case stress design
| Skenario | Perilaku yang diwajibkan |
|---|---|
| ACK datang sebelum delivery | Tolak dan tutup koneksi |
| Digest salah | Tolak; tidak ada receipt commit |
| Sequence gap | Tolak ACK kumulatif |
| ACK duplikat identik | Idempoten |
| ACK duplikat dengan cursor/digest berbeda | Tolak |
| Receipt kedaluwarsa | Heartbeat/ACK tidak dapat menghidupkan kembali |
| Retention floor melewati receipt | Receipt dihapus/fenced; reconnect dan snapshot |
| Replay 0 event | Receipt dimulai pada replay end cursor |
| Replay event + live handoff | Sequence replay dan live tetap berurutan |
| Receipt storage tidak tersedia | Fail closed, bukan downgrade diam-diam |
| Process restart | Receipt aktif yang belum dilepas tetap memiliki expiry; koneksi lama harus membangun session baru |

### F. Step-by-step execution blueprint
1. Selesaikan CI exact-head setelah semua source/test commit berhenti berubah.
2. Perbaiki setiap temuan test atau CodeQL berdasarkan log spesifik, bukan menambah retry tanpa diagnosis.
3. Tambahkan integrasi ACK receipt untuk jalur Redis replica/replay dan tentukan bagaimana retensi Redis menanggapi consumer ACK atau lease expiry.
4. Uji replay/live race, multi-client, reconnect, process restart, stale receipt, cursor floor, dan queue overflow.
5. Audit runtime composition: source publisher, replica gateway, Redis TLS/ACL, snapshot, checkpoint, dan deployment entrypoint.
6. Audit feed recurring-$0 beserta izin display/redistribution, host, kuota, dan billing sebelum ada deployment.
7. Setelah seluruh Stage 1 acceptance evidence tersedia, baru validasi Gate 10.

## 3. Perbandingan opsi

| Opsi | Kelebihan | Kekurangan | Risiko / 25 | Kesulitan | Kondisi terbaik |
|---|---|---|---:|---|---|
| A. ACK receipt SQLite + server delivery ledger (dipilih untuk langkah ini) | Durable, transaksi atomik, cocok dengan source FastAPI yang sudah ada, tidak menambah vendor | Retention Redis replica masih perlu integrasi terpisah | 10 | Tinggi | Sesi konsumen perlu receipt persisten dan batas retensi lokal |
| B. Redis Streams consumer group untuk ACK | Consumer offset dan pending entry native Redis | Perlu desain group per-series/consumer, TTL, reclaim, dan biaya memori; tidak identik dengan receipt global SQLite | 14 | Tinggi | Redis adalah replay source utama dan kapasitas/retensinya terukur |
| C. ACK hanya di memori | Implementasi cepat | Hilang saat restart, tidak cukup untuk retention/fencing, mudah salah menganggap delivery committed | 20 | Rendah | Hanya demo lokal non-produksi |

**Pemenang sementara:** Opsi A untuk receipt server dan ledger delivery. Ini bukan klaim bahwa seluruh retention Redis sudah tertutup; Opsi B masih harus dinilai untuk jalur replica.

## 4. Temuan yang belum tertutup

1. **Redis replica retention:** receipt SQLite pada gateway tidak otomatis mengontrol trimming/expiry Redis Stream. Ini adalah celah integrasi yang tersisa.
2. **Source publisher checkpoint:** harus tetap terpisah dari ACK browser. Retensi source outbox tidak boleh menganggap ACK browser sebagai bukti bahwa relay telah mereplikasi event.
3. **Public production WSS:** belum ada endpoint publik yang diuji.
4. **Provider recurring-$0 dan data rights:** belum ada provider yang lolos bukti akses gratis berkelanjutan dan izin redistribusi/display.
5. **Firebase project E2E:** token lokal/test bukan bukti end-to-end proyek Firebase aktif.
6. **Android lifecycle:** belum ada hasil uji aplikasi pada perangkat target.
7. **Cloudflare billing/quota readback:** belum dilakukan dan tidak ada resource yang di-deploy.

## 5. CI dan bukti

Run exact source commit `de50048704c37b5de3eeeebe054ec8e3267348dd`:
- Full Git History Secret Audit — SUCCESS, run `47606417785`.
- OCI ARM64 build dan container smoke test — SUCCESS, run `47606417731`.
- CodeQL JavaScript/TypeScript dan Python — SUCCESS, run `47606417743`.
- Automated Tests — SUCCESS, run `47606417845`.
- Automated Tests summary: **1.441 passed, 1 skipped, 6 warnings**; backend/frontend/build suite selesai.
- Coverage yang relevan: ACK undelivered ditolak, ACK valid committed, duplicate identik idempoten, receipt SQLite durable, session/generation binding, retention fencing, multi-client disconnect isolation, dan pending provider-demand release recovery.

Sebelum commit `de500487...`, CI sempat mengungkap jalur ACK yang jatuh ke handler ticket-renewal serta urutan cleanup yang menunda unsubscribe. Kode diperbaiki: ACK dipisahkan dari ticket renewal; unsubscribe dan provider-demand release dilakukan sebelum operasi receipt SQLite. Exact source commit di atas kemudian melewati seluruh workflow. Enam warning tercatat; tidak ada yang menggagalkan test atau workflow.
## 6. Status yang jujur

| Komponen | Status |
|---|---|
| Consumer ACK receipt SQLite | 🟢 Source + exact-head CI SUCCESS; runtime topology still needs proof |
| Server ACK v1 negotiation | 🟢 Source + exact-head CI SUCCESS |
| Delivered-event ledger + digest/sequence validation | 🟢 Source + exact-head CI SUCCESS |
| Client ACK cursor/sequence validation | 🟢 Source + exact-head CI SUCCESS |
| Local SQLite outbox receipt fencing | 🟢 Implemented + exact-head tests SUCCESS |
| Redis replica retention tied to consumer ACK | 🟡 Belum ditutup; reconnect/resnapshot fallback remains the safety path |
| Source relay checkpoint separation | 🟢 Preserved as a separate mechanism in design |
| Workers Paid / paid services / deployments | 🟢 Tidak diaktifkan oleh batch ini |
| Public production WSS | 🟡 Belum dibuktikan |
| Approved recurring-$0 market feed | 🟡 Belum ditemukan/diterima |
| Firebase live E2E | 🟡 Belum dibuktikan |
| Android device lifecycle | 🟡 Belum dibuktikan |
| WebSocket Production 100% | ⛔ Belum diterima |
| Gate 10 | ⛔ Belum divalidasi |
| Stage 2–6 | ⛔ Belum dimulai |
| Scanner Pair | ⛔ Tetap ditunda |

## 7. Zero-cost change-control

- Tidak ada Worker deployment.
- Tidak ada Vercel deployment.
- Tidak ada Workers Paid.
- Tidak ada layanan berbayar, trial-to-paid, atau provider berbayar.
- Tidak ada billing mutation.
- Tidak ada alert.
- Tidak ada scanner implementation.
- Tidak ada final APK release.
- WebSocket Server dan Seconds Timeframes tetap independen dan default OFF.

**Kesimpulan:** ACK v1 kini memiliki implementasi server/client dan receipt SQLite yang nyata di source. Batch ini memperkecil gap WebSocket Production, tetapi tidak menutup seluruh Stage 1. Langkah berikutnya adalah exact-head CI dan integrasi retensi Redis replica; Gate 10 tetap terkunci sampai seluruh bukti produksi tersedia.
