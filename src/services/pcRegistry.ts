/**
 * MIKI Multi-PC Auto-Registry & Double-Click Launcher Generator
 * -------------------------------------------------------------
 * 1. Fetches auto-registered Home & Office PC WebSocket URLs from the
 *    Cloudflare Worker (`/pc-urls`) so double-clicking a launcher on either PC
 *    automatically connects with zero manual URL copy-paste.
 * 2. Generates downloadable `miki_bridge.py` (with optional `Browser Use` +
 *    Ollama 14B + live telemetry), `START_MIKI_HOME.bat`, and
 *    `START_MIKI_OFFICE.bat` right inside the app.
 */

import { CLOUD_FALLBACK_ENDPOINT } from './aiRouter';
import { normalizeWsUrl, type PcBridgeUrls, type PcDeviceId } from './mikiBridge';

export type PcSelectionMode = 'auto' | PcDeviceId;

export interface RemotePcRegistry {
  home?: string;
  office?: string;
  updatedAt?: string;
}

export const STORAGE_KEY_PC_MODE = 'miki.pcSelectionMode';

export function loadPcSelectionMode(): PcSelectionMode {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_PC_MODE);
    if (saved === 'home' || saved === 'office' || saved === 'auto') return saved;
    return 'auto';
  } catch {
    return 'auto';
  }
}

export function savePcSelectionMode(mode: PcSelectionMode): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_PC_MODE, mode);
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

export function mergePcBridgeUrls(
  defaults: PcBridgeUrls,
  remote: RemotePcRegistry,
  overrides: Partial<PcBridgeUrls>
): PcBridgeUrls {
  const resolveOne = (device: PcDeviceId): string => {
    const override = overrides[device];
    if (typeof override === 'string' && override.trim() !== '') {
      const normalized = normalizeWsUrl(override);
      if (normalized) return normalized;
    }
    const remoteVal = remote[device];
    if (typeof remoteVal === 'string' && remoteVal.trim() !== '') {
      const normalized = normalizeWsUrl(remoteVal);
      if (normalized) return normalized;
    }
    return defaults[device];
  };

  return {
    home: resolveOne('home'),
    office: resolveOne('office'),
  };
}

export async function fetchRemotePcUrls(
  workerBaseUrl: string = CLOUD_FALLBACK_ENDPOINT,
  timeoutMs: number = 5000
): Promise<RemotePcRegistry> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const endpoint = `${workerBaseUrl.replace(/\/+$/, '')}/pc-urls`;
    const res = await fetch(endpoint, { method: 'GET', signal: controller.signal });
    if (!res.ok) return {};
    const data = (await res.json()) as Partial<RemotePcRegistry> | null;
    if (!data || typeof data !== 'object') return {};
    return {
      home: typeof data.home === 'string' ? normalizeWsUrl(data.home) || undefined : undefined,
      office: typeof data.office === 'string' ? normalizeWsUrl(data.office) || undefined : undefined,
      updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
    };
  } catch {
    return {};
  } finally {
    clearTimeout(timer);
  }
}

export function triggerTextDownload(filename: string, content: string): void {
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildMikiBridgePythonScript(): string {
  return `"""
MIKI Local PC Bridge (Home & Office PC)
---------------------------------------
Supports:
  - Live CPU, RAM, Disk, Network & NVIDIA GPU telemetry on ws://127.0.0.1:8765
  - Coding Agent via local Ollama 14B (http://localhost:11434)
  - Browser Agent via optional \`browser-use\` + Gemini free API key (fallback: default browser open)
  - Safe System Agent commands (status / open workspace)

Install once:
  pip install websockets psutil pynvml aiohttp
Optional autonomous Browser Agent:
  pip install browser-use langchain-google-genai playwright
  playwright install chromium
  set GEMINI_API_KEY=your_free_ai_studio_key
"""

import argparse
import asyncio
import json
import os
import subprocess
import sys
import warnings
import webbrowser

import psutil
import websockets

warnings.filterwarnings("ignore", category=FutureWarning)

try:
    import pynvml
    pynvml.nvmlInit()
    GPU_HANDLE = pynvml.nvmlDeviceGetHandleByIndex(0)
except Exception:
    pynvml = None
    GPU_HANDLE = None

try:
    import aiohttp
except Exception:
    aiohttp = None

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434/api/generate")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:14b")
DEVICE_NAME = "home"
LAST_NET = psutil.net_io_counters()


def get_disk_root():
    if os.name == "nt":
        drive = os.path.splitdrive(os.getcwd())[0] or "C:"
        return f"{drive}\\\\"
    return "/"


def collect_telemetry():
    global LAST_NET
    cpu = psutil.cpu_percent(interval=None)
    vm = psutil.virtual_memory()
    try:
        disk = psutil.disk_usage(get_disk_root())
        disk_pct = round(disk.percent, 1)
        disk_used = round(disk.used / (1024 ** 3), 1)
        disk_total = round(disk.total / (1024 ** 3), 1)
    except Exception:
        disk_pct, disk_used, disk_total = 0, 0, 0

    try:
        now_net = psutil.net_io_counters()
        delta_bytes = max(0, (now_net.bytes_recv + now_net.bytes_sent) - (LAST_NET.bytes_recv + LAST_NET.bytes_sent))
        LAST_NET = now_net
        mbps = round((delta_bytes * 8) / 1_000_000, 1)
    except Exception:
        mbps = 0

    gpu_util, gpu_temp = 0, 0
    if GPU_HANDLE and pynvml:
        try:
            util = pynvml.nvmlDeviceGetUtilizationRates(GPU_HANDLE)
            gpu_util = int(util.gpu)
            gpu_temp = int(pynvml.nvmlDeviceGetTemperature(GPU_HANDLE, pynvml.NVML_TEMPERATURE_GPU))
        except Exception:
            pass

    return {
        "type": "telemetry",
        "pcOnline": True,
        "device": DEVICE_NAME,
        "cpu": round(cpu, 1),
        "ramPercent": round(vm.percent, 1),
        "ramUsedGB": round(vm.used / (1024 ** 3), 1),
        "ramTotalGB": round(vm.total / (1024 ** 3), 1),
        "diskPercent": disk_pct,
        "diskUsedGB": disk_used,
        "diskTotalGB": disk_total,
        "gpuUtil": gpu_util,
        "gpuTemp": gpu_temp,
        "networkMbps": mbps,
    }


async def run_ollama(prompt: str):
    if not aiohttp:
        return False, "Ollama 14B", "aiohttp is not installed (run: pip install aiohttp)."
    try:
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=45)) as session:
            async with session.post(
                OLLAMA_URL,
                json={"model": OLLAMA_MODEL, "prompt": prompt, "stream": False},
            ) as resp:
                if resp.status != 200:
                    return False, "Ollama 14B", f"Ollama HTTP {resp.status}"
                data = await resp.json()
                return True, f"Ollama ({OLLAMA_MODEL})", str(data.get("response", "")).strip()
    except Exception as exc:
        return False, "Ollama 14B", f"Ollama error: {exc}"


async def run_browser_agent(prompt: str, url: str | None = None):
    api_key = os.environ.get("GEMINI_API_KEY", "").strip()
    if api_key:
        try:
            from browser_use import Agent as BrowserUseAgent
            from langchain_google_genai import ChatGoogleGenerativeAI

            task = f"Go to {url} and {prompt}" if url else prompt
            llm = ChatGoogleGenerativeAI(model="gemini-2.5-flash", google_api_key=api_key)
            agent = BrowserUseAgent(task=task, llm=llm)
            result = await agent.run()
            return True, "Browser Use + Gemini Free", str(result)[:1600]
        except Exception as exc:
            print(f"[Browser Use fallback] {exc}", file=sys.stderr)

    if url and (url.startswith("https://") or url.startswith("http://")):
        webbrowser.open(url)
        return True, f"{DEVICE_NAME.title()} PC Browser", f"Opened {url} on {DEVICE_NAME.title()} PC."
    return False, f"{DEVICE_NAME.title()} PC Browser", "Browser Use requires GEMINI_API_KEY + pip install browser-use langchain-google-genai playwright."


async def handle_command(msg: dict):
    cmd_id = str(msg.get("id", ""))
    agent = str(msg.get("agent", "")).lower()
    action = str(msg.get("action", "run")).lower()
    prompt = str(msg.get("prompt", "")).strip()
    url = msg.get("url")

    ok = True
    model_used = f"{DEVICE_NAME.title()} PC Bridge"
    output = "Done."

    if agent == "coding":
        ok, model_used, output = await run_ollama(prompt)
    elif agent == "browser":
        ok, model_used, output = await run_browser_agent(prompt, url)
    elif agent == "system":
        if "folder" in action or "open" in action:
            target = os.getcwd()
            if os.name == "nt":
                subprocess.Popen(["explorer", target])
            output = f"Opened workspace folder on {DEVICE_NAME.title()} PC: {target}"
        else:
            t = collect_telemetry()
            output = (
                f"{DEVICE_NAME.title()} PC live: CPU {t['cpu']}%, "
                f"RAM {t['ramPercent']}% ({t['ramUsedGB']}/{t['ramTotalGB']} GB), "
                f"Disk {t['diskPercent']}%, GPU {t['gpuUtil']}% ({t['gpuTemp']}C)."
            )
    else:
        ok = False
        output = f"Unsupported PC agent: {agent}"

    return {
        "type": "agent_result",
        "id": cmd_id,
        "ok": ok,
        "agent": agent,
        "modelUsed": model_used,
        "output": output,
    }


async def telemetry_loop(ws):
    first = True
    while True:
        try:
            payload = collect_telemetry()
            await ws.send(json.dumps(payload))
            if first:
                print(f"[MIKI] Telemetry active: CPU {payload['cpu']}% | RAM {payload['ramPercent']}% | GPU {payload['gpuTemp']}C")
                first = False
        except websockets.ConnectionClosed:
            break
        except Exception as exc:
            print(f"[MIKI Telemetry Error] {exc}", file=sys.stderr)
            break
        await asyncio.sleep(2)


async def client_handler(ws):
    print(f"[MIKI] Dashboard connected to {DEVICE_NAME.upper()} PC bridge.")
    sender = asyncio.create_task(telemetry_loop(ws))
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            if msg.get("type") == "agent_command":
                res = await handle_command(msg)
                await ws.send(json.dumps(res))
    except websockets.ConnectionClosed as cc:
        print(f"[MIKI] Dashboard disconnected (code={cc.code}, reason={cc.reason}).")
    except Exception as exc:
        print(f"[MIKI Handler Error] {exc}", file=sys.stderr)
    finally:
        sender.cancel()


async def main(port: int):
    print(f"[MIKI] {DEVICE_NAME.upper()} PC WebSocket Bridge listening on ws://127.0.0.1:{port}")
    async with websockets.serve(
        client_handler,
        "127.0.0.1",
        port,
        ping_interval=25,
        ping_timeout=60,
        max_size=None,
    ):
        await asyncio.Future()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--device", choices=["home", "office"], default="home")
    parser.add_argument("--port", type=int, default=8765)
    args = parser.parse_args()
    DEVICE_NAME = args.device
    asyncio.run(main(args.port))
`;
}

export function buildWindowsLauncherBat(
  device: PcDeviceId,
  workerBaseUrl: string = CLOUD_FALLBACK_ENDPOINT
): string {
  const label = device === 'home' ? 'HOME PC' : 'OFFICE PC';
  const cleanWorker = workerBaseUrl.replace(/\/+$/, '');
  return `@echo off
title MIKI ${label} Auto-Launcher
color 0B
echo ====================================================
echo   MIKI ${label} - One-Click Auto-Start ^& Sync
echo ====================================================
echo.

cd /d "%~dp0"

:: 1. Start Ollama if installed and not already running
where ollama >nul 2>nul
if %errorlevel%==0 (
  tasklist /FI "IMAGENAME eq ollama.exe" 2>NUL | find /I "ollama.exe" >NUL
  if errorlevel 1 (
    echo [1/3] Starting Ollama local engine...
    start "Ollama Server" /min ollama serve
  ) else (
    echo [1/3] Ollama already running.
  )
)

:: 2. Start Python MIKI Bridge (port 8765)
echo [2/3] Starting miki_bridge.py for ${label}...
start "MIKI Bridge (${label})" /min python "%~dp0miki_bridge.py" --device ${device} --port 8765
timeout /t 2 /nobreak >nul

:: 3. Start Cloudflare Tunnel (HTTP2 for stable WebSockets) and auto-register wss:// URL
echo [3/3] Opening Cloudflare Tunnel ^& auto-registering URL with MIKI...
where cloudflared >nul 2>nul
if errorlevel 1 (
  echo [ERROR] cloudflared not found! Install from: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
  pause
  exit /b 1
)

powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$log = Join-Path $env:TEMP 'miki_tunnel_${device}.log'; " ^
  "if (Test-Path $log) { Remove-Item $log -Force }; " ^
  "$proc = Start-Process -FilePath 'cloudflared' -ArgumentList 'tunnel','--protocol','http2','--url','http://127.0.0.1:8765','--logfile',$log -PassThru -WindowStyle Minimized; " ^
  "Write-Host 'Waiting for live tunnel URL...' -ForegroundColor Cyan; " ^
  "$found = ''; " ^
  "for ($i=0; $i -lt 45; $i++) { " ^
  "  Start-Sleep -Milliseconds 700; " ^
  "  if (Test-Path $log) { " ^
  "    $txt = Get-Content $log -Raw -ErrorAction SilentlyContinue; " ^
  "    if ($txt -match 'https://[a-z0-9-]+\\.trycloudflare\\.com') { $found = $Matches[0]; break } " ^
  "  } " ^
  "} " ^
  "if ($found) { " ^
  "  $wss = $found -replace '^https://','wss://'; " ^
  "  Write-Host ('LIVE URL: ' + $wss) -ForegroundColor Green; " ^
  "  try { " ^
  "    $body = @{ device = '${device}'; url = $wss } | ConvertTo-Json; " ^
  "    Invoke-RestMethod -Uri '${cleanWorker}/register-pc' -Method POST -ContentType 'application/json' -Body $body | Out-Null; " ^
  "    Write-Host 'AUTO-SYNCED with MIKI! Keep this window open while using MIKI.' -ForegroundColor Green; " ^
  "  } catch { " ^
  "    Write-Host ('Auto-sync warning: ' + $_.Exception.Message) -ForegroundColor Yellow; " ^
  "    Write-Host ('Paste this URL once in MIKI if worker not updated: ' + $wss) -ForegroundColor Yellow; " ^
  "  } " ^
  "  Set-Clipboard -Value $wss; " ^
  "  Write-Host '(Copied to clipboard too!)' -ForegroundColor DarkGray; " ^
  "} else { Write-Host 'Could not detect tunnel URL. Check cloudflared log.' -ForegroundColor Red } " ^
  "Wait-Process -Id $proc.Id"
pause
`;
}
