@echo off
chcp 65001 >nul
title Kendi Rotan - Anonim Istatistik Sorgulama
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\istatistik_sorgula.ps1"
echo.
pause
