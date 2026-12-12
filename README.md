# Liddy — Autonomous Finance OS

> **Swiss-precision personal wealth workspace, global equity terminal, automated invoicing studio, and agentic AI CFO powered by Gemini, Firebase Firestore, and Model Context Protocol (MCP).**

[![Stack](https://img.shields.io/badge/Stack-React%2019%20%E2%80%A2%20TypeScript%20%E2%80%A2%20Express%20%E2%80%A2%20Tailwind-4F46E5)](#architecture)
[![AI Engine](https://img.shields.io/badge/AI-Gemini%204%20Hydrogen%20%2B%203.1%20Flash%20Lite-0F766E)](#liddy-ai-cfo-external-connectors--skills-skillmd)
[![Payments](https://img.shields.io/badge/Payments-Razorpay%20UPI%20%2B%20PayPal%20Orders%20v2-0EA5E9)](#automatic-regional-payment-isolation-in-vs-intl)
[![Database](https://img.shields.io/badge/Cloud-Firebase%20Auth%20%2B%20Firestore-D97706)](#firestore-schema--security-model)

Liddy unifies everyday expense tracking, OCR receipt scanning, brokerage portfolio analytics, multi-format presentation creation, Swiss-precision invoicing, real verified regional payments, and an autonomous AI CFO inside one cohesive workspace with strict automatic regional isolation (`/in` and `/intl`).

---

## Key Capabilities

| Module | Route Segment | Core Functionality |
| :--- | :--- | :--- |
| **Wealth Overview** | `/workspace/overview` | Live net worth summary, monthly inflow vs. burn trends, category breakdown, brokerage NAV, and recent bills. |
| **Expense Ledger & OCR** | `/workspace/expenses` | Multi-currency ledger (`INR ₹`, `USD $`, etc.), category auditing, duplicate cleansing, and receipt photo extraction. |
| **Swiss Invoice Studio** | `/workspace/invoices` | 5 Swiss paper templates across A4, US Letter, and Thermal formats with print-ready PDF, HTML, `.eml`, and Gmail dispatch. |
| **Global Markets** | `/workspace/markets` | Real-time equity quotes, watchlists, company financial deep dives, and curated market wire search grounding. |
| **Liddy AI CFO** | `/workspace/agent` | Conversational + Agentic workflows with inline Recharts graphs, CSV exports, pure-TS `.pdf` reports, real Google Workspace OAuth + Custom MCP connectors, and `SKILL.md` playbooks. |
| **Live Voice Advisor** | `/workspace/voice` | Full-duplex Gemini Live acoustic voice sessions with real-time financial context. |
| **Vision Studio** | `/workspace/vision` | Multi-slide AI financial decks, goal artwork generation, collaborative rooms, and `.pptx`, `.pdf`, `.html`, `.md` exports. |
| **Admin Portal** | `/admin` | Platform analytics, revenue telemetry, Razorpay UPI + PayPal gateway credentials, Resend/SMTP Email & Twilio SMS dispatch pipeline, and live Design/Assets documentation kit. |

---

## Automatic Regional Payment Isolation (`/in` vs `/intl`)

Liddy enforces strict payment-rail separation and cryptographic server-side settlement verification without client-side region switchers or manual UTR/OTP bypasses:

1. **First-Visit Detection**: On initial load, `FinMindContext` queries `/api/geo/region` (server IP geo headers) and inspects client timezone (`Asia/Kolkata`) to classify users into `IN` or `INTL`.
2. **Scoped Routing (`utils/router.ts`)**:
   - **`/in/*` (India Experience — Razorpay UPI)**: Defaults currency to `INR ₹`, renders tier pricing in rupees (`₹49` Day / `₹149` Month / `₹999` Year), activates **Razorpay UPI Orders** (`POST /api/payments/razorpay/create-order`), opens official `checkout.razorpay.com/v1/checkout.js` (UPI-prioritized), and activates plans **only** after server-side HMAC-SHA256 signature verification + Razorpay Payment API status check (`POST /api/payments/razorpay/verify`) or verified webhook (`/api/payments/razorpay/webhook`). PayPal UI is completely hidden.
   - **`/intl/*` (International Experience — PayPal Orders v2)**: Defaults currency to `USD $`, renders tier pricing in dollars (`$2` Day / `$9` Month / `$20` Year), activates **PayPal Smart Buttons** (`POST /api/payments/paypal/create-order` + server capture `POST /api/payments/paypal/capture-order`), and completely hides UPI UI/copy everywhere.
3. **Real-Time Post-Payment Email & SMS Confirmation**:
   - Immediately after verified settlement (Razorpay signature + API check or PayPal completed capture), `dispatchPostPaymentConfirmations()` on `server.ts` dispatches:
     - **Official Tax Receipt Email** via **Resend API** (`POST https://api.resend.com/emails`) or **Custom SMTP** (`nodemailer`).
     - **SMS Payment Alert** via **Twilio REST API** to the buyer's verified E.164 mobile number.
   - Checkout UI displays the authentic server delivery result (`sent` with provider message ID, `not_configured`, or `failed`) with downloadable `.html` / `.eml` invoices and optional client-side Gmail forward.

---

## Liddy AI CFO, External Connectors & Skills (`SKILL.md`)

Liddy AI opens with a clean, full-bleed chat canvas (history sidebar stays closed until opened by the user) powered by server-side model failover and persistent Firestore session sync:

### Model Failover Router (`server.ts`)
- **Primary Engine**: `gemini-4-hydrogen` handles multi-step reasoning, uploaded bill PDFs, function calling, and live Google Search grounding.
- **Automatic Resiliency**: If upstream returns `HTTP 429` quota exhaustion or gateway timeout, requests seamlessly fail over to `gemini-3.1-flash-lite` (`ThinkingLevel.MINIMAL`) during a 5-minute cooldown.

### Real Connectors (Google Workspace OAuth + Custom MCP)
- **Zero Placeholder Apps**: Only real, live integrations appear inside the Claude/ChatGPT-style **Connectors** dialog (`components/AgentStudioDrawers.tsx`). Built-in Liddy finance tools run automatically inside Agent Mode.
- **1-Click Google Workspace OAuth (`firebase.ts`)**: Authenticate directly via Firebase GoogleAuthProvider for **Google Drive** (`drive.readonly`), **Gmail** (`gmail.readonly`), and **Google Sheets** (`spreadsheets.readonly`). OAuth access tokens remain strictly in browser memory and pull live workspace snippets directly into Gemini prompts.
- **Custom HTTP/SSE MCP Endpoints**: Register self-hosted JSON-RPC 2.0 MCP servers and run honest **Test** diagnostics against `/api/mcp/inspect` (strictly rejecting unreachable or non-compliant URLs).

### Skills Workspace (`SKILL.md`)
- Install verified playbooks from the `skills.sh` search endpoint (`/api/skills/search`) or write custom `SKILL.md` instructions with YAML frontmatter. Active skills persist to `users/{userId}/ai_skills` in Firestore and inject into the Liddy AI system prompt.

---

## Vision Studio Presentation & Visual Exports

Vision Studio (`components/GoalVisualizer.tsx`) combines AI-assisted slide deck authoring, shared room codes (`?room=...`), and bundled photography with multi-format exports:
- **8 Deck Themes & 4 Typography Presets**: From Ivory Swiss and Cobalt Brief to Obsidian Swiss and Wealth Emerald.
- **Export Formats**: Download decks cleanly as `.pptx` (Office Open XML ZIP via `utils/pptxBuilder.ts`), print-ready multi-slide `.pdf`, standalone interactive `.html`, or structured `.md` speaker outlines.

---

## Architecture

```
+-------------------------------------------------------------------------+
|                    CLIENT SPA (React 19 + Vite + Tailwind)              |
|  utils/router.ts (/in/* | /intl/*)  <->  FinMindContext (State + Auth)  |
|  - Swiss Paper (#F6F6F4) & Obsidian (#09090B) Design System             |
|  - Razorpay Checkout JS + PayPal Smart Buttons                          |
|  - In-Memory Google Workspace OAuth (Drive, Gmail, Sheets)              |
+------------------------------------+------------------------------------+
                                     | HTTPS /api/* & Bearer Auth
                                     v
+-------------------------------------------------------------------------+
|                EXPRESS FULL-STACK SERVER (server.ts :3000)              |
|  - /api/gemini/*               Gemini 4 Hydrogen -> Fallback Router     |
|  - /api/payments/razorpay/*    Order Creation, HMAC-SHA256 & API Check  |
|  - /api/payments/paypal/*      PayPal Orders v2 Create & Capture        |
|  - /api/admin/notifications/*  Resend / SMTP Email + Twilio SMS         |
|  - /api/mcp/inspect            Live External HTTP/SSE JSON-RPC Probe    |
|  - /api/geo/region             IP Geo Classification (IN vs INTL)       |
+------------------------------------+------------------------------------+
                                     | Firebase Admin & Client SDK
                                     v
+-------------------------------------------------------------------------+
|               FIREBASE AUTHENTICATION & FIRESTORE CLOUD DB              |
|  - Strict Default-Deny firestore.rules (Owner & Admin Scoped)           |
|  - /platform_config/payout & /notifications (Admin-Only Secrets)        |
|  - /platform_config/payout_public & /notifications_public (Public Flags)|
+-------------------------------------------------------------------------+
```

---

## Firestore Schema & Security Model

All user financial records live in strictly owner-scoped subcollections protected by `firestore.rules`:

| Collection Path | Read / Write Access | Purpose |
| :--- | :--- | :--- |
| `users/{userId}` | Owner + Admin | User identity metadata, role, and profile timestamps. |
| `users/{userId}/preferences/{prefId}` | Owner scoped | Currency display, Light/Dark theme, language, watchlist, tier state. |
| `users/{userId}/transactions/{txId}` | Owner scoped | Expenses, income records, OCR receipt metadata, and payment rail links. |
| `users/{userId}/invoices/{invId}` | Owner scoped | Swiss Paper invoices, tax breakdowns, and paid/overdue tracking. |
| `users/{userId}/portfolio/{portId}` | Owner scoped | Equity brokerage holdings, share counts, and cost basis. |
| `users/{userId}/goals/{goalId}` | Owner scoped | Financial target visuals and savings projections. |
| `users/{userId}/chat_sessions/{sessionId}` | Owner scoped | Liddy AI threads, serialized Recharts specs, CSV & PDF report payloads. |
| `users/{userId}/ai_skills/{skillId}` | Owner scoped | Installed `skills.sh` and custom user-authored `SKILL.md` playbooks. |
| `users/{userId}/mcp_connectors/{connectorId}` | Owner scoped | Connected Google Workspace OAuth & Custom HTTP/SSE MCP records. |
| `payments/{paymentId}` | Owner + Admin | Verified Razorpay UPI (`IN`) & PayPal (`INTL`) checkout receipts. |
| `platform_config/payout` | Admin read/write only | Private Razorpay Key/Webhook Secrets, PayPal Client Secret, and bank info. |
| `platform_config/payout_public` | Signed-in read | Safe public Razorpay Key ID, PayPal Client ID, payee name, and environment flags. |
| `platform_config/notifications` | Admin read/write only | Private Resend API key, SMTP password, and Twilio Auth Token. |
| `platform_config/notifications_public` | Public/Signed-in read | Non-secret notification provider flags (Resend/SMTP/Twilio availability). |

---

## Design Tokens & Typography

| Token | Hex | Role |
| :--- | :--- | :--- |
| **Swiss Paper Canvas** | `#F6F6F4` | Default light workspace background |
| **Pure Ledger Surface** | `#FFFFFF` | Cards, invoice sheets, and modal containers |
| **Hairline Border** | `#E5E5E5` | Structural card and grid dividers |
| **Obsidian Portal** | `#09090B` | Dark workspace canvas and Admin surface |
| **Liddy Indigo** | `#4F46E5` | Primary interactive controls and focus states |
| **Executive Teal** | `#0F766E` | Positive cashflow metrics and primary Recharts series |

- **Display**: `Outfit` (`font-display`)
- **UI & Body**: `Plus Jakarta Sans` (`font-sans`)
- **Financial Numerals**: `JetBrains Mono` (`font-mono tabular-nums`)

---

## Environment Variables

Configure via `.env.example` or save credentials directly in **Admin Portal &rarr; Payments**:

| Variable | Required | Purpose |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | Yes | Server-side key for `/api/gemini/*` endpoints (never exposed to browser bundle). |
| `PORT` | No | Express + Vite server port (defaults to `3000`). |
| `RAZORPAY_KEY_ID` | Optional | Razorpay API Key ID (`rzp_test_*` or `rzp_live_*`) for India UPI checkout. |
| `RAZORPAY_KEY_SECRET` | Optional | Private Razorpay Key Secret used strictly on server for order creation & HMAC-SHA256 verification. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional | Razorpay webhook HMAC secret for `/api/payments/razorpay/webhook`. |
| `PAYPAL_CLIENT_ID` | Optional | PayPal REST App Client ID for International USD checkout. |
| `PAYPAL_CLIENT_SECRET` | Optional | Private PayPal REST App Secret used strictly on server for Orders v2 capture. |
| `PAYPAL_ENV` | Optional | `sandbox` (default) or `live`. |
| `RESEND_API_KEY` | Optional | Resend transactional email API key for post-payment receipts. |
| `SMTP_HOST` / `SMTP_USER` / `SMTP_PASS` | Optional | Custom SMTP credentials for Nodemailer receipt dispatch. |
| `TWILIO_ACCOUNT_SID` / `TWILIO_AUTH_TOKEN` / `TWILIO_FROM_NUMBER` | Optional | Twilio REST API credentials for real-time post-payment SMS alerts. |

---

## Local Setup & Scripts

```bash
# 1. Install dependencies
npm install

# 2. Run full-stack Express + Vite server on http://localhost:3000
npm run dev

# 3. Typecheck and build production bundle
npm run lint
npm run build

# 4. Start production server
npm start
```

---

## Project Structure

```
.
├── App.tsx                       # Root window router, ErrorBoundary & regional shell controller
├── server.ts                     # Express backend: Gemini failover, Razorpay/PayPal, Resend/SMTP/Twilio, MCP & Geo
├── firebase.ts                   # Firebase SDK, Google Workspace OAuth token manager & Firestore helpers
├── firestore.rules               # Default-deny Firestore security rules
├── context/
│   └── FinMindContext.tsx        # App state, Auth, Firestore sync, regional, payout & notification config
├── components/
│   ├── HyperswitchCheckoutModal.tsx # Verified Razorpay UPI (IN) & PayPal Orders v2 (INTL) checkout modal
│   ├── ChatAssistant.tsx         # Liddy AI CFO, collapsed sidebar by default, Workspace OAuth & Custom MCP
│   ├── AgentStudioDrawers.tsx    # Centered Claude/ChatGPT-style Connectors & Skills modals
│   ├── AdminAnalyticsPortal.tsx  # Admin console: Razorpay/PayPal, Resend/SMTP/Twilio, Users & Assets
│   ├── AdminAssetsShowcase.tsx   # Live tokens, diagrams, media gallery & README viewer
│   ├── Dashboard.tsx             # Net worth, cashflow analytics & goal widgets
│   ├── Transactions.tsx          # Expense ledger, OCR receipt scanner & invoice workspace
│   ├── GoalVisualizer.tsx        # Vision Studio slide deck creator & PPTX/PDF/HTML export
│   └── Markets.tsx               # Real-time stock quotes, watchlists & news grounding
├── services/
│   ├── geminiService.ts          # Client SDK bridge to /api/gemini/*, /api/skills & /api/mcp
│   └── agentExtensionsData.ts    # Google Workspace OAuth connector definitions & SKILL.md library
└── utils/
    ├── router.ts                 # /in and /intl regional URL parser & SEO metadata sync
    ├── agentPdfBuilder.ts        # Pure TypeScript %PDF-1.4 multi-page report builder
    ├── pptxBuilder.ts            # Pure TypeScript Office Open XML .pptx presentation exporter
    └── invoicePrint.ts           # Swiss invoice HTML templates & iframe print formatter
```
