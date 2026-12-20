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

Invoke-Step "1/8 Kod Haritasi Guncelleme" { python scripts/kod_haritasi_uret.py }
Invoke-Step "2/8 Gizli Anahtar Taramasi" { python scripts/gizli_anahtar_tara.py }
Invoke-Step "3/8 TypeScript Kontrolu (tsc)" { npm run typecheck }
Invoke-Step "4/8 ESLint Kontrolu" { npm run lint }
Invoke-Step "5/8 Mimari ve Birim Testler" { npm test }

Write-Host "`n=== 6/8 Production Build (next build) ===" -ForegroundColor Cyan
$projectRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$projectRootRegex = [regex]::Escape($projectRoot)
$devProcs = @()
try {
    $nodeProcs = Get-CimInstance Win32_Process -Filter "Name = 'node.exe'" -ErrorAction Stop
    $devProcs = @($nodeProcs | Where-Object {
        $cmd = $_.CommandLine
        $cmd -and ($cmd -match "next(\.cmd|\s|[/\\]dist[/\\]bin[/\\]next).*dev\b") -and ($cmd -match $projectRootRegex)
    })
} catch {
    Write-Host "[BASARISIZ] Acik 'next dev' sureci sorgulanamadi (fail-closed): $($_.Exception.Message)" -ForegroundColor Red
    exit 1
}
if ($devProcs.Count -gt 0) {
    Write-Host "[BASARISIZ] Bu proje icin acik 'npm run dev' (next dev) sureci tespit edildi (PID: $(($devProcs.ProcessId) -join ', ')). E2E ve build oncesi kapatin." -ForegroundColor Red
    exit 1
}
npm run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "[BASARISIZ] 6/8 Production Build (next build) (Exit Code: $LASTEXITCODE)" -ForegroundColor Red
    exit $LASTEXITCODE
}
Write-Host "[OK] 6/8 Production Build (next build)" -ForegroundColor Green

Invoke-Step "7/8 Playwright E2E Testleri" { npx playwright test }

Write-Host "`n=== 8/8 Bagimlilik Guvenlik Kontrolu (npm audit & pip-audit) ===" -ForegroundColor Cyan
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
Write-Host "[OK] 8/8 Bagimlilik Guvenlik Kontrolu (npm audit & pip-audit)" -ForegroundColor Green

Write-Host "`nTum kalite kapisi kontrolleri basariyla gecti." -ForegroundColor Green
