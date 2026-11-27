# NEPrint — Vercel Production Deployment & Verification Guide

**Brand:** NEPrint
**Tagline:** PRINT SMART. PRINT ANYWHERE.
**Products:** NEPrint Web · NEPrint Desktop · NEPrint Upload · NEPrint Control

---

## 1. Vercel Deployment Settings

| Setting | Value |
|---|---|
| Framework Preset | Vite |
| Root Directory | `./` |
| Install Command | `npm install` |
| Build Command | `npm run build` |
| Output Directory | `dist` |

### Required Environment Variables in Vercel
Configure these in **Vercel Project Settings → Environment Variables** (Production, Preview, Development):

```env
VITE_SUPABASE_URL=https://hzmkmhfriaroxoewjssx.supabase.co
VITE_SUPABASE_ANON_KEY=sb_publishable_qAy-8z6UV6XdxX6cgza4Kg_huwKqkVY
VITE_PUBLIC_APP_URL=https://<your-vercel-domain>
VITE_SUPER_ADMIN_EMAIL=<authorized-super-admin-email>
```

> **Security Rule:** Only place the public/publishable anon key in `VITE_SUPABASE_ANON_KEY`. Never place a `service_role` key, database password, or private token in any `VITE_*` variable.

---

## 2. Step-by-Step Vercel Deployment

1. Commit your verified changes to a feature branch first (e.g. `feat/neprint-rebrand-vercel`) and open a Pull Request against `main`.
2. Sign in to Vercel and click **Add New → Project**.
3. Import `imnootan/nearbyprint-web` from GitHub.
4. Confirm Framework Preset is **Vite**, Root Directory is `./`, Install Command is `npm install`, Build Command is `npm run build`, and Output Directory is `dist`.
5. Add the `VITE_*` environment variables listed above.
6. Deploy and inspect the build logs to confirm zero TypeScript or Vite bundling errors.
7. Verify SPA routes and direct browser refresh on the deployed URL:
   - `/` and `/upload?shop=<shop_id>` → **NEPrint Upload**
   - `/shop-panel` and `/dashboard` → **NEPrint Web**
   - `/admin` and `/control` → **NEPrint Control**
8. Attach your custom domain (if configured) in **Vercel → Domains** and update `VITE_PUBLIC_APP_URL` to match.

---

## 3. Supabase Security & RLS Verification (Manual Review Required)

Do **not** alter production tables or policies without reviewing existing production data. Verify these recommended Supabase Row Level Security (RLS) policies in the Supabase SQL Editor before public rollout:

1. **`shops` table**:
   - `SELECT`: Public read on non-sensitive fields (`shop_unique_id`, `shop_name`, `owner_name`, `last_active_at`) so NEPrint Upload can verify counter online status.
   - `INSERT` / `UPDATE`: Restricted to authenticated users where `auth.uid() = user_id`.
2. **`print_jobs` table**:
   - `INSERT`: Allowed for customer uploads (`status = 'pending'`) with valid `shop_unique_id`.
   - `SELECT` / `UPDATE`: Restricted to the authenticated shop owner matching `shops.user_id = auth.uid()` (or authorized Super Admin on metadata-only columns `id, shop_unique_id, status, created_at`).
3. **`temp_docs` Storage Bucket**:
   - Enforce bucket-level max file size (`26214400` bytes / 25 MB) and allowed MIME types (`application/pdf`, `image/jpeg`, `image/png`, `image/webp`).
   - Restrict `DELETE` to authenticated shop owners for their own `<shop_unique_id>/*` prefix.
   - If upgrading from public URLs to signed URLs later, update `CustomerUploadPortal.tsx` and `App.tsx` together so NEPrint Desktop downloads via `createSignedUrl()`.

---

## 4. NEPrint Desktop (Tauri 2) Compatibility

- `src-tauri/` is preserved intact with updated product branding (`NEPrint Desktop`) and original `identifier` (`com.nearbyprint.app`) so existing Windows NSIS upgrades remain compatible.
- All Tauri IPC (`invoke`, `listen`, `openPath`) calls are dynamically imported through `src/lib/runtime.ts` **only** when `isTauriRuntime()` is true.
- Standard web browsers never load Tauri IPC internals and display clear **NEPrint Desktop Required** guidance on local USB/LAN printer features.

---

## 5. Git Branching & Push Instructions

Since repository write credentials are not stored in this sandbox environment, apply and push the changes locally from your authenticated GitHub workstation:

```bash
git checkout -b feat/neprint-production
git add .
git commit -m "feat: rebrand to NEPrint, separate Tauri/Web runtime, harden security, configure Vercel SPA"
git push -u origin feat/neprint-production
```

Test on a Vercel Preview deployment first, then merge into `main`.
