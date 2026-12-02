# Spice Route Trading Co. — Trading & Inventory Platform

A full-stack trading, multi-godown inventory, invoicing, and credit management platform powered by **React + Vite**, **Express + PostgreSQL**, **Google Gemini AI**, and **Deepgram Voice-to-Invoice** automation.

---

## Table of Contents

- [Key Features](#key-features)
- [Tech Stack](#tech-stack)
- [Project Structure](#project-structure)
- [Prerequisites](#prerequisites)
- [Getting Started](#getting-started)
- [Environment Variables](#environment-variables)
- [Available Scripts](#available-scripts)
- [API Overview](#api-overview)
- [Optional Python CrewAI Voice Service](#optional-python-crewai-voice-service)
- [Additional Documentation](#additional-documentation)

---

## Key Features

- **Inventory & Multi-Godown Management**: Track stock levels across multiple godowns, packing types, perishable expiry dates, spoilages, and under-cost reports.
- **Sales, Purchases & Vouchers**: Create and manage stock entries, invoices, payments, customers, suppliers, and accounting vouchers.
- **AI Assistant & Document Intelligence**:
  - **RAG Chat Assistant**: Query live inventory, ledger, and knowledge-base data via Google Gemini (with local fallback when no API key is configured).
  - **AI Order Slip Scanner & Invoice Parser**: Extract structured line items from order slips and invoices (`AIOrderSlipScannerModal.tsx`).
  - **Voice-to-Invoice**: Record or upload speech, transcribe with Deepgram STT (`Nova-3`), and generate draft invoices (`AIVoiceInvoiceModal.tsx`).
- **Automated Credit Recovery**: Send HTML overdue notices and automated monthly credit statements (scheduled via `node-cron` on the 1st of each month at 09:00 AM) using Gmail SMTP.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 6, Tailwind CSS v4, Radix UI, MUI, Recharts, jsPDF, Tesseract.js |
| **Backend** | Node.js, Express 5, TypeScript (`tsx`), `node-cron`, Nodemailer |
| **Database** | PostgreSQL (`pg`) with normalized schema (`server/schema.sql`) |
| **AI & Voice** | Google Gemini (`@google/generative-ai`), Deepgram STT, optional Python FastAPI + CrewAI |

---

## Project Structure

```text
PROJ-MALD/
├── src/
│   ├── app/
│   │   ├── App.tsx                       # Main application shell & routing
│   │   ├── MasterConsoleView.tsx         # Master operations & console view
│   │   ├── packingUtils.ts               # Packing & pricing calculation helpers
│   │   └── components/
│   │       ├── AIVoiceInvoiceModal.tsx   # Voice-to-invoice UI modal
│   │       ├── AIOrderSlipScannerModal.tsx
│   │       ├── figma/                    # Figma-generated assets/helpers
│   │       └── ui/                       # Reusable UI primitives
│   ├── maldives_project/                 # Optional Python FastAPI + CrewAI service
│   │   ├── server.py                     # FastAPI endpoints (/api/transcribe, /api/process-invoice, etc.)
│   │   ├── crew.py                       # CrewAI agent workflow
│   │   ├── stt.py                        # Deepgram STT integration
│   │   ├── tools.py                      # Agent tools (product, party, stock, invoice)
│   │   └── db.py                         # Python DB helpers
│   └── styles/                           # Global & Tailwind stylesheets
├── server/
│   ├── index.ts                          # Express server, API routes & monthly cron job
│   ├── db.ts                             # PostgreSQL data access & stock calculations
│   ├── pg.ts                             # PostgreSQL connection pool & transactions
│   ├── schema.sql                        # PostgreSQL table definitions
│   ├── migrate-json.ts                   # Seed/migrate server/data.json into PostgreSQL
│   ├── ai.ts                             # Gemini AI, RAG retrieval & invoice parsing
│   └── data/kb.json                      # Knowledge base articles for RAG
├── .env.example                          # Environment variable template
├── package.json                          # Node.js scripts & dependencies
├── pyproject.toml                        # Python project configuration
├── test_system.py                        # Python automated test suite
├── vite.config.ts                        # Vite config (proxies /api -> localhost:5000)
└── WEBSITE_INTEGRATION_GUIDE.md          # Voice AI Invoice Agent integration guide
```

---

## Prerequisites

- **Node.js** (v18+ recommended) and **npm**
- **PostgreSQL** running locally or remotely
- *(Optional)* **Python 3.14+** and **uv** if running the standalone CrewAI FastAPI microservice

---

## Getting Started

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env` and fill in your credentials:

```bash
# Windows (PowerShell)
Copy-Item .env.example .env

# macOS / Linux
cp .env.example .env
```

### 3. Initialize / Migrate the Database

Make sure PostgreSQL is running and `DATABASE_URL` is set in `.env`. To seed existing JSON data into PostgreSQL, run:

```bash
npm run migrate:pg
```

### 4. Start the Application

```bash
npm run dev
```

This runs both services concurrently:
- **Frontend (Vite)**: `http://localhost:5173` (automatically proxies `/api/*` requests to port `5000`)
- **Backend (Express)**: `http://localhost:5000`

---

## Environment Variables

Configure these keys in `.env` (see [`.env.example`](.env.example) for details):

| Variable | Required | Description |
| :--- | :--- | :--- |
| `PORT` | No | Express server port (default: `5000`) |
| `DATABASE_URL` | Yes | PostgreSQL connection string (e.g., `postgresql://user:password@127.0.0.1:5432/rjgoc_db`) |
| `GEMINI_API_KEY` | Optional | Google Gemini API key for AI chat, invoice parsing, and order slip scanning (falls back to local NLP if omitted) |
| `DEEPGRAM_API_KEY` | Optional | Deepgram API key for real-time speech-to-text (`Nova-3`) |
| `GMAIL_USER` | Optional | Gmail address used by Nodemailer for credit recovery emails |
| `GMAIL_APP_PASSWORD` | Optional | 16-character Google App Password (do not use your regular Gmail password) |

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start both Vite frontend and Express backend in watch mode |
| `npm run dev:client` | Start only the Vite frontend dev server (`--host 0.0.0.0`) |
| `npm run dev:server` | Start only the Express backend with hot reload (`tsx watch`) |
| `npm run server` | Alias for `npm run dev:server` |
| `npm run build` | Build the frontend for production (`vite build`) |
| `npm run migrate:pg` | Migrate `server/data.json` records into PostgreSQL |

---

## API Overview

The Express backend (`server/index.ts`) exposes the following endpoints:

| Category | Endpoints |
| :--- | :--- |
| **Health** | `GET /`, `GET /health` |
| **Products** | `GET /api/products`, `POST /api/products`, `PUT /api/products/:id`, `PATCH /api/products/:id`, `DELETE /api/products/:id` |
| **Partners** | `GET/POST/PUT/DELETE /api/customers`, `GET/POST/PUT/DELETE /api/suppliers` |
| **Stock & Invoices** | `GET/POST/PUT/DELETE /api/entries`, `GET/POST /api/vouchers`, `GET/POST /api/spoilages` |
| **Analytics & Reports** | `GET /api/analytics`, `GET /api/reports/under-cost` |
| **AI & Voice** | `POST /api/ai/query`, `POST /api/ai/query/stream`, `POST /api/ai/parse-invoice`, `POST /api/ai/scan-order-slip`, `POST /api/transcribe`, `POST /api/process-voice-invoice` |
| **Credit Recovery** | `POST /api/credit-recovery/send-mail/:customerId`, `POST /api/credit-recovery/send-monthly-all` |
| **Maintenance** | `POST /api/clear-history` |

---

## Optional Python CrewAI Voice Service

The Express `/api/process-voice-invoice` endpoint automatically forwards requests to `http://localhost:8000/api/process-invoice` if the Python FastAPI CrewAI service (`src/maldives_project/server.py`) is running, and falls back to a built-in JS extraction engine if it is offline.

To run the Python tests:

```bash
python test_system.py
```

---

## Additional Documentation

- [Voice AI Invoice Agent — Website Integration Guide](WEBSITE_INTEGRATION_GUIDE.md)
- Original Figma Design Reference: [Trading Company Website](https://www.figma.com/design/K9ttwIk1rpn1KbSrOH3N8N/Trading-Company-Website)
