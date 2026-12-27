#!/usr/bin/env python3
"""Penjaga status DEZZTA CHART. HIJAU tanpa bukti yang lolos = GAGAL.
Pakai:  python3 scripts/cek_selesai.py        (cek pekerjaan tuntas)
        python3 scripts/cek_selesai.py --ci   (hanya tolak klaim palsu)
"""
import json, re, subprocess, sys

WAJIB = ["S1-a", "S1-b", "S1-c", "S1-d", "S1-e", "S1-f", "S1-g"]
IKON = {"hijau": "🟢", "kuning": "🟡", "merah": "🔴",
        "blocked": "⛔", "biru": "🔵", "belum": "⚪"}
PALSU = re.compile(r"^\s*(true\b|:|echo\b|printf\b|exit\b|ls\b|cat\b|pwd\b)|\|\||;\s*(true|exit 0)\b")

def main():
    ci = "--ci" in sys.argv
    with open("status.json", encoding="utf-8") as f:
        items = json.load(f)
    ids = [i.get("id") for i in items]
    gagal = []
    if sorted(ids, key=str) != WAJIB:
        gagal.append("Daftar item diubah: wajib persis " + ", ".join(WAJIB))

    for it in items:
        nama, st = it.get("id"), it.get("status")
        if st not in IKON:
            gagal.append(f"{nama}: status tidak dikenal: {st}")
            continue
        print(f"{IKON[st]} {nama} {it.get('tugas', '')}")
        if st == "hijau":
            bukti = it.get("bukti") or []
            if not bukti:
                gagal.append(f"{nama}: hijau tanpa bukti")
            for cmd in bukti:
                if PALSU.search(cmd):
                    gagal.append(f"{nama}: bukti palsu/kosong: {cmd}")
                    continue
                try:
                    ok = subprocess.run(cmd, shell=True, timeout=600).returncode == 0
                except subprocess.TimeoutExpired:
                    ok = False
                if not ok:
                    gagal.append(f"{nama}: bukti GAGAL: {cmd}")
        elif st in ("biru", "blocked") and not it.get("catatan"):
            gagal.append(f"{nama}: {st} wajib punya catatan")
        elif st in ("belum", "kuning", "merah") and not ci:
            gagal.append(f"{nama}: belum tuntas ({st})")

    if gagal:
        print("\nDITOLAK:")
        for g in gagal:
            print(" -", g)
        return 1
    print("\nLOLOS")
    return 0

if __name__ == "__main__":
    sys.exit(main())
