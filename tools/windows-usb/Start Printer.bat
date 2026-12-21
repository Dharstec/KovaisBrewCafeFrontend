@echo off
setlocal
title Kovai's Brew Cafe - USB Printer
where node.exe >nul 2>nul
if errorlevel 1 (
  echo Install Node.js LTS from https://nodejs.org/ and reopen Start Printer.bat.
  pause
  exit /b 1
)
node.exe "%~dp0setup.js"
if errorlevel 1 pause
