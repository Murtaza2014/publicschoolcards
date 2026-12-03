# Android APK Build Guide — GHS Result Manager

This repository contains the complete **Capacitor Android APK project** inside `/android`, pre-configured for **Government High School Darbar Dhunday Shah Chiniot** (`pk.edu.ghs.darbardhundayshah.results`) with:
- Full bundled offline-ready app assets (`android/app/src/main/assets/public`)
- Native Android **PrintManager** integration (A4 Portrait Result Cards & Portrait Empty Award List Registers)
- Native Android **Downloads** saving (`Downloads/GHS Result Manager/`) for all PDF, Excel, CSV, and JSON backups
- School crest launcher icons and institutional `#0F5132` theme colors

---

## Option 1: Build APK Automatically in the Cloud (No Android Studio Needed)

A GitHub Actions workflow is already included at `.github/workflows/build-android-apk.yml`.

1. Push this project to a GitHub repository.
2. Open the **Actions** tab on GitHub and select **Build Android APK**.
3. Click **Run workflow** (or wait for the automatic build on `main`).
4. Download the compiled **`GHS-Result-Manager-Android-APK`** artifact (`app-debug.apk`) and install it on any Android phone.

---

## Option 2: Build APK Locally (Command Line or Android Studio)

### Prerequisites
- Node.js 20+
- JDK 21
- Android SDK (via Android Studio)

### Build via Command Line
```bash
npm install
npm run android:apk
```
The compiled APK will be generated at:
`android/app/build/outputs/apk/debug/app-debug.apk`

### Build via Android Studio
```bash
npm install
npm run android:sync
npm run android:open
```
In Android Studio, go to **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or **Generate Signed Bundle / APK** for a Play Store / signed release APK).
