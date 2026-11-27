"""Bolo Khata API tests. Run: pytest -q (from backend/, venv active)."""
import os
import tempfile

import pytest
from fastapi.testclient import TestClient

# Use a throwaway DB per test session so tests never touch real data.
_tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
_tmp.close()
os.environ["DB_PATH"] = _tmp.name

import app as app_module  # noqa: E402

app_module.init_db()
client = TestClient(app_module.app)


def test_health():
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"


def test_seed_data_present():
    r = client.get("/api/customers")
    assert r.status_code == 200
    names = [c["name"] for c in r.json()]
    assert "Ramesh Kumar" in names
    assert "Sita Devi" in names
    r = client.get("/api/stock")
    assert len(r.json()) >= 6
    assert any(s["name"].startswith("Chini") for s in r.json())


def test_create_customer():
    r = client.post("/api/customers", json={"name": "Test Lal", "phone": "9000000000"})
    assert r.status_code == 201
    data = r.json()
    assert data["name"] == "Test Lal"
    assert data["balance"] == 0


def test_udhaar_increases_balance():
    # Ramesh Kumar (seed id 1) starts with 250 udhaar - 100 paid = 150.
    before = client.get("/api/customers/1").json()["balance"]
    assert before == 150
    r = client.post(
        "/api/transactions",
        json={
            "customer_id": 1,
            "type": "udhaar_given",
            "item": "Chini (Sugar)",
            "qty": 1,
            "amount": 45,
            "note": "1 kilo chini udhaar (test)",
        },
    )
    assert r.status_code == 201
    after = client.get("/api/customers/1").json()["balance"]
    assert after == before + 45


def test_payment_reduces_balance():
    before = client.get("/api/customers/1").json()["balance"]
    r = client.post(
        "/api/transactions",
        json={
            "customer_id": 1,
            "type": "payment_received",
            "amount": 50,
            "note": "50 rupaye jama (test)",
        },
    )
    assert r.status_code == 201
    after = client.get("/api/customers/1").json()["balance"]
    assert after == before - 50


def test_stock_sale_reduces_qty():
    stock = {s["name"]: s for s in client.get("/api/stock").json()}
    sabun = stock["Sabun (Soap)"]
    before = sabun["qty"]
    r = client.post(
        "/api/transactions",
        json={
            "customer_id": 3,
            "type": "stock_sold",
            "item": "Sabun (Soap)",
            "qty": 2,
            "amount": 50,
            "note": "2 sabun becha (test)",
        },
    )
    assert r.status_code == 201
    stock = {s["name"]: s for s in client.get("/api/stock").json()}
    assert stock["Sabun (Soap)"]["qty"] == before - 2


def test_stock_sale_refuses_when_not_enough():
    r = client.post(
        "/api/transactions",
        json={
            "customer_id": 3,
            "type": "stock_sold",
            "item": "Chai Patti (Tea)",
            "qty": 9999,
            "amount": 100,
            "note": "too much",
        },
    )
    assert r.status_code == 400


def test_dashboard_summary():
    r = client.get("/api/dashboard")
    assert r.status_code == 200
    d = r.json()
    assert d["total_udhaar_outstanding"] > 0
    assert d["total_stock_value"] > 0
    assert d["customer_count"] >= 4
    assert d["today_transactions"] >= 1
