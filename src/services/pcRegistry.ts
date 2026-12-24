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

import { CLOUD_FALLBACK_ENDPOINT, fetchWithWorkerAuth } from './workerClient';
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
    const res = await fetchWithWorkerAuth(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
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
Optional Neural Voice Lock (96-99% Owner Speaker Verification):
  pip install resemblyzer torch numpy
"""

import argparse
import asyncio
import base64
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

try:
    import numpy as np
    from resemblyzer import VoiceEncoder, preprocess_wav
    VOICE_ENCODER = VoiceEncoder()
    NEURAL_VOICE_OK = True
except Exception:
    np = None
    VoiceEncoder = None
    preprocess_wav = None
    VOICE_ENCODER = None
    NEURAL_VOICE_OK = False

VOICEPRINT_FILE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "miki_owner_voiceprint.npy")
NEURAL_THRESHOLD = float(os.environ.get("MIKI_VOICE_THRESHOLD", "0.75"))

OLLAMA_URL = os.environ.get("OLLAMA_URL", "http://127.0.0.1:11434/api/generate")
OLLAMA_MODEL = os.environ.get("OLLAMA_MODEL", "qwen2.5:14b")
BRIDGE_VERSION = "2.1"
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
        "bridgeVersion": BRIDGE_VERSION,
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


KNOWN_NEWSPAPER_URLS = {
    "amar desh": "https://www.dailyamardesh.com/",
    "amardesh": "https://www.dailyamardesh.com/",
    "আমার দেশ": "https://www.dailyamardesh.com/",
    "prothom alo": "https://www.prothomalo.com/",
    "প্রথম আলো": "https://www.prothomalo.com/",
    "daily star": "https://www.thedailystar.net/",
    "ডেইলি স্টার": "https://www.thedailystar.net/",
    "kaler kantho": "https://www.kalerkantho.com/",
    "কালের কণ্ঠ": "https://www.kalerkantho.com/",
    "jugantor": "https://www.jugantor.com/",
    "যুগান্তর": "https://www.jugantor.com/",
    "bdnews24": "https://bdnews24.com/",
    "বিডিনিউজ": "https://bdnews24.com/",
    "samakal": "https://samakal.com/",
    "সমকাল": "https://samakal.com/",
    "ittefaq": "https://www.ittefaq.com.bd/",
    "ইত্তেফাক": "https://www.ittefaq.com.bd/",
    "noya diganta": "https://www.dailynayadiganta.com/",
    "naya diganta": "https://www.dailynayadiganta.com/",
    "নয়া দিগন্ত": "https://www.dailynayadiganta.com/",
    "নয়া দিগন্ত": "https://www.dailynayadiganta.com/",
    "inqilab": "https://dailyinqilab.com/",
    "ইনকিলাব": "https://dailyinqilab.com/",
    "manabzamin": "https://mzamin.com/",
    "মানবজমিন": "https://mzamin.com/",
    "dhaka post": "https://www.dhakapost.com/",
    "ঢাকা পোস্ট": "https://www.dhakapost.com/",
    "bangla tribune": "https://www.banglatribune.com/",
    "বাংলা ট্রিবিউন": "https://www.banglatribune.com/",
    "bbc bangla": "https://www.bbc.com/bengali",
    "বিবিসি বাংলা": "https://www.bbc.com/bengali",
    "al jazeera": "https://www.aljazeera.com/",
    "আল জাজিরা": "https://www.aljazeera.com/",
    "guardian": "https://www.theguardian.com/international",
    "reuters": "https://www.reuters.com/",
}


def resolve_target_url(prompt: str, url: str | None) -> str | None:
    if url and (url.startswith("https://") or url.startswith("http://")):
        return url.strip()
    lower = (prompt or "").lower()
    import re
    m = re.search(r'https?://[^\\s"<>]+', prompt or "")
    if m:
        return m.group(0)
    for key, target in KNOWN_NEWSPAPER_URLS.items():
        if key in lower or key in (prompt or ""):
            return target
    return None


def get_gemini_api_key() -> str:
    key = os.environ.get("GEMINI_API_KEY", "").strip()
    if key:
        return key
    # Windows: read fresh User env var written by \`setx\` even if terminal wasn't restarted
    if os.name == "nt":
        try:
            import winreg
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, r"Environment") as reg:
                val, _ = winreg.QueryValueEx(reg, "GEMINI_API_KEY")
                if isinstance(val, str) and val.strip():
                    os.environ["GEMINI_API_KEY"] = val.strip()
                    return val.strip()
        except Exception:
            pass
    return ""


def close_browsers(prompt: str = ""):
    lower = (prompt or "").lower()
    targets = []
    if "edge" in lower or "msedge" in lower:
        targets.append(("msedge.exe", "msedge"))
    if "firefox" in lower:
        targets.append(("firefox.exe", "firefox"))
    if "chrome" in lower or "ক্রোম" in lower:
        targets.append(("chrome.exe", "chrome"))
    if not targets:
        targets = [("chrome.exe", "chrome"), ("msedge.exe", "msedge"), ("firefox.exe", "firefox")]

    closed = []
    for win_exe, nix_name in targets:
        try:
            if os.name == "nt":
                res = subprocess.run(
                    ["taskkill", "/IM", win_exe, "/F"],
                    capture_output=True,
                    text=True,
                    timeout=8,
                )
                if res.returncode == 0:
                    closed.append(win_exe.replace(".exe", ""))
            else:
                res = subprocess.run(
                    ["pkill", "-f", nix_name],
                    capture_output=True,
                    text=True,
                    timeout=8,
                )
                if res.returncode == 0:
                    closed.append(nix_name)
        except Exception:
            pass

    if closed:
        return True, f"{DEVICE_NAME.title()} PC Control", f"Closed browser(s): {', '.join(closed)}."
    return True, f"{DEVICE_NAME.title()} PC Control", "No matching browser window was open to close."


async def read_page_with_playwright(target_url: str, open_visible: bool = False):
    from playwright.async_api import async_playwright

    if open_visible:
        try:
            webbrowser.open(target_url)
        except Exception:
            pass

    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
        page = await context.new_page()
        await page.goto(target_url, wait_until="domcontentloaded", timeout=25000)
        await page.wait_for_timeout(2200)

        title = (await page.title()) or target_url
        extracted = await page.evaluate(
            r"""() => {
                // Strip navigation, menus, headers, sidebars, footers so we NEVER read nav items as news
                const kill = document.querySelectorAll(
                    'script, style, noscript, nav, footer, aside, [role="navigation"], [role="banner"], .navbar, .nav, .menu, .sidebar, .footer, .ad, .ads, .cookie, .modal'
                );
                for (const el of kill) el.remove();

                const banned = /^(home|login|log in|sign in|sign up|subscribe|search|menu|more|privacy|terms|contact|about|cookie|advertise|প্রচ্ছদ|সর্বশেষ|হোম|লগইন|মেনু|আরও|সাবস্ক্রাইব|ই-পেপার|আর্কাইভ|যোগাযোগ|বিজ্ঞাপন|মতামত|ভিডিও|ছবি|অন্যান্য|খেলা|বিনোদন|জাতীয়|জাতীয়|আন্তর্জাতিক|রাজনীতি|অর্থনীতি|বাংলাদেশ)$/i;
                const seen = new Set();
                const items = [];
                const selectors = [
                    'article h1, article h2, article h3',
                    'main h1, main h2, main h3',
                    'h1 a, h2 a, h3 a',
                    '.title a, .headline a, .news-title a, .card-title',
                    'h1, h2, h3'
                ];
                for (const sel of selectors) {
                    const nodes = document.querySelectorAll(sel);
                    for (const el of nodes) {
                        const text = (el.innerText || el.textContent || '').replace(/\\s+/g, ' ').trim();
                        if (text.length < 22 || text.length > 180) continue;
                        if (banned.test(text)) continue;
                        if (text.split(' ').length < 3) continue;
                        const key = text.slice(0, 60).toLowerCase();
                        if (seen.has(key)) continue;
                        seen.add(key);
                        items.push(text);
                        if (items.length >= 16) break;
                    }
                    if (items.length >= 10) break;
                }
                return items;
            }"""
        )
        await browser.close()

    if extracted:
        lines = "\\n".join([f"{i+1}. {t}" for i, t in enumerate(extracted[:14])])
        return True, f"Playwright v{BRIDGE_VERSION} ({DEVICE_NAME.title()} PC)", f"Live headlines directly from {title} ({target_url}):\\n{lines}"
    return False, f"Playwright v{BRIDGE_VERSION} ({DEVICE_NAME.title()} PC)", f"Opened {target_url} ({title}), but no clean article headlines could be extracted."


async def search_web_with_playwright(query: str):
    from urllib.parse import quote_plus
    from playwright.async_api import async_playwright

    q = (query or "").strip()
    if not q:
        return False, f"Playwright v{BRIDGE_VERSION}", "Empty search query."

    encoded = quote_plus(q)
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True)
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
        )
        page = await context.new_page()
        results = []
        # DuckDuckGo HTML version avoids headless Google CAPTCHA reliably
        try:
            await page.goto(f"https://html.duckduckgo.com/html/?q={encoded}", wait_until="domcontentloaded", timeout=20000)
            await page.wait_for_timeout(1200)
            results = await page.evaluate(
                r"""() => {
                    const out = [];
                    const cards = document.querySelectorAll('.result');
                    for (const card of cards) {
                        const a = card.querySelector('.result__a');
                        const sn = card.querySelector('.result__snippet');
                        const title = (a?.innerText || '').replace(/\\s+/g, ' ').trim();
                        const snippet = (sn?.innerText || '').replace(/\\s+/g, ' ').trim();
                        if (!title) continue;
                        out.push(snippet ? (title + ' — ' + snippet) : title);
                        if (out.length >= 8) break;
                    }
                    return out;
                }"""
            )
        except Exception:
            results = []
        await browser.close()

    if results:
        lines = "\\n".join([f"{i+1}. {r}" for i, r in enumerate(results)])
        return True, f"Playwright Search v{BRIDGE_VERSION} ({DEVICE_NAME.title()} PC)", f"Live web search results for '{q}':\\n{lines}"
    return False, f"Playwright Search v{BRIDGE_VERSION} ({DEVICE_NAME.title()} PC)", f"No live search results returned for '{q}'."


async def run_browser_agent(prompt: str, url: str | None = None, action: str = "read"):
    lower_prompt = (prompt or "").lower()
    if action in ("close", "quit", "exit", "kill") or "close" in lower_prompt or "বন্ধ" in (prompt or "") or "bondho" in lower_prompt:
        return close_browsers(prompt)

    if action == "search":
        try:
            return await search_web_with_playwright(prompt)
        except Exception as exc:
            return False, f"Playwright Search ({DEVICE_NAME.title()} PC)", f"Playwright search error: {exc}"

    target_url = resolve_target_url(prompt, url)
    errors = []
    want_open_visible = action in ("open", "launch", "visit", "navigate")

    # 1. FAST & RELIABLE: Direct Playwright Chromium live page reader (2-4s, zero API quota!)
    if target_url:
        try:
            print(f"[MIKI Browser] Reading {target_url} via Playwright...")
            ok, model_used, output = await read_page_with_playwright(target_url, open_visible=want_open_visible)
            if ok:
                return ok, model_used, output
            errors.append(output)
        except Exception as exc:
            err_msg = f"Playwright error: {exc}"
            print(f"[MIKI Browser] {err_msg}", file=sys.stderr)
            errors.append(err_msg)

    # 2. Autonomous AI Browser Use (for multi-step click/search tasks or fallback)
    api_key = get_gemini_api_key()
    if api_key:
        try:
            from browser_use import Agent as BrowserUseAgent
            from langchain_google_genai import ChatGoogleGenerativeAI

            task = f"Go to {target_url} and {prompt}" if target_url else prompt
            llm = ChatGoogleGenerativeAI(model="gemini-2.5-flash", google_api_key=api_key)
            agent = BrowserUseAgent(task=task, llm=llm)
            result = await agent.run()
            return True, f"Browser Use ({DEVICE_NAME.title()} PC)", str(result)[:2200]
        except Exception as exc:
            err_msg = f"Browser Use error: {exc}"
            print(f"[MIKI Browser] {err_msg}", file=sys.stderr)
            errors.append(err_msg)
    else:
        errors.append("GEMINI_API_KEY not found in env or Windows User Environment.")

    # 3. Last-resort visible browser open ONLY for open requests (never fake a read!)
    if target_url and want_open_visible:
        webbrowser.open(target_url)
        return True, f"{DEVICE_NAME.title()} PC Browser", f"Opened {target_url} visibly on {DEVICE_NAME.title()} PC browser."

    return False, f"{DEVICE_NAME.title()} PC Browser", f"Browser Agent could not read page: {' | '.join(errors)}"


def handle_system_command(action: str, prompt: str):
    a = (action or "").lower()
    p = (prompt or "").lower()
    raw = prompt or ""

    # Close common allowlisted apps
    is_close = a in ("close", "kill", "stop", "quit") or "close" in p or "বন্ধ" in raw or "bondho" in p
    if is_close:
        if any(k in p or k in raw for k in ("browser", "chrome", "edge", "firefox", "ব্রাউজার", "ক্রোম")):
            return close_browsers(raw)
        win_close_map = {
            "notepad": ("notepad.exe", "Notepad"),
            "নোটপ্যাড": ("notepad.exe", "Notepad"),
            "calc": ("CalculatorApp.exe", "Calculator"),
            "calculator": ("CalculatorApp.exe", "Calculator"),
            "code": ("Code.exe", "VS Code"),
            "vscode": ("Code.exe", "VS Code"),
            "paint": ("mspaint.exe", "Paint"),
        }
        for key, (exe, label) in win_close_map.items():
            if key in p or key in raw:
                if os.name == "nt":
                    subprocess.run(["taskkill", "/IM", exe, "/F"], capture_output=True, timeout=8)
                return True, f"{DEVICE_NAME.title()} PC Control", f"Closed {label}."
        return False, f"{DEVICE_NAME.title()} PC Control", f"App close not allowlisted for: {prompt}"

    # Lock screen
    if any(k in p or k in raw for k in ("lock pc", "lock screen", "lock computer", "পিসি লক", "স্ক্রিন লক")):
        if os.name == "nt":
            subprocess.Popen(["rundll32.exe", "user32.dll,LockWorkStation"])
            return True, f"{DEVICE_NAME.title()} PC Control", "Locked Windows PC screen."
        return False, f"{DEVICE_NAME.title()} PC Control", "Lock screen is only supported on Windows."

    # Volume controls (Windows PowerShell SendKeys)
    if os.name == "nt" and any(k in p or k in raw for k in ("mute", "volume", "sound", "ভলিউম", "সাউন্ড", "মিউট")):
        vk = None
        label = "volume"
        if "mute" in p or "মিউট" in raw:
            vk, label = "[char]173", "toggled mute"
        elif any(k in p or k in raw for k in ("up", "increase", "বাড়াও", "বাড়াও", "বেশি")):
            vk, label = "[char]175", "volume up"
        elif any(k in p or k in raw for k in ("down", "decrease", "কমাও", "কম")):
            vk, label = "[char]174", "volume down"
        if vk:
            subprocess.Popen(
                ["powershell", "-NoProfile", "-Command", f"(New-Object -ComObject WScript.Shell).SendKeys({vk})"]
            )
            return True, f"{DEVICE_NAME.title()} PC Control", f"PC {label}."

    # Open common websites directly
    web_shortcuts = {
        "youtube": ("https://www.youtube.com", "YouTube"),
        "ইউটিউব": ("https://www.youtube.com", "YouTube"),
        "gmail": ("https://mail.google.com", "Gmail"),
        "জিমেইল": ("https://mail.google.com", "Gmail"),
        "facebook": ("https://www.facebook.com", "Facebook"),
        "ফেসবুক": ("https://www.facebook.com", "Facebook"),
        "google": ("https://www.google.com", "Google"),
        "গুগল": ("https://www.google.com", "Google"),
    }
    if "open" in a or "open" in p or "খোলো" in raw or "ওপেন" in raw or "launch" in p:
        for key, (url, label) in web_shortcuts.items():
            if key in p or key in raw:
                webbrowser.open(url)
                return True, f"{DEVICE_NAME.title()} PC Control", f"Opened {label} in your browser."

        win_apps = {
            "chrome": (["cmd", "/c", "start", "chrome"], "Google Chrome"),
            "ক্রোম": (["cmd", "/c", "start", "chrome"], "Google Chrome"),
            "browser": (["cmd", "/c", "start", "https://www.google.com"], "Default Browser"),
            "ব্রাউজার": (["cmd", "/c", "start", "https://www.google.com"], "Default Browser"),
            "edge": (["cmd", "/c", "start", "msedge"], "Microsoft Edge"),
            "firefox": (["cmd", "/c", "start", "firefox"], "Firefox"),
            "vscode": (["cmd", "/c", "start", "code"], "VS Code"),
            "vs code": (["cmd", "/c", "start", "code"], "VS Code"),
            "notepad": (["notepad"], "Notepad"),
            "নোটপ্যাড": (["notepad"], "Notepad"),
            "calculator": (["calc"], "Calculator"),
            "ক্যালকুলেটর": (["calc"], "Calculator"),
            "task manager": (["taskmgr"], "Task Manager"),
            "paint": (["mspaint"], "Paint"),
            "cmd": (["cmd", "/c", "start", "cmd"], "Command Prompt"),
            "terminal": (["cmd", "/c", "start", "cmd"], "Terminal"),
            "folder": (["explorer", os.getcwd()], f"Folder ({os.getcwd()})"),
            "explorer": (["explorer", os.getcwd()], "File Explorer"),
            "ফোল্ডার": (["explorer", os.getcwd()], f"Folder ({os.getcwd()})"),
        }
        for key, (cmd, label) in win_apps.items():
            if key in p or key in raw:
                if os.name == "nt":
                    subprocess.Popen(cmd)
                else:
                    webbrowser.open("https://www.google.com")
                return True, f"{DEVICE_NAME.title()} PC Control", f"Opened {label} on {DEVICE_NAME.title()} PC."

    if "folder" in a or "open" in a:
        target = os.getcwd()
        if os.name == "nt":
            subprocess.Popen(["explorer", target])
        return True, f"{DEVICE_NAME.title()} PC Control", f"Opened workspace folder on {DEVICE_NAME.title()} PC: {target}"

    t = collect_telemetry()
    return (
        True,
        f"{DEVICE_NAME.title()} PC Bridge v{BRIDGE_VERSION}",
        f"{DEVICE_NAME.title()} PC live (v{BRIDGE_VERSION}): CPU {t['cpu']}%, RAM {t['ramPercent']}% ({t['ramUsedGB']}/{t['ramTotalGB']} GB), Disk {t['diskPercent']}%, GPU {t['gpuUtil']}% ({t['gpuTemp']}C).",
    )


async def handle_command(msg: dict):
    cmd_id = str(msg.get("id", ""))
    agent = str(msg.get("agent", "")).lower()
    action = str(msg.get("action", "run")).lower()
    prompt = str(msg.get("prompt", "")).strip()
    url = msg.get("url")

    ok = True
    model_used = f"{DEVICE_NAME.title()} PC Bridge v{BRIDGE_VERSION}"
    output = "Done."

    if agent == "coding":
        ok, model_used, output = await run_ollama(prompt)
    elif agent == "browser":
        ok, model_used, output = await run_browser_agent(prompt, url, action)
    elif agent == "system":
        ok, model_used, output = handle_system_command(action, prompt)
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


def handle_voice_command(msg: dict):
    msg_type = str(msg.get("type", ""))
    action = msg_type.replace("voice_", "")
    cmd_id = str(msg.get("id", ""))
    has_profile = os.path.exists(VOICEPRINT_FILE)

    if action == "status":
        return {
            "type": "voice_result",
            "id": cmd_id,
            "ok": True,
            "action": "status",
            "neuralAvailable": NEURAL_VOICE_OK,
            "hasProfile": has_profile,
            "message": "Resemblyzer ready" if NEURAL_VOICE_OK else "Install: pip install resemblyzer torch numpy",
        }

    if action == "clear":
        if has_profile:
            try:
                os.remove(VOICEPRINT_FILE)
            except Exception:
                pass
        return {
            "type": "voice_result",
            "id": cmd_id,
            "ok": True,
            "action": "clear",
            "neuralAvailable": NEURAL_VOICE_OK,
            "hasProfile": False,
            "message": "Cleared local PC voiceprint.",
        }

    if not NEURAL_VOICE_OK or VOICE_ENCODER is None or np is None:
        return {
            "type": "voice_result",
            "id": cmd_id,
            "ok": False,
            "action": action,
            "neuralAvailable": False,
            "hasProfile": has_profile,
            "message": "Resemblyzer not installed on this PC.",
        }

    b64 = str(msg.get("audioPcm16Base64", "")).strip()
    if not b64:
        return {
            "type": "voice_result",
            "id": cmd_id,
            "ok": False,
            "action": action,
            "neuralAvailable": True,
            "hasProfile": has_profile,
            "message": "Empty audio payload.",
        }

    try:
        raw_bytes = base64.b64decode(b64)
        pcm = np.frombuffer(raw_bytes, dtype=np.int16).astype(np.float32) / 32768.0
        wav = preprocess_wav(pcm, source_sr=16000)
        emb = VOICE_ENCODER.embed_utterance(wav)

        if action == "enroll":
            np.save(VOICEPRINT_FILE, emb)
            return {
                "type": "voice_result",
                "id": cmd_id,
                "ok": True,
                "action": "enroll",
                "neuralAvailable": True,
                "hasProfile": True,
                "message": "Resemblyzer 256-dim embedding saved locally",
            }

        if action == "verify":
            if not has_profile:
                return {
                    "type": "voice_result",
                    "id": cmd_id,
                    "ok": False,
                    "action": "verify",
                    "neuralAvailable": True,
                    "hasProfile": False,
                    "message": "No neural voiceprint enrolled on this PC.",
                }
            owner = np.load(VOICEPRINT_FILE)
            score = float(np.dot(owner, emb) / (np.linalg.norm(owner) * np.linalg.norm(emb) + 1e-8))
            return {
                "type": "voice_result",
                "id": cmd_id,
                "ok": True,
                "action": "verify",
                "neuralAvailable": True,
                "hasProfile": True,
                "matched": score >= NEURAL_THRESHOLD,
                "score": round(score, 3),
                "message": f"Resemblyzer cosine={score:.2f}",
            }
    except Exception as exc:
        return {
            "type": "voice_result",
            "id": cmd_id,
            "ok": False,
            "action": action,
            "neuralAvailable": True,
            "hasProfile": has_profile,
            "message": str(exc),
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
    import hmac
    expected_token = os.environ.get("MIKI_BRIDGE_AUTH_TOKEN", "").strip()
    if len(expected_token) < 24:
        await ws.close(code=1008, reason="Configure MIKI_BRIDGE_AUTH_TOKEN")
        return
    authenticated = False
    print(f"[MIKI] Dashboard connected to {DEVICE_NAME.upper()} PC bridge (auth={'required' if expected_token else 'open-local'}).")
    sender = None
    try:
        async for raw in ws:
            try:
                msg = json.loads(raw)
            except Exception:
                continue
            msg_type = msg.get("type")
            if msg_type == "auth":
                provided = str(msg.get("token", "")).strip()
                if hmac.compare_digest(provided.encode(), expected_token.encode()):
                    authenticated = True
                    if sender is None:
                        sender = asyncio.create_task(telemetry_loop(ws))
                    await ws.send(json.dumps({"type": "auth_result", "ok": True}))
                else:
                    await ws.send(json.dumps({"type": "auth_result", "ok": False, "error": "Invalid device auth token."}))
                continue
            if not authenticated:
                await ws.send(json.dumps({"type": "error", "ok": False, "error": "Unauthorized: send valid auth handshake first."}))
                continue
            if msg_type == "agent_command":
                res = await handle_command(msg)
                await ws.send(json.dumps(res))
            elif isinstance(msg_type, str) and msg_type.startswith("voice_"):
                res = handle_voice_command(msg)
                await ws.send(json.dumps(res))
    except websockets.ConnectionClosed as cc:
        print(f"[MIKI] Dashboard disconnected (code={cc.code}, reason={cc.reason}).")
    except Exception as exc:
        print(f"[MIKI Handler Error] {exc}", file=sys.stderr)
    finally:
        if sender is not None:
            sender.cancel()


async def main(port: int):
    print(f"[MIKI] {DEVICE_NAME.upper()} PC WebSocket Bridge listening on ws://127.0.0.1:{port}")
    try:
        import playwright  # noqa: F401
        pw_status = "READY"
    except Exception:
        pw_status = "MISSING (pip install playwright && playwright install chromium)"
    key_status = "FOUND" if get_gemini_api_key() else "MISSING (setx GEMINI_API_KEY ...)"
    print(f"[MIKI] Playwright: {pw_status} | GEMINI_API_KEY: {key_status} | Neural Voice: {'READY' if NEURAL_VOICE_OK else 'OPTIONAL'}")
    async with websockets.serve(
        client_handler,
        "127.0.0.1",
        port,
        ping_interval=25,
        ping_timeout=60,
        max_size=10 * 1024 * 1024,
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
  if (workerBaseUrl !== CLOUD_FALLBACK_ENDPOINT) throw new Error('Untrusted registration endpoint.');
  const cleanWorker = workerBaseUrl.replace(/\/+$/, '');
  return `@echo off
title MIKI ${label} Auto-Launcher
color 0B
echo ====================================================
echo   MIKI ${label} - One-Click Auto-Start ^& Sync
echo ====================================================
echo.

cd /d "%~dp0"

if not defined MIKI_BRIDGE_AUTH_TOKEN (
  echo Set a private MIKI_BRIDGE_AUTH_TOKEN of at least 24 characters first.
  exit /b 1
)
if not defined MIKI_BRIDGE_TOKEN (
  echo Set the separate Worker registration secret MIKI_BRIDGE_TOKEN first.
  exit /b 1
)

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
  "    Invoke-RestMethod -Uri '${cleanWorker}/register-pc' -Method POST -Headers @{Authorization=('Bearer ' + $env:MIKI_BRIDGE_TOKEN)} -ContentType 'application/json' -Body $body | Out-Null; " ^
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
