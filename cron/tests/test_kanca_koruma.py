"""Kanca koruma (scripts/kanca_koruma.py) alt surec ve kodlama testleri (K7)."""

from __future__ import annotations

import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HOOK_SCRIPT = Path(os.environ.get("KANCA_TEST_SCRIPT") or (ROOT / "scripts" / "kanca_koruma.py"))
UNICODE_TEXT = "Tamam \u2705 \u015e\u011e \u201c\u00f6rnek\u201d \u2019metin\u2019"


def _run_hook(raw_bytes: bytes, extra_env: dict[str, str] | None = None) -> tuple[int, str, str]:
    env = os.environ.copy()
    env["PYTHONIOENCODING"] = "cp1254"
    if extra_env:
        env.update(extra_env)
    proc = subprocess.run(
        [sys.executable, str(HOOK_SCRIPT)],
        input=raw_bytes,
        capture_output=True,
        env=env,
        timeout=15,
        check=False,
    )
    return (
        proc.returncode,
        proc.stdout.decode("utf-8", errors="replace"),
        proc.stderr.decode("utf-8", errors="replace"),
    )


def _run_event(payload: object, extra_env: dict[str, str] | None = None) -> tuple[int, dict, str]:
    raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    code, out, err = _run_hook(raw, extra_env=extra_env)
    assert code == 0, f"Beklenen cikis 0, gelen {code}; stderr={err}"
    return code, json.loads(out), err


def test_zararsiz_unicode_yazma_izin_verilir():
    _, data, _ = _run_event(
        {
            "hookEventName": "PreToolUse",
            "toolCall": {
                "name": "write_file",
                "args": {"Path": "src/ornek.ts", "Content": f"// {UNICODE_TEXT}\nexport const x = 1;\n"},
            },
        }
    )
    assert data.get("decision") == "allow"


def test_git_push_force_reddedilir():
    _, data, _ = _run_event(
        {
            "hookEventName": "PreToolUse",
            "toolCall": {
                "name": "run_command",
                "args": {"CommandLine": f"echo {UNICODE_TEXT}; git push --force origin feat/x"},
            },
        }
    )
    assert data.get("decision") == "deny"
    assert "Force-push" in data.get("reason", "")


def test_env_okuma_reddedilir():
    _, data, _ = _run_event(
        {
            "hookEventName": "PreToolUse",
            "toolCall": {
                "name": "read_file",
                "args": {"Path": ".env", "Content": UNICODE_TEXT},
            },
        }
    )
    assert data.get("decision") == "deny"
    assert ".env" in data.get("reason", "")


def test_sahte_anahtar_deseni_reddedilir():
    # Gizli anahtar tarayicisini tetiklememek icin parcalardan birlestirilir.
    fake_key = "AK" + "IA" + "01234567" + "89ABCDEF"
    _, data, _ = _run_event(
        {
            "hookEventName": "PreToolUse",
            "toolCall": {
                "name": "write_file",
                "args": {"Path": "src/leak.ts", "Content": f"{UNICODE_TEXT}\nconst k = '{fake_key}';"},
            },
        }
    )
    assert data.get("decision") == "deny"
    assert "AWS" in data.get("reason", "")


def test_bozuk_json_fail_closed_deny():
    code, out, err = _run_hook("{bozuk json".encode("utf-8"))
    assert code == 0, f"stderr={err}"
    assert json.loads(out).get("decision") == "deny"


def test_bos_girdi_fail_closed_deny():
    code, out, err = _run_hook(b"   \n")
    assert code == 0, f"stderr={err}"
    assert json.loads(out).get("decision") == "deny"


def test_ic_hata_fail_closed_deny():
    code, out, err = _run_hook(json.dumps({"hookEventName": "PreToolUse", "toolCall": "bozuk"}).encode("utf-8"))
    assert code == 0, f"stderr={err}"
    assert json.loads(out).get("decision") == "deny"


def test_beklenmeyen_ic_hata_fail_closed_deny():
    # Gecersiz UTF-8 baytlari acik tur denetimlerinden once UnicodeDecodeError uretir;
    # yalniz main() icindeki dis `except Exception` blogu tarafindan yakalanabilir.
    code, out, err = _run_hook(b"\xff\xfe")
    assert code == 0, f"stderr={err}"
    assert json.loads(out).get("decision") == "deny"


def test_401_satir_uyarisi_overwrite_result_ile_doner():
    with tempfile.TemporaryDirectory() as tmp_dir:
        big_file = Path(tmp_dir) / "uzun.ts"
        big_file.write_text("\n".join(f"export const v{i} = {i};" for i in range(401)), encoding="utf-8")

        _, data, err = _run_event(
            {
                "hookEventName": "PostToolUse",
                "toolCall": {"name": "write_file", "args": {"Path": str(big_file)}},
                "result": f"Dosya yazildi {UNICODE_TEXT}",
            }
        )
        assert "overwriteResult" in data
        assert data["overwriteResult"].startswith(f"Dosya yazildi {UNICODE_TEXT}")
        assert "[UYARI]" in data["overwriteResult"]
        assert "401 satir" in data["overwriteResult"]
        assert err == ""

        _, data_non_str, _ = _run_event(
            {
                "hookEventName": "PostToolUse",
                "toolCall": {"name": "write_file", "args": {"Path": str(big_file)}},
                "result": {"ok": True},
            }
        )
        assert data_non_str == {}


def test_git_commit_dal_ogrenilemezse_reddedilir():
    import importlib.util
    from unittest import mock

    # Kendi gecici Git deposunu kurar; gercek deponun dalindan bagimsizdir.
    with tempfile.TemporaryDirectory() as repo_dir:
        def _git(*args: str) -> None:
            subprocess.run(["git", *args], cwd=repo_dir, check=True, capture_output=True)

        _git("init", "-b", "main")
        _git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--allow-empty", "-m", "init")

        payload = {
            "hookEventName": "PreToolUse",
            "cwd": repo_dir,
            "toolCall": {"name": "run_command", "args": {"CommandLine": "git commit -m test"}},
        }

        # 1) main dalinda commit -> deny
        _, data_main, _ = _run_event(payload)
        assert data_main.get("decision") == "deny"
        assert "main" in data_main.get("reason", "").lower()

        # 2) ozellik dalinda commit -> allow
        _git("checkout", "-b", "feat/kanca-test")
        _, data_feat, _ = _run_event(payload)
        assert data_feat.get("decision") == "allow"

        # 3) git bulunamiyor (bos PATH, alt surec) -> deny
        _, data_missing, _ = _run_event(payload, extra_env={"PATH": ""})
        assert data_missing.get("decision") == "deny"
        assert "dal" in data_missing.get("reason", "").lower()

        # 4) git zaman asimina ugruyor (TimeoutExpired) -> deny
        spec = importlib.util.spec_from_file_location("kanca_test_mod", HOOK_SCRIPT)
        assert spec and spec.loader
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        with mock.patch.object(mod.subprocess, "run", side_effect=subprocess.TimeoutExpired(["git"], 3)):
            data_timeout = mod._pre_tool_use(payload["toolCall"], repo_dir)
        assert data_timeout.get("decision") == "deny"
        assert "dal" in data_timeout.get("reason", "").lower()
