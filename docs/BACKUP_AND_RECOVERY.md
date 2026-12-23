# Backup, Recovery, Migration & Deployment Guide

> **Status transparency:** Code-level protections (full cursor-paginated JSON export across all collections, non-destructive merge restore, create-only workspace sync, soft-archive deletes, migration ledger tracking, and Vercel SPA cache/rewrite configuration) are implemented in this repository. Automated **Google Cloud scheduled backups** are **not** active until you enable them in Google Cloud / Firebase Console.

## 1. Firebase & Environment Configuration

| Environment | Target Firebase Project / Database | Configuration Source |
| :--- | :--- | :--- |
| **AI Studio Preview** | `gen-lang-client-0329062218` / `ai-studio-remixremixaishea-c32a3dc7-4600-46cb-b1ac-54c9c5e886ac` | Falls back automatically to `firebase-applet-config.json` when `VITE_FIREBASE_*` env vars are unset. |
| **Vercel Production** | `gen-lang-client-0329062218` / `ai-studio-remixremixaishea-c32a3dc7-4600-46cb-b1ac-54c9c5e886ac` | Set all `VITE_FIREBASE_*` variables in **Vercel Project → Settings → Environment Variables → Production** (`VITE_APP_ENV=production`, `VITE_ALLOW_PROJECT_OVERRIDE=false`). |
| **Vercel Preview / Staging** | Separate staging/preview Firebase project (recommended) | Set `VITE_APP_ENV=preview`, `VITE_ALLOW_PROJECT_OVERRIDE=true`, `VITE_PREVIEW_REQUIRE_ISOLATED_PROJECT=true`, and your staging `VITE_FIREBASE_*` values under **Preview** env vars. |

- See `.env.example` for the complete list of client-side environment variables.
- Partial `VITE_FIREBASE_*` configuration or an unintended project ID mismatch fails fast with an explicit `[Firebase Config Error]`.
- **Never** place Firebase Admin SDK private keys (`serviceAccountKey.json`, `FIREBASE_PRIVATE_KEY`, etc.) in `.env`, `VITE_*` variables, or this repository.

## 2. Backup Strategy

1. **In-App Administrator Export (Implemented):**
   - Open **Admin Panel → Company Profile → Database Backup, Snapshot & Restore**.
   - Click **Export Complete Cloud Archive** (when Google Cloud Sync is connected) to export **every** document across all collections using cursor pagination (`orderBy(documentId())` + `startAfter`).
   - Store downloaded JSON snapshots in encrypted off-device storage (Google Drive / offline backup disk), never inside the Git repository or Vercel build output.
2. **Scheduled Cloud Exports (Manual GCP Setup Required):**
   - Enable **Firestore Point-in-Time Recovery (PITR)** and/or scheduled exports in Google Cloud Console for database `ai-studio-remixremixaishea-c32a3dc7-4600-46cb-b1ac-54c9c5e886ac`:
     ```bash
     gcloud firestore export gs://<YOUR_BACKUP_BUCKET>/firestore-backups/$(date +%F) \
       --project=gen-lang-client-0329062218 \
       --database=ai-studio-remixremixaishea-c32a3dc7-4600-46cb-b1ac-54c9c5e886ac
     ```
   - Configure a dedicated backup bucket with object versioning and retention locks.

## 3. Recovery Procedure (Never Test Destructively on Production)

1. Provision or select a **separate staging/test Firebase project and database**.
2. Import the archived JSON snapshot (via **Admin → Restore From JSON** non-destructive merge) or Cloud backup:
   ```bash
   gcloud firestore import gs://<YOUR_BACKUP_BUCKET>/firestore-backups/<DATE> \
     --project=<TEST_PROJECT_ID> \
     --database=<TEST_DATABASE_ID>
   ```
3. Verify document counts across `products`, `customers`, `sales`, `shifts`, `quotations`, `expenses`, `services`, `staff`, `customerTransactions`, and `auditLogs`.
4. Only after verifying integrity on the staging/test project, apply recovery to production with explicit approval.

## 4. Safe Migrations & Deployment Separation

- **App Deployment (`npm run build`):** Builds static Vite assets into `dist/` only. Contains zero database reset, auto-seeding, or migration hooks.
- **Database Rules (`firestore.rules`):** Edit `firestore.rules`, keep `firebase-blueprint.json` in sync, audit, and deploy independently of frontend builds.
- **Schema Migrations (`src/migrations/registry.ts`):** Register additive, idempotent, non-destructive migrations (`destructive: false`) with rollback notes. Applied versions are tracked in `/stores/{storeId}/config/migrations`.

## 5. Deployment Persistence Test Checklist

1. Confirm production `projectId` (`gen-lang-client-0329062218`) and export a baseline JSON backup.
2. On a **staging/preview** project, sign in with Google Cloud Sync, create a uniquely identifiable test record (e.g., customer or spare part), and confirm it appears in Firestore.
3. Deploy a new frontend build to Vercel Preview.
4. Open the new deployment, perform a hard browser refresh, sign out and back in, and verify the test record remains present.
5. Update the test record, refresh again, and verify the updated value persists cleanly in Firestore.
