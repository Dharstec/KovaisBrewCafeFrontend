@echo off
setlocal DisableDelayedExpansion
title AT POS - Check the gap between two USB jobs
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Get-Runtime.ps1" -CheckGap
set "RESULT=%ERRORLEVEL%"
pause
exit /b %RESULT%
