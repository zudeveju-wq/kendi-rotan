@echo off
setlocal EnableExtensions
chcp 65001 >nul
cd /d "%~dp0"

rem Cift tiklaninca proje kokunde calisir. Hata olursa pencere acik kalir.

set "CURRENT_BRANCH="
for /f "delims=" %%B in ('git rev-parse --abbrev-ref HEAD 2^>nul') do set "CURRENT_BRANCH=%%B"
if not defined CURRENT_BRANCH (
  echo Git deposu veya aktif dal okunamadi. Islem durduruldu.
  pause
  exit /b 1
)

if /I "%CURRENT_BRANCH%"=="main" goto :BranchOk

powershell -NoProfile -Command "Write-Host 'UYARI: Aktif dal main degil.' -ForegroundColor Red; Write-Host 'Aktif dal: %CURRENT_BRANCH%' -ForegroundColor Red; Write-Host 'Varsayilan secim iptaldir. Devam etmek icin E yazin.' -ForegroundColor Red"
set "DEVAM=H"
set /p "DEVAM=Devam etmek istiyor musunuz? (E/H): "
if /I not "%DEVAM%"=="E" (
  echo Islem iptal edildi.
  pause
  exit /b 0
)

:BranchOk
echo.
echo Degisen dosyalar:
git status --short
git status --short | findstr /R "." >nul
if errorlevel 1 (
  echo Gonderilecek degisiklik bulunamadi.
  pause
  exit /b 0
)

echo.
echo Kalite kapisi calisiyor...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\kalite_kapisi.ps1"
if errorlevel 1 (
  echo.
  echo Kalite kapisi basarisiz oldu. Commit ve push iptal edildi.
  pause
  exit /b 1
)

echo.
echo Guncel degisiklik listesi:
git status --short

echo.
set "COMMIT_MSG="
set /p "COMMIT_MSG=Kisa commit aciklamasi: "
if not defined COMMIT_MSG goto :DefaultMsg
if "%COMMIT_MSG%"=="" goto :DefaultMsg
goto :MsgReady

:DefaultMsg
set "STAMP="
for /f "usebackq delims=" %%T in (`powershell -NoProfile -Command "Get-Date -Format 'yyyy-MM-dd HH:mm'"`) do set "STAMP=%%T"
if not defined STAMP (
  echo Tarih damgasi uretilemedi. Commit iptal edildi.
  pause
  exit /b 1
)
set "COMMIT_MSG=chore: manuel guncelleme (%STAMP%)"

:MsgReady
echo Commit mesaji: "%COMMIT_MSG%"
set "ONAY=H"
set /p "ONAY=Bu degisiklikler commit edilip origin/%CURRENT_BRANCH% uzerine gonderilsin mi? (E/H): "
if /I "%ONAY%"=="E" goto :Publish
echo Islem iptal edildi. Commit ve push yapilmadi.
pause
exit /b 0

:Publish
git add -A
if errorlevel 1 goto :AddFail
git commit -m "%COMMIT_MSG%"
if errorlevel 1 goto :CommitFail
git push origin "%CURRENT_BRANCH%"
if errorlevel 1 goto :PushFail
echo.
echo Tamamlandi! Degisiklikler GitHub'a gonderildi.
pause
exit /b 0

:AddFail
echo git add basarisiz oldu. Commit ve push iptal edildi.
pause
exit /b 1

:CommitFail
echo git commit basarisiz oldu. Push iptal edildi.
pause
exit /b 1

:PushFail
echo git push basarisiz oldu.
pause
exit /b 1
