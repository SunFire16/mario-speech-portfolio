@echo off
cd /d "%~dp0"
echo ==================================================
echo   Comprimiendo videos y publicando en linea...
echo ==================================================
node tools\sync-videos.mjs --publish
echo.
pause
