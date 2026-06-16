from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select
from sqlalchemy import update, delete
from sqlalchemy.orm import selectinload
from . import models, schemas
from datetime import datetime
import bcrypt

def hash_pin(pin: str) -> str:
    return bcrypt.hashpw(pin.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")

def verify_pin(stored_hash_or_pin: str, plain_pin: str) -> bool:
    if stored_hash_or_pin.startswith("$2a$") or stored_hash_or_pin.startswith("$2b$") or stored_hash_or_pin.startswith("$2y$"):
        return bcrypt.checkpw(plain_pin.encode("utf-8"), stored_hash_or_pin.encode("utf-8"))
    return stored_hash_or_pin == plain_pin

# User CRUD
async def get_users(db: AsyncSession):
    result = await db.execute(select(models.User))
    return result.scalars().all()

async def get_user_by_dni(db: AsyncSession, dni: str):
    result = await db.execute(select(models.User).where(models.User.dni == dni))
    return result.scalar_one_or_none()

async def create_user(db: AsyncSession, user: schemas.UserCreate):
    data = user.model_dump()
    data["pin"] = hash_pin(data["pin"])
    db_user = models.User(**data)
    db.add(db_user)
    await db.commit()
    await db.refresh(db_user)
    return db_user

async def update_user(db: AsyncSession, user_id: int, user_data: schemas.UserUpdate):
    db_user = await db.get(models.User, user_id)
    if db_user:
        for key, value in user_data.model_dump(exclude_unset=True).items():
            if key == "pin" and value:
                value = hash_pin(value)
            setattr(db_user, key, value)
        await db.commit()
        await db.refresh(db_user)
    return db_user

async def delete_user(db: AsyncSession, user_id: int):
    db_user = await db.get(models.User, user_id)
    if db_user:
        await db.delete(db_user)
        await db.commit()
    return db_user

# Product CRUD
async def get_products(db: AsyncSession):
    result = await db.execute(select(models.Product))
    return result.scalars().all()

async def create_product(db: AsyncSession, product: schemas.ProductCreate):
    db_product = models.Product(**product.model_dump())
    db.add(db_product)
    await db.commit()
    await db.refresh(db_product)
    return db_product

async def update_product(db: AsyncSession, product_id: int, product_data: schemas.ProductCreate):
    db_product = await db.get(models.Product, product_id)
    if db_product:
        for key, value in product_data.model_dump().items():
            setattr(db_product, key, value)
        await db.commit()
        await db.refresh(db_product)
    return db_product

async def delete_product(db: AsyncSession, product_id: int):
    db_product = await db.get(models.Product, product_id)
    if db_product:
        await db.delete(db_product)
        await db.commit()
    return db_product

# Category CRUD
async def get_categories(db: AsyncSession):
    result = await db.execute(select(models.Category))
    return result.scalars().all()

async def create_category(db: AsyncSession, category: schemas.CategoryCreate):
    db_category = models.Category(**category.model_dump())
    db.add(db_category)
    await db.commit()
    await db.refresh(db_category)
    return db_category

async def update_category(db: AsyncSession, category_id: int, category_data: schemas.CategoryUpdate):
    db_category = await db.get(models.Category, category_id)
    if db_category:
        for key, value in category_data.model_dump(exclude_unset=True).items():
            setattr(db_category, key, value)
        await db.commit()
        await db.refresh(db_category)
    return db_category

async def delete_category(db: AsyncSession, category_id: int):
    products = await db.execute(select(models.Product).where(models.Product.category_id == category_id))
    if products.scalars().first():
        raise Exception("No se puede eliminar: hay productos en esta categoría")
    db_category = await db.get(models.Category, category_id)
    if db_category:
        await db.delete(db_category)
        await db.commit()
    return db_category

# Cash Session CRUD
async def get_active_session(db: AsyncSession, user_id: int | None = None):
    q = select(models.CashSession).options(selectinload(models.CashSession.user)).where(models.CashSession.is_open == True)
    if user_id is not None:
        q = q.where(models.CashSession.user_id == user_id)
    result = await db.execute(q.order_by(models.CashSession.opened_at.desc()))
    return result.scalars().first()

async def open_session(db: AsyncSession, session_data: schemas.CashSessionCreate):
    # Check if there's already an open session
    active = await get_active_session(db, session_data.user_id)
    if active:
        return active
    
    db_session = models.CashSession(**session_data.model_dump())
    db.add(db_session)
    await db.commit()
    await db.refresh(db_session)
    return db_session

async def close_session(db: AsyncSession, session_id: int, closing_data: schemas.CashSessionClose):
    db_session = await db.get(models.CashSession, session_id)
    if db_session:
        db_session.is_open = False
        db_session.closing_balance = closing_data.closing_balance
        db_session.closed_at = datetime.utcnow()
        await db.commit()
        await db.refresh(db_session)
    return db_session

# Sale CRUD
async def create_sale(db: AsyncSession, sale: schemas.SaleCreate, user_id: int):
    active_session = await get_active_session(db, user_id)
    if not active_session:
        raise Exception("No hay una caja abierta para realizar ventas")
    if sale.cash_session_id != active_session.id:
        raise Exception("La caja enviada no coincide con la caja activa")
    if not sale.items:
        raise Exception("La venta no tiene productos")

    total = 0.0
    items_data = []
    try:
        for item in sale.items:
            result = await db.execute(select(models.Product).where(models.Product.id == item.product_id))
            product = result.scalars().first()
            if not product:
                raise Exception(f"Producto {item.product_id} no encontrado")

            stock_update = await db.execute(
                update(models.Product)
                .where(models.Product.id == item.product_id, models.Product.stock >= item.quantity)
                .values(stock=models.Product.stock - item.quantity)
            )
            if not stock_update.rowcount:
                raise Exception(f"Stock insuficiente para {product.name}")

            items_data.append(
                {"product_id": item.product_id, "product_name": product.name, "quantity": item.quantity, "price": float(product.price)}
            )
            total += float(product.price) * item.quantity

        method = sale.payment_method
        if method == "efectivo":
            amount_cash = total
            amount_digital = 0.0
        elif method in {"tarjeta", "qr"}:
            amount_cash = 0.0
            amount_digital = total
        elif method.startswith("mixto"):
            if sale.amount_cash is None or sale.amount_digital is None:
                raise Exception("Pago mixto requiere amount_cash y amount_digital")
            amount_cash = float(sale.amount_cash)
            amount_digital = float(sale.amount_digital)
            if amount_cash < 0 or amount_digital < 0:
                raise Exception("Montos inválidos en pago mixto")
            if abs((amount_cash + amount_digital) - total) > 0.01:
                raise Exception("La suma de montos no coincide con el total")
        else:
            amount_cash = 0.0
            amount_digital = total

        db_sale = models.Sale(
            cash_session_id=sale.cash_session_id,
            total=total,
            payment_method=method,
            amount_cash=amount_cash,
            amount_digital=amount_digital
        )
        db.add(db_sale)
        await db.flush()

        sale_items: list[models.SaleItem] = []
        for item_data in items_data:
            sale_item = models.SaleItem(
                sale_id=db_sale.id,
                product_id=item_data["product_id"],
                product_name=item_data["product_name"],
                quantity=item_data["quantity"],
                price_at_sale=item_data["price"]
            )
            db.add(sale_item)
            sale_items.append(sale_item)
        await db.flush()

        await db.commit()
    except Exception:
        await db.rollback()
        raise

    await db.refresh(db_sale)

    return {
        "id": db_sale.id,
        "cash_session_id": db_sale.cash_session_id,
        "total": float(db_sale.total),
        "payment_method": db_sale.payment_method,
        "amount_cash": float(db_sale.amount_cash or 0.0),
        "amount_digital": float(db_sale.amount_digital or 0.0),
        "created_at": db_sale.created_at,
        "is_voided": bool(db_sale.is_voided),
        "void_reason": db_sale.void_reason,
        "user_name": active_session.user.username if active_session.user else None,
        "items": [{"id": si.id, "product_id": si.product_id, "quantity": si.quantity, "price_at_sale": float(si.price_at_sale)} for si in sale_items]
    }

async def create_cash_movement(db: AsyncSession, movement: schemas.CashMovementCreate, user_id: int):
    active_session = await get_active_session(db, user_id)
    if not active_session:
        raise Exception("No hay una caja abierta")
    if movement.cash_session_id != active_session.id:
        raise Exception("La caja enviada no coincide con la caja activa")
    if movement.amount <= 0:
        raise Exception("El monto debe ser mayor a 0")
    if movement.movement_type not in {"withdrawal", "deposit"}:
        raise Exception("Tipo de movimiento inválido")

    db_movement = models.CashMovement(
        cash_session_id=movement.cash_session_id,
        user_id=user_id,
        movement_type=movement.movement_type,
        amount=float(movement.amount),
        note=movement.note
    )
    db.add(db_movement)
    await db.commit()
    await db.refresh(db_movement)
    return db_movement

async def get_cash_report(db: AsyncSession, session_id: int):
    session = await db.get(models.CashSession, session_id, options=[selectinload(models.CashSession.user)])
    if not session:
        raise Exception("Caja no encontrada")

    sales_result = await db.execute(
        select(models.Sale)
        .options(selectinload(models.Sale.items).selectinload(models.SaleItem.product))
        .where(models.Sale.cash_session_id == session_id)
        .order_by(models.Sale.created_at.asc())
    )
    sales = sales_result.scalars().all()

    movements_result = await db.execute(
        select(models.CashMovement)
        .where(models.CashMovement.cash_session_id == session_id)
        .order_by(models.CashMovement.created_at.asc())
    )
    movements = movements_result.scalars().all()

    sales_valid = [s for s in sales if not s.is_voided]
    total_sales = float(sum(s.total for s in sales_valid))
    total_cash_sales = float(sum((s.amount_cash or 0.0) for s in sales_valid))
    total_digital_sales = float(sum((s.amount_digital or 0.0) for s in sales_valid))

    by_method = {"efectivo": 0.0, "tarjeta": 0.0, "qr": 0.0, "mixto": 0.0, "otros": 0.0}
    for s in sales_valid:
        m = s.payment_method or ""
        key = m if m in {"efectivo", "tarjeta", "qr"} else ("mixto" if m.startswith("mixto") else "otros")
        by_method[key] += float(s.total)

    withdrawals = float(sum(m.amount for m in movements if m.movement_type == "withdrawal"))
    deposits = float(sum(m.amount for m in movements if m.movement_type == "deposit"))
    expected_cash = float(session.opening_balance + total_cash_sales + deposits - withdrawals)

    return {
        "session": {
            "id": session.id,
            "user_id": session.user_id,
            "user_name": session.user.username if session.user else None,
            "opening_balance": float(session.opening_balance),
            "closing_balance": float(session.closing_balance) if session.closing_balance is not None else None,
            "opened_at": session.opened_at,
            "closed_at": session.closed_at,
            "is_open": bool(session.is_open)
        },
        "sales": [
            {
                "id": s.id,
                "total": float(s.total),
                "payment_method": s.payment_method,
                "amount_cash": float(s.amount_cash or 0.0),
                "amount_digital": float(s.amount_digital or 0.0),
                "created_at": s.created_at,
                "is_voided": bool(s.is_voided),
                "user_name": session.user.username if session.user else None,
                "items": [
                    {
                        "product_id": it.product_id,
                        "product_name": it.product.name if it.product else None,
                        "quantity": it.quantity,
                        "price_at_sale": float(it.price_at_sale)
                    }
                    for it in (s.items or [])
                ]
            }
            for s in sales
        ],
        "movements": [
            {
                "id": m.id,
                "cash_session_id": m.cash_session_id,
                "user_id": m.user_id,
                "movement_type": m.movement_type,
                "amount": float(m.amount),
                "note": m.note,
                "created_at": m.created_at
            }
            for m in movements
        ],
        "totals": {
            "sales_total": total_sales,
            "cash_sales_total": total_cash_sales,
            "digital_sales_total": total_digital_sales,
            "by_method_total": by_method,
            "withdrawals_total": withdrawals,
            "deposits_total": deposits,
            "expected_cash": expected_cash,
            "closing_cash": float(session.closing_balance) if session.closing_balance is not None else None,
            "difference": (float(session.closing_balance) - expected_cash) if session.closing_balance is not None else None
        }
    }

async def get_sales(db: AsyncSession):
    result = await db.execute(
        select(models.Sale)
        .options(
            selectinload(models.Sale.items),
            selectinload(models.Sale.cash_session).selectinload(models.CashSession.user)
        )
        .order_by(models.Sale.created_at.desc())
    )
    sales = result.scalars().all()
    for s in sales:
        s.user_name = s.cash_session.user.username if s.cash_session and s.cash_session.user else None
    return sales

async def void_sale(db: AsyncSession, sale_id: int, reason: str):
    db_sale = await db.get(models.Sale, sale_id)
    if db_sale:
        if db_sale.is_voided:
            raise Exception("Esta venta ya ha sido anulada")
        
        db_sale.is_voided = True
        db_sale.void_reason = reason
        
        items_result = await db.execute(
            select(models.SaleItem).where(models.SaleItem.sale_id == sale_id)
        )
        items = items_result.scalars().all()

        for item in items:
            product = await db.get(models.Product, item.product_id)
            if product:
                product.stock += item.quantity
        
        await db.commit()
        await db.refresh(db_sale)
    return db_sale

# Configuration CRUD
async def get_config(db: AsyncSession):
    result = await db.execute(select(models.Configuration))
    config = result.scalar_one_or_none()
    if not config:
        config = models.Configuration()
        db.add(config)
        await db.commit()
        await db.refresh(config)
    return config

async def update_config(db: AsyncSession, config_data: schemas.ConfigurationBase):
    db_config = await get_config(db)
    for key, value in config_data.model_dump().items():
        setattr(db_config, key, value)
    await db.commit()
    await db.refresh(db_config)
    return db_config
