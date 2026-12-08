$ErrorActionPreference = "Stop"

function Invoke-Step {
    param(
        [string]$Title,
        [scriptblock]$Command
    )
    Write-Host "`n=== $Title ===" -ForegroundColor Cyan
    & $Command
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[BASARISIZ] $Title (Exit Code: $LASTEXITCODE)" -ForegroundColor Red
        exit $LASTEXITCODE
    }
    Write-Host "[OK] $Title" -ForegroundColor Green
}

Invoke-Step "1/7 Kod Haritasi Guncelleme" { python scripts/kod_haritasi_uret.py }
Invoke-Step "2/7 Gizli Anahtar Taramasi" { python scripts/gizli_anahtar_tara.py }
Invoke-Step "3/7 TypeScript Kontrolu (tsc)" { npm run typecheck }
Invoke-Step "4/7 ESLint Kontrolu" { npm run lint }
Invoke-Step "5/7 Mimari ve Birim Testler" { npm test }
Invoke-Step "6/7 Production Build (next build)" { npm run build }

Write-Host "`n=== 7/7 Bagimlilik Guvenlik Kontrolu (npm audit & pip-audit) ===" -ForegroundColor Cyan
npm audit --omit=dev --audit-level=high
if ($LASTEXITCODE -ne 0) {
    Write-Host "[BASARISIZ] npm audit yuksek/kritik zafiyet veya erisim hatasi bildirdi (Exit Code: $LASTEXITCODE)" -ForegroundColor Red
    exit $LASTEXITCODE
}

$pipAuditCmd = Get-Command pip-audit -ErrorAction SilentlyContinue
if ($null -eq $pipAuditCmd) {
    Write-Host "[UYARI] pip-audit yerel Windows ortaminda kurulu degil. Kurulum icin: python -m pip install pip-audit (CI ortaminda zorunludur)." -ForegroundColor Yellow
} else {
    pip-audit --progress-spinner off
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[BASARISIZ] pip-audit guvenlik zafiyeti bildirdi (Exit Code: $LASTEXITCODE)" -ForegroundColor Red
        exit $LASTEXITCODE
    }
}
Write-Host "[OK] 7/7 Bagimlilik Guvenlik Kontrolu (npm audit & pip-audit)" -ForegroundColor Green

Write-Host "`nTum kalite kapisi kontrolleri basariyla gecti." -ForegroundColor Green
