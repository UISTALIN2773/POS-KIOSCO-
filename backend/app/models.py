from sqlalchemy import Column, Integer, String, Float, ForeignKey, DateTime, Boolean
from sqlalchemy.orm import relationship
from datetime import datetime
from .database import Base

class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    username = Column(String, unique=True, index=True)
    dni = Column(String, unique=True, index=True) # DNI for login
    pin = Column(String) # Simple 4-digit PIN
    role = Column(String, default="vendedor") # admin, vendedor
    is_active = Column(Boolean, default=True)

class Category(Base):
    __tablename__ = "categories"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True)
    color = Column(String, default="#3b82f6")
    icon = Column(String, nullable=True)
    
    products = relationship("Product", back_populates="category")

class Product(Base):
    __tablename__ = "products"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, index=True)
    price = Column(Float)
    stock = Column(Integer, default=0)
    min_stock = Column(Integer, default=5) # Alert threshold
    image_url = Column(String, nullable=True)
    category_id = Column(Integer, ForeignKey("categories.id"))
    barcode = Column(String, nullable=True, index=True)

    category = relationship("Category", back_populates="products")

class CashSession(Base):
    __tablename__ = "cash_sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"))
    opening_balance = Column(Float)
    closing_balance = Column(Float, nullable=True)
    opened_at = Column(DateTime, default=datetime.utcnow)
    closed_at = Column(DateTime, nullable=True)
    is_open = Column(Boolean, default=True)

    user = relationship("User")
    sales = relationship("Sale", back_populates="cash_session")
    movements = relationship("CashMovement", back_populates="cash_session")

class Sale(Base):
    __tablename__ = "sales"

    id = Column(Integer, primary_key=True, index=True)
    cash_session_id = Column(Integer, ForeignKey("cash_sessions.id"))
    total = Column(Float)
    payment_method = Column(String) # efectivo, tarjeta, qr
    amount_cash = Column(Float, default=0.0)
    amount_digital = Column(Float, default=0.0)
    created_at = Column(DateTime, default=datetime.utcnow)
    is_voided = Column(Boolean, default=False)
    void_reason = Column(String, nullable=True)

    cash_session = relationship("CashSession", back_populates="sales")
    items = relationship("SaleItem", back_populates="sale")

class SaleItem(Base):
    __tablename__ = "sale_items"

    id = Column(Integer, primary_key=True, index=True)
    sale_id = Column(Integer, ForeignKey("sales.id"))
    product_id = Column(Integer, ForeignKey("products.id"))
    product_name = Column(String, nullable=True)
    quantity = Column(Integer)
    price_at_sale = Column(Float)

    sale = relationship("Sale", back_populates="items")
    product = relationship("Product")

class CashMovement(Base):
    __tablename__ = "cash_movements"

    id = Column(Integer, primary_key=True, index=True)
    cash_session_id = Column(Integer, ForeignKey("cash_sessions.id"))
    user_id = Column(Integer, ForeignKey("users.id"))
    movement_type = Column(String) # withdrawal, deposit
    amount = Column(Float)
    note = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    cash_session = relationship("CashSession", back_populates="movements")

class Configuration(Base):
    __tablename__ = "configuration"

    id = Column(Integer, primary_key=True, index=True)
    business_name = Column(String, default="Mi Kiosco")
    ruc = Column(String, nullable=True)
    address = Column(String, nullable=True)
    currency = Column(String, default="S/")
    auto_print = Column(Boolean, default=False)
