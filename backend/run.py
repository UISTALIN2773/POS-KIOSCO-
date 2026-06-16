import uvicorn
from app.main import app
import os
import sys

if __name__ == "__main__":
    # Cuando se ejecuta como .exe, PyInstaller cambia el entorno
    print("Iniciando Kiosco Pro Backend (API)...")
    uvicorn.run(app, host="127.0.0.1", port=8000)
