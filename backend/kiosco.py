import uvicorn
import threading
import os
import sys
import time
import traceback
import requests
import socket
from app.main import app
from fastapi.staticfiles import StaticFiles
from starlette.responses import FileResponse
from fastapi import Request
from fastapi.responses import Response
from starlette.exceptions import HTTPException as StarletteHTTPException

# Mount the frontend static files
# When running as PyInstaller .exe, sys._MEIPASS is the temp folder with bundled files
if getattr(sys, 'frozen', False):
    frontend_dir = os.path.join(sys._MEIPASS, "frontend_dist")
    app_data_dir = os.path.join(os.environ.get("APPDATA", ""), "KioscoPro")
else:
    frontend_dir = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist")
    app_data_dir = os.path.dirname(os.path.abspath(__file__))

os.makedirs(app_data_dir, exist_ok=True)
launcher_log_path = os.path.join(app_data_dir, "launcher.log")
server_port = 8000


def log_launcher(message: str):
    timestamp = time.strftime("%Y-%m-%d %H:%M:%S")
    try:
        with open(launcher_log_path, "a", encoding="utf-8") as f:
            f.write(f"[{timestamp}] {message}\n")
    except Exception:
        pass


def hide_console_window():
    if os.name != "nt":
        return
    try:
        import ctypes

        kernel32 = ctypes.windll.kernel32
        user32 = ctypes.windll.user32
        hwnd = kernel32.GetConsoleWindow()
        if hwnd:
            user32.ShowWindow(hwnd, 0)
    except Exception as exc:
        log_launcher(f"No se pudo ocultar la consola: {exc}")


def ensure_standard_streams():
    # Windowed executables may start without stdout/stderr; uvicorn expects isatty().
    try:
        if sys.stdout is None:
            sys.stdout = open(os.devnull, "w", encoding="utf-8")
        if sys.stderr is None:
            sys.stderr = open(os.devnull, "w", encoding="utf-8")
    except Exception as exc:
        log_launcher(f"No se pudieron preparar los streams estandar: {exc}")


def find_free_port(preferred_port: int = 8000) -> int:
    # Prefer 8000, but fall back to any available local port to avoid startup collisions.
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            sock.bind(("127.0.0.1", preferred_port))
            return preferred_port
        except OSError:
            sock.bind(("127.0.0.1", 0))
            return sock.getsockname()[1]

# Ensure index.html exists, if not, write a simple fallback to verify it's serving
if not os.path.exists(os.path.join(frontend_dir, "index.html")) and getattr(sys, 'frozen', False):
    os.makedirs(frontend_dir, exist_ok=True)
    with open(os.path.join(frontend_dir, "index.html"), "w") as f:
        f.write("<h1>Frontend no compilado correctamente. Por favor, corre 'npm run build' en frontend antes de compilar.</h1>")

@app.get("/")
async def serve_index():
    # If running from EXE, serve directly from sys._MEIPASS
    if getattr(sys, 'frozen', False):
        index_path = os.path.join(sys._MEIPASS, "frontend_dist", "index.html")
    else:
        index_path = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist", "index.html")
        
    if not os.path.exists(index_path):
        return Response(status_code=404, content='{"detail":"Frontend no encontrado"}', media_type="application/json")
    return FileResponse(index_path)

if getattr(sys, 'frozen', False):
    assets_dir = os.path.join(sys._MEIPASS, "frontend_dist", "assets")
else:
    assets_dir = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist", "assets")

if os.path.exists(assets_dir):
    app.mount("/assets", StaticFiles(directory=assets_dir), name="assets")

@app.exception_handler(404)
async def custom_404_handler(request: Request, exc):
    # API paths
    if request.url.path.startswith("/api/") or any(request.url.path.strip("/").startswith(p) for p in ["auth", "users", "products", "categories", "cash", "sales", "config"]):
        return Response(status_code=404, content='{"detail":"Not Found"}', media_type="application/json")
    
    # React Router fallback
    if getattr(sys, 'frozen', False):
        index_path = os.path.join(sys._MEIPASS, "frontend_dist", "index.html")
    else:
        index_path = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist", "index.html")
        
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return Response(status_code=404, content='{"detail":"Frontend no encontrado"}', media_type="application/json")

@app.get("/{full_path:path}")
async def serve_frontend(request: Request, full_path: str):
    # API requests
    api_prefixes = ["auth/", "users", "products", "categories", "cash/", "sales", "config", "image-proxy", "docs", "openapi.json"]
    if any(full_path.startswith(prefix) for prefix in api_prefixes):
        return Response(status_code=404, content='{"detail":"Not Found"}', media_type="application/json")
        
    # Static files
    if getattr(sys, 'frozen', False):
        file_path = os.path.join(sys._MEIPASS, "frontend_dist", full_path)
        index_path = os.path.join(sys._MEIPASS, "frontend_dist", "index.html")
    else:
        file_path = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist", full_path)
        index_path = os.path.join(os.path.dirname(__file__), "..", "frontend", "dist", "index.html")

    if os.path.isfile(file_path):
        return FileResponse(file_path)
    
    # React Router fallback
    if os.path.exists(index_path):
        return FileResponse(index_path)
    return Response(status_code=404, content='{"detail":"Frontend no encontrado"}', media_type="application/json")

def run_server():
    try:
        log_launcher(f"Iniciando servidor interno en 127.0.0.1:{server_port}")
        uvicorn.run(
            app,
            host="127.0.0.1",
            port=server_port,
            log_level="error",
            access_log=False,
            log_config=None,
        )
    except Exception as exc:
        log_launcher(f"Error al iniciar el servidor: {exc}")
        log_launcher(traceback.format_exc())
        raise

def wait_for_server():
    # Wait for the server to be ready before showing the window
    for attempt in range(30):
        try:
            response = requests.get(f"http://127.0.0.1:{server_port}/", timeout=1)
            if response.status_code == 200:
                log_launcher(f"Servidor disponible tras {attempt + 1} intento(s)")
                return True
            log_launcher(
                f"Servidor respondio con estado {response.status_code} en intento {attempt + 1}"
            )
            time.sleep(0.5)
            continue
        except requests.exceptions.ConnectionError:
            time.sleep(0.5)
        except Exception as exc:
            log_launcher(f"Error esperando el servidor: {exc}")
            time.sleep(0.5)
    return False

if __name__ == "__main__":
    try:
        log_launcher("Lanzador iniciado")
        if getattr(sys, "frozen", False):
            hide_console_window()
            ensure_standard_streams()
        server_port = find_free_port(8000)
        log_launcher(f"Puerto seleccionado: {server_port}")
        server_thread = threading.Thread(target=run_server, daemon=True, name="KioscoServerThread")
        server_thread.start()

        if wait_for_server():
            log_launcher("Abriendo ventana nativa")
            import webview
            webview.create_window(
                'Mi Kiosco Local',
                f'http://127.0.0.1:{server_port}/',
                width=1200,
                height=800,
                min_size=(800, 600),
            )
            webview.start()
            log_launcher("Ventana cerrada por el usuario")
            sys.exit(0)

        log_launcher("El servidor no pudo iniciar dentro del tiempo esperado")
        sys.exit(1)
    except Exception as exc:
        log_launcher(f"Error fatal del lanzador: {exc}")
        log_launcher(traceback.format_exc())
        raise
