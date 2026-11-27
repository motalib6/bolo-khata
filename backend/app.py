"""Bolo Khata — backend.

FastAPI + SQLite (plain sqlite3, no ORM). A voice-first ledger for small
kirana shops: udhaar (credit), payments, and stock sales.

Run:  uvicorn app:app --reload --port 8000   (from backend/)
DB:   $DB_PATH or ./data/khata.db (created on first start, seeded with demo data)
"""
import os
import sqlite3
from datetime import date
from typing import Optional

from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

DB_PATH = os.environ.get("DB_PATH", os.path.join(os.path.dirname(__file__), "data", "khata.db"))

TX_TYPES = ("udhaar_given", "payment_received", "stock_sold")

@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db()
    yield


app = FastAPI(title="Bolo Khata API", version="0.1.0", lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------- DB helpers ----------

def connect():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    os.makedirs(os.path.dirname(DB_PATH), exist_ok=True)
    conn = connect()
    conn.executescript(
        """
        CREATE TABLE IF NOT EXISTS customers (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            phone TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE TABLE IF NOT EXISTS stock_items (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL UNIQUE,
            unit TEXT NOT NULL DEFAULT 'pc',
            qty REAL NOT NULL DEFAULT 0,
            price REAL NOT NULL DEFAULT 0
        );
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            customer_id INTEGER NOT NULL REFERENCES customers(id),
            type TEXT NOT NULL CHECK (type IN ('udhaar_given','payment_received','stock_sold')),
            item TEXT,
            qty REAL,
            amount REAL NOT NULL,
            note TEXT,
            created_at TEXT NOT NULL DEFAULT (datetime('now'))
        );
        """
    )
    conn.commit()
    # Seed demo data only on a fresh (empty) database.
    if conn.execute("SELECT COUNT(*) FROM customers").fetchone()[0] == 0:
        seed(conn)
    conn.close()


def seed(conn):
    customers = [
        ("Ramesh Kumar", "9876543210"),
        ("Sita Devi", "9876501234"),
        ("Anil Sahoo", "9123456780"),
        ("Geeta Sharma", ""),
    ]
    conn.executemany("INSERT INTO customers (name, phone) VALUES (?, ?)", customers)
    stock = [
        ("Chini (Sugar)", "kg", 40, 45),
        ("Chawal (Rice)", "kg", 60, 55),
        ("Atta (Flour)", "kg", 50, 48),
        ("Tel (Oil)", "litre", 25, 160),
        ("Dal (Toor)", "kg", 30, 150),
        ("Namak (Salt)", "kg", 45, 28),
        ("Chai Patti (Tea)", "kg", 12, 420),
        ("Sabun (Soap)", "pc", 80, 25),
    ]
    conn.executemany(
        "INSERT INTO stock_items (name, unit, qty, price) VALUES (?, ?, ?, ?)", stock
    )
    # Demo transactions (yesterday + today mix; created_at left as now is fine
    # for the demo — dashboard "today" counts them).
    tx = [
        (1, "udhaar_given", "Chini (Sugar)", 2, 90, "2 kilo chini udhaar"),
        (1, "udhaar_given", "Tel (Oil)", 1, 160, "1 litre tel udhaar"),
        (1, "payment_received", None, None, 100, "100 rupaye jama"),
        (2, "udhaar_given", "Chawal (Rice)", 5, 275, "5 kilo chawal udhaar"),
        (2, "payment_received", None, None, 200, "200 rupaye jama"),
        (3, "stock_sold", "Sabun (Soap)", 4, 100, "4 sabun becha (cash)"),
        (3, "udhaar_given", "Atta (Flour)", 3, 144, "3 kilo atta udhaar"),
        (4, "udhaar_given", "Dal (Toor)", 1, 150, "1 kilo dal udhaar"),
    ]
    conn.executemany(
        "INSERT INTO transactions (customer_id, type, item, qty, amount, note)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        tx,
    )
    # Apply the demo stock sales to stock quantities so the numbers agree.
    conn.execute("UPDATE stock_items SET qty = qty - 4 WHERE name = 'Sabun (Soap)'")
    conn.commit()


def customer_balance(conn, customer_id: int) -> float:
    row = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN type='udhaar_given' THEN amount"
        " WHEN type='payment_received' THEN -amount ELSE 0 END), 0) AS bal"
        " FROM transactions WHERE customer_id = ?",
        (customer_id,),
    ).fetchone()
    return float(row["bal"])


def customer_dict(conn, row) -> dict:
    return {
        "id": row["id"],
        "name": row["name"],
        "phone": row["phone"],
        "balance": customer_balance(conn, row["id"]),
        "created_at": row["created_at"],
    }


# ---------- Models ----------

class CustomerIn(BaseModel):
    name: str = Field(..., min_length=1)
    phone: Optional[str] = ""


class TransactionIn(BaseModel):
    customer_id: int
    type: str
    item: Optional[str] = None
    qty: Optional[float] = None
    amount: float = Field(..., gt=0)
    note: Optional[str] = ""


class StockIn(BaseModel):
    name: str = Field(..., min_length=1)
    unit: str = "pc"
    qty: float = 0
    price: float = 0


class StockPatch(BaseModel):
    name: Optional[str] = None
    unit: Optional[str] = None
    qty: Optional[float] = None
    price: Optional[float] = None


# ---------- Routes ----------

@app.get("/health")
def health():
    return {"status": "ok", "app": "bolo-khata"}


@app.get("/api/customers")
def list_customers():
    conn = connect()
    rows = conn.execute("SELECT * FROM customers ORDER BY name").fetchall()
    out = [customer_dict(conn, r) for r in rows]
    conn.close()
    return out


@app.post("/api/customers", status_code=201)
def create_customer(data: CustomerIn):
    conn = connect()
    cur = conn.execute(
        "INSERT INTO customers (name, phone) VALUES (?, ?)",
        (data.name.strip(), (data.phone or "").strip()),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM customers WHERE id = ?", (cur.lastrowid,)).fetchone()
    out = customer_dict(conn, row)
    conn.close()
    return out


@app.get("/api/customers/{customer_id}")
def get_customer(customer_id: int):
    conn = connect()
    row = conn.execute("SELECT * FROM customers WHERE id = ?", (customer_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "Customer not found")
    out = customer_dict(conn, row)
    out["ledger"] = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM transactions WHERE customer_id = ? ORDER BY id DESC",
            (customer_id,),
        ).fetchall()
    ]
    conn.close()
    return out


@app.get("/api/transactions")
def list_transactions(customer_id: Optional[int] = None, limit: int = 100):
    conn = connect()
    if customer_id:
        rows = conn.execute(
            "SELECT t.*, c.name AS customer_name FROM transactions t"
            " JOIN customers c ON c.id = t.customer_id"
            " WHERE t.customer_id = ? ORDER BY t.id DESC LIMIT ?",
            (customer_id, limit),
        ).fetchall()
    else:
        rows = conn.execute(
            "SELECT t.*, c.name AS customer_name FROM transactions t"
            " JOIN customers c ON c.id = t.customer_id"
            " ORDER BY t.id DESC LIMIT ?",
            (limit,),
        ).fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/api/transactions", status_code=201)
def create_transaction(data: TransactionIn):
    if data.type not in TX_TYPES:
        raise HTTPException(400, f"type must be one of {TX_TYPES}")
    conn = connect()
    cust = conn.execute(
        "SELECT id FROM customers WHERE id = ?", (data.customer_id,)
    ).fetchone()
    if not cust:
        conn.close()
        raise HTTPException(404, "Customer not found")
    # A stock sale reduces stock quantity; refuse if not enough stock.
    if data.type == "stock_sold":
        if not data.item or not data.qty:
            conn.close()
            raise HTTPException(400, "stock_sold needs item and qty")
        item = conn.execute(
            "SELECT * FROM stock_items WHERE name = ?", (data.item,)
        ).fetchone()
        if not item:
            conn.close()
            raise HTTPException(404, f"Stock item not found: {data.item}")
        if item["qty"] < data.qty:
            conn.close()
            raise HTTPException(
                400,
                f"Not enough stock: {item['name']} has {item['qty']} {item['unit']}",
            )
        conn.execute(
            "UPDATE stock_items SET qty = qty - ? WHERE id = ?",
            (data.qty, item["id"]),
        )
    cur = conn.execute(
        "INSERT INTO transactions (customer_id, type, item, qty, amount, note)"
        " VALUES (?, ?, ?, ?, ?, ?)",
        (
            data.customer_id,
            data.type,
            data.item,
            data.qty,
            data.amount,
            data.note or "",
        ),
    )
    conn.commit()
    row = conn.execute("SELECT * FROM transactions WHERE id = ?", (cur.lastrowid,)).fetchone()
    out = dict(row)
    conn.close()
    return out


@app.get("/api/stock")
def list_stock():
    conn = connect()
    rows = conn.execute("SELECT * FROM stock_items ORDER BY name").fetchall()
    conn.close()
    return [dict(r) for r in rows]


@app.post("/api/stock", status_code=201)
def create_stock(data: StockIn):
    conn = connect()
    try:
        cur = conn.execute(
            "INSERT INTO stock_items (name, unit, qty, price) VALUES (?, ?, ?, ?)",
            (data.name.strip(), data.unit, data.qty, data.price),
        )
        conn.commit()
    except sqlite3.IntegrityError:
        conn.close()
        raise HTTPException(400, "Stock item with this name already exists")
    row = conn.execute("SELECT * FROM stock_items WHERE id = ?", (cur.lastrowid,)).fetchone()
    conn.close()
    return dict(row)


@app.patch("/api/stock/{item_id}")
def update_stock(item_id: int, data: StockPatch):
    conn = connect()
    row = conn.execute("SELECT * FROM stock_items WHERE id = ?", (item_id,)).fetchone()
    if not row:
        conn.close()
        raise HTTPException(404, "Stock item not found")
    fields = {k: v for k, v in data.model_dump().items() if v is not None}
    if fields:
        sets = ", ".join(f"{k} = ?" for k in fields)
        conn.execute(
            f"UPDATE stock_items SET {sets} WHERE id = ?",
            (*fields.values(), item_id),
        )
        conn.commit()
    row = conn.execute("SELECT * FROM stock_items WHERE id = ?", (item_id,)).fetchone()
    conn.close()
    return dict(row)


@app.delete("/api/stock/{item_id}")
def delete_stock(item_id: int):
    conn = connect()
    cur = conn.execute("DELETE FROM stock_items WHERE id = ?", (item_id,))
    conn.commit()
    conn.close()
    if cur.rowcount == 0:
        raise HTTPException(404, "Stock item not found")
    return {"deleted": item_id}


@app.get("/api/dashboard")
def dashboard():
    conn = connect()
    total_udhaar = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN type='udhaar_given' THEN amount"
        " WHEN type='payment_received' THEN -amount ELSE 0 END), 0) AS t"
        " FROM transactions"
    ).fetchone()["t"]
    stock_value = conn.execute(
        "SELECT COALESCE(SUM(qty * price), 0) AS v FROM stock_items"
    ).fetchone()["v"]
    today = date.today().isoformat()
    today_count = conn.execute(
        "SELECT COUNT(*) AS c FROM transactions WHERE date(created_at) = ?",
        (today,),
    ).fetchone()["c"]
    today_udhaar = conn.execute(
        "SELECT COALESCE(SUM(CASE WHEN type='udhaar_given' THEN amount"
        " WHEN type='payment_received' THEN -amount ELSE 0 END), 0) AS t"
        " FROM transactions WHERE date(created_at) = ?",
        (today,),
    ).fetchone()["t"]
    customer_count = conn.execute("SELECT COUNT(*) AS c FROM customers").fetchone()["c"]
    low_stock = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM stock_items WHERE qty <= 5 ORDER BY qty ASC"
        ).fetchall()
    ]
    conn.close()
    return {
        "total_udhaar_outstanding": float(total_udhaar),
        "total_stock_value": float(stock_value),
        "today_transactions": int(today_count),
        "today_net_udhaar": float(today_udhaar),
        "customer_count": int(customer_count),
        "low_stock": low_stock,
    }
