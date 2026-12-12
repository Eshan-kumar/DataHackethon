@echo off
echo Stopping Green Building HVAC & Comfort Optimization Agent servers...

taskkill /FI "WINDOWTITLE eq HVAC Agent - FastAPI Backend*" /T /F >nul 2>&1
taskkill /FI "WINDOWTITLE eq HVAC Agent - React Frontend*" /T /F >nul 2>&1

echo [OK] Backend (port 8000) and Frontend (port 5173) windows terminated.
