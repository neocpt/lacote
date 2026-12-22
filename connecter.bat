@echo off
rem Relie le telephone au PC par le Wi-Fi (debogage sans fil), pour tester La Cote sans cable.
setlocal
set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
"%ADB%" start-server >nul 2>&1
echo.
set /p ADDR=1. Adresse de la fenetre d'association (ex. 192.168.1.20:37123) : 
echo 2. Tape ensuite le code a 6 chiffres affiche sur le telephone.
"%ADB%" pair %ADDR%
if errorlevel 1 goto rate
timeout /t 4 /nobreak >nul
"%ADB%" devices | findstr /r /c:"device$" >nul && goto ok
echo.
set /p ADDR2=3. Ferme la fenetre du code. Adresse affichee sous "Adresse IP et port" : 
"%ADB%" connect %ADDR2%
timeout /t 2 /nobreak >nul
"%ADB%" devices | findstr /r /c:"device$" >nul && goto ok
:rate
echo.
echo Pas connecte. Relance connecter.bat avec un nouveau code.
exit /b 1
:ok
echo.
echo C'est connecte. Tu peux revenir a Claude.
