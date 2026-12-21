@echo off
setlocal DisableDelayedExpansion
title AT POS - Check Printer
echo AT POS - Windows USB check
echo This check does not print or change settings.
echo.
powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "%~dp0Get-Runtime.ps1"
echo.
powershell.exe -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; try { $s = Get-Service -Name Spooler; Write-Host 'Print Spooler' $s.Status; if ($s.Status -ne 'Running') { Write-Host 'Start the Windows Print Spooler before billing.'; exit 1 }; $printers = @(Get-Printer | Where-Object { $_.Name -match 'POS|HOP|58' -or $_.PortName -match '^USB' }); if ($printers.Count -eq 0) { Write-Host 'No receipt or USB printer found. Check power, USB cable and driver.' }; foreach ($p in $printers) { Write-Host 'Printer' $p.Name '-' $p.PortName '-' $p.PrinterStatus; try { $jobs = @(Get-PrintJob -PrinterName $p.Name); Write-Host 'Jobs in queue' $jobs.Count } catch { Write-Host 'Cannot read this queue.' } } } catch { Write-Host 'Cannot list printers. Check Windows Printers and scanners.' }"
echo.
powershell.exe -NoProfile -NonInteractive -Command "try { $h = Invoke-RestMethod -Uri 'http://127.0.0.1:9123/health' -TimeoutSec 4 -MaximumRedirection 0 -ErrorAction Stop; if ($h.name -eq 'kovais-print-bridge' -and $h.ok -eq $true) { Write-Host 'Print Bridge running, version' $h.version } else { Write-Host 'Unexpected service on port 9123. Check Start Printer.bat.' } } catch { Write-Host 'Cannot reach Print Bridge. Open Start Printer.bat and keep it open.' }"
powershell.exe -NoProfile -NonInteractive -Command "try { Get-CimInstance -ClassName Win32_Printer -ErrorAction Stop | Where-Object { $_.PortName -match '^USB' -and $_.Name -match 'POS|HOP|58' -and $_.SeparatorFile } | ForEach-Object { Write-Host $_.Name 'has a separator page. Check Printer properties - Advanced - Separator Page.' } } catch { Write-Host 'Could not check the Windows separator page setting.' }"
if exist "%~dp0POS-site.txt" (
  echo Compare the allowed site shown in Start Printer.bat with the address in Settings - Printer.
) else (
  echo This folder has no saved billing site. Run Start Printer.bat to set it up.
)
echo.
echo If a job is waiting, check the Windows queue before trying again.
echo In the billing app select Settings - Printer - Check connection.
pause
