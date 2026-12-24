@echo off
setlocal
title Muse Studio
cd /d "%~dp0"

set "REBUILD=0"
if /i "%~1"=="--rebuild" set "REBUILD=1"
if /i "%~1"=="/rebuild" set "REBUILD=1"

where node >nul 2>nul
if errorlevel 1 (
    echo [Muse Studio] Error: Node.js was not found on your PATH.
    echo Please install Node.js ^(LTS^) from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

where npm >nul 2>nul
if errorlevel 1 (
    echo [Muse Studio] Error: npm was not found on your PATH.
    echo Please reinstall Node.js ^(LTS^) from https://nodejs.org/ and try again.
    echo.
    pause
    exit /b 1
)

if not exist "node_modules\" (
    echo [Muse Studio] Installing dependencies ^(first-time setup^)...
    call npm install
    if errorlevel 1 (
        echo.
        echo [Muse Studio] Error: npm install failed. See the output above for details.
        pause
        exit /b 1
    )
)

if "%REBUILD%"=="1" (
    echo [Muse Studio] Rebuilding application...
    call npm run build
    if errorlevel 1 (
        echo.
        echo [Muse Studio] Error: Build failed. See the output above for details.
        pause
        exit /b 1
    )
) else if not exist "out\main\index.js" (
    echo [Muse Studio] Building application...
    call npm run build
    if errorlevel 1 (
        echo.
        echo [Muse Studio] Error: Build failed. See the output above for details.
        pause
        exit /b 1
    )
)

set "ELECTRON_EXE=%~dp0node_modules\electron\dist\electron.exe"
if not exist "%ELECTRON_EXE%" (
    echo [Muse Studio] Error: Electron executable was not found at:
    echo   %ELECTRON_EXE%
    echo Try running "npm install" in this folder and then launch again.
    echo.
    pause
    exit /b 1
)

echo [Muse Studio] Launching Muse Studio...
set "ELECTRON_RUN_AS_NODE="
start "" "%ELECTRON_EXE%" .
exit /b 0
