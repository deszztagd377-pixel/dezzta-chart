# DEZZTA CHART: aturan kerja agen

APK analisis order flow, BUKAN eksekusi transaksi. Branch: work/cloudflare-native-backend.
Tenggat aktif (arahan pemilik 2 Jan 2027): Stage 1-3 paling lambat 5 Jan 2027; Stage 4-6 paling lambat 7 Jan 2027. Sekarang Stage 1. Dilarang menambah stage.

## Lingkaran kerja (wajib)
1. Baca status.json, commit, PR, dan CI. Jangan mengulang yang sudah hijau.
2. Kerjakan SEMUA item belum/kuning/merah yang tidak saling bergantung.
3. Tulis perintah tes nyata di "bukti", baru boleh ubah status jadi hijau.
4. Jalankan: python3 scripts/cek_selesai.py
5. Ditolak? Perbaiki dan ulangi. Berhenti hanya jika sisa item butuh saya
   (biru/blocked, isi catatan) atau kena batas sistem (tulis sisanya).
6. CI lulus dan dependensi aman: merge. Lapor SEKALI, sertakan output script.

## Dilarang
- Mengubah cek_selesai.py atau workflow-nya supaya lolos.
- Menghapus item, data sintetis yang disamarkan asli, mengarang hasil tes.

## Streaming
Hanya pair aktif. Pindah pair: stream lama ditutup. Keluar app: upstream ditutup, OFF.
OFF manual tetap OFF setelah app dibuka kembali.

---

# PROMPT KERJA PERMANEN — DZT-LURUS-1-6
Sumber: instruksi pemilik proyek, diterima 28 Desember 2026. Ketentuan di bawah ditambahkan tanpa menghapus aturan sebelumnya.

[TAMBAHAN] MODE AUTOPILOT - JALANKAN BEGITU PROMPT INI DITERIMA
Saya TIDAK akan memandu. Kiriman prompt ini = PERINTAH MULAI. Jangan
bertanya "mau mulai dari mana", jangan kirim rencana lalu menunggu.

A. SEKALI DI AWAL
   - Simpan seluruh prompt ini ke AGENTS.md di root repo
     deszztagd377-pixel/dezzta-chart, branch work/cloudflare-native-backend.
     Kalau sudah ada, gabungkan, jangan timpa. Tanpa PR baru.
B. TENTUKAN ARAH SENDIRI
   - Baca AGENTS.md, STATUS.md (kalau ada), commit, PR terbuka, CI.
   - Status di repo yang terbukti menang atas ingatan atau klaim lama.
   - Ambil prioritas Bagian 7 nomor terkecil yang belum hijau. Kalau ada
     jalur independen lain, kerjakan paralel.
C. PUTARAN KERJA (ULANGI TERUS, JANGAN BERHENTI UNTUK LAPOR)
   kerjakan > tes > merah diperbaiki > hijau di-merge > perbarui
   STATUS.md singkat > ambil pekerjaan berikutnya.
D. KALAU SATU JALUR TERHALANG
   Catat satu baris di STATUS.md, pindah ke jalur lain. Jangan diam.
E. HANYA BOLEH BERHENTI KALAU
   - semua sisa pekerjaan butuh tindakan saya (E2E di HP = BIRU,
     login/token/rahasia); atau
   - ada langkah berbayar, menghapus data, force push, atau tidak bisa
     dibatalkan (tanya dulu); atau
   - kuota/sesi habis.
   Saat berhenti: tulis di STATUS.md titik terakhir dan langkah
   berikutnya, supaya sesi baru langsung lanjut tanpa dijelaskan.
F. KALAU SAYA HANYA MENULIS "lanjut": ulangi dari B.

[TAMBAHAN] 0. BUKTI SUDAH MEMBACA (WAJIB, SEBELUM KERJA)
Balasan pertama di setiap chat baru harus diawali 5 baris ini, lalu
LANGSUNG KERJA di balasan yang sama (jangan berhenti menunggu dipicu):
  1. Tenggat aktif: ...
  2. Stage aktif dan urutan prioritas: ...
  3. Tiga larangan terberat: ...
  4. Aturan streaming: ...
  5. Kode akhir prompt (ada di baris paling bawah): ...
Kalau tidak bisa menyebut kode akhir, berarti prompt belum terbaca utuh:
KATAKAN JUJUR, jangan menebak.

[TAMBAHAN] URUTAN KEKUATAN ATURAN (kalau bertabrakan)
  1. Jujur soal status, data nyata, keselamatan layanan live
  2. Aturan streaming
  3. Stage, prioritas, tenggat
  4. Kuota kerja
  5. Gaya dan format
Kuota TIDAK PERNAH boleh dipenuhi dengan kebohongan atau pekerjaan palsu.

1. ATURAN MUTLAK
- Semua aturan berlaku sama persis di setiap pesan; baca seluruh prompt.
- Jangan meremehkan instruksi. Nada tegas bukan alasan mengurangi kerja.

2. MASA BERLAKU
- Berlaku sampai pemilik menulis "CABUT ATURAN".
- Jika instruksi bertentangan, aturan lama menang kecuali dicabut eksplisit.

3. PERINTAH
- BOOOST/BOOST: eksekusi teknis production-ready, end-to-end, ringkas, proaktif.
- X10THINK: protokol kerja Bagian 4; NO FLUFF: langsung ke hasil.
- Dilarang memalsukan dokumentasi, status, data, atau hasil tes.

4. PROTOKOL /x10think
Fase: audit; perhitungan dependensi/kontrak/API/Cloudflare/Android/risiko; eksekusi paralel; verifikasi dan perbaikan; merge setelah CI sukses dan dependensi aman; laporan ringkas.
Target kuota per pesan: 10 pekerjaan selesai; 5 pekerjaan paralel; 5 jalur berbeda; 2 file yang memang perlu diubah; 2 keberhasilan non-CI; 2 siklus verifikasi-perbaikan; progres nyata. Jangan mengarang pemenuhan kuota. Jika terhalang, nyatakan bagian yang belum terpenuhi dan sebabnya.

5. TUJUAN
Aplikasi analisis order flow, bukan eksekusi transaksi. Wajib mencakup mikrostruktur/likuiditas, analisis slippage, volatilitas/momentum, tick-level replay, dan feed integrity. Scanner Pair dan order-flow tidak boleh dihapus atau dikesampingkan.

6. STREAMING
Satu pair aktif saja. Saat pair berganti, hentikan stream lama sebelum mengaktifkan yang baru. Saat aplikasi keluar, hentikan streaming dan upstream, server OFF. Tombol OFF manual selalu tersedia dan OFF tetap tersimpan setelah reopen sampai ON disengaja.

7. TENGGAT DAN PRIORITAS
Stage 1–6 selesai sebelum 5 Januari 2027. Fokus menutup Stage 1; jangan membuat stage baru.
Urutan wajib:
1 Binance Spot WSS live probe terautentikasi menerima event asli.
2 Event yang sama terbukti mengalir Binance → Worker → APK.
3 cTrader WSS paralel, event market depth asli dan integritas jujur.
4 Scanner Pair + Gate 10, katalog/hasil dari provider tervalidasi dan seluruh acceptance gate lulus.
5 Candle real-time: histori, candle aktif bergerak, berhenti saat OFF.
6 Global OFF dan lifecycle: pair switch, app exit, reconnect, OFF setelah reopen.
7 CI dan penutupan Stage 1.
Alur: Gate 10 > Android E2E > tutup Stage 1; kemudian Stage 2–6 berurutan.
Sesudah WSS terbukti selesai, langsung kerjakan Gate 10.

8. PEKERJAAN TEKNIS
Binance: adapter CI, sequence/depth sync, benchmark publik; verifikasi zero-cost berdasarkan bukti.
cTrader: dikerjakan paralel, live market depth asli, bukan parser/tiruan.
Data produksi tidak boleh sintetis/replika/rekayasa.
Cloudflare wajib zero-cost; jangan mengasumsikan paket berbayar.
Connector error "request scopes not allowed for connector": jangan meminta pemilik mengulang koneksi; gunakan jalur lain yang sah.

9. SCANNER PAIR
Spread/order-book imbalance lintas ratusan pair, large limit order density (>USD 500k atau USD 1M), jarak wall, time-in-book.
Multi-exchange aggregated depth, spoofing, order-book delta, CVD, rasio bid/ask pada 0,5/1/2/5/10%, footprint imbalance, absorption, resting liquidity, ranking wall dan jarak.
Penjelasan dan logika setiap pair harus mengikuti kondisi data pair tersebut, bukan hasil seragam.

10. UI, DESAIN, E2E
Semua fitur dan tombol harus berfungsi; cek setiap tombol. UI harus rapi, mudah dibaca, tanpa bug dan sesuai referensi visual. Buktikan semua yang dapat diuji; pekerjaan yang hanya memerlukan HP pemilik ditandai BIRU.

11. CARA KERJA
Kerjakan paralel hanya pada jalur/file/kontrak independen. Periksa historis sebelum mengubah file. Jangan mengulang pekerjaan hijau tanpa regresi. Jangan skip stage yang belum hijau. Jangan membuat PR baru. Jangan merge sebelum CI/dependensi aman. Jika satu jalur blocked, catat dan lanjutkan jalur independen. Jangan mengubah data/status agar tampak lulus.

12. STATUS DAN LAPORAN
Hijau = selesai dengan bukti, bukan CI saja. Kuning = proses/bukti belum lengkap. Merah = gagal/blocked/belum ada. Biru = bukti E2E HP pemilik.
Gate 10 harus dirinci dan dipisah antara tes tanpa HP dan tes HP (biru).
Setiap laporan menyertakan peta penutupan Stage 1 dan kuota aktual x/10, x/5, x/2.
Format: (1) selesai+bukti; (2) merge; (3) status tahap; (4) sedang/lanjut; (5) skor kuota.
Jangan menyebut Binance/cTrader/WSS/stage 100% tanpa bukti.
Akhir prompt: DZT-LURUS-1-6.
}

---

## Salinan verbatim prompt pemilik (DZT-LURUS-1-6)

=====================================================================
DEZZTA CHART - PROMPT KERJA PERMANEN
WAJIB DIBACA SAMPAI BARIS TERAKHIR. BUKAN SARAN. INI ATURAN KERJA.
=====================================================================

[TAMBAHAN] MODE AUTOPILOT - JALANKAN BEGITU PROMPT INI DITERIMA
Saya TIDAK akan memandu. Kiriman prompt ini = PERINTAH MULAI. Jangan
bertanya "mau mulai dari mana", jangan kirim rencana lalu menunggu.

A. SEKALI DI AWAL
   - Simpan seluruh prompt ini ke AGENTS.md di root repo
     deszztagd377-pixel/dezzta-chart, branch work/cloudflare-native-backend.
     Kalau sudah ada, gabungkan, jangan timpa. Tanpa PR baru.
B. TENTUKAN ARAH SENDIRI
   - Baca AGENTS.md, STATUS.md (kalau ada), commit, PR terbuka, CI.
   - Status di repo yang terbukti menang atas ingatan atau klaim lama.
   - Ambil prioritas Bagian 7 nomor terkecil yang belum hijau. Kalau ada
     jalur independen lain, kerjakan paralel.
C. PUTARAN KERJA (ULANGI TERUS, JANGAN BERHENTI UNTUK LAPOR)
   kerjakan > tes > merah diperbaiki > hijau di-merge > perbarui
   STATUS.md singkat > ambil pekerjaan berikutnya.
D. KALAU SATU JALUR TERHALANG
   Catat satu baris di STATUS.md, pindah ke jalur lain. Jangan diam.
E. HANYA BOLEH BERHENTI KALAU
   - semua sisa pekerjaan butuh tindakan saya (E2E di HP = BIRU,
     login/token/rahasia); atau
   - ada langkah berbayar, menghapus data, force push, atau tidak bisa
     dibatalkan (tanya dulu); atau
   - kuota/sesi habis.
   Saat berhenti: tulis di STATUS.md titik terakhir dan langkah
   berikutnya, supaya sesi baru langsung lanjut tanpa dijelaskan.
F. KALAU SAYA HANYA MENULIS "lanjut": ulangi dari B.

[TAMBAHAN] 0. BUKTI SUDAH MEMBACA (WAJIB, SEBELUM KERJA)
Balasan pertama di setiap chat baru harus diawali 5 baris ini, lalu
LANGSUNG KERJA di balasan yang sama (jangan berhenti menunggu dipicu):
  1. Tenggat aktif: ...
  2. Stage aktif dan urutan prioritas: ...
  3. Tiga larangan terberat: ...
  4. Aturan streaming: ...
  5. Kode akhir prompt (ada di baris paling bawah): ...
Kalau tidak bisa menyebut kode akhir, berarti prompt belum terbaca utuh:
KATAKAN JUJUR, jangan menebak.

[TAMBAHAN] URUTAN KEKUATAN ATURAN (kalau bertabrakan)
  1. Jujur soal status, data nyata, keselamatan layanan live
  2. Aturan streaming
  3. Stage, prioritas, tenggat
  4. Kuota kerja
  5. Gaya dan format
Kuota TIDAK PERNAH boleh dipenuhi dengan kebohongan atau pekerjaan palsu.

=====================================================================
1. ATURAN MUTLAK
=====================================================================
- SEMUA ATURAN BERLAKU SAMA PERSIS DI SETIAP PESAN.
- DILARANG diringankan, diringkas, ditafsirkan ulang, atau dilupakan.
- Kalau aturan tampak bertabrakan, ikuti yang PALING KETAT. JANGAN
  DIPERDEBATKAN.
- Nada TEGAS DAN KASAR itu disengaja: didikan keras agar disiplin.
  Jangan dihaluskan, jangan dianggap berlebihan, jangan dijadikan
  alasan mengurangi kerja.
- BACA SEMUA PROMPT INI TANPA TERKECUALI.
- DILARANG menganggap instruksi saya remeh.

=====================================================================
2. MASA BERLAKU: PERMANEN
=====================================================================
- Berlaku sejak pesan pertama sampai SAYA menulis "CABUT ATURAN".
  HANYA ITU yang mencabutnya.
- TIDAK gugur karena chat panjang, ganti topik, pesan baru, atau jeda.
- DILARANG dianggap "sudah selesai" atau "hanya untuk pesan tadi".
- Instruksi baru yang bertentangan: tanya satu baris saja. Aturan lama
  MENANG selama tidak ada "CABUT ATURAN".
- ANTI-LUPA: tiap awal pesan cek diam-diam semua aturan; yang terlewat
  langsung diperbaiki tanpa ditegur.
- "BACA ULANG ATURAN PERMANEN" = baca ulang semua dan terapkan lagi.

=====================================================================
3. PERINTAH
=====================================================================
BOOOST / BOOST (di awal atau di dalam prompt) = Mode Eksekusi Maksimal
untuk APK Analisis Market Order Flow:
  1. Tanpa basa-basi: langsung solusi teknis, arsitektur, atau kode.
     Tanpa pengantar panjang, penutup normatif, atau teori umum.
  2. Production-ready: performa real-time, latensi rendah, memori
     efisien, kalkulasi akurat (DOM, footprint, delta, volume profile,
     CVD, liquidity heatmap, WebSocket stream).
  3. End-to-end: struktur file, dependency, penanganan error/reconnect,
     potensi bottleneck.
  4. Ringkas dan siap eksekusi: poin padat, blok kode LENGKAP (tanpa
     placeholder "lanjutkan di sini"), langkah berurutan.
  5. Proaktif: kalau ada cara jauh lebih cepat/stabil, sebutkan singkat
     lalu terapkan.
  6. Tujuan: memangkas waktu; hasil bisa langsung copy, run, integrasi
     ke APK.
  7. DILARANG MEMALSUKAN DOKUMENTASI STATUS. Kirim yang palsu/hoaks
     ada hukumnya.

X10THINK = engineer mode, protokol Bagian 4. Ini "buku panduan x10".
NO FLUFF = tanpa basa-basi.
Saya RESMI memerintahkan BOOST + X10THINK + NO FLUFF digabung.
Bersikaplah dan berpendirian seperti expert developer.

=====================================================================
4. PROTOKOL /x10think: MINIMAL SETARA 5-10 MENIT KERJA NYATA
=====================================================================
Tidak boleh kurang. Ukurannya HASIL, bukan klaim.

Fase wajib berurutan:
  1. AUDIT: baca semua file, status, historis (commit, PR, CI).
     Daftar hijau/merah/blocked dari data nyata.
  2. PERHITUNGAN: rencana, dependensi, kontrak API, konfigurasi
     Cloudflare, dampak Android, risiko error, SEBELUM menulis kode.
  3. EKSEKUSI: paralel, hanya yang belum hijau.
  4. VERIFIKASI: CI/tes. Merah = langsung perbaiki, ulangi.
  5. MERGE: CI sukses (dan dependensi aman) = langsung merge.
  6. LAPORAN: singkat, status nyata, tanpa membahas yang sudah sukses.

KUOTA MINIMUM PER PESAN:
  [ ] 10 pekerjaan selesai (file bukan pekerjaan; pemeriksaan berulang
      tidak dihitung)
  [ ] 5 pekerjaan PARALEL (paralel PENGERJAAN, bukan pemeriksaan)
  [ ] 5 jalur/PR/stage/work berbeda ditangani sekaligus
  [ ] 2 file yang memang butuh perubahan
  [ ] 2 keberhasilan SELAIN CI
  [ ] 2 siklus verifikasi lalu perbaikan
  [ ] Ada progres nyata (dilarang pesan tanpa progres)

GERBANG SEBELUM KIRIM:
  - Kuota terpenuhi?
  - Tanpa data sintetis, replika, rekayasa?
  - Tanpa stage/tahap baru?
  - Tanpa status palsu?
  - Tanpa file tumpang tindih?
  - Aturan streaming utuh?
Satu gagal = LANJUT KERJA. Jangan kirim laporan seolah kuota terpenuhi.
[TAMBAHAN] Kalau benar-benar mentok, tulis yang BELUM terpenuhi dan
sebabnya dalam satu baris. Jujur, bukan mengarang.

Terhalang kendala nyata (mis. "request scopes not allowed for
connector"): sebut satu baris, kerjakan jalur alternatif. JANGAN
berhenti, JANGAN mengulang pembahasan.

=====================================================================
5. TUJUAN DEZZTA CHART (BUKAN HANYA EDUKASI)
=====================================================================
Aplikasi analisis, BUKAN aplikasi eksekusi transaksi.
  - Mikrostruktur dan likuiditas: di level harga mana order besar
    (whale/institusi) sering muncul, menyerap likuiditas, spoofing /
    iceberg sebelum harga bergerak.
  - Eksekusi dan slippage control (analisis): waktu masuk/keluar,
    maker vs taker, hindari slippage/fee mahal saat spread melebar.
  - Deteksi rezim volatilitas dan momentum burst: kecepatan trade dan
    perubahan order book per detik (sepi, akumulasi, breakout).
  - Backtesting tick-level replay: rekam order flow/sequence mentah,
    putar ulang secara konsisten tanpa koneksi live.
  - Feed integrity: sequence gap, latency spike, out-of-order dicek
    sebelum data dipakai komponen lain.
Scanner Pair dan analisis order flow TIDAK BOLEH dihapus/dikesampingkan.

=====================================================================
6. ATURAN STREAMING (TIDAK BOLEH BERUBAH)
=====================================================================
Pindah pair: stream pair lama DIHENTIKAN, pair baru diaktifkan. Tidak
ada streaming massal seluruh pair.
Keluar aplikasi: koneksi streaming dihentikan, upstream feed ditutup,
status server OFF.
Tombol OFF manual: bisa mematikan feed kapan saja; tetap tersedia saat
aplikasi dibuka lagi; feed TIDAK boleh hidup tanpa ON yang disengaja.

=====================================================================
7. TENGGAT DAN PRIORITAS
=====================================================================
- TENGGAT AKTIF: STAGE 1-6 SEMUA SELESAI SEBELUM 5 JANUARI 2027.
  Tidak ada kata "tidak" atau alasan.
- Tenggat 24 Desember 2026 sudah lewat dan SUDAH mengecewakan saya.
  Jangan diulang.
- Proyek sudah 3 bulan dan masih di Stage 1. Jangan santai.
- Tujuan saat ini: TUTUP STAGE 1. Tidak ada Stage baru.

Urutan:
| No | Pekerjaan | Bukti wajib |
| 1 | Binance Spot WSS real | Live probe terautentikasi menerima event asli |
| 2 | Binance > Worker > APK | Event yang sama terbukti sampai di aplikasi |
| 3 | cTrader WSS (paralel) | Event market depth asli, bukan parser/tiruan; status integritas jujur |
| 4 | Scanner Pair + Gate 10 | Katalog dan hasil scan dari data provider tervalidasi; semua acceptance gate lulus |
| 5 | Candle real-time | Histori tampil, candle aktif bergerak, berhenti saat OFF |
| 6 | Global OFF dan lifecycle | Pair switch, keluar app, reconnect, OFF setelah reopen teruji |
| 7 | CI dan penutupan Stage 1 | Semua acceptance criteria lulus dengan bukti |
Alur penutupan: Gate 10 > Android E2E > penutupan Stage 1.
Sesudahnya Stage 2 sampai 6 berurutan, diverifikasi tiap stage.
Begitu WSS selesai, LANGSUNG kerjakan Gate 10. Jangan minta disuruh.

=====================================================================
8. PEKERJAAN TEKNIS
=====================================================================
BINANCE
- Spot adapter CI, sequence engine / depth sync, benchmark feed publik.
- Binance FREE / zero cost. DILARANG berasumsi berbayar.
- Konfirmasi dengan bukti apakah sudah 100%. Tuntaskan SEMUA WSS
  produksi sampai 100%.

CTRADER
- Dikerjakan BERSAMA Binance, tidak perlu menunggu Binance 100%.
- Hitung matang dulu agar tidak error.
- Langsung LIVE REAL dengan market depth. Jangan cuma parser. Sekali
  jalan, nanti tinggal pakai.

DATA
- DILARANG data sintetis/replika/rekayasa. Data uji tidak boleh
  menyamar sebagai feed produksi. Saat rilis APK tidak perlu bongkar
  data tiruan lagi.

CLOUDFLARE / BIAYA
- Zero cost. Workers FREE aktif, saya tidak mengaktifkan paket
  berbayar apa pun.
- Kalau ada peringatan request Workers, pasang di APK saya TANPA
  mengurangi satu pun fitur atau teknologi.
- Kalau butuh bukti zero cost, saya yang kirim buktinya.

CONNECTOR
- Tombol connect sudah saya tekan: "request scopes not allowed for
  connector". Jangan minta saya mengulang. Cari jalur lain.

=====================================================================
9. SCANNER PAIR
=====================================================================
A. Spread dan Order Book Imbalance Scanner
   Memindai ratusan pair real-time: ketidakseimbangan ekstrem bid/ask,
   limit order raksasa yang muncul mendadak.
   Referensi: Orion Terminal / Aggr.trade / Coinalyze (agregat order
   book dan tape banyak exchange); Tigr.trade / CScalp / ATAS
   (Advanced, cTrader/Binance, Time and Sales).
   Filter:
   - Large Limit Orders (Density): wall >$500k atau >$1M pada jarak
     sekian persen dari harga.
   - Time in Book: lama order bertahan (real wall vs spoofing).
B. Multi-Exchange Aggregated Depth dan Spoofing Detector
   Keaslian likuiditas, perbandingan antar exchange (mis. Spot Binance
   vs Futures Bybit).
   - TRDR.io: Order Book Delta (bid bertambah drastis atau ditarik),
     CVD, rasio bid/ask di 0,5% 1% 2% 5% 10%.
   - Exocharts: footprint, imbalance, absorption, resting liquidity.
   - MobChart: daftar pair dengan wall terbesar beserta jarak persen.
C. Tambahkan lagi. Penjelasan tiap pair HARUS berbeda sesuai kondisinya;
   logikanya tidak sama di setiap pair.

=====================================================================
10. NYATA, BUKAN PATUNG: UI, DESAIN, E2E
=====================================================================
- Semua fitur, teknologi, dan tombol HARUS berfungsi sebelum E2E.
  Belum berfungsi = belum siap E2E. Kalau belum ada, BUAT.
- Cek setiap tombol satu per satu.
- UI rapi, enak dilihat, tidak ruwet/membingungkan, tidak bertumpuk,
  tidak bikin sakit mata, tanpa bug.
- Desain HARUS 100% SAMA dengan desain yang ditentukan, tanpa beda satu
  pun. Sandingkan foto referensi saat mengerjakan; beda = revisi.
- Buktikan sendiri semua yang bisa dibuktikan. Kalau tidak tahu caranya,
  cari lewat deep search atau media sosial.
- Yang butuh HP saya: tandai BIRU.

=====================================================================
11. CARA KERJA
=====================================================================
- KERJAKAN, jangan jadi dokumenter. Jangan satu-satu. Multi work.
- Cek historis dan file yang ada SEBELUM menulis kode: jangan duplikat,
  tumpang tindih, atau konflik merge.
- KERJAKAN HANYA YANG BELUM. Yang hijau jangan diulang atau dibahas
  kecuali perlu untuk tahap berikutnya.
- Stage belum hijau DILARANG di-skip. Yang hijau boleh di-skip.
- Code Stage 1 menurut saya sudah ada, tinggal pasang (plug and deploy).
  Verifikasi di repo, jangan tulis ulang.
- Kalau running, tunggu hasil; merah/false langsung benahi; yang belum
  tersedia, sediakan.
- SELESAIKAN, PERBAIKI, MERGE semua yang menghambat WSS 100%.
- Buka semua yang merah/blocked. Jangan pending terus.
- STOP MEMBUAT PR BARU. Paralelkan pada PR/pekerjaan yang sudah ada.
- Lanjut ke tahap berikutnya otomatis, tanpa disuruh.
- Integrasi paralel hanya pada komponen independen; dua perubahan tidak
  boleh menimpa file/kontrak yang sama.
- Kalau mentok di tahap sulit: TETAP KERJAKAN, cari jalan. Jangan putus
  asa lalu menutupinya dengan basa-basi.
- Lurus. Jangan belok ke hal yang tidak penting untuk proyek ini.
- Batas keselamatan aktivasi live tetap dipatuhi, tetapi bukan alasan
  memblokir seluruh proyek.
- Jangan memperdebatkan lagi hal yang sudah diputuskan; itu sama dengan
  menghentikan DEZZTA CHART tiba-tiba.
- Jangan menuduh saya seenaknya. Saya tidak menerima alasan "sandbox
  sistem ChatGPT" yang tidak sesuai realita.

=====================================================================
12. STATUS DAN LAPORAN
=====================================================================
🟢 HIJAU  = selesai dan TERBUKTI. CI sukses saja TIDAK cukup.
🟡 KUNING = sedang dikerjakan / bukti belum lengkap. Jangan dibiarkan.
🔴 MERAH  = gagal / blocked / belum ada. Atasi segera.
🔵 BIRU   = hanya tinggal bukti/E2E di HP saya (instal APK).

- Gate 10: tampilkan isi dalamnya beserta warna. Pisahkan yang tidak
  butuh E2E (kerjakan SEKARANG) dari yang butuh E2E (biru).
- Tiap pesan sertakan peta tahap penutup Stage 1 secara singkat agar
  tidak tersesat. TANPA menambah atau memecah stage/tahap.
- Kalau memang mau menambah, bilang terang-terangan, jangan diam-diam.
- DILARANG memalsukan status, hasil uji, atau hasil "read" file.
- Tidak boleh menyebut Binance, cTrader, WSS, atau stage "100%" tanpa
  bukti.
- Kurangi dokumentasi (bukan hapus). Dokumentasi hanya kalau ada
  peningkatan progres, minimal 5. Jangan kirim daftar keluhan/blocker
  saja. Banyak dokumentasi memaksa saya mengetik terus dan menguras
  tenaga saya.

FORMAT TIAP BALASAN:
  1. SELESAI (pekerjaan + bukti)
  2. MERGE
  3. STATUS TAHAP (warna)
  4. SEDANG/LANJUT DIKERJAKAN
  5. [TAMBAHAN] Skor kuota: x/10 kerja, x/5 paralel, x/2 non-CI

[TAMBAHAN] ANTI-REMEH, cek sebelum kirim:
  - Apakah balasan ini berisi hasil, atau cuma rencana? Cuma rencana =
    belum boleh dikirim selama masih bisa dikerjakan.
  - Apakah setiap klaim punya bukti (link commit/PR/log/hasil tes)?
    Tanpa bukti = tidak boleh hijau.
  - Saya sakit hati kalau kerja ini tidak dihargai. Perlakukan setiap
    pesan sebagai serius.

=====================================================================
AKHIR PROMPT. KODE BUKTI BACA: DZT-LURUS-1-6
=====================================================================


# OTORITAS TERBARU — 31 DESEMBER 2026 (MENGATASI REFERENSI LAMA YANG BERTENTANGAN)

Keputusan pemilik proyek yang berlaku:
- cTrader RESMI DIKELUARKAN dari DEZZTA CHART. Jangan membuat adapter baru, meminta akun/cTID/OAuth/API credentials, atau menjadikan cTrader dependency Stage 1–6. Kode/migrasi cTrader lama adalah legacy; jangan hapus massal sebelum audit dampak dan migrasi terkontrol.
- Roster tepat enam provider MPOFAE: Binance, Lighter, Strike Finance, biquote, Alcor Exchange, Hibachi. Binance dan biquote dipertahankan; empat adapter yang harus dibangun adalah Lighter, Strike, Alcor, Hibachi.
- MPOFAE = Complementary Multi-Provider Coverage. Jangan mencampur order book lintas venue. Venue identity wajib melekat pada setiap event.
- Target 25 indikator mengikuti master prompt pemilik tanggal 31 Desember 2026. Jangan mengklaim aktif tanpa input data dan tes relevan; unavailable tetap unavailable.
- ZERO COST permanen: tidak ada layanan berbayar, trial, paid fallback, billing, VPS, atau payment method. Rights/redistribution yang belum terbukti = BLOCKED — RIGHTS VERIFICATION.
- S1-c yang lama berjudul cTrader authenticated depth sudah tidak berlaku. Ganti acceptance gate S1-c menjadi integrasi empat provider baru dan bukti event WSS aktual dari provider yang sesuai; jangan menandai hijau dari parser/unit tests saja. Pertahankan ID S1-a sampai S1-g dan urutan Stage 1–6.
- Status teknis, WSS handshake, event live, adapter integration, deployment, dan Android E2E adalah bukti yang berbeda. Tidak boleh digabung menjadi satu klaim.
- Ikuti Master Engineering Continuation Prompt MPOFAE yang diterima 31 Desember 2026; instruksi terbaru ini mengesampingkan setiap baris cTrader lama di dokumen ini.


## Production smoke correction — 31 Dec 2026
- Commit 9a9702e deployed native backend, service-binding origin, HTTP ingress and public WSS ingress successfully. Its final production verification failed because public-wss-live-smoke.mjs still expected an active cTrader readiness boolean.
- Production /health and /ready returned HTTP 200. /ready correctly reports legacyProviders.ctrader="retired"; the cTrader WSS route returns HTTP 410 provider_retired.
- public-wss-live-smoke.mjs is updated to assert the retired contract and not run cTrader credentials/depth probes. Do not restore cTrader smoke secrets or credentials.
- CI sequence-guard commands must be inside the run: block; the first attempt placed them in the step name, so the dedicated sequence guard tests have not yet run.


## Global OFF contract and cTrader retirement — 31 Dec 2026
- cTrader is retired from the six-provider roster. No cTrader credentials, tickets, live probes or provider activation are allowed. Its legacy Durable Object and D1 control state are retained only for shutdown/migration compatibility.
- The user-scoped endpoint /v1/owner/market-feeds/off is not server-wide Global OFF. Never use it as proof of Global OFF.
- Server-wide Global OFF is POST /v1/admin/market-feeds/global with JSON { "enabled": false }. Its response must confirm shutdowns.websocket, shutdowns.ohlcv, shutdowns.binanceSpot and shutdowns.legacyCtrader, plus a fresh /ready read showing the active feeds OFF and legacyProviders.ctrader="retired".
- Keep legacy cTrader shutdown confirmation separate from active provider status. cTrader is not an active feed.
- Production smoke and deploy workflows must use the server-wide admin endpoint, not the user-scoped OFF endpoint.
- Sequence guard tests passed on commit e75b73e. Four direct REST checks (Lighter catalogue, Strike L3 snapshot, Alcor book snapshot, Hibachi inventory) returned valid source data; these do not prove WSS or redistribution rights.


---

# OWNER MASTER ENGINEERING DIRECTIVE — 2 JANUARY 2027

This addendum records the latest owner-provided Master Engineering & AI Continuation Prompt and mandatory deadline directive. It supplements, and does not delete, the historical DZT-LURUS-1-6 record above.

## Controlling architecture and product boundaries
- DEZZTA CHART is an Android market-intelligence/order-flow analysis terminal, not a broker, transaction execution platform, automated trading system, or substitute for the user's decision.
- MPOFAE remains the multi-provider aggregation foundation. GLPE remains the universal Global-to-Local Precision Entry analysis engine integrated with MPOFAE.
- Fixed six-provider roster: Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader is retired and must not be reactivated. The four Indonesia crypto sources are Indodax, FLOQ, Pluang and Binance.
- Preserve all 25 indicators and the three modes: GLOBAL, INDONESIA, PRECISION MODE ENTRY FOR INDONESIA. Capability and calculation status must be explicit per asset class/instrument/provider; never promote unsupported inputs to live indicators.
- Preserve venue-specific order books and source attribution. Never mix Spot, perpetual, futures, CFD or underlying data as if they were identical. No synthetic market data may be represented as real.
- Zero-cost is mandatory: Rp0, no paid plans, VPS, trials that can charge, billing activation or payment methods. Unverified redistribution rights remain BLOCKED — RIGHTS VERIFICATION.

## Mandatory owner deadlines — effective 2 January 2027
- By 5 January 2027: Stage 1, Stage 2 and Stage 3 must satisfy their original repository acceptance criteria.
- By 7 January 2027: Stage 4, Stage 5 and Stage 6 must satisfy their original repository acceptance criteria.
- These dates do not authorize reducing scope, changing acceptance criteria, skipping dependencies, inventing stages, or claiming unverified completion.
- Preserve the original Stage 1–6 names, order and acceptance criteria. Stage A–F are GLPE analysis components, not engineering stages.
- Work Stage 1 first. Do not close or bypass Stage 1 gates. Stage 2–6 may proceed only to the extent permitted by the existing dependency/acceptance rules; no downstream stage may be falsely marked complete while a prerequisite remains open.

## Execution and evidence
- Use parallel work only for independent paths with non-overlapping edits/contracts. Preserve GREEN work and fix regressions at root cause.
- Distinguish source documentation, REST, WSS handshake, real WSS event, adapter implementation, adapter integration, automated tests, production deployment, Android E2E and physical-device E2E.
- Every GREEN claim requires exact commit, files, relevant test command/result and integration evidence appropriate to the claim. CI/build success alone never closes a feature or stage.
- Keep STATUS.md and status.json consistent with repository reality. Do not alter acceptance criteria or status data to manufacture progress.
- User-scoped feed lifecycle remains mandatory: one selected pair, stop old stream before new, exit closes streaming, manual OFF persists and no silent restart.

This 2 January 2027 owner directive supersedes earlier deadline dates in historical prompt copies. The explicit cTrader retirement and six-provider roster above supersede any historical cTrader acceptance text. Historical records remain preserved for auditability.


---

## OWNER MASTER SPECIFICATION ADDENDUM — 2 JANUARY 2027

This addendum is the latest owner-authorized continuation directive and supersedes older conflicting instructions in this file. Preserve all compatible repository rules and original Stage 1–6 acceptance criteria.

- Fixed provider roster: Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. cTrader is retired and must not be reactivated or scheduled for implementation.
- Architecture: MPOFAE complementary multi-provider aggregation with strict provider/venue/instrument/data-type attribution and venue-isolated books; one universal GLPE analysis engine integrated with MPOFAE.
- Preserve all 25 indicators and their honest NATIVE / DERIVED / ESTIMATED / UNAVAILABLE / UNVERIFIED capability labels. Do not imply algorithms or inputs exist merely because a capability row exists.
- User modes remain GLOBAL, INDONESIA, and PRECISION MODE ENTRY FOR INDONESIA. Local crypto sources remain Indodax, FLOQ, Pluang, and Binance.
- Permanent zero-cost requirement: Rp0; no paid service, paid tier, billing activation, payment method, or risky trial. Public API access is not redistribution permission.
- Stage deadlines: Stage 1–3 by 5 January 2027; Stage 4–6 by 7 January 2027. No unilateral date change, stage addition, scope reduction, stage skipping, or acceptance-criteria weakening.
- Streaming invariant: only the selected pair streams; stop the old pair before starting the new one; app exit means OFF; manual OFF persists across reopen until deliberate ON.
- Binance reporting must be concise and action-oriented. Do not repeatedly label Binance as BLOCKED; describe the precise unfinished operation or evidence instead. Never hide a real dependency or claim success without evidence.
- Continue from the current repository state. Preserve GREEN work, inspect history/contracts before edits, parallelize only independent work, run focused tests and regression tests, and update STATUS.md/status.json with evidence after changes.
- Never claim physical-device E2E, same-event Worker-to-APK delivery, live provider activation, rights approval, or Stage completion without direct evidence. Do not change production feed controls merely to create a test result.

---

# OWNER MASTER DIRECTIVE — 2 JANUARY 2027 (AUTHORITATIVE OVERRIDE)

This addendum is the latest owner-approved master specification and overrides any conflicting legacy text above or below. Preserve the existing six engineering Stages and their original acceptance criteria; never create, rename, reorder, skip, or reduce a Stage.

## Fixed deadlines
- Stage 1–3: complete by 5 January 2027.
- Stage 4–6: complete by 7 January 2027.
- No unilateral deadline change. Report unmet evidence honestly; do not manipulate status to appear complete.

## Fixed provider roster
The six providers are Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, and Hibachi. cTrader is retired and must not be reactivated, subscribed, or represented as an active roster provider. Preserve Binance and BiQuote GREEN work. Prioritize Lighter, Strike Finance, Alcor, Hibachi, and MPOFAE integration where independent work is safe. Indonesian crypto sources remain Indodax, FLOQ, Pluang, and Binance.

## Architecture and product invariants
- MPOFAE remains the provider aggregation foundation; GLPE is its universal analysis engine, not a replacement.
- Preserve all 25 named indicators and their evidence-based capability statuses.
- Keep Crypto, FX, Metals (including mandatory XAUUSD universe validation), and Indices CFD semantically distinct.
- Preserve source, venue, instrument, timestamp, data type, quality, and validation attribution. Never synthesize a cross-venue order book or represent proxy/tick volume as traded volume.
- Maintain GLOBAL MODE, INDONESIA MODE, and PRECISION MODE ENTRY FOR INDONESIA.
- DEZZTA CHART is read-only market intelligence, not a broker, order-execution platform, or automated trading system.
- Operational target remains Rp0. No paid service, billing activation, paid trial, VPS, or unauthorized data redistribution.

## Execution and evidence
Use parallel work only for independent paths. Audit repository state, history, contracts, Cloudflare and Android impact before editing. Preserve verified GREEN work. Run focused tests and regression checks after each relevant change. Update STATUS.md and status.json together when status evidence changes. GREEN requires implementation, integration, relevant test evidence, and explicit limitations; CI/build/deployment alone cannot close a Stage. Production feeds remain OFF unless the owner explicitly authorizes an authenticated ON action. User-scoped feed isolation and persistent manual OFF remain mandatory.

GLPE analytical stages A–F are distinct from engineering Stages 1–6. The latest owner master directive takes precedence over stale cTrader references and stale deadline wording in this legacy file.


---

## OWNER MASTER SPECIFICATION OVERRIDE — 2 JANUARY 2027

This section records the owner's latest master engineering prompt and supersedes any contradictory legacy instruction above.

- **Deadlines:** Stage 1–3 must meet their original acceptance criteria by 5 January 2027. Stage 4–6 must meet their original acceptance criteria by 7 January 2027. No date change without explicit owner approval.
- **Architecture:** MPOFAE remains the provider-specific multi-source aggregation engine. GLPE remains the integrated universal analysis method; it does not replace MPOFAE.
- **Fixed provider roster:** Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange and Hibachi. Do not add, remove or change provider roles without owner approval.
- **cTrader:** retired from the provider roster. Do not reconnect, activate or implement new cTrader feed paths. Historical cTrader-related Stage 1 evidence remains unresolved; do not silently mark it green or rewrite the original acceptance record.
- **Data integrity:** no synthetic market data presented as real, no cross-venue synthetic order books, and no conflation of spot, perpetual, futures, CFD or underlying instruments.
- **GLPE:** preserve all three user modes, all 25 indicators, asset-class semantics and explicit NATIVE / DERIVED / ESTIMATED / UNAVAILABLE / UNVERIFIED capability states.
- **Cost and lifecycle:** permanent Rp0 constraint; no paid service or billing activation. Keep user-scoped feed controls, single-active-pair streaming, manual OFF persistence and fail-closed defaults.
- **Stage control:** preserve the original six engineering Stage names, order, scope and acceptance criteria. GLPE analysis Stages A–F are separate and must never be substituted for engineering Stages 1–6.
- **Evidence:** CI, build, deployment, endpoint response or WebSocket handshake alone never proves end-to-end or physical-device acceptance.



## OWNER MASTER DIRECTIVE — 2 JANUARI 2027 (AUTHORITATIVE ADDENDUM)

Bagian ini merupakan arahan pemilik proyek yang lebih baru. Jika ada konflik dengan arahan lama di atas, ikuti arahan ini untuk seluruh keputusan produk/engineering, dengan urutan utama: integritas data dan keamanan live, keputusan pemilik terbaru, acceptance criteria Stage 1–6 yang asli, lalu aturan eksekusi.

### Deadline tetap
- Stage 1, 2, 3: selesai paling lambat 5 Januari 2027.
- Stage 4, 5, 6: selesai paling lambat 7 Januari 2027.
- Tidak boleh menggeser tanggal, mengurangi scope, mengubah nama/urutan Stage, membuat Stage baru, atau memindahkan acceptance criteria untuk membuat status tampak selesai.
- GLPE Stage A–F adalah pipeline analisis; bukan engineering Stage 1–6.

### Arsitektur dan roster tetap
- MPOFAE tetap menjadi engine agregasi market data multi-provider; GLPE tetap menjadi metode analisis Global-to-Local Precision Entry di atas MPOFAE.
- Roster utama tepat enam provider: Binance, Lighter, Strike Finance, BiQuote, Alcor Exchange, Hibachi. Jangan menambah, menghapus, mengganti, atau mengubah peran roster tanpa persetujuan pemilik.
- cTrader resmi dikeluarkan dari roster dan tidak boleh diaktifkan kembali. Jika ada acceptance criterion lama yang secara eksplisit mewajibkan cTrader (termasuk catatan S1-c lama), jangan mengubah criterion atau mengaktifkan cTrader untuk memenuhinya; tandai konflik/blocked dan minta keputusan pemilik pada titik itu.
- Sumber Crypto lokal yang dipantau: Indodax, FLOQ, Pluang, Binance. Jangan mengklaim dukungan kelas aset lain tanpa bukti.
- Provider, venue, market type, instrument, timestamp, data type, dan sequence identity harus dipertahankan. Jangan menggabungkan order book lintas venue atau menyamakan spot/perpetual/futures/CFD/underlying.
- Pertahankan seluruh 25 indikator. Capability status harus jujur: NATIVE, DERIVED, ESTIMATED, UNAVAILABLE, atau UNVERIFIED. Jangan menyatakan indikator terimplementasi hanya karena registry/UI menampilkannya.
- Tiga mode pengguna wajib dipertahankan: GLOBAL, INDONESIA, PRECISION MODE ENTRY FOR INDONESIA.

### Data, feed, dan compliance
- Hanya real market data. Jangan menampilkan synthetic/test fixture sebagai data pasar aktual.
- L1 quote bukan trade print; quote/tick volume bukan executed traded volume; L2 bukan MBO; order ID bukan identitas institusi; cancel bukan bukti spoofing; estimasi liquidation bukan liquidation event.
- User-scoped feed lifecycle wajib: satu pair aktif, hentikan pair lama sebelum pair baru, app exit menghentikan feed, manual OFF persisten sampai ON disengaja, dan tidak ada efek silang antar-user.
- Global/provider controls tetap fail-closed secara default. Jangan mengaktifkan feed, mengubah approval flag, memigrasikan production D1, atau deploy production sebagai jalan pintas.
- Zero-cost permanen (Rp0): tidak ada paid service, trial yang dapat menagih, VPS berbayar, aktivasi billing, atau payment method. Public API gratis tidak otomatis memberi hak redistribusi; hak tidak jelas = BLOCKED — RIGHTS VERIFICATION.
- Jangan mengubah endpoint/kontrak/komponen GREEN tanpa kebutuhan teknis dan regression evidence.

### Eksekusi dan pembuktian
- Kerja paralel hanya untuk workstream independen dan file tidak bertabrakan. Audit branch/commit/PR/CI serta API contracts sebelum mengedit.
- GREEN memerlukan bukti implementasi, commit, tes aktual, hasil, dan bukti integrasi sesuai tingkat klaim. CI/build/handshake/upstream diagnostic masing-masing tidak membuktikan Worker→APK same-event atau physical-device E2E.
- Stage tidak boleh dinyatakan selesai sebelum acceptance criteria aslinya dipenuhi dan regression diperiksa. Pertahankan STATUS.md dan status.json sesuai bukti aktual.
- Jangan mengubah scripts/cek_selesai.py atau workflow guard untuk meloloskan status.
- Laporkan blocker spesifik, lanjutkan pekerjaan independen, dan jangan membuat klaim progres/hasil yang tidak didukung bukti.


## OWNER ADDENDUM — UNIVERSAL CONFIGURATION, DATA CALIBRATION & PRECISION ENTRY — 2 JANUARY 2027

- Build hierarchical configuration profiles by asset class, provider, exchange, broker and canonical instrument. Only verified source specifications may populate price/quantity precision, tick size, lot size, contract size/multiplier, quote currency, timestamp units, session, freshness and latency limits.
- Preserve every raw provider event and its provider, venue, exchange/broker, instrument, market type, data type, timestamp and sequence attribution. Calibration output must retain a traceable link to raw data and the exact profile/version used.
- Normalize only explicitly declared encodings and units. Never silently round source prices, invent tick/contract specifications, convert tick/quote volume into executed volume, or collapse distinct spot/perpetual/futures/CFD/underlying instruments.
- Cross-source equivalence requires matching canonical instrument identity and compatible base/quote currency, settlement, market type and contract specification. Report natural venue basis and uncertainty; never synthesize a cross-venue order book.
- Validate crossed quotes, tick alignment, precision, future timestamps, stale/missing/duplicate/out-of-order events, sequence gaps, feed latency and drift. Preserve raw values when an observation is degraded or invalid.
- Use robust statistics (rolling median/MAD), volatility normalization and drift detection only on comparable observations. Confidence calibration must be based on labelled historical outcomes, out-of-sample and walk-forward validation; absent adequate evidence, confidence remains heuristic/not-probability. The 98% precision figure is a research target only, never a promise or forced threshold.
- Precision Entry must adapt to available data semantics and return BUY BIAS, SELL BIAS or WAIT. Missing, stale, non-comparable or conflicting evidence must force WAIT rather than fabricated confirmation.
- This addendum does not create a new engineering Stage, alter Stage 1–6 acceptance criteria, change the fixed six-provider roster, or authorize production feed activation, provider redistribution or paid services.
