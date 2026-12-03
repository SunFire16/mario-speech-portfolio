@echo off
cd /d "%~dp0"
echo ==================================================
echo   Comprimiendo videos de videos-inbox\ ...
echo ==================================================
node tools\sync-videos.mjs
echo.
pause
