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

Invoke-Step "1/5 Kod Haritasi Guncelleme" { python scripts/kod_haritasi_uret.py }
Invoke-Step "2/5 TypeScript Kontrolu (tsc)" { npm run typecheck }
Invoke-Step "3/5 ESLint Kontrolu" { npm run lint }
Invoke-Step "4/5 Mimari ve Birim Testler" { npm test }
Invoke-Step "5/5 Production Build (next build)" { npm run build }

Write-Host "`nTum kalite kapisi kontrolleri basariyla gecti." -ForegroundColor Green
