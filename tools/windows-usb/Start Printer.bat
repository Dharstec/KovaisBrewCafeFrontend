@echo off
setlocal DisableDelayedExpansion
title Kovai's Brew Cafe - USB Printer
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Get-Runtime.ps1" -Start
set "RESULT=%ERRORLEVEL%"
if not "%RESULT%"=="0" pause
exit /b %RESULT%
