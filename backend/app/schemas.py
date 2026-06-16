from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime

class UserBase(BaseModel):
    username: str
    dni: str
    role: str = "vendedor"

class UserCreate(UserBase):
    pin: str

class UserUpdate(BaseModel):
    username: Optional[str] = None
    dni: Optional[str] = None
    role: Optional[str] = None
    pin: Optional[str] = None
    is_active: Optional[bool] = None

class LoginRequest(BaseModel):
    dni: str
    pin: str

class User(UserBase):
    id: int
    is_active: bool
    class Config:
        from_attributes = True

class Token(BaseModel):
    access_token: str
    token_type: str = "bearer"

class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: User

class CategoryBase(BaseModel):
    name: str
    color: str = "#3b82f6"
    icon: Optional[str] = None

class CategoryCreate(CategoryBase):
    pass

class CategoryUpdate(BaseModel):
    name: Optional[str] = None
    color: Optional[str] = None
    icon: Optional[str] = None

class Category(CategoryBase):
    id: int
    class Config:
        from_attributes = True

class ProductBase(BaseModel):
    name: str
    price: float
    stock: int
    min_stock: int = 5
    image_url: Optional[str] = None
    category_id: int
    barcode: Optional[str] = None

class ProductCreate(ProductBase):
    pass

class Product(ProductBase):
    id: int
    class Config:
        from_attributes = True

class CashSessionBase(BaseModel):
    opening_balance: float

class CashSessionCreate(CashSessionBase):
    user_id: int

class CashSessionClose(BaseModel):
    closing_balance: float

class CashSession(CashSessionBase):
    id: int
    user_id: int
    closing_balance: Optional[float]
    opened_at: datetime
    closed_at: Optional[datetime]
    is_open: bool
    class Config:
        from_attributes = True

class SaleItemBase(BaseModel):
    product_id: int
    quantity: int

class SaleItemCreate(SaleItemBase):
    pass

class SaleItem(SaleItemBase):
    id: int
    product_name: Optional[str] = None
    price_at_sale: float
    class Config:
        from_attributes = True

class SaleCreate(BaseModel):
    items: List[SaleItemCreate]
    payment_method: str
    cash_session_id: int
    amount_cash: Optional[float] = None
    amount_digital: Optional[float] = None

class Sale(BaseModel):
    id: int
    cash_session_id: int
    total: float
    payment_method: str
    amount_cash: float
    amount_digital: float
    created_at: datetime
    is_voided: bool
    void_reason: Optional[str]
    items: List[SaleItem]
    user_name: Optional[str] = None
    class Config:
        from_attributes = True

class CashMovementBase(BaseModel):
    movement_type: str
    amount: float
    note: Optional[str] = None

class CashMovementCreate(CashMovementBase):
    cash_session_id: int

class CashMovement(CashMovementBase):
    id: int
    cash_session_id: int
    user_id: int
    created_at: datetime
    class Config:
        from_attributes = True

class ConfigurationBase(BaseModel):
    business_name: str
    ruc: Optional[str]
    address: Optional[str]
    currency: str = "S/"
    auto_print: bool = False

class Configuration(ConfigurationBase):
    id: int
    class Config:
        from_attributes = True

class ExportFileRequest(BaseModel):
    filename: str
    content: str
    mime: Optional[str] = "application/octet-stream"

class ExportFileResponse(BaseModel):
    path: str
