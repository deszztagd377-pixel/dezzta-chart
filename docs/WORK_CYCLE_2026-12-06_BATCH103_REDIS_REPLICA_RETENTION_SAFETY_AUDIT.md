# DEZZTA CHART — Batch 103: Redis Replica Retention Safety Audit

**Tanggal:** 6 Desember 2026 (Asia/Jakarta)  
**Branch:** `phase-2/market-data-foundation`  
**Baseline source teruji:** `de50048704c37b5de3eeeebe054ec8e3267348dd`  
**HEAD dokumentasi sebelum batch:** `56062f74143d81e4a0f268582573c06dca643228`  
**Kebijakan:** ZERO COST; read-only audit; tanpa deployment, billing mutation, Workers Paid, Vercel deployment, provider baru, scanner, atau APK release.

## 1. Hasil keputusan

Retensi Redis replica **belum aman untuk dipangkas otomatis**. Implementasi saat ini memberi ACK pada Redis consumer group setelah event berhasil diterapkan secara durable ke SQLite replica dan diteruskan ke pipeline/hub. Namun, ACK browser yang disimpan di SQLite gateway adalah protokol berbeda dari Redis `XACK`; keduanya tidak boleh disamakan.

Keputusan Batch 103: **jangan menambahkan XTRIM/MAXLEN/MINID pada publisher sekarang**. Pertahankan stream tanpa pemangkasan otomatis sampai ada watermark retensi lintas-semua replica yang dapat dibuktikan. Ini menghindari kehilangan history bagi gateway lambat atau gateway yang belum menerima event. Konsekuensinya, pertumbuhan Redis stream menjadi risiko kapasitas yang harus diselesaikan sebelum production activation.

## 2. Evidence mining — source yang diperiksa

Baseline dibaca dari branch aktif:
- `backend/app/ohlcv_redis_consumer.py`
- `backend/app/ohlcv_redis_publisher.py`
- `backend/app/ohlcv_redis_replay.py`
- `backend/app/ohlcv_redis_lease.py`
- `backend/app/ohlcv_replica_bridge.py`
- `backend/app/ohlcv_redis_gateway_runtime.py`
- `backend/tests/test_ohlcv_redis_replay.py`
- `backend/tests/test_ohlcv_redis_lease.py`
- `backend/tests/test_ohlcv_redis_gateway_runtime.py`

Temuan kode:
1. Consumer menerapkan event ke SQLite replica terlebih dahulu, lalu menjalankan fan-out lokal, baru memanggil Redis `XACK`.
2. Consumer memulihkan pending entry miliknya, melakukan reclaim pending entry yang idle, dan menghentikan jalur bila pending entry yang dihapus mengindikasikan history tidak lagi dapat dipercaya.
3. Publisher menggunakan deterministic stream ID `<global_cursor>-0`, append/read-back, dan checkpoint SQLite dengan lease epoch serta compare-and-swap.
4. Replay membaca cursor global secara berurutan, memeriksa setiap cursor termasuk event milik series lain, dan meminta resnapshot ketika ada gap/trimmed history.
5. Replica snapshot memiliki `applied_cursor` dan `retention_floor`; replay menerima cursor tepat pada floor dan meminta resnapshot hanya jika cursor lebih kecil.
6. Source publisher checkpoint, Redis consumer-group ACK, dan browser consumer receipt adalah tiga domain progress yang berbeda.
7. Tidak ditemukan operasi `XTRIM` pada jalur publisher yang diperiksa. Dengan demikian source saat ini tidak memangkas Redis stream melalui publisher.
8. Tidak ada bukti pada source yang diperiksa bahwa browser ACK receipt dipakai sebagai dasar pemangkasan Redis stream.

## 3. Arsitektur dan batas semantik

### 3.1 Tiga acknowledgement yang tidak boleh dicampur

| Domain | Bukti yang dicatat | Makna |
|---|---|---|
| Publisher checkpoint | SQLite source cursor setelah XADD/read-back terkonfirmasi | Event sudah masuk ke Redis stream |
| Replica consumer group | Redis XACK setelah SQLite replica commit + fan-out | Gateway replica sudah memproses event |
| Browser consumer ACK | SQLite receipt terikat principal/series/generation/sequence/digest/global cursor | Client aplikasi mengonfirmasi event yang diterima |

Browser ACK tidak membuktikan bahwa publisher telah mereplikasi event. Publisher checkpoint juga tidak membuktikan seluruh gateway telah mengaplikasikan event. Redis XACK tidak membuktikan bahwa setiap browser telah menerima event.

### 3.2 Mengapa pemangkasan otomatis belum boleh dilakukan

- MAXLEN hanya membatasi jumlah item dan dapat membuang event yang belum dikonsumsi gateway lambat.
- MINID aman hanya bila batas minimum dihitung dari watermark durable semua consumer replica yang masih aktif, bukan dari satu consumer atau dari last-delivered-id saja.
- XACK menghapus item dari Pending Entries List suatu group; XACK tidak menghapus event dari stream dan bukan watermark global lintas group.
- XINFO GROUPS memberi pending, last-delivered-id, dan lag. Lag dapat NULL bila history telah dihapus atau group dibuat dengan cursor arbitrer; jangan gunakan lag sebagai bukti kontinuitas.
- Redis XTRIM ACKED baru tersedia sejak Redis 8.2. Jalur test proyek menyebut isolated Redis 7 service, sehingga opsi ACKED tidak boleh diasumsikan tersedia pada target kompatibilitas sekarang.
- ACKED pun perlu tata kelola lifecycle group: group lama yang terlantar dapat menahan retensi; penghapusan group tanpa bukti snapshot/retirement dapat merusak jalur recovery.

## 4. Perbandingan opsi

| Opsi | Kelebihan | Kekurangan | Risiko / 25 | Kesulitan | Fit |
|---|---|---|---:|---|---|
| A. Tidak trim otomatis; resnapshot jika history hilang | Paling aman terhadap kehilangan event; sesuai perilaku replay saat ini | Redis tumbuh tanpa batas; butuh kapasitas dan lifecycle terukur | 7 | Rendah | Baseline sementara saat tidak ada registry watermark global |
| B. XTRIM MINID dari min durable applied cursor semua replica | Retensi deterministik dan bisa bounded | Perlu registry replica, lease/generation, committed cursor, stale-replica policy, dan atomic coordinator | 13 | Sangat tinggi | Setelah seluruh replica terdaftar dan watermark lintas-group terbukti |
| C. XTRIM ACKED | Redis mengelola ACK lintas consumer group | Membutuhkan Redis 8.2+; group terlantar dapat menghambat trim; tidak menggantikan snapshot/retention policy | 12 | Sedang | Hanya bila versi server dan lifecycle group dikunci serta diuji |

**Pemenang sementara:** Opsi A. Ini keputusan keselamatan, bukan klaim solusi kapasitas final. Opsi B menjadi target desain setelah runtime topology dan daftar replica tersedia. Opsi C tidak dipilih karena kompatibilitas Redis 8.2 belum terbukti.

## 5. Cost/quota dan batas operasi

- Tidak ada resource atau layanan baru ditambahkan oleh audit.
- Tidak ada request ke Cloudflare atau Vercel yang dipicu.
- Tidak ada deployment atau load test.
- Retensi stream yang tidak dibatasi dapat menaikkan konsumsi memori/storage pada host Redis. Nilai biaya aktual tidak dapat dihitung tanpa provider/host, ukuran event, laju event, dan kapasitas yang dikonfirmasi.
- Estimasi kapasitas harus memakai: `bytes_per_event × events_per_second × retention_seconds × replication_factor`, ditambah overhead Redis dan margin operasional. Jangan mengisi variabel yang belum diukur dengan angka asumsi.
- Tidak boleh mengaktifkan trim sebagai jalan pintas untuk menekan biaya sebelum resnapshot dan watermark recovery terbukti.

## 6. Red-team / premortem

| Risiko | Akar sebab | Sinyal awal | Dampak | Pencegahan | Plan B |
|---|---|---|---|---|---|
| Gateway lambat kehilangan history | MAXLEN membuang event sebelum gateway membaca | Replica cursor tertinggal; replay gap | Snapshot/resync massal atau data tidak konsisten | Jangan trim berdasarkan jumlah item | Nonaktifkan replica consumer dan install snapshot tervalidasi |
| Group lama menahan ACKED trim | Group tak lagi aktif tetapi masih terdaftar | Pending/lag tak berubah | Stream tumbuh terus | Registry group + retirement proof | Pertahankan no-trim; operasi cleanup manual dengan bukti |
| False safe watermark | last-delivered-id dianggap sama dengan applied cursor | last-delivered maju, SQLite cursor tertinggal | Event hilang saat recovery | Watermark hanya dari durable applied cursor | Resnapshot semua replica terdampak |
| Browser ACK dipakai untuk trim Redis | Domain ACK tercampur | Browser receipt dianggap publisher progress | Source replay hilang | Pisahkan schema, owner, dan semantics | Rollback retensi; resnapshot dari source outbox |
| Redis versi tidak mendukung ACKED | Mengasumsikan Redis 8.2 | Command tidak dikenal | Runtime path tidak berjalan | Version capability check sebelum aktivasi | Gunakan MINID coordinator setelah bukti, atau no-trim |

## 7. Definition of Done untuk batch implementasi retensi berikutnya

Tidak ada implementasi trimming pada Batch 103. Batch implementasi berikutnya hanya boleh dimulai setelah seluruh syarat berikut terbukti:

1. Registry durable untuk semua replica aktif, dengan source ID, snapshot generation, replica ID, owner lease, applied cursor, dan heartbeat/expiry.
2. Protokol retirement replica yang memastikan replica yang dikeluarkan wajib memasang snapshot baru sebelum kembali aktif.
3. Coordinator menghitung `safe_trim_cursor = min(applied_cursor)` untuk seluruh replica aktif yang valid pada source/generation sama.
4. Watermark tidak boleh maju bila ada replica lease expired, generation mismatch, checkpoint invalid, atau status tidak diketahui.
5. Trim dilakukan dengan MINID pada batas yang diturunkan dari safe cursor; batas eksklusif/inclusive diuji terhadap ID `cursor-0`.
6. Uji dua atau lebih replica dengan laju berbeda, pending entry, consumer crash, lease takeover, network partition, source restart, snapshot rebase, dan group retirement.
7. Setelah trim, replay dari safe cursor berhasil; replay di bawah retention floor wajib meminta snapshot dan tidak pernah mengembalikan replay parsial.
8. Test memakai Redis versi yang sama dengan target host; jangan mengandalkan Redis 8.2 ACKED bila target belum dibuktikan.
9. Semua test relevan dan empat required workflow lulus pada exact source SHA. CI saja tidak menutup bukti runtime topology.

## 8. Status batch

| Komponen | Status |
|---|---|
| Source-level separation publisher / replica / browser ACK | 🟢 Terverifikasi pada source |
| Apply-before-XACK ordering | 🟢 Terverifikasi pada source |
| Global cursor replay continuity checks | 🟢 Terverifikasi pada source + test coverage tersedia |
| Replay retention-floor boundary | 🟢 Test boundary tersedia |
| Automatic Redis trimming | 🟢 Aman tetap nonaktif |
| Bounded Redis retention implementation | 🟡 Belum diimplementasikan; menunggu registry watermark |
| Runtime multi-replica production proof | 🟡 Belum tersedia |
| Public production WSS | 🟡 Belum dibuktikan |
| Gate 10 | ⛔ Tetap terkunci |
| Stage 2–6 | ⛔ Belum dimulai |

## 9. Keputusan dan urutan selanjutnya

1. Pertahankan no-trim guardrail; jangan memasukkan MAXLEN atau XTRIM tanpa coordinator.
2. Audit Redis runtime topology dan consumer-group generation/lease lifecycle.
3. Rancang registry applied-cursor lintas replica dengan stale/retired state eksplisit.
4. Implementasikan coordinator MINID hanya setelah invariants dan tests tersedia.
5. Lakukan fault-injection test dengan Redis versi target.
6. Lanjutkan origin + Cloudflare ingress dan integrasi Android secara paralel tanpa deployment publik.
7. Gate 10 hanya setelah Stage 1 acceptance evidence lengkap.

**Sumber primer:**
- Redis XACK: https://redis.io/docs/latest/commands/xack/
- Redis XINFO GROUPS: https://redis.io/docs/latest/commands/xinfo-groups/
- Redis XTRIM: https://redis.io/docs/latest/commands/xtrim/
- Redis Streams: https://redis.io/docs/latest/develop/data-types/streams/

**Kesimpulan:** Batch 103 menutup satu keputusan keselamatan penting: tidak ada pemangkasan Redis yang aman sebelum seluruh replica mempunyai watermark durable yang terkoordinasi. Tidak ada klaim WSS Production 100%, Gate 10, atau zero-cost menyeluruh dari audit ini.
