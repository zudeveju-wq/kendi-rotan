#!/usr/bin/env python3
"""Antigravity PreToolUse ve PostToolUse guvenlik/kalite kancasi."""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

MAX_DOSYA_SATIRI = 400
SATIR_SINIRI_ISTISNALARI = {"KOD_HARITASI.md", "package-lock.json"}

GIZLI_DESENLER = [
    (re.compile(r"AKIA[0-9A-Z]{16}"), "AWS erisim anahtari deseni tespit edildi."),
    (re.compile(r"sk_live_[0-9a-zA-Z]{16,}"), "Canli Stripe gizli anahtari tespit edildi."),
    (re.compile(r"ghp_[0-9a-zA-Z]{20,}"), "GitHub personal access token tespit edildi."),
    (
        re.compile(r"postgres(?:ql)?://[^:\s]+:[^@\s]+@[^\s/]+/[^\s]+", re.IGNORECASE),
        "Canli/kimlik bilgili Postgres baglanti dizesi tespit edildi.",
    ),
]


def _write_json(payload: dict) -> None:
    veri = (json.dumps(payload, ensure_ascii=False) + "\n").encode("utf-8")
    sys.stdout.buffer.write(veri)
    sys.stdout.buffer.flush()


def _deny(reason: str) -> dict:
    return {"decision": "deny", "reason": reason}


def _env_dosyasi_mi(yol: str) -> bool:
    if not yol:
        return False
    ad = Path(yol.replace("\\", "/")).name.lower()
    if ad == ".env.example":
        return False
    return ad == ".env" or ad.startswith(".env.")


def _aktif_git_dali(cwd: str) -> str | None:
    try:
        sonuc = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=cwd or os.getcwd(),
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=3,
            check=False,
        )
        if sonuc.returncode != 0:
            return None
        dal = sonuc.stdout.strip()
        return dal or None
    except Exception:
        return None


def _pre_tool_use(tool_call: dict, cwd: str) -> dict:
    ad = tool_call.get("name", "")
    args = tool_call.get("args")
    if args is None:
        args = {}
    if not isinstance(args, dict):
        return _deny("Kanca ic hatasi: gecersiz arac argumanlari.")

    hedef_yol = str(args.get("Path") or args.get("path") or "")
    if _env_dosyasi_mi(hedef_yol):
        return _deny(f".env dosyasina dogrudan erisim yasaktir: {hedef_yol}")

    icerik = str(args.get("Content") or args.get("Replacement") or "")
    for desen, mesaj in GIZLI_DESENLER:
        if desen.search(icerik):
            return _deny(mesaj)

    if ad == "run_command":
        komut = str(args.get("CommandLine") or args.get("command") or "")
        for desen, mesaj in GIZLI_DESENLER:
            if desen.search(komut):
                return _deny(mesaj)

        if re.search(
            r"(^|[;&|\s])(cat|type|Get-Content|gc)\s+[^\n]*\.env(\.|$|\s)",
            komut,
            re.IGNORECASE,
        ):
            if ".env.example" not in komut:
                return _deny("Komut icinden .env dosyasi okunamaz.")

        if re.search(r"\bgit\s+push\b.*(--force|-f\b)", komut):
            return _deny("Force-push (git push --force / -f) yasaktir.")

        if re.search(r"\bgit\s+push\b.*\bmain\b", komut):
            return _deny("main dalina dogrudan push yasaktir.")

        if re.search(r"\bgit\s+commit\b", komut):
            aktif_dal = _aktif_git_dali(cwd)
            if aktif_dal is None:
                return _deny("Aktif Git dali belirlenemedi; guvenlik nedeniyle commit reddedildi.")
            if aktif_dal == "main":
                return _deny("main dalina dogrudan commit yasaktir; ozellik dali kullanin.")

    return {"decision": "allow"}


def _post_tool_use(tool_call: dict, result: object) -> dict:
    args = tool_call.get("args") or {}
    if not isinstance(args, dict):
        return {}
    hedef_yol = str(args.get("Path") or args.get("path") or "")
    if not hedef_yol:
        return {}

    dosya = Path(hedef_yol)
    if dosya.name in SATIR_SINIRI_ISTISNALARI or not dosya.is_file():
        return {}

    try:
        satir_sayisi = len(dosya.read_text(encoding="utf-8", errors="ignore").splitlines())
    except OSError:
        return {}

    if satir_sayisi > MAX_DOSYA_SATIRI and isinstance(result, str):
        uyari = (
            f"\n[UYARI] {dosya.name} {satir_sayisi} satir oldu "
            f"(Anayasa siniri <= {MAX_DOSYA_SATIRI} satir). Dosyayi bolun."
        )
        return {"overwriteResult": f"{result}{uyari}"}
    return {}


def main() -> int:
    try:
        ham_bayt = sys.stdin.buffer.read()
        ham = ham_bayt.decode("utf-8").strip()
        if not ham:
            _write_json(_deny("Kanca girdisi bos (fail-closed)."))
            return 0

        olay = json.loads(ham)
        if not isinstance(olay, dict):
            _write_json(_deny("Kanca girdisi nesne degil (fail-closed)."))
            return 0

        etkinlik = olay.get("hookEventName", "")
        tool_call = olay.get("toolCall")
        if tool_call is None:
            tool_call = {}
        if not isinstance(tool_call, dict):
            _write_json(_deny("Kanca ic hatasi: toolCall nesne degil."))
            return 0

        cwd = str(olay.get("cwd") or os.getcwd())
        if etkinlik == "PreToolUse":
            cikti = _pre_tool_use(tool_call, cwd)
        elif etkinlik == "PostToolUse":
            cikti = _post_tool_use(tool_call, olay.get("result"))
        else:
            cikti = {"decision": "allow"}

        _write_json(cikti)
    except Exception:
        _write_json(_deny("Kanca ic hatasi (fail-closed)."))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
