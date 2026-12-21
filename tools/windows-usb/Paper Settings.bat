@echo off
title AT POS - Reduce blank paper
echo This opens POS-58-Series properties. It does not print or change settings.
echo.
echo 1. Open the Device Settings tab. Look under Installable Options.
echo 2. For "Blank space at page's end" choose "Do not print" or "No blank".
echo 3. For the manual blade, set "Paper Cutting" to "No Cutting [No Feeding]".
echo 4. Choose the shortest "Feed distance after print" that clears the footer.
echo 5. Turn off "NV Logo" if the driver adds a logo above the cafe logo.
echo 6. Select Apply, then OK. Skip any options your driver does not offer.
echo.
echo If the printer has a different name, open Printers and scanners
echo in Windows, choose that printer and open Printer properties.
echo.
"%SystemRoot%\System32\rundll32.exe" "%SystemRoot%\System32\printui.dll",PrintUIEntry /p /n "POS-58-Series"
pause
