# Construction Inventory MVP

Simple inventory management MVP for a hotel building project in Nepal (building materials only, no interior scope).

## Stack

- Next.js App Router (TypeScript)
- Tailwind CSS v4
- Vercel-ready deployment
- Supabase Postgres (structured inventory data)
- Cloudinary (bill image storage)
- API endpoints designed for offline-friendly mobile sync replay

## Current MVP Features

- Responsive dashboard for mobile and laptop
- Immutable stock ledger model (receipt, issue, consumption, return, adjustment)
- Low-stock indicators
- Quick movement form with separate unit + item specification fields
- Custom material and custom unit input when not available in dropdown lists
- Bill image capture/upload stored with each transaction
- Offline queue in browser local storage
- Idempotent transaction replay endpoint
- Full transaction explorer page with filters by time, item, and movement type
- Per-row edit and delete on transactions page

## Why This Hybrid Plan

- Supabase handles relational queries and filtering efficiently
- Cloudinary handles bill image storage without requiring a separate file bucket provider
- Prevents bill photo storage from filling the primary database/storage quota early

## Run Locally

```bash
npm install
npm run dev
```

Open http://localhost:3000

## Backend Setup (Required)

1. Copy `.env.example` to `.env.local`
2. Set Cloudinary keys in `.env.local`: `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`
3. Optional: configure Supabase (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`) and run `supabase/schema.sql`
4. If Supabase is not configured, the app still runs using local in-memory fallback data

## Validation

```bash
npm run lint
npm run build
```

## Implemented Routes

- / (dashboard UI)
- /transactions (all rows with filters)
- /api/inventory/dashboard (GET)
- /api/inventory/transactions (POST)
- /api/inventory/ledger (GET with filters)
- /api/inventory/upload-bill (POST)

## Notes

- Supabase is used for structured inventory data in `src/lib/inventory/repository.ts`.
- Cloudinary is used for image uploads via `src/lib/cloudinary/upload.ts`.
- If Supabase env vars are missing, API routes automatically fall back to local in-memory storage.

## Final Setup Checklist

- [ ] Copy `.env.example` to `.env.local`
- [ ] Add Cloudinary credentials (`CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`)
- [ ] Run `npm install`
- [ ] Run `npm run dev`
- [ ] (Optional) Add Supabase keys for persistent backend storage
