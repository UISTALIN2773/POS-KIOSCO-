import os
import sys
from pathlib import Path
from sqlalchemy.ext.asyncio import create_async_engine, AsyncSession
from sqlalchemy.orm import sessionmaker, declarative_base
from sqlalchemy.pool import NullPool
from sqlalchemy import event

def resolve_data_dir() -> Path:
    if getattr(sys, "frozen", False):
        candidates = []
        appdata = os.environ.get("APPDATA")
        local_appdata = os.environ.get("LOCALAPPDATA")
        if appdata:
            candidates.append(Path(appdata) / "KioscoPro")
        if local_appdata:
            candidates.append(Path(local_appdata) / "KioscoPro")
        candidates.append(Path.home() / "AppData" / "Roaming" / "KioscoPro")
        candidates.append(Path.home() / ".kiosco_pro")
        for candidate in candidates:
            try:
                candidate.mkdir(parents=True, exist_ok=True)
                return candidate.resolve()
            except OSError:
                continue
        raise RuntimeError("No se pudo crear un directorio de datos para KioscoPro")

    return Path(__file__).resolve().parents[1]


DATA_DIR = resolve_data_dir()
db_path = (DATA_DIR / "kiosco.db").resolve()
SQLALCHEMY_DATABASE_URL = f"sqlite+aiosqlite:///{db_path.as_posix()}"

engine = create_async_engine(
    SQLALCHEMY_DATABASE_URL,
    connect_args={"timeout": 30.0},
    poolclass=NullPool
)

@event.listens_for(engine.sync_engine, "connect")
def set_sqlite_pragma(dbapi_connection, connection_record):
    cursor = dbapi_connection.cursor()
    cursor.execute("PRAGMA journal_mode=WAL")
    cursor.execute("PRAGMA synchronous=NORMAL")
    cursor.execute("PRAGMA busy_timeout=30000")
    cursor.close()

SessionLocal = sessionmaker(
    autocommit=False, autoflush=False, bind=engine, class_=AsyncSession, expire_on_commit=False
)

Base = declarative_base()

async def get_db():
    async with SessionLocal() as session:
        yield session
