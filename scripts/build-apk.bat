@echo off
setlocal
cd /d "%~dp0.."

rem Builds the Android APK with the toolchains in .toolchains: the web bundle
rem first, then Capacitor copies it into the Android project, then Gradle
rem assembles a debug and a signed release APK.

set "JAVA_HOME=%CD%\.toolchains\jdk-21.0.12.1+1"
set "ANDROID_SDK_ROOT=%CD%\.toolchains\android-sdk"
set "ANDROID_HOME=%ANDROID_SDK_ROOT%"

if not exist "%JAVA_HOME%\bin\java.exe" (
    echo [build-apk] Missing JDK at %JAVA_HOME%
    exit /b 1
)
if not exist "%ANDROID_SDK_ROOT%" (
    echo [build-apk] Missing Android SDK at %ANDROID_SDK_ROOT%
    exit /b 1
)

echo [build-apk] Building the web bundle...
call npx vite build --config vite.mobile.config.mts
if errorlevel 1 exit /b 1

echo [build-apk] Copying it into the Android project...
call npx cap sync android
if errorlevel 1 exit /b 1

echo [build-apk] Ensuring Android logo and splash assets...
call powershell -ExecutionPolicy Bypass -File scripts\generate-android-assets.ps1
if errorlevel 1 exit /b 1

echo [build-apk] Assembling APKs...
pushd android
call gradlew.bat assembleDebug assembleRelease
set "RESULT=%errorlevel%"
popd
if not "%RESULT%"=="0" exit /b %RESULT%

echo [build-apk] Done:
echo   %CD%\android\app\build\outputs\apk\debug\app-debug.apk
echo   %CD%\android\app\build\outputs\apk\release\app-release.apk
endlocal