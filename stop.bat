@echo off
echo Stopping Green Building HVAC and Comfort Optimization Agent servers...

taskkill /FI "WINDOWTITLE eq HVAC Agent - FastAPI Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq HVAC Agent - React Frontend*" /T /F >nul 2>&1

for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5173 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>&1
)

echo [OK] Backend (port 8000) and Frontend (port 5173) stopped cleanly.
