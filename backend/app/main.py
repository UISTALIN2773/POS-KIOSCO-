from fastapi import FastAPI, Depends, HTTPException, File, UploadFile, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from starlette.responses import Response
from starlette.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession
from typing import List, Optional
from . import models, schemas, crud, database
from sqlalchemy.future import select
import os
import sys
import shutil
import urllib.request
from urllib.parse import urlparse
from jose import jwt, JWTError
from datetime import datetime, timedelta
import time

app = FastAPI(title="Kiosco Pro POS")

SECRET_KEY = os.getenv("POS_SECRET_KEY", "change-me")
ALGORITHM = "HS256"
ACCESS_TOKEN_EXPIRE_HOURS = 12
LOGIN_MAX_ATTEMPTS = 5
LOGIN_BLOCK_SECONDS = 300
_login_attempts: dict[str, dict[str, float]] = {}

# CORS for local network access
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Static files for product images (Ruta segura para .exe)
if getattr(sys, 'frozen', False):
    DATA_DIR = os.path.join(os.environ.get('APPDATA', ''), 'KioscoPro')
else:
    DATA_DIR = "."

static_dir = os.path.join(DATA_DIR, "static")
products_dir = os.path.join(static_dir, "products")
os.makedirs(products_dir, exist_ok=True)
app.mount("/static", StaticFiles(directory=static_dir), name="static")

if os.name == "nt":
    EXPORTS_DIR = os.path.join(os.environ.get("USERPROFILE", DATA_DIR), "Downloads")
else:
    EXPORTS_DIR = os.path.join(os.path.expanduser("~"), "Downloads")
if not os.path.isdir(EXPORTS_DIR):
    EXPORTS_DIR = os.path.join(DATA_DIR, "exports")
os.makedirs(EXPORTS_DIR, exist_ok=True)

@app.middleware("http")
async def auth_middleware(request: Request, call_next):
    if request.method == "OPTIONS":
        return await call_next(request)
    path = request.url.path
    if (
        path == "/"
        or path.startswith("/assets")
        or path.startswith("/auth/login")
        or path.startswith("/docs")
        or path.startswith("/openapi.json")
        or path.startswith("/static")
        or path.startswith("/image-proxy")
    ):
        return await call_next(request)

    auth = request.headers.get("Authorization", "")
    if not auth.startswith("Bearer "):
        return JSONResponse(status_code=401, content={"detail": "No autenticado"})
    token = auth.split(" ", 1)[1].strip()
    try:
        payload = jwt.decode(token, SECRET_KEY, algorithms=[ALGORITHM])
        sub = payload.get("sub")
        role = payload.get("role")
        if not sub:
            return JSONResponse(status_code=401, content={"detail": "Token inválido"})
        request.state.user_id = int(sub)
        request.state.user_role = role
    except Exception:
        return JSONResponse(status_code=401, content={"detail": "Token inválido o expirado"})

    return await call_next(request)

async def get_current_user(request: Request, db: AsyncSession = Depends(database.get_db)):
    user_id = getattr(request.state, "user_id", None)
    if not user_id:
        raise HTTPException(status_code=401, detail="No autenticado")
    user = await db.get(models.User, user_id)
    if not user or not user.is_active:
        raise HTTPException(status_code=401, detail="Sesión expirada")
    return user

def create_access_token(*, user: models.User):
    expire = datetime.utcnow() + timedelta(hours=ACCESS_TOKEN_EXPIRE_HOURS)
    to_encode = {"sub": str(user.id), "role": user.role, "exp": expire}
    return jwt.encode(to_encode, SECRET_KEY, algorithm=ALGORITHM)

@app.get("/image-proxy")
def image_proxy(url: str = Query(..., min_length=8, max_length=2048)):
    parsed = urlparse(url)
    if parsed.scheme not in {"http", "https"}:
        raise HTTPException(status_code=400, detail="URL inválida")
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            content_type = (resp.headers.get("Content-Type") or "application/octet-stream").split(";")[0].strip()
            data = resp.read(2_000_000)
        if not content_type.startswith("image/"):
            raise HTTPException(status_code=415, detail="La URL no devuelve una imagen")
        return Response(content=data, media_type=content_type, headers={"Cache-Control": "public, max-age=86400"})
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(status_code=502, detail="No se pudo obtener la imagen")

@app.post("/export-file", response_model=schemas.ExportFileResponse)
async def export_file(payload: schemas.ExportFileRequest, current_user: models.User = Depends(get_current_user)):
    safe_name = os.path.basename(payload.filename or "").strip()
    if not safe_name:
        raise HTTPException(status_code=400, detail="Nombre de archivo inválido")

    target_path = os.path.join(EXPORTS_DIR, safe_name)
    try:
        with open(target_path, "w", encoding="utf-8-sig", newline="") as f:
            f.write(payload.content)
    except Exception:
        raise HTTPException(status_code=500, detail="No se pudo guardar el archivo")

    return {"path": target_path}

@app.on_event("startup")
async def startup():
    async with database.engine.begin() as conn:
        await conn.run_sync(models.Base.metadata.create_all)
    
    # Initial data
    async with database.SessionLocal() as db:
        # Check users
        result = await db.execute(select(models.User))
        if not result.scalars().first():
            admin = models.User(username="Admin", dni="12345678", pin=crud.hash_pin("1234"), role="admin")
            vendedor = models.User(username="Vendedor", dni="00000000", pin=crud.hash_pin("0000"), role="vendedor")
            db.add_all([admin, vendedor])
            
            # Categories
            cat1 = models.Category(name="Bebidas", color="#38bdf8", icon="Droplets")
            cat2 = models.Category(name="Snacks", color="#f59e0b", icon="Cookie")
            cat3 = models.Category(name="Golosinas", color="#ec4899", icon="Candy")
            cat4 = models.Category(name="Utilidades", color="#10b981", icon="Package")
            db.add_all([cat1, cat2, cat3, cat4])
            await db.commit()
            await db.refresh(cat1)
            await db.refresh(cat2)
            await db.refresh(cat3)
            await db.refresh(cat4)

            # Products
            def product_image(filename: str):
                return f"/static/products/{filename}"

            products_data = [
                # Bebidas
                models.Product(name="Agua San Luis", price=1.50, stock=40, min_stock=8, category_id=cat1.id,
                               image_url=product_image("agua-san-luis.jpg"), barcode="7750123456789"),
                models.Product(name="Inca Kola 500ml", price=3.50, stock=36, min_stock=8, category_id=cat1.id,
                               image_url=product_image("inca-kola-500ml.jpg"), barcode="7750123456790"),
                models.Product(name="Yogurt Gloria", price=2.80, stock=24, min_stock=6, category_id=cat1.id,
                               image_url=product_image("yogurt-gloria.jpg"), barcode="7750123456791"),
                models.Product(name="Jugo Pulp", price=2.50, stock=28, min_stock=6, category_id=cat1.id,
                               image_url=product_image("jugo-pulp.jpg"), barcode="7750123456792"),
                models.Product(name="Volt Energizante", price=4.00, stock=20, min_stock=5, category_id=cat1.id,
                               image_url=product_image("volt-energizante.jpg"), barcode="7750123456793"),
                
                # Snacks
                models.Product(name="Galletas Soda Field", price=1.00, stock=45, min_stock=10, category_id=cat2.id,
                               image_url=product_image("galletas-soda-field.jpg"), barcode="7750123456794"),
                models.Product(name="Lays papas fritas", price=2.50, stock=30, min_stock=8, category_id=cat2.id,
                               image_url=product_image("lays-papas-fritas.jpg"), barcode="7750123456795"),
                models.Product(name="Chizitos", price=1.80, stock=25, min_stock=6, category_id=cat2.id,
                               image_url=product_image("chizitos.jpg"), barcode="7750123456796"),
                models.Product(name="Pan Bimbo", price=4.50, stock=18, min_stock=4, category_id=cat2.id,
                               image_url=product_image("pan-bimbo.jpg"), barcode="7750123456797"),

                # Golosinas
                models.Product(name="Sublime chocolate", price=1.50, stock=50, min_stock=10, category_id=cat3.id,
                               image_url=product_image("sublime-chocolate.jpg"), barcode="7750123456798"),
                models.Product(name="Trident chicles", price=1.20, stock=60, min_stock=12, category_id=cat3.id,
                               image_url=product_image("trident-chicles.jpg"), barcode="7750123456799"),
                models.Product(name="Caramelos surtidos", price=0.50, stock=100, min_stock=20, category_id=cat3.id,
                               image_url=product_image("caramelos-surtidos.jpg"), barcode="7750123456800"),
                models.Product(name="Gelatina Yely", price=1.20, stock=32, min_stock=8, category_id=cat3.id,
                               image_url=product_image("gelatina-yely.jpg"), barcode="7750123456801"),

                # Utilidades
                models.Product(name="Lapiceros Faber", price=1.50, stock=40, min_stock=10, category_id=cat4.id,
                               image_url=product_image("lapiceros-faber.jpg"), barcode="7750123456802"),
                models.Product(name="Pilas Duracell", price=6.50, stock=16, min_stock=4, category_id=cat4.id,
                               image_url=product_image("pilas-duracell.png"), barcode="7750123456803"),
            ]
            db.add_all(products_data)
            
            # Config
            config = models.Configuration(business_name="Mi Kiosco Local", ruc="10123456789")
            db.add(config)
            
            await db.commit()
            print("Database initialized with professional security!")

        # No auto-mapping of images for seeded data; keep explicit image_url.

# Auth
@app.post("/auth/login", response_model=schemas.LoginResponse)
async def login(req: schemas.LoginRequest, db: AsyncSession = Depends(database.get_db)):
    now = time.time()
    state = _login_attempts.get(req.dni, {"count": 0.0, "blocked_until": 0.0})
    if state.get("blocked_until", 0.0) > now:
        raise HTTPException(status_code=429, detail="Demasiados intentos. Intenta más tarde.")

    user = await crud.get_user_by_dni(db, req.dni)
    if not user or not crud.verify_pin(user.pin, req.pin):
        state["count"] = float(state.get("count", 0.0) + 1.0)
        if state["count"] >= LOGIN_MAX_ATTEMPTS:
            state["blocked_until"] = now + LOGIN_BLOCK_SECONDS
            state["count"] = 0.0
        _login_attempts[req.dni] = state
        raise HTTPException(status_code=401, detail="DNI o PIN incorrecto")

    if not (user.pin.startswith("$2a$") or user.pin.startswith("$2b$") or user.pin.startswith("$2y$")):
        user.pin = crud.hash_pin(req.pin)
        await db.commit()
        await db.refresh(user)

    _login_attempts.pop(req.dni, None)
    token = create_access_token(user=user)
    return {"access_token": token, "token_type": "bearer", "user": user}

# Users
@app.get("/users", response_model=List[schemas.User])
async def read_users(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.get_users(db)

@app.post("/users", response_model=schemas.User)
async def create_user(user: schemas.UserCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.create_user(db, user)

@app.put("/users/{user_id}", response_model=schemas.User)
async def update_user(user_id: int, user: schemas.UserUpdate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.update_user(db, user_id, user)

@app.delete("/users/{user_id}")
async def delete_user(user_id: int, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    await crud.delete_user(db, user_id)
    return {"status": "ok"}

# Products & Categories
@app.get("/products", response_model=List[schemas.Product])
async def read_products(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    return await crud.get_products(db)

@app.post("/products", response_model=schemas.Product)
async def create_product(product: schemas.ProductCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.create_product(db, product)

@app.put("/products/{product_id}", response_model=schemas.Product)
async def update_product(product_id: int, product: schemas.ProductCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.update_product(db, product_id, product)

@app.delete("/products/{product_id}")
async def delete_product(product_id: int, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    await crud.delete_product(db, product_id)
    return {"status": "ok"}

@app.post("/products/upload-image")
async def upload_image(file: UploadFile = File(...), current_user: models.User = Depends(get_current_user)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    file_path = f"static/products/{file.filename}"
    with open(file_path, "wb") as buffer:
        shutil.copyfileobj(file.file, buffer)
    return {"url": f"/static/products/{file.filename}"}

@app.get("/categories", response_model=List[schemas.Category])
async def read_categories(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    return await crud.get_categories(db)

@app.post("/categories", response_model=schemas.Category)
async def create_category(category: schemas.CategoryCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.create_category(db, category)

@app.put("/categories/{category_id}", response_model=schemas.Category)
async def update_category(category_id: int, category: schemas.CategoryUpdate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    updated = await crud.update_category(db, category_id, category)
    if not updated:
        raise HTTPException(status_code=404, detail="Categoría no encontrada")
    return updated

@app.delete("/categories/{category_id}")
async def delete_category(category_id: int, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    try:
        deleted = await crud.delete_category(db, category_id)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))
    if not deleted:
        raise HTTPException(status_code=404, detail="Categoría no encontrada")
    return {"status": "ok"}

# Cash Sessions
@app.get("/cash/active", response_model=Optional[schemas.CashSession])
async def read_active_session(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    return await crud.get_active_session(db, current_user.id)

@app.post("/cash/open", response_model=schemas.CashSession)
async def open_cash(session: schemas.CashSessionBase, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    return await crud.open_session(db, schemas.CashSessionCreate(user_id=current_user.id, opening_balance=session.opening_balance))

@app.post("/cash/close/{session_id}", response_model=schemas.CashSession)
async def close_cash(session_id: int, closing_data: schemas.CashSessionClose, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    db_session = await db.get(models.CashSession, session_id)
    if not db_session or not db_session.is_open:
        raise HTTPException(status_code=404, detail="Caja no encontrada o ya cerrada")
    if current_user.role != "admin" and db_session.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Solo el usuario que abrió la caja puede cerrarla")
    return await crud.close_session(db, session_id, closing_data)

@app.post("/cash/movements", response_model=schemas.CashMovement)
async def create_cash_movement(movement: schemas.CashMovementCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    try:
        return await crud.create_cash_movement(db, movement, current_user.id)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/cash/report/{session_id}")
async def cash_report(session_id: int, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    db_session = await db.get(models.CashSession, session_id)
    if not db_session:
        raise HTTPException(status_code=404, detail="Caja no encontrada")
    if current_user.role != "admin" and db_session.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="No autorizado")
    try:
        return await crud.get_cash_report(db, session_id)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

# Sales
@app.post("/sales", response_model=schemas.Sale)
async def create_sale(sale: schemas.SaleCreate, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    try:
        return await crud.create_sale(db, sale, current_user.id)
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.post("/sales/{sale_id}/void")
async def void_sale(sale_id: int, reason: dict, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    try:
        return await crud.void_sale(db, sale_id, reason.get("reason", "No especificado"))
    except Exception as e:
        raise HTTPException(status_code=400, detail=str(e))

@app.get("/sales", response_model=List[schemas.Sale])
async def read_sales(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    return await crud.get_sales(db)

# Config
@app.get("/config", response_model=schemas.Configuration)
async def read_config(current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    config = await crud.get_config(db)
    if not config:
        # Create default config if not exists
        new_config = models.Configuration(business_name="Mi Kiosco Local", ruc="10123456789")
        db.add(new_config)
        await db.commit()
        await db.refresh(new_config)
        return new_config
    return config

@app.put("/config", response_model=schemas.Configuration)
async def update_config(config: schemas.ConfigurationBase, current_user: models.User = Depends(get_current_user), db: AsyncSession = Depends(database.get_db)):
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="No autorizado")
    return await crud.update_config(db, config)

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="0.0.0.0", port=8000)
