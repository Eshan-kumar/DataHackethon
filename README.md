# Smart Green Building Control Center

**Green Building HVAC & Comfort Optimization Agent** built for the **TRIGON 2.0 Data Hackathon 2026**.

Commercial and institutional buildings frequently waste energy by running heavy HVAC (`>350 kW`) under low occupancy (`<40%`) or keeping perimeter lighting high despite strong natural daylight. This platform pairs a **two-layer ML anomaly radar** with a **SciPy SLSQP setpoint optimizer**, an **interactive 3D building digital twin**, and a **Gemini-powered facility agent** to identify waste and recommend safe, comfort-preserving dispatch actions.

---

## Architecture

```
React + Vite + Tailwind + Three.js (frontend/)
        │  REST / JSON (/api/*)
        ▼
FastAPI Backend (backend/main.py)
  ├── Surrogate & Anomaly Scoring (artifacts/*.joblib)
  ├── SciPy SLSQP Optimizer + Safety Guardrails (ml/optimizer.py)
  └── Gemini Facility Copilot (backend/agent_service.py)
```

- **`ml/`**: Data loading, imputation, feature engineering (`ml/data_loader.py`), multi-model CV training (`ml/train.py`), two-layer anomaly detection (`ml/anomaly.py`), and SciPy SLSQP optimization (`ml/optimizer.py`).
- **`backend/`**: FastAPI API (`backend/main.py`), Pydantic schemas (`backend/schemas.py`), and AI copilot (`backend/agent_service.py`).
- **`frontend/`**: React 19 + Recharts + Three.js 3D twin across three tabs:
  1. **Lifecycle & Energy Forecast** (`OverviewTab.jsx`)
  2. **Anomaly & Waste Radar** (`AnomalyRadarTab.jsx`)
  3. **Interactive Facility Agent** (`AgentOptimizerTab.jsx`, `ThreeBuildingTwin.jsx`)

---

## Quick Start (Windows)

### 1. One-Command Launch
```bat
start.bat
```
This activates `.venv`, trains ML artifacts into `./artifacts/` if missing (`python -m ml.train`), starts FastAPI on `http://127.0.0.1:8000`, and starts Vite on `http://localhost:5173`. Run `stop.bat` to stop both servers.

### 2. Manual Setup
```powershell
# Backend & ML
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
python -m ml.train
uvicorn backend.main:app --host 127.0.0.1 --port 8000

# Frontend (new terminal)
cd frontend
npm install
npm run dev
```

Copy `backend/.env.example` to `backend/.env` and set `GEMINI_API_KEY` to enable live Gemini responses in the Facility Agent chat.

---

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| `GET` | `/api/health` | API status, dataset row count, loaded artifacts check |
| `GET` | `/api/overview-metrics` | Portfolio KPIs, waste quadrant, building-type breakdown, model metrics |
| `GET` | `/api/buildings` | Paginated, searchable, filterable building list with anomaly flags |
| `POST` | `/api/optimize/{building_id}` | Run SciPy SLSQP optimization + sensor safety guardrails |
| `POST` | `/api/agent-chat` | Conversational facility explanation via Gemini (with deterministic fallback) |
| `POST` | `/api/upload-csv` | Upload and batch-score a custom building CSV |

---

## Documentation
- [Model Card & Judge Q&A Reference](docs/MODEL_CARD.md)
