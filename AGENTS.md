# DEZZTA CHART: aturan kerja agen

APK analisis order flow, BUKAN eksekusi transaksi. Branch: work/cloudflare-native-backend.
Tenggat Stage 1-6: sebelum 5 Januari 2027. Sekarang Stage 1. Dilarang menambah stage.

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
