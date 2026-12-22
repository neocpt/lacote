@echo off
rem Compile, installe et lance la version d'essai de La Cote sur le telephone branche en USB.
set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
set "ADB=%LOCALAPPDATA%\Android\Sdk\platform-tools\adb.exe"
call "%~dp0gradlew.bat" -p "%~dp0." assembleDebug || exit /b 1
"%ADB%" install -r "%~dp0app\build\outputs\apk\debug\app-debug.apk" || exit /b 1
"%ADB%" shell am start -n com.neo.lacote.essai/com.neo.lacote.MainActivity
