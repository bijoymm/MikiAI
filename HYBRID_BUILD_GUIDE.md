# MIKI AI Hybrid Build Guide — Windows (.exe) & Android (.apk)

This project keeps the **React + Vite web app** fast and clean while shipping ready-to-build native wrappers for **Windows Desktop (.exe via Electron)** and **Android (.apk via Capacitor)** using 100% free/open-source tooling.

## 1. Run Supabase Migrations First
In your **Supabase SQL Editor**, run once (in order):
1. `supabase/migrations/001_miki_core.sql`
2. `supabase/migrations/002_device_commands.sql`

This enables persistent cloud storage **and** the Realtime `device_commands` / `device_heartbeats` bridge so Web/Phone can control your Windows PC without Cloudflare Quick Tunnels.

## 2. Build Windows Desktop App (.exe)
On your Windows PC (after pulling this repo from GitHub):

```bash
npm install
npm install -D electron electron-builder
npm run electron:build
```

Output installer will be created inside `release/MIKI-AI-Setup-*.exe`.

For local development with Electron:
```bash
npm run dev
# In a second terminal:
npm run electron:dev
```

## 3. Build Android App (.apk)
On your PC (requires Android Studio + JDK installed):

```bash
npm install @capacitor/core @capacitor/android
npm install -D @capacitor/cli
npx cap add android
npm run cap:sync
npm run cap:android
```

Inside Android Studio: **Build → Build Bundle(s) / APK(s) → Build APK(s)**.

## 4. Security Notes
- Electron runs with `contextIsolation: true`, `nodeIntegration: false`, and `sandbox: true`.
- App launches, terminal commands, and file paths are strictly allowlisted and confined to `Downloads`, `Documents`, and `Desktop`.
- Medium/high-risk actions pause at the global **Operator Approval Gate** (`Approve & Run` / `Decline`), with an optional toggle for **Auto-Approve safe low-risk tasks**.
