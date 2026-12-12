@echo off
setlocal
cd /d "%~dp0"

echo [0/3] Freeing ports 8000 and 5173 if already in use...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":8000 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>&1
)
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":5173 " ^| findstr "LISTENING"') do (
    if not "%%a"=="0" taskkill /F /PID %%a >nul 2>&1
)

if not exist ".venv\Scripts\activate.bat" (
    echo [ERROR] Virtual environment not found at .venv\Scripts\activate.bat
    echo Please create the virtual environment first: python -m venv .venv
    pause
    exit /b 1
)

if not exist "artifacts\energy_model.joblib" (
    echo [INFO] Trained artifacts not found. Running python -m ml.train...
    call ".venv\Scripts\activate.bat"
    python -m ml.train
    if errorlevel 1 (
        echo [ERROR] Model training failed.
        pause
        exit /b 1
    )
)

echo [1/3] Starting FastAPI Backend on http://127.0.0.1:8000 ...
start "HVAC Agent - FastAPI Backend" cmd /k "cd /d "%~dp0" && call ".venv\Scripts\activate.bat" && python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"

ping -n 5 127.0.0.1 >nul

echo [2/3] Starting React Frontend on http://localhost:5173 ...
start "HVAC Agent - React Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev -- --port 5173"

ping -n 5 127.0.0.1 >nul

echo [3/3] Opening http://localhost:5173 in your default browser...
start "" "http://localhost:5173"

echo [OK] Green Building HVAC and Comfort Optimization Agent is running!
endlocal
