# Future AI Integration — BYOK Security Architecture

DoneDay is designed **local-first and offline-capable**. No network permission (`android.permission.INTERNET`), AI provider SDK, or AI user interface is active in the current build. This document defines the mandatory security contract for any future Bring-Your-Own-Key (BYOK) AI feature.

## 1. Threat Model & Key Storage Rules
- **Never embed shared API keys in the APK**: Any key shipped in TypeScript bundles, Gradle config, or Android resources can be extracted from the APK.
- **BYOK only via `SecretStorePort`**: User-supplied API keys MUST be stored exclusively in hardware-backed/encrypted OS storage (Android Keystore via a dedicated Capacitor secure storage plugin).
- **Strict exclusion from SQLite and backups**:
  - Secrets MUST NEVER be written to `personal_to_do` SQLite tables (`tasks`, `categories`, `app_settings`).
  - Secrets MUST NEVER be exported in JSON backups (`BackupService` / `parseBackupJson` whitelist only non-sensitive domain data).

## 2. Network & Manifest Boundaries
- `android.permission.INTERNET` stays omitted from `android/app/src/main/AndroidManifest.xml` until an explicit AI UI + user consent flow is shipped.
- Outbound AI requests MUST use HTTPS only (never cleartext HTTP), enforce strict timeouts (`DEFAULT_AI_GUARDRAILS.timeoutMs`), and degrade gracefully when offline without affecting local task management.

## 3. Consent, Data Minimization & Prompt Safety
- **Explicit opt-in (`assertAiConsent`)**: AI calls are blocked unless the user explicitly enables AI features and records a consent timestamp.
- **Minimized task projection (`sanitizeAiTaskContext`)**: Only `title`, `priority`, `dueDate`, `categoryName`, and `completed` are sent — never internal IDs, creation timestamps, or unwhitelisted properties.
- **Payload caps & secret-leak guard (`buildGuardedAiRequest`)**: Requests enforce item limits, UTF-8 byte caps, and reject accidental secret patterns (`sk-...`, `AIza...`) in prompts or task titles.
- **Zero secret or prompt logging**: Console logs, error reports, and telemetry MUST NEVER log API keys, authorization headers, or full prompt/task payloads.
