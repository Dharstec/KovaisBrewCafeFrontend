@echo off
title AT POS - Reduce blank paper
echo This opens POS-58-Series properties. It does not print or change settings.
echo.
echo 1. Open the Device Settings tab. Look under Installable Options.
echo 2. For "Blank space at page's end" choose "Do not print" or "No blank".
echo 3. For "Feed distance after print" use the shortest distance that
echo    lets you tear below the last line. Leave room for the footer.
echo 4. Select Apply, then OK. Skip any options your driver does not offer.
echo.
echo If the printer has a different name, open Printers and scanners
echo in Windows, choose that printer and open Printer properties.
echo.
"%SystemRoot%\System32\rundll32.exe" "%SystemRoot%\System32\printui.dll",PrintUIEntry /p /n "POS-58-Series"
pause
