#!/usr/bin/env python3
"""Proje modulleri, route'lari ve sembolleri icin KOD_HARITASI.md uretir."""

from __future__ import annotations

import re
from pathlib import Path

KOK = Path(__file__).resolve().parent.parent
CIKTI_DOSYASI = KOK / "KOD_HARITASI.md"

TS_SEMBOL = re.compile(
    r"^\s*export\s+(?:async\s+)?(?:function|const|class|type|interface|enum)\s+([A-Za-z0-9_]+)",
    re.MULTILINE,
)
PY_SEMBOL = re.compile(r"^(?:def|class)\s+([A-Za-z0-9_]+)", re.MULTILINE)


def _goreceli(yol: Path) -> str:
    return yol.relative_to(KOK).as_posix()


def _sembolleri_bul(yol: Path) -> list[str]:
    icerik = yol.read_text(encoding="utf-8", errors="ignore")
    if yol.suffix in {".ts", ".tsx"}:
        return TS_SEMBOL.findall(icerik)
    if yol.suffix == ".py":
        return [s for s in PY_SEMBOL.findall(icerik) if not s.startswith("_")]
    return []


def _route_mu(goreceli_yol: str) -> str | None:
    if goreceli_yol.startswith("src/app/api/") and goreceli_yol.endswith("/route.ts"):
        parca = goreceli_yol[len("src/app") : -len("/route.ts")]
        return f"API {parca}"
    if goreceli_yol.startswith("src/app/") and goreceli_yol.endswith("/page.tsx"):
        parca = goreceli_yol[len("src/app") : -len("/page.tsx")] or "/"
        return f"Sayfa {parca}"
    if goreceli_yol == "src/app/page.tsx":
        return "Sayfa /"
    return None


def harita_uret() -> str:
    dosyalar: list[Path] = []
    for klasor in ("src", "tests", "scripts"):
        hedef = KOK / klasor
        if not hedef.exists():
            continue
        for uzanti in ("*.ts", "*.tsx", "*.py", "*.ps1"):
            dosyalar.extend(hedef.rglob(uzanti))

    dosyalar = sorted(set(dosyalar), key=_goreceli)

    routelar: list[tuple[str, str]] = []
    moduller: list[tuple[str, int, list[str]]] = []

    for dosya in dosyalar:
        goreceli = _goreceli(dosya)
        satir_sayisi = len(dosya.read_text(encoding="utf-8", errors="ignore").splitlines())
        semboller = _sembolleri_bul(dosya)
        moduller.append((goreceli, satir_sayisi, semboller))
        route = _route_mu(goreceli)
        if route:
            routelar.append((route, goreceli))

    satirlar = [
        "# KOD_HARITASI.md",
        "",
        "> Bu dosya `python scripts/kod_haritasi_uret.py` tarafindan otomatik uretilir.",
        "",
        "## Route Haritasi",
        "",
    ]
    if routelar:
        for route, goreceli in routelar:
            satirlar.append(f"- `{route}` -> `{goreceli}`")
    else:
        satirlar.append("- Henuz route tanimli degil.")

    satirlar.extend(["", "## Moduller ve Semboller", ""])
    for goreceli, satir_sayisi, semboller in moduller:
        sembol_metni = ", ".join(f"`{s}`" for s in semboller) if semboller else "_sembol yok_"
        satirlar.append(f"- `{goreceli}` ({satir_sayisi} satir): {sembol_metni}")

    satirlar.append("")
    return "\n".join(satirlar)


def main() -> int:
    CIKTI_DOSYASI.write_text(harita_uret(), encoding="utf-8")
    print(f"KOD_HARITASI.md guncellendi: {CIKTI_DOSYASI}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
