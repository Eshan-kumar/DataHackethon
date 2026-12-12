# Project Rules: Green Building HVAC & Comfort Optimization Agent

- Always activate `.venv` before running any Python, pip, or pytest command.
- Always resolve data paths relative to the project root (`./data/`), never absolute user paths.
- Never use downstream target columns (`Carbon_Emission_kgCO2`, `Sustainability_Performance_Class`, `Environmental_Impact_Score`, `Resource_Optimization_Score`, `Lifecycle_Optimization_Score`) as input features when predicting `Grid_Energy_Consumption_kWh` or `Occupant_Comfort_Score`.
- Keep all ML training logic in `/ml`, FastAPI routes in `/backend`, and React UI in `/frontend`.
- Before finishing any module, run a verification command in the terminal to prove the code executes with zero errors.