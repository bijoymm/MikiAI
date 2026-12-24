# MIKI AI Hybrid Build Guide — Windows (.exe) & Android (.apk)

This project keeps the **React + Vite web app** fast and clean while shipping ready-to-build native wrappers for **Windows Desktop (.exe via Electron)** and **Android (.apk via Capacitor)** using 100% free/open-source tooling.

## 1. Local and connected modes

Local Windows commands run through Electron without Python, Supabase, or Cloudflare. Try `list windows`, `open notepad`, or `show downloads files`. A web browser alone cannot run native commands. Local AI generation requires Ollama and the selected model, normally `qwen2.5:14b`. Windows bundles FFmpeg for MP4 export. The release workflow additionally installs native Remotion components.

### Supabase and remote operation

The app includes the Miki AI public project URL and publishable client key. To override them set both `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in your frontend build environment or in ignored `.env.local`. Never pass secret or service role keys to Vite. Rebuild after changing these values.

In your **Supabase SQL Editor**, run once (in order):
1. `supabase/migrations/001_miki_core.sql`
2. `supabase/migrations/002_device_commands.sql`
3. `supabase/migrations/003_app_updates.sql` for release metadata

Use **Sign in** with the same existing Supabase operator on both devices. Keep the desktop app running and unlocked. Select a distinct Home or Office identity for each desktop under System Monitor. Select the intended target on the web or phone. The Realtime sender supports opening allowed apps, listing files, scanning for duplicates, listing or focusing windows, and approved media and volume controls. The desktop also checks the queue every 12 seconds to recover missed events. Queued means pending, and the activity feed reports the outcome. Commands older than 90 seconds are rejected. Keep both device clocks synchronized.

### Cloudflare

The frontend and the fallback Worker are separate deployments. The root file `miki-cloud-fallback.js` is the ES module for the **miki-cloud-fallback** Worker. It does not ship in the Vite bundle. Deploy it together with the updated client after configuring the following Worker variables and secrets.

| Worker setting | Value |
| --- | --- |
| `GEMINI_API_KEY` | Worker secret for Gemini |
| `SUPABASE_URL`, `SUPABASE_ANON_KEY` | Same project URL and public key as the client |
| `MIKI_OPERATOR_ID` | Authorized operator's UUID from Supabase Auth |
| `GEMINI_LIVE_MODEL` | Optional model ID for BidiGenerateContent, default `gemini-4-live` |
| `MIKI_KV`, `MIKI_BRIDGE_TOKEN` | Optional KV binding and registration secret for the separate Python tunnel |

The revised Worker requires an authenticated operator for AI requests, Live and PC discovery. Without the operator settings these calls fail closed. Check `/health` and then test signed-in chat and Live separately. Health reports configuration flags. The client checks the signed-in user through `GET /operator` before enabling sync and remote operation. Set the operator UUID in the Worker environment before redeploying the source in Git. Keep production account identifiers out of the repository. The Worker implements Google model calls. Use a separate compatible proxy for other providers.

The Python tunnel is optional. Regenerate both scripts from the updated `pcRegistry.ts` before use. Set `MIKI_BRIDGE_TOKEN` on the PC to match the registration secret. Set a separate random `MIKI_BRIDGE_AUTH_TOKEN` of 24–256 characters per PC. Verify the exact tunnel URL against the launcher before entering that device token in System Monitor. Pairing is in memory only. Registrations expire after 24 hours. Never set either token as a Vite variable.

### Video Studio

Try “সুন্দরবন নিয়ে ৩০ সেকেন্ডের কার্টুন ভিডিও বানাও, MP4 পোর্ট্রেট”. Supply missing information in follow-up turns. The app requests a storyboard, illustrations, narration and then creates a timed motion slideshow with captions. It stops if an essential generation step fails. Rendering runs in real time. Keep the app open during export.

Windows remembers the output folder you pick. The browser uses its own download settings. Add local audio files to the Studio before starting a job. Auto selects by topic words in the filename, falling back to the first track. Without a library there is no background music.

The default narration uses cloud TTS. To opt in to local cloning, record your own sample in the Windows app and approve storage and each script separately. The optional Python environment lives under `~/.miki-ai/venv` and needs Coqui TTS, compatible PyTorch audio packages and a licensed model that supports the selected language. Standard XTTS-v2 lacks Bengali. Voice Lock enrollment is separate. Keep the command PIN enabled for sensitive actions.

## 2. Build Windows Desktop App (.exe)
On your Windows PC (after pulling this repo from GitHub):

```bash
bun install --frozen-lockfile
npm run lint
npm test
npm run electron:build
```

Output installer will be created inside `release/MIKI-AI-Setup-*.exe`. Local packaging does not publish. For a signed release configure the Windows signing certificate in CI and verify the publisher before distribution. Each local npm build increments the patch version in package.json. A release job pins the same version for all targets. A push to main updates the linked web build. Creating a GitHub Release is separate.

On Windows, run `npx electron tests/desktop-smoke.cjs` after packaging to check the packaged dashboard, preload and read-only IPC. Run `npx electron tests/render-smoke.cjs` for a four-second H.264 export and decode test. Unset `ELECTRON_RUN_AS_NODE` for this command if inherited from an editor. This smoke test uses a temporary profile with engine startup and update checks disabled.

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
- Native file commands use the Windows locations for Downloads, Documents, Desktop, Pictures, Videos and Music. PDF selection also supports an explicit file picker.
- Sensitive desktop actions prompt for one-time consent. Do not approve GUI actions unless the intended window and target are clear. Enable Command PIN in the profile if required.
- Run only trusted custom TSX. It executes in the application context.
