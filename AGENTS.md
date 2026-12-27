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
