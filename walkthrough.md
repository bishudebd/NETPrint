# Security Summary

**Reviewed Files**: 11 (`src/App.tsx`, `src/CustomerUploadPortal.tsx`, `src/AdminPanel.tsx`, `src/supabaseClient.ts`, `src/main.tsx`, `src/lib/runtime.ts`, `src/lib/security.ts`, `src/lib/cardDetector.ts`, `vercel.json`, `index.html`, `.env.example`)
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Hardcoded Backend Config | `src/supabaseClient.ts` | 3–4 | Supabase project URL and publishable key were hardcoded without environment variable support. | Medium | Fixed | Updated client to read `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from environment variables (with safe public fallback) and documented public-only variables in `.env.example`. |
| Unvalidated Document & Image Uploads | `src/CustomerUploadPortal.tsx` | 938–1002 | Uploaded documents and ID card photos had no enforced client-side file size limit, MIME type verification, or path-traversal filename cleanup. | High | Fixed | Added `validateUploadFile()` and `sanitizeFileName()` in `src/lib/security.ts` enforcing 25 MB document / 15 MB card limits, strict PDF/JPG/PNG/WEBP allowlists, and safe storage key names. |
| Unsafe External URL Opening & Missing Origin Check | `src/App.tsx` | 1010, 1570, 1792, 1882 | Cloud document URLs and portal links were fetched or opened via raw `window.open(..., '_blank')` without protocol validation, storage origin verification, or `noopener,noreferrer`. | High | Fixed | Added `isSafeHttpUrl()`, `isTrustedStorageUrl()`, and `openSafeExternalUrl()` in `src/lib/security.ts` so only verified HTTPS Supabase Storage links open safely with `noopener noreferrer`. |
| Super Admin Email Disclosure & Lingering Unauthorized Sessions | `src/AdminPanel.tsx` | 123, 268 | The Super Admin email address was displayed in the public login input placeholder, and unauthorized users signing in on `/admin` remained authenticated in the browser session. | Medium | Fixed | Removed the admin email from the placeholder, added `VITE_SUPER_ADMIN_EMAIL` support, and immediately invoke `supabase.auth.signOut()` when an unauthorized account attempts Super Admin sign-in. |
| Browser Runtime Crashes from Unprotected Tauri Calls | `src/App.tsx` | 16–18, 356–430, 832–949 | Static `@tauri-apps/api` imports and unconditional `invoke()` / `listen()` calls crashed or spammed unhandled errors in standard web browsers. | Medium | Fixed | Isolated all Tauri IPC calls behind `isTauriRuntime()` and dynamic imports in `src/lib/runtime.ts`, preventing browser crashes and clearly notifying users when NEPrint Desktop is required. |
| Missing HTTP Security Headers for Vercel Deployment | `vercel.json` | 1–5 | Deployment configuration lacked baseline browser security headers (`X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`). | Low | Fixed | Added security headers and SPA fallback rewrites in `vercel.json`. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Secrets & Key Boundaries | `.env.example`, `src/supabaseClient.ts` | Only public/publishable Supabase credentials are referenced in frontend code; zero `service_role` keys, database passwords, or private secrets exist in the repository. |
| Customer Document Privacy in Admin Console | `src/AdminPanel.tsx` | Queries only `id, shop_unique_id, status, created_at` from `print_jobs` — `file_url` and `customer_name` are never queried or rendered in NEPrint Control. |
| Safe Rendering & XSS Prevention | `src/App.tsx`, `src/CustomerUploadPortal.tsx`, `src/AdminPanel.tsx` | All customer names, shop names, and filenames render strictly via React text bindings with zero `dangerouslySetInnerHTML`, `innerHTML`, or `document.write`. |
| Print Job Status Integrity | `src/App.tsx` | Jobs are marked `printed` in Supabase only after physical printing succeeds in NEPrint Desktop, followed by immediate deletion of temporary files from `temp_docs`. |
| Production Supabase RLS Policies | `DEPLOYMENT.md` | Documented exact Row Level Security and Storage bucket rules for manual verification in Supabase without modifying live production tables unilaterally. |

---

## PoC Verification

### 1. Unsafe File Upload & Path-Traversal Filename Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unrestricted File Upload & Unsafe Storage Path |
| Impact | High |
| Affected File | `src/CustomerUploadPortal.tsx` / `src/lib/security.ts:36-90` |
| Test Scenario | Uploading a 32 MB `.html` file named `../../evil.html` or an executable script in the document picker |

#### How It Was Fixed
Added strict MIME type, file extension, and byte-size validation (`validateUploadFile`) before any `FileReader` read or Supabase Storage upload, plus `sanitizeFileName()` stripping directory separators and `..` segments.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | User selects `../../evil.html` (or 32 MB PDF) in `handleDocFile` | Enters `validateUploadFile(file, 'document')` |
| 2 | `src/lib/security.ts:47` checks `file.size > MAX_DOC_SIZE_BYTES` and lines 69–76 check `ALLOWED_DOC_EXT` & `ALLOWED_DOC_MIME` | Rejected immediately with inline error; file never read or uploaded |
| 3 | Valid file passes to `handleSubmit`, where `sanitizeFileName()` (`src/lib/security.ts:83`) strips path segments and `..` | **Handled Safely** |

#### Conclusion
**Fix Verified** — Oversized files, non-PDF/image formats, and traversal filenames are blocked before reaching Supabase Storage.

---

### 2. Untrusted Cloud Document URL & Reverse Tabnabbing Prevention

#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Dynamic URL Opening / Untrusted Fetch Origin |
| Impact | High |
| Affected File | `src/App.tsx` / `src/lib/security.ts:103-147` |
| Test Scenario | A database row containing `file_url: "javascript:alert(1)"` or `"https://attacker.example/payload.pdf"` |

#### How It Was Fixed
All document views (`handleOpenCloudDoc`) and desktop print downloads (`handleAcceptCloudJob`) validate `file_url` against `isTrustedStorageUrl(fileUrl, SUPABASE_URL)` and open validated URLs via `openSafeExternalUrl()` with `rel="noopener noreferrer"`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Shop owner clicks **View Document** or **Accept & Print** on a cloud job | Enters `handleOpenCloudDoc` or `handleAcceptCloudJob` |
| 2 | `isTrustedStorageUrl(fileUrl, SUPABASE_URL)` (`src/lib/security.ts:116`) verifies `https:` protocol, exact Supabase hostname match, and `/storage/v1/object/` path | `javascript:` and external third-party hosts return `false` |
| 3 | Blocked with inline notice; valid URLs open via `noopener noreferrer` | **Handled Safely** |

#### Conclusion
**Fix Verified** — Malicious URL schemes and off-origin downloads can no longer execute or leak opener references.

---

### 3. Unauthorized Super Admin Session Revocation

#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Session Revocation & Admin Email Exposure |
| Impact | Medium |
| Affected File | `src/AdminPanel.tsx:114-141, 260` |
| Test Scenario | A normal registered shop owner signs in on `/admin` using valid shop credentials |

#### How It Was Fixed
Removed the hardcoded admin email from the login placeholder and updated `handleLogin` to immediately call `supabase.auth.signOut()` and clear local admin state if the authenticated email does not match `getAuthorizedSuperAdminEmail()`.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Non-admin shop account submits credentials on `/admin` | Supabase authenticates credentials in `handleLogin` |
| 2 | `src/AdminPanel.tsx:125` compares `signedEmail !== authorizedAdminEmail` | Mismatch detected |
| 3 | Calls `await supabase.auth.signOut()`, resets `userEmail` to `null`, shows access denied alert; admin queries never execute | **Handled Safely** |

#### Conclusion
**Fix Verified** — Normal shop accounts cannot retain an active session or load analytics in NEPrint Control.
