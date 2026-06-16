from pathlib import Path
import PyInstaller.__main__

backend_dir = Path(__file__).resolve().parent
frontend_dist = (backend_dir / ".." / "frontend" / "dist").resolve()
icon_path = backend_dir / "icon.ico"

if not frontend_dist.exists():
    raise FileNotFoundError(
        f"No existe el frontend compilado en: {frontend_dist}. Ejecuta `npm run build` en frontend antes de crear el .exe."
    )

build_args = [
    "kiosco.py",
    "--name=KioscoPro",
    "--onefile",
    "--windowed",
    "--noupx",
    f"--icon={icon_path}",
    f"--add-data={frontend_dist};frontend_dist",
    "--collect-all=webview",
    "--hidden-import=uvicorn",
    "--hidden-import=fastapi",
    "--hidden-import=starlette",
    "--hidden-import=pydantic",
    "--hidden-import=sqlalchemy",
    "--hidden-import=aiosqlite",
    "--hidden-import=greenlet",
    "--hidden-import=requests",
    "--hidden-import=jose",
    "--hidden-import=jwt",
    "--hidden-import=multipart",
    "--hidden-import=bcrypt",
    "--hidden-import=clr",
    "--clean",
]

PyInstaller.__main__.run(build_args)
