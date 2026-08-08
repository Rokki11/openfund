@echo off
cd /d "%~dp0"
start "OpenFund-Proxy" /min cmd /c "node proxy.js && pause"
ping -n 3 127.0.0.1 >nul
start "" "%~dp0index.html"
