# AI Integration — BYOK Security Architecture (v1)

DoneDay is designed **local-first and offline-capable**. Version 1 adds opt-in Bring-Your-Own-Key (BYOK) AI capabilities powered by the **Google Gemini Interactions API** (`@google/genai`), while enforcing strict key isolation, data minimization, and human-in-the-loop confirmation.

## 1. Threat Model & Key Storage Rules
- **Never embed shared API keys in the APK**: Any key shipped in TypeScript bundles, Gradle config, or Android resources can be extracted from the APK.
- **BYOK only via `SecretStorePort`**: User-supplied Gemini API keys are stored exclusively in encrypted OS storage via `@aparajita/capacitor-secure-storage` (Android Keystore AES-GCM backed + app-private `SharedPreferences` on native Android).
- **Web fallback visibility**: On non-native browser builds (`!Capacitor.isNativePlatform()`), `SecretStorePort.isHardwareBacked()` returns `false` and the Settings UI warns that browser storage is not hardware-backed.
- **Strict exclusion from SQLite and backups**:
  - Secrets are NEVER written to `personal_to_do` SQLite tables (`tasks`, `categories`, `app_settings`).
  - Secrets and AI settings are NEVER exported in JSON backups (`BackupService` / `parseBackupJson` whitelist only categories, tasks, and daily summary preferences).
  - Restoring a JSON backup clears `app_settings` (`ai_consent_enabled`, `ai_consent_granted_at`, `ai_model`), enforcing a fail-closed consent reset while leaving Keystore credentials separate.
- **UI masking**: Saved API keys are cleared from the input buffer immediately after saving and are never displayed back in plaintext.

## 2. Network & Manifest Boundaries
- `android/app/src/main/AndroidManifest.xml` declares `<uses-permission android:name="android.permission.INTERNET" />` with `android:usesCleartextTraffic="false"` (HTTPS-only enforced by Android OS) and preserves `android:allowBackup="false"`.
- `@google/genai` is loaded dynamically only when AI features are invoked so offline app startup remains fast and unaffected.
- Outbound AI requests enforce strict timeouts (`DEFAULT_AI_GUARDRAILS.timeoutMs = 15000`), check connectivity upfront, pass `store: false` on Gemini Interactions API calls to opt out of server-side retention, and degrade gracefully when offline.

## 3. Consent, Data Minimization & Prompt Safety
- **Explicit opt-in (`assertAiConsent`)**: AI calls are blocked unless the user explicitly enables AI features in Settings and records a consent timestamp.
- **Feature-scoped minimization**:
  - **Quick Capture**: Sends only the user's phrase, local date/time/weekday, and existing category names (never category IDs or unrelated tasks).
  - **Overdue Review**: Projects at most 25 open overdue tasks onto the `sanitizeAiTaskContext` allowlist (`title`, `priority`, `dueDate`, `categoryName`, `completed`) with ephemeral `taskIndex` mapping — never internal SQLite IDs, `createdAt`, or `reminderAt`.
- **Payload caps & secret-leak guard (`buildGuardedAiRequest`)**: Requests enforce item limits (`25`), UTF-8 byte caps (`16384`), and reject accidental secret patterns (`sk-...`, `AIza...`) in prompts, category names, or task titles.
- **Human-in-the-loop confirmation**: AI outputs are always validated against strict schemas/domain validators and shown as editable previews before any `TaskService` SQLite write occurs.
- **Zero secret or prompt logging**: Console logs, error reports, and sanitized error messages MUST NEVER log API keys, authorization headers, or full prompt/task payloads.
