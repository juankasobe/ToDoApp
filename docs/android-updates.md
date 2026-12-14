# Android In-Place Updates & Release Signing

DoneDay stores tasks and categories locally in an on-device SQLite database (`personal_to_do`) under package ID `com.personaltodo.app`.

Android preserves that SQLite database across APK updates **only** when all three conditions hold:
1. The package ID (`applicationId "com.personaltodo.app"`) remains unchanged.
2. You update in-place without uninstalling the previous app first.
3. The new APK is signed with the **same keystore certificate** and has a higher `versionCode`.

## 1. One-Time Keystore Setup (Outside Git)

Generate a personal release keystore once and store it outside the repository (or anywhere ignored by git; `*.keystore`, `*.jks`, and `/android/keystore.properties` are in `.gitignore`):

```bash
keytool -genkey -v -keystore ~/doneday-release.keystore -alias doneday -keyalg RSA -keysize 2048 -validity 10000
```

Copy `android/keystore.properties.example` to `android/keystore.properties` and fill in your values (or set `DONEDAY_STORE_FILE`, `DONEDAY_STORE_PASSWORD`, `DONEDAY_KEY_ALIAS`, and `DONEDAY_KEY_PASSWORD` in your environment).

> Keep a safe offline backup of your keystore and passwords. If the keystore is lost, future APKs cannot update existing installs in-place without migrating via JSON backup.

## 2. Bumping Version & Building a Signed Release APK

Before building a new APK to install over an existing one:

```bash
npm run android:version:bump
# Optional: update VERSION_NAME too
npm run android:version:bump -- --name 1.1.0

npm run android:build:release
```

The signed APK is written under `android/app/build/outputs/apk/release/`.

## 3. Migrating Once from a Debug APK

If your device currently runs an earlier debug-signed APK (whose debug keystore differs from your release keystore or another machine's debug keystore):
1. Open **Settings** in the current app and export a JSON backup.
2. Uninstall the old debug APK.
3. Install the new signed release APK.
4. Open **Settings** and import your JSON backup.

From that point forward, every signed release build with a bumped `VERSION_CODE` updates in-place and preserves the SQLite database directly.
