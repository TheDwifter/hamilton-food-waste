@echo off
rem Serves this folder on this computer and opens the model in Chrome. Needs Python. Close the small window to stop.
cd /d "%~dp0"
start "Food waste in Hamilton (close to stop)" /min python -m http.server 5190
timeout /t 2 /nobreak >nul
start "" chrome "http://localhost:5190/"
