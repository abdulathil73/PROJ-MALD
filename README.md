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
  - **AI PDF Invoice Reader & Auto-Cart Filler**: Upload digital/scanned multi-page PDFs or images (`JPG`/`PNG`), extract structured header & line items via `pdfjs-dist` + `Tesseract.js` OCR + Gemini AI, match against the catalogue, validate GST/totals/duplicates, and auto-fill the Purchase Cart ([`AIPdfInvoiceModal.tsx`](frontend/src/app/components/AIPdfInvoiceModal.tsx)).
  - **Voice-to-Invoice**: Record or upload speech, transcribe with Deepgram STT (`Nova-3`), and generate draft invoices (`frontend/src/app/components/AIVoiceInvoiceModal.tsx`).
- **Automated Credit Recovery**: Credit-billed sales appear on the Credit Recovery page. Reminders go out automatically by **email (Gmail SMTP)**, **WhatsApp (Meta Cloud API)** and **Viber (Bot API)**: a full statement at the start of each month, reminders before the due date (default 3 days before and on the due date) and overdue notices after it (default 1, 7, 14 and 30 days). Every send is logged to avoid duplicates and shown on the page. A channel is used only when its credentials are set in `.env`.

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite 6, Tailwind CSS v4, Radix UI, MUI, Recharts, jsPDF, Tesseract.js |
| **Backend** | Node.js, Express 5, TypeScript (`tsx`), `node-cron`, Nodemailer |
| **Database** | PostgreSQL (`pg`) with normalized schema (`backend/db/schema.sql`) |
| **AI & Voice** | Google Gemini (`@google/generative-ai`), Deepgram STT, optional Python FastAPI + CrewAI |

---

## Project Structure

```text
PROJ-MALD/
├── .github/workflows/                    # CI/CD verification & VPS deploy
├── .vscode/                              # Shared workspace formatting & TS settings
├── .gitattributes                        # Cross-OS LF line-ending normalization
├── frontend/
│   ├── public/                           # Static public assets
│   ├── src/
│   │   ├── app/
│   │   │   ├── App.tsx                   # Core application state & page router
│   │   │   ├── types.ts                  # Shared TypeScript interfaces & types
│   │   │   ├── packingUtils.ts           # Packing & pricing calculation helpers
│   │   │   ├── pages/                    # Dedicated module for every page (24 modules)
│   │   │   ├── components/
│   │   │   │   ├── layout/               # Sidebar, TopHeader, ShortcutsModal
│   │   │   │   ├── ui/                   # Reusable UI primitives
│   │   │   │   └── *.tsx                 # Shared widgets & feature modals
│   │   │   └── utils/                    # App helpers & localStorage bootstrap
│   │   ├── styles/                       # Global & Tailwind stylesheets (index, tailwind, theme)
│   │   └── main.tsx                      # React entry point
│   ├── index.html                        # HTML shell
│   └── vite.config.ts                    # Vite config (outputs to frontend/dist, proxies /api -> localhost:5000)
├── backend/
│   ├── db/                               # PostgreSQL pool, schema, seedData, mappers & migrator
│   ├── routes/                           # Domain-separated Express routers (11 modules)
│   ├── services/                         # AI service (ai.service.ts) & credit mailer/cron
│   ├── types/                            # Shared backend domain types
│   ├── data/kb.json                      # Knowledge base articles for RAG
│   ├── voice-ai/                         # Optional Python FastAPI + CrewAI service
│   └── index.ts                          # Express app bootstrap & router mounting
├── docs/
│   ├── ARCHITECTURE.md                   # Multi-developer architecture & conflict-avoidance rules
│   ├── WEBSITE_INTEGRATION_GUIDE.md      # Voice AI Invoice Agent integration guide
│   └── ATTRIBUTIONS.md                   # UI & image asset attributions
├── .env.example                          # Environment variable template
├── package.json                          # Root scripts & shared Node.js dependencies
└── README.md                             # Project documentation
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
| `COMPANY_NAME`, `CURRENCY_CODE`, `BANK_*` | Optional | Company name, currency and remittance bank details shown in reminders (bank section omitted if `BANK_ACCOUNT_NO` is empty) |
| `CREDIT_AUTO_REMINDERS` | Optional | `off` disables automatic reminders (default `on`) |
| `CREDIT_REMIND_BEFORE_DAYS`, `CREDIT_REMIND_OVERDUE_DAYS` | Optional | Comma-separated days before / after the due date to remind (defaults `3,0` and `1,7,14,30`) |
| `CREDIT_MONTHLY_CRON`, `CREDIT_DAILY_CRON` | Optional | Cron schedules for the monthly statement and the daily due/overdue check |
| `DEFAULT_COUNTRY_CODE` | Optional | Country code added to short local phone numbers (e.g. `960`) |
| `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_TEMPLATE_NAME` | Optional | WhatsApp Cloud API. The template needs two body variables: {{1}} customer name, {{2}} reminder summary |
| `VIBER_AUTH_TOKEN`, `VIBER_SENDER_NAME` | Optional | Viber Bot API. Customers need a Viber ID saved on their profile and must subscribe to the bot |

---

## Available Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start both Vite frontend and Express backend in watch mode |
| `npm run dev:client` | Start only the Vite frontend dev server (`--host 0.0.0.0`) |
| `npm run dev:server` | Start only the Express backend with hot reload (`tsx watch`) |
| `npm run server` | Alias for `npm run dev:server` |
| `npm run build` | Build the frontend for production (`vite build`) |
| `npm run migrate:pg` | Migrate `backend/db/data.json` records into PostgreSQL |
| `npm run test:invoice-reader` | Run automated tests for AI PDF Invoice Reader scenarios |
| `npm run test:credit-reminders` | Run automated tests for credit reminder messages, schedule settings and channels |

---

## API Overview

The Express backend ([`backend/index.ts`](backend/index.ts)) mounts domain-isolated routers under [`backend/routes/`](backend/routes/) exposing the following endpoints:

| Category | Endpoints |
| :--- | :--- |
| **Health** | `GET /`, `GET /health` |
| **Products** | `GET /api/products`, `POST /api/products`, `PUT /api/products/:id`, `PATCH /api/products/:id`, `DELETE /api/products/:id` |
| **Partners** | `GET/POST/PUT/DELETE /api/customers`, `GET/POST/PUT/DELETE /api/suppliers` |
| **Stock & Invoices** | `GET/POST/PUT/DELETE /api/entries`, `GET/POST /api/vouchers`, `GET/POST /api/spoilages` |
| **Analytics & Reports** | `GET /api/analytics`, `GET /api/reports/under-cost` |
| **AI & Voice** | `POST /api/ai/query`, `POST /api/ai/query/stream`, `POST /api/ai/parse-invoice`, `POST /api/ai/scan-order-slip`, `POST /api/ai/invoices/extract`, `POST /api/ai/invoices/validate`, `POST /api/transcribe`, `POST /api/process-voice-invoice` |
| **Credit Recovery** | `GET /api/credit-recovery/settings`, `GET /api/credit-recovery/reminders/status`, `POST /api/credit-recovery/reminders/run` (`{kind, dryRun}` or `{kind, confirm:true}`), `POST /api/credit-recovery/send-mail/:customerId`, `POST /api/credit-recovery/send-monthly-all` |
| **Maintenance** | `POST /api/clear-history` |

### Frontend Page ↔ Backend Module Mapping

| Frontend Page (`frontend/src/app/pages/`) | Backend Module (`backend/routes/` & `backend/services/`) |
| :--- | :--- |
| `DashboardPage.tsx`, `GodownsPage.tsx`, `PLPage.tsx` | `reports.routes.ts` (`/api/analytics`), `products.routes.ts`, `entries.routes.ts` |
| `InventoryPage.tsx`, `MasterConsoleView.tsx` | `products.routes.ts`, `customers.routes.ts`, `suppliers.routes.ts` |
| `SalesPage.tsx`, `PurchasePage.tsx`, `ClosingStockPage.tsx` | `entries.routes.ts`, `products.routes.ts`, `voice.routes.ts`, `ai.routes.ts` |
| `VouchersPage.tsx` | `vouchers.routes.ts`, `entries.routes.ts` |
| `PurchaseSpoilagePage.tsx` | `spoilages.routes.ts` |
| `ReportsPage.tsx` | `reports.routes.ts`, `entries.routes.ts`, `vouchers.routes.ts`, `spoilages.routes.ts` |
| `CreditRecoveryPage.tsx` | `creditRecovery.routes.ts` + `services/creditRecoveryMailer.ts` |
| `AIPage.tsx` | `ai.routes.ts` + `services/ai.service.ts` |
| Voice Invoice Flow (`AIVoiceInvoiceModal.tsx`) | `voice.routes.ts` + optional `backend/voice-ai/` |

---

## Optional Python CrewAI Voice Service

The Express `/api/process-voice-invoice` endpoint automatically forwards requests to `http://localhost:8000/api/process-invoice` if the Python FastAPI CrewAI service (`backend/voice-ai/src/maldives_project/server.py`) is running, and falls back to a built-in JS extraction engine if it is offline.

To run the Python tests:

```bash
python backend/voice-ai/test_system.py
```

---

## Additional Documentation

- [Project Architecture & Multi-Developer Guide](docs/ARCHITECTURE.md)
- [Voice AI Invoice Agent — Website Integration Guide](docs/WEBSITE_INTEGRATION_GUIDE.md)
- [Asset Attributions](docs/ATTRIBUTIONS.md)
- Original Figma Design Reference: [Trading Company Website](https://www.figma.com/design/K9ttwIk1rpn1KbSrOH3N8N/Trading-Company-Website)
