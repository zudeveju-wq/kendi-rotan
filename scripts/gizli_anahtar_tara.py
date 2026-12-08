#!/usr/bin/env python3
"""Deterministik yerel ve CI gizli anahtar (secret) tarayicisi.

Yalnizca Python standart kutuphanesi ile calisir. Varsayilan olarak
`git ls-files` ile takip edilen dosyalari tarar; `--path` verilirse
belirtilen dosya veya dizini tarar.
"""

from __future__ import annotations

import argparse
import math
import re
import subprocess
import sys
from pathlib import Path

ATLANACAK_DOSYALAR = {
    "package-lock.json",
    "yarn.lock",
    "pnpm-lock.yaml",
    "poetry.lock",
    "Cargo.lock",
}

ATLANACAK_DIZINLER = {
    ".git",
    "node_modules",
    ".next",
    "out",
    "dist",
    "coverage",
    "__pycache__",
    ".work",
    "test-results",
}

BINARY_UZANTILAR = {
    ".png",
    ".jpg",
    ".jpeg",
    ".gif",
    ".webp",
    ".ico",
    ".svgz",
    ".pdf",
    ".woff",
    ".woff2",
    ".ttf",
    ".eot",
    ".otf",
    ".zip",
    ".gz",
    ".tar",
    ".jar",
    ".apk",
    ".aab",
    ".keystore",
    ".mp3",
    ".mp4",
    ".wav",
    ".bin",
    ".exe",
    ".dll",
    ".pyc",
}

PLACEHOLDER_BELIRTECLERI = (
    "example",
    "placeholder",
    "your_",
    "your-",
    "changeme",
    "password",
    "parola",
    "sifre",
    "dummy",
    "sample",
    "localhost",
    "127.0.0.1",
    "db.internal",
    "leak-pass",
    "***",
    "xxx",
    "<",
    ">",
    "${",
    "{{",
)

OZEL_ANAHTAR_DESENI = re.compile(
    "-----BEGIN " + r"(?:RSA |EC |OPENSSH |DSA |ENCRYPTED )?PRIVATE KEY-----"
)

KURALLAR: list[tuple[str, re.Pattern[str], bool]] = [
    (
        "Postgres/Neon gomulu parola",
        re.compile(
            r"postgres(?:ql)?://[^:\s'\"`]+:([^@\s'\"`]+)@[^\s/'\"`]+",
            re.IGNORECASE,
        ),
        True,
    ),
    (
        "GitHub erisim anahtari",
        re.compile(
            r"\b(?:ghp_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{22,}|"
            r"gho_[0-9A-Za-z]{20,}|ghs_[0-9A-Za-z]{20,})\b"
        ),
        False,
    ),
    (
        "Google API anahtari",
        re.compile(r"\bAIza[0-9A-Za-z\-_]{35}\b"),
        False,
    ),
    (
        "Google OAuth client secret",
        re.compile(r"\bGOCSPX-[0-9A-Za-z\-_]{20,}\b"),
        False,
    ),
    (
        "AWS erisim anahtari",
        re.compile(r"\bAKIA[0-9A-Z]{16}\b"),
        False,
    ),
    (
        "Stripe gizli anahtari",
        re.compile(r"\bsk_(?:live|test)_[0-9A-Za-z]{16,}\b"),
        False,
    ),
    (
        "Yuksek entropili sk- anahtari",
        re.compile(r"\bsk-(?:proj-)?[0-9A-Za-z\-_]{20,}\b"),
        False,
    ),
    (
        "Ozel anahtar blogu (PRIVATE KEY)",
        OZEL_ANAHTAR_DESENI,
        False,
    ),
]


def _shannon_entropi(metin: str) -> float:
    if not metin:
        return 0.0
    frekans: dict[str, int] = {}
    for ch in metin:
        frekans[ch] = frekans.get(ch, 0) + 1
    uzunluk = len(metin)
    return -sum((adet / uzunluk) * math.log2(adet / uzunluk) for adet in frekans.values())


def _maskele(deger: str) -> str:
    temiz = deger.strip()
    if len(temiz) <= 6:
        return "***MASKED***"
    return f"{temiz[:4]}***MASKED***"


def _placeholder_mi(metin: str) -> bool:
    kucuk = metin.lower()
    return any(belirtec in kucuk for belirtec in PLACEHOLDER_BELIRTECLERI)


def _binary_dosya_mi(dosya: Path) -> bool:
    if dosya.suffix.lower() in BINARY_UZANTILAR:
        return True
    try:
        with dosya.open("rb") as fh:
            parca = fh.read(4096)
        return b"\x00" in parca
    except OSError:
        return True


def _takip_edilen_dosyalar(kok: Path) -> list[Path]:
    sonuc = subprocess.run(
        ["git", "ls-files", "-z"],
        cwd=str(kok),
        capture_output=True,
        check=True,
    )
    yollar: list[Path] = []
    for ham in sonuc.stdout.split(b"\x00"):
        if not ham:
            continue
        yol = kok / ham.decode("utf-8", errors="surrogateescape")
        if yol.is_file():
            yollar.append(yol)
    return yollar


def _yol_altindaki_dosyalar(hedef: Path) -> list[Path]:
    if hedef.is_file():
        return [hedef]
    yollar: list[Path] = []
    for oge in sorted(hedef.rglob("*")):
        if not oge.is_file():
            continue
        if any(parca in ATLANACAK_DIZINLER for parca in oge.parts):
            continue
        yollar.append(oge)
    return yollar


def _dosya_tara(dosya: Path, gosterim_koku: Path) -> list[tuple[str, int, str, str]]:
    if dosya.name in ATLANACAK_DOSYALAR or _binary_dosya_mi(dosya):
        return []

    try:
        icerik = dosya.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return []

    try:
        goreli = dosya.resolve().relative_to(gosterim_koku.resolve()).as_posix()
    except ValueError:
        goreli = dosya.as_posix()

    bulgular: list[tuple[str, int, str, str]] = []
    for satir_no, satir in enumerate(icerik.splitlines(), start=1):
        for kural_adi, desen, postgres_kurali in KURALLAR:
            for eslesme in desen.finditer(satir):
                tam = eslesme.group(0)
                if postgres_kurali:
                    parola = eslesme.group(1) if eslesme.lastindex else tam
                    if _placeholder_mi(tam) or _placeholder_mi(parola):
                        continue
                elif kural_adi == "Yuksek entropili sk- anahtari":
                    govde = tam.split("-", 1)[-1]
                    if _placeholder_mi(tam):
                        continue
                    if not (any(c.isdigit() for c in govde) and any(c.isalpha() for c in govde)):
                        continue
                    if _shannon_entropi(govde) < 3.0:
                        continue
                bulgular.append((goreli, satir_no, kural_adi, _maskele(tam)))
    return bulgular


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Kendi Rotan gizli anahtar (secret) tarayicisi."
    )
    parser.add_argument(
        "--path",
        type=str,
        default=None,
        help="Git yerine belirtilen dosya veya dizini tara (test ve yerel dogrulama icin).",
    )
    args = parser.parse_args(argv)

    if args.path:
        hedef = Path(args.path).resolve()
        if not hedef.exists():
            print(f"[HATA] Hedef yol bulunamadi: {hedef}", file=sys.stderr)
            return 2
        gosterim_koku = hedef if hedef.is_dir() else hedef.parent
        dosyalar = _yol_altindaki_dosyalar(hedef)
    else:
        gosterim_koku = Path.cwd().resolve()
        try:
            dosyalar = _takip_edilen_dosyalar(gosterim_koku)
        except (subprocess.CalledProcessError, FileNotFoundError) as exc:
            print(f"[HATA] git ls-files calistirilamadi: {exc}", file=sys.stderr)
            return 2

    tum_bulgular: list[tuple[str, int, str, str]] = []
    taranan = 0
    for dosya in dosyalar:
        if dosya.name in ATLANACAK_DOSYALAR:
            continue
        taranan += 1
        tum_bulgular.extend(_dosya_tara(dosya, gosterim_koku))

    if tum_bulgular:
        print(f"[BASARISIZ] {len(tum_bulgular)} olasi gizli anahtar bulgusu tespit edildi:")
        for goreli, satir_no, kural_adi, maskeli in tum_bulgular:
            print(f"  - {goreli}:{satir_no} | {kural_adi} | {maskeli}")
        return 1

    print(f"[OK] Gizli anahtar taramasi temiz ({taranan} dosya tarandi).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
