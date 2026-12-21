@echo off
setlocal DisableDelayedExpansion
title Kovai's Brew Cafe - USB Printer
set "NODE=%~dp0runtime\node.exe"
if exist "%NODE%" goto start
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Extract the entire portable kit or install Node.js LTS from https://nodejs.org/.
  pause
  exit /b 1
)
set "NODE=node.exe"
:start
"%NODE%" "%~dp0setup.js"
if errorlevel 1 pause
