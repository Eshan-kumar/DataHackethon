"""SQLite persistence for optimization audit history."""

from __future__ import annotations

from datetime import datetime, timezone
from pathlib import Path
import sqlite3
from typing import Any

DEFAULT_DB_PATH = Path("./data/optimization_history.db")


def _connect(db_path: Path = DEFAULT_DB_PATH) -> sqlite3.Connection:
    """Open a SQLite connection with row dictionary access."""
    db_path.parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(str(db_path))
    conn.row_factory = sqlite3.Row
    return conn


def init_db(db_path: Path = DEFAULT_DB_PATH) -> None:
    """Create optimization_runs audit table if it does not exist."""
    with _connect(db_path) as conn:
        conn.execute(
            """
            CREATE TABLE IF NOT EXISTS optimization_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                building_id TEXT NOT NULL,
                building_type TEXT NOT NULL,
                comfort_priority REAL NOT NULL,
                baseline_kwh REAL NOT NULL,
                optimized_kwh REAL NOT NULL,
                kwh_saved REAL NOT NULL,
                bms_approved INTEGER NOT NULL,
                created_at TEXT NOT NULL
            )
            """
        )
        conn.commit()


def log_optimization_run(
    building_id: str,
    building_type: str,
    comfort_priority: float,
    baseline_kwh: float,
    optimized_kwh: float,
    kwh_saved: float,
    bms_approved: bool,
    db_path: Path = DEFAULT_DB_PATH,
) -> None:
    """Persist a single optimization dispatch event to SQLite."""
    init_db(db_path)
    created_at = datetime.now(timezone.utc).isoformat()
    with _connect(db_path) as conn:
        conn.execute(
            """
            INSERT INTO optimization_runs (
                building_id, building_type, comfort_priority,
                baseline_kwh, optimized_kwh, kwh_saved, bms_approved, created_at
            )
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                building_id,
                building_type,
                float(comfort_priority),
                float(baseline_kwh),
                float(optimized_kwh),
                float(kwh_saved),
                1 if bms_approved else 0,
                created_at,
            ),
        )
        conn.commit()


def get_recent_runs(limit: int = 25, db_path: Path = DEFAULT_DB_PATH) -> list[dict[str, Any]]:
    """Return the most recent optimization runs ordered newest first."""
    init_db(db_path)
    with _connect(db_path) as conn:
        rows = conn.execute(
            """
            SELECT id, building_id, building_type, comfort_priority,
                   baseline_kwh, optimized_kwh, kwh_saved, bms_approved, created_at
            FROM optimization_runs
            ORDER BY id DESC
            LIMIT ?
            """,
            (int(limit),),
        ).fetchall()
    return [
        {
            "id": int(r["id"]),
            "building_id": str(r["building_id"]),
            "building_type": str(r["building_type"]),
            "comfort_priority": float(r["comfort_priority"]),
            "baseline_kwh": float(r["baseline_kwh"]),
            "optimized_kwh": float(r["optimized_kwh"]),
            "kwh_saved": float(r["kwh_saved"]),
            "bms_approved": bool(r["bms_approved"]),
            "created_at": str(r["created_at"]),
        }
        for r in rows
    ]
