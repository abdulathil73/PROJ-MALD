# Project Architecture & Multi-Developer Guide

This repository is organized by **separation of concerns** and **domain isolation** so multiple developers can build features concurrently with minimal merge conflicts.

---

## Top-Level Layout

```text
PROJ-MALD/
├── .github/workflows/       # CI/CD verification & VPS deployment
├── .vscode/                 # Shared editor formatting & TypeScript settings
├── .gitattributes           # Enforces consistent LF line endings across OSes
├── backend/                 # Express API, PostgreSQL layer, services & Python Voice AI
├── frontend/                # React + Vite SPA, modular pages, components & styles
├── docs/                    # Architecture, integration & attribution docs
├── .env.example             # Environment variable template
├── package.json             # Root scripts & shared Node.js dependencies
└── README.md                # Quick-start & reference documentation
```

---

## Backend Layering (`backend/`)

```text
backend/
├── index.ts                 # Express app bootstrap (middleware, router mounting, cron startup)
├── types/index.ts           # Shared backend TypeScript interfaces
├── db/
│   ├── pg.ts                # PostgreSQL connection pool, transactions & schema runner
│   ├── schema.sql           # Normalized PostgreSQL DDL
│   ├── database.ts          # Database query & transaction methods
│   ├── mappers.ts           # DB row <-> TypeScript mappers & stock helpers
│   ├── seedData.ts          # Initial catalog, partner & entry seed arrays
│   ├── migrate-json.ts      # Legacy JSON -> PostgreSQL migration script
│   ├── data.json            # Legacy JSON snapshot
│   └── index.ts             # Clean barrel exporting Database, types & helpers
├── routes/                  # Domain-isolated Express routers (1 file per feature)
├── services/                # Business logic & external integrations (Gemini AI, SMTP mailer)
├── data/kb.json             # RAG knowledge base articles
└── voice-ai/                # Optional Python FastAPI + CrewAI microservice
```

### Rules for Backend Developers
1. **Never add endpoints directly to `backend/index.ts`.** Create or edit the domain router in `backend/routes/<domain>.routes.ts` and mount it once in `backend/index.ts`.
2. **Keep external integrations & heavy business logic in `backend/services/`.**
3. **Keep SQL/DB changes in `backend/db/`.** Use ESM `.js` extensions on relative TypeScript imports (e.g. `import { Database } from "../db/index.js"`).

---

## Frontend Layering (`frontend/`)

```text
frontend/
├── index.html
├── vite.config.ts
├── public/
└── src/
    ├── main.tsx
    ├── styles/
    │   ├── index.css
    │   ├── tailwind.css
    │   └── theme.css
    └── app/
        ├── App.tsx                  # Core state & page router
        ├── types.ts                 # Shared frontend interfaces
        ├── packingUtils.ts          # Packing & pricing helpers
        ├── utils/                   # Domain utilities & localStorage bootstrap
        ├── pages/                   # 1 module per page (24 modules)
        └── components/
            ├── layout/              # App shell (Sidebar, TopHeader, ShortcutsModal)
            ├── ui/                  # Reusable UI primitives
            └── *.tsx                # Shared widgets & feature modals
```

### Rules for Frontend Developers
1. **One file per page**: Always add or edit page views in `frontend/src/app/pages/<PageName>.tsx`.
2. **Shared UI belongs in `components/`**: Reusable widgets/modals go in `components/`, and navigation/shell UI goes in `components/layout/`.
3. **Avoid editing `App.tsx` unless adding a new route or top-level state.**
