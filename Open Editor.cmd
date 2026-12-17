@echo off
setlocal
title Open Editor
echo Opening Editor...
powershell.exe -NoLogo -NoProfile -NonInteractive -File "%~dp0start.ps1"
if errorlevel 1 (
    echo.
    pause
    exit /b 1
)
