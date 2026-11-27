# 🎙️ Bolo Khata — बोलो खाता

**Voice-first ledger (khata / udhaar + stock) for small kirana shops in India.**
Scaler × Wispr Flow Hackathon — Round 2 prototype · Team Deen Tech

A shopkeeper speaks in Hindi instead of writing. The app records **udhaar**
(credit given to customers), **payments received**, and **stock sold** — and
keeps a running balance per customer.

> Prototype, not a full product. Scope is deliberately tight: one ledger,
> one stock list, one voice entry screen — all working end to end.

## What it does

| Screen | Features |
|---|---|
| 🏠 **Dashboard** | Total udhaar outstanding, total stock value, today's entries, low-stock alerts |
| 📒 **Khata** | Customer list with live balances → per-customer ledger (udhaar / payment / sale) + new customer + new entry forms |
| 📦 **Stock** | Items with qty & price, sell action (auto-decrements stock), add new item |
| 🎙️ **Bolo (Voice)** | Big mic button → speak in Hindi → parsed result shown for **confirm/edit before saving** → manual form fallback always available |

Voice examples the parser understands:

- `Ramesh ko 500 udhaar` → udhaar ₹500 to Ramesh Kumar
- `Sita se 200 jama` → payment ₹200 from Sita Devi
- `5 kilo chini becha` → sold 5 kg Chini (₹225 at ₹45/kg)
- `Anil ko paanch sau udhaar` → udhaar ₹500 (Hindi number words work: `sau`, `hazaar`, `pachas`, `dedh sau`…)
- `Geeta se do hazaar jama` → payment ₹2000

## Honest note on voice

The prototype uses the **browser Web Speech API** (`SpeechRecognition`,
language `hi-IN`) — free, no API key, no account. It works in **Chrome**
(desktop & Android); other browsers show a clear message and the manual form.

The **planned production voice layer is Gnani / Sarvam** (the Round 1 idea was
built on the Gnani voice concept). **No Gnani API key is used or needed here,
and none is stored anywhere in this repo.** Swapping the voice layer later
means replacing `frontend/src/voice.ts` only — the parse → confirm → save
flow stays the same.

## Run it

### Option A — Docker (recommended for the demo)

```bash
docker compose up --build
```

- Web app: http://localhost:5173
- API: http://localhost:8000 (docs at http://localhost:8000/docs)
- SQLite data persists in the `khata-data` volume.

### Option B — Local dev (no Docker)

```bash
# Backend
cd backend
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
.venv/bin/uvicorn app:app --reload --port 8000

# Frontend (second terminal)
cd frontend
npm install
npm run dev        # http://localhost:5173  (proxies /api to :8000)
```

## Demo seed data

On first start the database is seeded with:

- **Customers:** Ramesh Kumar (₹150 due), Sita Devi (₹75 due), Anil Sahoo (₹144 due), Geeta Sharma (₹150 due)
- **Stock:** Chini, Chawal, Atta, Tel, Dal, Namak, Chai Patti, Sabun
- **Transactions:** 8 demo entries (udhaar, payments, one cash sale)

Delete `backend/data/khata.db` (or the Docker volume) to re-seed from scratch.

## Tests

```bash
cd backend
python -m pytest -q tests/test_api.py   # 8 tests: customers, udhaar/payment balance, stock sale, dashboard
```

## Tech

- **Backend:** FastAPI + SQLite (plain `sqlite3`, no ORM) — `backend/app.py`
- **Frontend:** Vite + React + TypeScript — `frontend/src/` (`App.tsx`, `api.ts`, `voice.ts`)
- **Infra:** `docker-compose.yml` (api + web), Dockerfiles per service

## Video walkthrough — suggested steps

1. `docker compose up --build`, open http://localhost:5173
2. Dashboard: point at total udhaar ₹519 and stock value
3. Khata → Ramesh Kumar → ledger; add a payment by hand
4. **Bolo tab → mic → say “Ramesh ko 500 udhaar”** → show parsed card → confirm → balance updates live
5. Stock tab → sell 2 Sabun → quantity drops
6. Close: "Prototype voice is the browser Web Speech API today; Gnani/Sarvam is the planned production layer."

## Repo layout

```
bolo-khata/
├── docker-compose.yml
├── README.md
├── backend/
│   ├── app.py            # FastAPI app + SQLite (all endpoints)
│   ├── requirements.txt
│   ├── Dockerfile
│   └── tests/test_api.py # pytest, 8 tests
└── frontend/
    ├── Dockerfile
    ├── package.json
    ├── vite.config.ts
    └── src/
        ├── main.tsx
        ├── App.tsx       # Dashboard / Khata / Stock / Voice views
        ├── api.ts        # typed API client
        ├── voice.ts      # Hindi speech parsing + Web Speech API wrapper
        └── index.css
```
