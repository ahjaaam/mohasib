# Mohasib — محاسب

**Technology-enabled business services for Morocco**

Mohasib helps future entrepreneurs start a business, helps small and medium businesses run it, and helps accounting firms scale their practice. Its software supports service delivery through financial workflows, AI, and automation. Mohasib’s operating model combines these tools with human expertise and partners.

See [the project strategy](docs/STRATEGY.md) for the three commercial propositions, current capabilities, and proposed services. The technical sections below describe the software in this repository.

Built with Next.js 16, Supabase, Tailwind CSS, and the Anthropic SDK.

---

## Stack

| Layer | Technology |
|---|---|
| Framework | Next.js 16 (App Router) |
| Auth & DB | Supabase (PostgreSQL + Auth) |
| Styling | Tailwind CSS |
| AI | Anthropic Claude (claude-opus-4-6) |
| Charts | Recharts |
| Icons | Lucide React |

## Color Scheme

| Color | Hex |
|---|---|
| Navy sidebar | `#0D1526` |
| Gold accent | `#C8924A` |
| Cream background | `#FAFAF6` |

---

## Getting Started

### 1. Clone & Install

```bash
cd mohasib
npm install
```

### 2. Configure Environment

```bash
cp .env.local.example .env.local
```

Fill in every variable required by the features you deploy. The maintained
reference is [`.env.local.example`](.env.local.example), including OAuth,
Turnstile, email, cron, worker, PDF, Sanity, Supabase, and Anthropic settings.

### 3. Set Up Supabase Database

1. Create a new Supabase project at [supabase.com](https://supabase.com)
2. Go to **SQL Editor** and run the migration:

```bash
# Contents of: supabase/migrations/001_init.sql
```

Or if you have the Supabase CLI:

```bash
supabase db push
```

### 4. Configure Supabase Auth

In the Supabase dashboard:
- Go to **Authentication → URL Configuration**
- Set **Site URL** to `http://localhost:3000`
- Add Redirect URL: `http://localhost:3000/auth/callback`

### 5. Configure Google Drive archives

In the Google Cloud project used by `GOOGLE_CLIENT_ID`:

- Enable the Google Drive API.
- Add the `drive.file` scope to the OAuth consent screen.
- Add `http://localhost:3000/api/oauth/google-drive/callback` as an authorized
  redirect URI for development.
- Add `https://your-domain.com/api/oauth/google-drive/callback` for production.

The same Google OAuth client can serve Gmail and Drive. Keep
`EMAIL_TOKEN_SECRET` stable: changing it invalidates stored OAuth connections.

### 6. Run

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — you'll be redirected to `/auth/login`.

### Verify a release

```bash
npm run verify
npm run test:e2e
```

The release runbook and rollback triggers live in
[`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md). The deployed
application exposes a no-cache readiness endpoint at `/api/health`.

---

## Project Structure

```
src/
├── app/
│   ├── (app)/                  # Protected routes (with sidebar)
│   │   ├── layout.tsx          # App shell with sidebar
│   │   ├── dashboard/          # Dashboard with charts & KPIs
│   │   ├── invoices/           # Invoice list + detail
│   │   │   └── new/            # New invoice form
│   │   ├── clients/            # Client management
│   │   ├── transactions/       # Income & expense tracking
│   │   └── chat/               # AI accounting assistant
│   ├── auth/
│   │   ├── login/              # Login page
│   │   ├── signup/             # Registration page
│   │   └── callback/           # OAuth callback handler
│   └── api/
│       └── chat/               # Streaming AI endpoint (Anthropic)
├── components/                 # Shared UI components
├── lib/
│   ├── supabase/               # Supabase clients (browser/server/middleware)
│   └── utils.ts                # Formatters, constants
└── types/                      # TypeScript interfaces
```

---

## Database Schema

### Tables

- **`users`** — Extends Supabase auth, stores company info (ICE, RC, IF fiscal)
- **`clients`** — Client/customer records
- **`invoices`** — Invoices with line items (JSONB), TVA calculation, status workflow
- **`transactions`** — Income & expense tracking with categorization

All tables have **Row Level Security** enabled — users can only access their own data.

### Invoice Status Flow

```
draft → sent → paid
            ↘ overdue
              ↘ cancelled
```

---

## Software features

- **Dashboard** — KPI cards, revenue trend chart, revenue vs expenses bar chart
- **Invoices** — Create, list, view invoices; Moroccan TVA (20% default); status management
- **Clients** — Client card grid with ICE/RC fields for Moroccan businesses
- **Transactions** — Income/expense log with categories and payment methods
- **AI Chat** — Streaming chat with Claude, specialized in Moroccan accounting law (PCGM, CGI, TVA, IS, IR)
- **Auth** — Email/password with Supabase Auth; RLS secures all data

---

## Deployment

### Vercel (recommended)

```bash
vercel --prod
```

Add all environment variables in the Vercel dashboard under **Settings → Environment Variables**.

Update Supabase Auth redirect URL to your production domain.
