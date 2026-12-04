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


def _env_dosyasi_mi(yol: str) -> bool:
    if not yol:
        return False
    ad = Path(yol.replace("\\", "/")).name.lower()
    if ad == ".env.example":
        return False
    return ad == ".env" or ad.startswith(".env.")


def _aktif_git_dali(cwd: str) -> str:
    try:
        sonuc = subprocess.run(
            ["git", "rev-parse", "--abbrev-ref", "HEAD"],
            cwd=cwd or os.getcwd(),
            capture_output=True,
            text=True,
            timeout=3,
            check=False,
        )
        return sonuc.stdout.strip()
    except Exception:
        return ""


def _pre_tool_use(tool_call: dict, cwd: str) -> dict:
    ad = tool_call.get("name", "")
    args = tool_call.get("args") or {}

    hedef_yol = str(args.get("Path") or args.get("path") or "")
    if _env_dosyasi_mi(hedef_yol):
        return {
            "decision": "deny",
            "reason": f".env dosyasina dogrudan erisim yasaktir: {hedef_yol}",
        }

    icerik = str(args.get("Content") or args.get("Replacement") or "")
    for desen, mesaj in GIZLI_DESENLER:
        if desen.search(icerik):
            return {"decision": "deny", "reason": mesaj}

    if ad == "run_command":
        komut = str(args.get("CommandLine") or args.get("command") or "")
        for desen, mesaj in GIZLI_DESENLER:
            if desen.search(komut):
                return {"decision": "deny", "reason": mesaj}

        if re.search(r"(^|[;&|\s])(cat|type|Get-Content|gc)\s+[^\n]*\.env(\.|$|\s)", komut, re.IGNORECASE):
            if ".env.example" not in komut:
                return {
                    "decision": "deny",
                    "reason": "Komut icinden .env dosyasi okunamaz.",
                }

        if re.search(r"\bgit\s+push\b.*(--force|-f\b)", komut):
            return {
                "decision": "deny",
                "reason": "Force-push (git push --force / -f) yasaktir.",
            }

        if re.search(r"\bgit\s+push\b.*\bmain\b", komut):
            return {
                "decision": "deny",
                "reason": "main dalina dogrudan push yasaktir.",
            }

        if re.search(r"\bgit\s+commit\b", komut) and _aktif_git_dali(cwd) == "main":
            return {
                "decision": "deny",
                "reason": "main dalina dogrudan commit yasaktir; ozellik dali kullanin.",
            }

    return {"decision": "allow"}


def _post_tool_use(tool_call: dict) -> dict:
    args = tool_call.get("args") or {}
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

    if satir_sayisi > MAX_DOSYA_SATIRI:
        print(
            f"[UYARI] {dosya.name} {satir_sayisi} satir oldu "
            f"(Anayasa siniri <= {MAX_DOSYA_SATIRI} satir). Dosyayi bolun.",
            file=sys.stderr,
        )
    return {}


def main() -> int:
    ham = sys.stdin.read().strip()
    if not ham:
        print(json.dumps({"decision": "allow"}))
        return 0

    try:
        olay = json.loads(ham)
    except json.JSONDecodeError:
        print(json.dumps({"decision": "allow"}))
        return 0

    etkinlik = olay.get("hookEventName", "")
    tool_call = olay.get("toolCall") or {}
    cwd = str(olay.get("cwd") or os.getcwd())

    if etkinlik == "PreToolUse":
        cikti = _pre_tool_use(tool_call, cwd)
    elif etkinlik == "PostToolUse":
        cikti = _post_tool_use(tool_call)
    else:
        cikti = {"decision": "allow"}

    print(json.dumps(cikti, ensure_ascii=False))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
