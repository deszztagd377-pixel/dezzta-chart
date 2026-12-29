#!/usr/bin/env python3
"""Penjaga status DEZZTA CHART. HIJAU tanpa bukti yang lolos = GAGAL.
Pakai:  python3 scripts/cek_selesai.py        (cek pekerjaan tuntas)
        python3 scripts/cek_selesai.py --ci   (hanya tolak klaim palsu)
"""
import json, re, subprocess, sys

WAJIB = ["S1-a", "S1-b", "S1-c", "S1-d", "S1-e", "S1-f", "S1-g"]
DEPENDENSI = {
    "S1-b": ("S1-a",),
    "S1-d": ("S1-a", "S1-c"),
    "S1-e": ("S1-a", "S1-b", "S1-c", "S1-d"),
    "S1-f": ("S1-a", "S1-b", "S1-c", "S1-d"),
    "S1-g": tuple(WAJIB[:-1]),
}
IKON = {"hijau": "🟢", "kuning": "🟡", "merah": "🔴",
        "blocked": "⛔", "biru": "🔵", "belum": "⚪"}
PALSU = re.compile(r"^\s*(true\b|:|echo\b|printf\b|exit\b|ls\b|cat\b|pwd\b)|\|\||;\s*(true|exit 0)\b")

def validate_status_dependencies(items):
    """Reject BLUE/GREEN claims while their upstream Stage 1 dependencies are not GREEN."""
    by_id = {item.get("id"): item for item in items}
    errors = []
    for item_id, prerequisites in DEPENDENSI.items():
        item = by_id.get(item_id)
        if not item or item.get("status") not in ("biru", "hijau"):
            continue
        unfinished = [dep for dep in prerequisites if by_id.get(dep, {}).get("status") != "hijau"]
        if unfinished:
            errors.append(f"{item_id}: status {item.get('status')} tidak sah sebelum dependensi hijau: {', '.join(unfinished)}")
    return errors


def main():
    ci = "--ci" in sys.argv
    with open("status.json", encoding="utf-8") as f:
        items = json.load(f)
    ids = [i.get("id") for i in items]
    gagal = validate_status_dependencies(items)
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
    if ci:
        print("\nVALIDASI STATUS CI LULUS — INI BUKAN PENUTUPAN STAGE 1")
    else:
        print("\nSEMUA ITEM STAGE 1 HIJAU")
    return 0

if __name__ == "__main__":
    sys.exit(main())
