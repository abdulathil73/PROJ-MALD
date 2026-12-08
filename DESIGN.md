---
version: alpha
name: RJ Group Operations & Ledger Workspace
description: Minimalist, high-density multi-company trading, inventory, godown, invoicing, and financial workspace for daily employee operations across RJ Group of Companies in the Maldives.
colors:
  ground: "#F5F6F4"
  surface: "#FFFFFF"
  secondary: "#ECEFEA"
  ink: "#141D18"
  muted: "#526058"
  border: "#D6DDD8"
  signal: "#1F543D"
  warning: "#9A5B13"
  danger: "#B42318"
typography:
  display:
    fontFamily: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    letterSpacing: "-0.015em"
  body:
    fontFamily: "'IBM Plex Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
    fontSize: "0.875rem"
    lineHeight: 1.45
  mono:
    fontFamily: "'DM Mono', ui-monospace, SFMono-Regular, Menlo, monospace"
    fontSize: "0.8125rem"
    lineHeight: 1.4
rounded:
  sm: "4px"
  md: "6px"
  lg: "8px"
spacing:
  sm: "8px"
  md: "16px"
  lg: "24px"
components:
  button-primary:
    backgroundColor: "{colors.signal}"
    textColor: "#FFFFFF"
    rounded: "{rounded.md}"
    padding: "8px 14px"
---

## Overview

RJ Group Operations & Ledger Workspace is an internal enterprise application used full-time by billing clerks, godown supervisors, accountants, and directors across four Maldivian wholesale companies (`City Sales Pvt Ltd`, `F&B Evening Store Pvt Ltd`, `F&B Evening Store Fihara Pvt Ltd`, and `Annlee Pvt Ltd`). Its visual language is **Institutional Ledger Minimalism**: modeled on crisp customs manifests, columnar accounting ledgers, and high-precision operational terminals where speed of scanning, keyboard focus clarity, and numerical accuracy outweigh decoration.

## Colors

- **Ground (`#F5F6F4` light / `#101613` dark):** Cool mineral ledger paper that prevents eye fatigue during 8-hour billing and stock-entry shifts without sliding into warm editorial cream (`SD1`) or pure black (`SD2`).
- **Surface (`#FFFFFF` light / `#161E1A` dark):** Clean elevated ledger sheets separated from the ground by 1px hairline borders rather than drop shadows.
- **Ink (`#141D18` light / `#E7ECE9` dark):** 15.8:1 contrast on light ground (17.1:1 on white surface) and 13.9:1 on dark ground for effortless legibility in dense tables.
- **Muted (`#526058` light / `#96A59C` dark):** 5.9:1+ contrast on ground (6.4:1 on white surface), keeping secondary metadata, unit hints, and column headers comfortably above WCAG AA.
- **Border (`#D6DDD8` light / `#26332C` dark):** Opaque 1px structural dividers defining table grids, form groups, and navigation rails.
- **Signal (`#1F543D` light / `#3B8F69` dark):** Deep RJ trade forest green reserved strictly for primary commit actions, active navigation selection, and selected state indicators.
- **Semantic Status & Multi-Company Signals:**
  - Positive / Cleared: `#1D6B48` text on `#EAF4EE` tint (dark: `#6EC49A` on `#162B21`)
  - Pending / Warning: `#9A5B13` text on `#FBF3E6` tint (dark: `#E2A856` on `#2B2112`)
  - Overdue / Destructive: `#B42318` text on `#FCECEB` tint (dark: `#F07971` on `#2D1716`)
  - Multi-company branch indicators use a restrained 6px indicator dot and subtle neutral pill (`CITY` ochre `#9A6B16`, `FBES` sienna `#A84B1C`, `FBEF` forest `#1F543D`, `ANNL` maritime slate `#23527C`, `ALL` neutral slate `#475569`) — never saturated full-card rainbow fills.

## Typography

- **UI & Prose (`IBM Plex Sans`):** Used across all workspace headings, navigation items, form labels, buttons, and table text. Sentence case is default for headings, buttons, and form labels.
- **Codes & Figures (`DM Mono` + `tabular-nums`):** Reserved strictly for invoice numbers, voucher IDs, SKU/HSN codes, godown codes, keyboard shortcuts (`F8`, `Alt+D`), dates, and right-aligned MVR/USD financial figures. Never use monospace as tiny decorative ALL-CAPS eyebrow labels (`SD4` / `SD4m`).
- **Type Scale:**
  - Page title: `18px` (`1.125rem`), `font-semibold`, `-0.015em` tracking, sentence/title case.
  - Section header: `14px` (`0.875rem`), `font-semibold`, normal tracking.
  - KPI primary figure: `22px–24px`, `font-semibold`, `tabular-nums`, `-0.02em` tracking.
  - Body / Form input / Table cell: `13px–14px` (`16px` minimum on `<640px` mobile inputs to prevent iOS zoom).
  - Table column header & auxiliary metadata: `11px–12px`, `font-medium`, `text-muted-foreground`.

## Layout

- **App Shell:** Fixed left navigation rail (`236px` expanded, `60px` collapsed on desktop; slide-over sheet on mobile) paired with a crisp `52px` top operational bar (`TopHeader`) and scrollable main workspace (`p-4 lg:p-5`).
- **Grid Rhythm:** `4px` base unit (`gap-3` / `12px` for dense form grids, `gap-4` / `16px` between panels, `p-4` panel padding).
- **Structural Idea:** Hairline-bordered ledger panels (`border border-border bg-card rounded-lg`) with flat, scannable header strips (`border-b border-border px-4 py-3`) and right-aligned tabular numeric columns.

## Elevation & Depth

- **Flat by Default:** Workspace cards, KPI tiles, filter bars, and tables sit flat on `--card` with a `1px solid var(--border)` hairline (`shadow-none`).
- **Real Layering Only:** Soft neutral elevation (`0 8px 24px rgba(15, 23, 18, 0.12)`) is reserved strictly for floating dropdown menus, autocomplete popovers, modal dialogs, and the floating voice billing widget. No colored glow shadows (`C5`) and no reflexive `backdrop-blur` (`K3`) on standard panels.

## Shapes

- **Panels & Modals:** `8px` (`rounded-lg`).
- **Inputs, Buttons & Navigation Items:** `6px` (`rounded-md`).
- **Status Badges & Keyboard Shortcut Tags:** `4px` (`rounded` / `rounded-sm`).
- Avoid `rounded-2xl` / `rounded-3xl` / `rounded-full` pill soup inside operational screens.

## Components

- **Navigation Rail (`Sidebar`):** Geometric `RJ` monogram mark in solid `--primary`, sentence-case module groups with clean `16px` Lucide stroke icons, subtle left indicator bar or quiet `--sidebar-accent` fill for active route, and muted `<kbd>` shortcut hints.
- **Top Operational Bar (`TopHeader`):** Current view title in sentence/title case, clean segmented Cash/Credit toggle without emojis, compact company selector with a 6px branch color dot, date readout, theme toggle, and user account trigger.
- **KPI Strip (`DashboardPage`):** Five semantic ledger cards (`Cash Sales` calm sage `#EEF6F2`, `Credit Sales` warm ochre `#FBF6EC`, `Total Sales` maritime slate `#EEF4FA`, `Cost of Consumption` muted rose-clay `#FBF1F0`, and `Net Profit` anchored in deep RJ forest `#1F543D` or crimson `#9E2A22` on loss) with WCAG AAA numeric contrast in both light and dark modes — no neon gradients, `hover:scale-105`, or pulsing `LIVE` dots.
- **Buttons:** Primary (`bg-primary text-primary-foreground hover:opacity-95`), Secondary (`bg-card border border-border text-foreground hover:bg-secondary`), Destructive (`bg-destructive text-destructive-foreground`). Plain active-verb labels without trailing `→` arrows (`CP3`).
- **Data Tables:** Sticky or `bg-secondary/60` header row, `12px` medium column labels, `border-b border-border/70` row dividers, `hover:bg-secondary/40` row hover, right-aligned numeric columns.

## Do's and Don'ts

- Do reuse the tokens, flat 1px bordered panels, sentence-case labels, and Lucide `1.75px`-stroke icons consistently across every workspace page and modal.
- Do preserve 100% of keyboard navigation (`F3`, `F8`, `F9`, `Alt+*`, `Ctrl+*`, `Enter`-to-next-field, `Esc`), business calculations, print layouts, and multi-company permissions.
- **Don't change:** `frontend/src/app/pages/IntroSplashScreen.tsx` (opening page), `frontend/src/app/pages/LoginPage.tsx` (login page), or any `backend/` file. Scope workspace typography/radius overrides to `html[data-workspace="true"]` so the opening and login screens render identically to before.
- **Don't use:** Emoji as UI icons (`I2`), `Sparkles`/`Zap` decoration (`I3`), indigo/purple gradients (`C1`/`C2`), colored glow shadows (`C5`), uniform `rounded-2xl shadow-lg` cards (`K2`), reflexive `backdrop-blur` (`K3`), colored `border-l-4` card stripes (`K4`), tinted feature-icon squares (`K6`), pulsing `animate-ping` status dots (`K13`), screamed `UPPERCASE tracking-widest font-mono` chrome (`SD4`/`SD4m`), `"WORD — fragment"` headers (`SD4w`), middle-dot metadata strings (`SD4d`), or trailing `→` CTA arrows (`CP3`).
