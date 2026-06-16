import asyncio
from app.database import SessionLocal, engine
from app import models

async def seed():
    async with engine.begin() as conn:
        await conn.run_sync(models.Base.metadata.drop_all)
        await conn.run_sync(models.Base.metadata.create_all)

    async with SessionLocal() as db:
        # Create categories
        cat1 = models.Category(name="Bebidas", color="#3b82f6")
        cat2 = models.Category(name="Snacks", color="#f59e0b")
        cat3 = models.Category(name="Dulces", color="#ec4899")
        db.add_all([cat1, cat2, cat3])
        await db.commit()
        await db.refresh(cat1)
        await db.refresh(cat2)
        await db.refresh(cat3)

        # Create products
        p1 = models.Product(name="Coca Cola 500ml", price=2.50, stock=50, category_id=cat1.id)
        p2 = models.Product(name="Agua Mineral", price=1.50, stock=30, category_id=cat1.id)
        p3 = models.Product(name="Papas Fritas", price=3.00, stock=20, category_id=cat2.id)
        p4 = models.Product(name="Chocolate", price=1.20, stock=40, category_id=cat3.id)
        db.add_all([p1, p2, p3, p4])
        await db.commit()

    print("Database seeded!")

if __name__ == "__main__":
    asyncio.run(seed())
