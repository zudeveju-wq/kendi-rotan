$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Write-Host "==========================================" -ForegroundColor Cyan
Write-Host "  Kendi Rotan - Anonim Istatistik Ozeti" -ForegroundColor Cyan
Write-Host "==========================================" -ForegroundColor Cyan
Write-Host ""

$token = $env:STATS_ADMIN_TOKEN
if ([string]::IsNullOrWhiteSpace($token)) {
    $secureToken = Read-Host "STATS_ADMIN_TOKEN girin (ekranda gorunmez)" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secureToken)
    try {
        $token = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

$token = if ($null -ne $token) { $token.Trim() } else { "" }
if ($token.Length -lt 16) {
    Write-Host "[HATA] Gecerli bir STATS_ADMIN_TOKEN girilmedi (en az 16 karakter)." -ForegroundColor Red
    exit 1
}

$daysInput = Read-Host "Kac gunluk rapor getirilsin? (1-90, varsayilan: 30)"
if ([string]::IsNullOrWhiteSpace($daysInput)) {
    $days = 30
} else {
    $parsed = 0
    if (-not [int]::TryParse($daysInput.Trim(), [ref]$parsed) -or $parsed -lt 1 -or $parsed -gt 90) {
        Write-Host "[HATA] Gun sayisi 1 ile 90 arasinda bir tam sayi olmalidir." -ForegroundColor Red
        exit 1
    }
    $days = $parsed
}

$uri = "https://www.kendirotan.app/api/stats/anonymous?days=$days"
Write-Host ""
Write-Host "Sorgulaniyor: $uri ..." -ForegroundColor Yellow

try {
    $response = Invoke-RestMethod -Method Get -Uri $uri -Headers @{
        Authorization = "Bearer $token"
    }
} catch {
    $statusCode = $null
    if ($_.Exception.Response -and $_.Exception.Response.StatusCode) {
        $statusCode = [int]$_.Exception.Response.StatusCode
    }
    if ($statusCode -eq 401) {
        Write-Host "[HATA] 401 Yetkisiz: STATS_ADMIN_TOKEN hatali veya Vercel'de tanimli degil." -ForegroundColor Red
    } elseif ($statusCode -eq 503) {
        Write-Host "[HATA] 503 Veritabani yapilandirilmamis." -ForegroundColor Red
    } else {
        Write-Host "[HATA] Istek basarisiz: $($_.Exception.Message)" -ForegroundColor Red
    }
    exit 1
}

Write-Host ""
Write-Host "--- Son $($response.days) Gun: Olay Bazli Toplamlar ---" -ForegroundColor Green
$totalRows = @()
if ($null -ne $response.totalsByEvent) {
    foreach ($prop in $response.totalsByEvent.PSObject.Properties) {
        $totalRows += [PSCustomObject]@{
            Olay   = $prop.Name
            Toplam = $prop.Value
        }
    }
}

if ($totalRows.Count -eq 0) {
    Write-Host "(Kayitli olay bulunamadi)" -ForegroundColor DarkGray
} else {
    $totalRows | Sort-Object -Property Toplam -Descending | Format-Table -AutoSize
}

Write-Host "--- Gunluk Kirilim ---" -ForegroundColor Green
if ($null -eq $response.daily -or $response.daily.Count -eq 0) {
    Write-Host "(Gunluk kayit bulunamadi)" -ForegroundColor DarkGray
} else {
    $response.daily |
        Select-Object @{ Name = "Tarih"; Expression = { $_.stat_date } },
                      @{ Name = "Olay"; Expression = { $_.event_type } },
                      @{ Name = "Platform"; Expression = { $_.platform } },
                      @{ Name = "Adet"; Expression = { $_.event_count } } |
        Format-Table -AutoSize
}

Write-Host ""
Write-Host "--- Son $($response.days) Gun: Teknik Hata Kodlari (KR-*) ---" -ForegroundColor Green
$errRows = @()
if ($null -ne $response.totalsByErrorCode) {
    foreach ($prop in $response.totalsByErrorCode.PSObject.Properties) {
        $errRows += [PSCustomObject]@{
            HataKodu = $prop.Name
            Toplam   = $prop.Value
        }
    }
}

if ($errRows.Count -eq 0) {
    Write-Host "(Kayitli teknik hata kodu bulunamadi)" -ForegroundColor DarkGray
} else {
    $errRows | Sort-Object -Property Toplam -Descending | Format-Table -AutoSize
}

Write-Host ""
Write-Host "--- Piyasa / Cron Saglik Ozeti (/api/health) ---" -ForegroundColor Green
$healthUri = "https://www.kendirotan.app/api/health"
try {
    $health = Invoke-RestMethod -Method Get -Uri $healthUri
    $totalAssets = if ($null -ne $health.marketCache) { [int]$health.marketCache.totalAssets } else { 0 }
    $staleCount = if ($null -ne $health.marketCache) { [int]$health.marketCache.staleCount } else { 0 }
    $freshCount = [Math]::Max(0, $totalAssets - $staleCount)
    $lastUpdated = if ($null -ne $health.marketCache -and $health.marketCache.lastUpdatedAt) { $health.marketCache.lastUpdatedAt } else { "-" }
    [PSCustomObject]@{
        Durum         = $health.status
        Veritabani    = $health.db
        ToplamVarlik  = $totalAssets
        TazeVarlik    = $freshCount
        BayatVarlik   = $staleCount
        SonGuncelleme = $lastUpdated
    } | Format-Table -AutoSize
} catch {
    Write-Host "[UYARI] /api/health ozeti alinamadi." -ForegroundColor Yellow
}
