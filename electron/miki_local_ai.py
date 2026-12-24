#!/usr/bin/env python3
"""
MIKI AI Assistant — Local RTX 4060 Voice Cloning Server
-------------------------------------------------------
Listens strictly on 127.0.0.1:8766 (loopback only, never exposed to LAN).
Provides:
  - GET  /health               -> real GPU, XTTS-v2 & owner_voice.wav status
  - GET  /voice-sample/status  -> metadata for saved owner_voice.wav
  - POST /voice-sample         -> save 10s recorded/uploaded owner_voice.wav
  - POST /tts                  -> local cloned voiceover (Coqui XTTS-v2 on CUDA)

If XTTS-v2 is not installed, busy, missing owner_voice.wav, or returns an error,
the server responds honestly with HTTP 503 JSON so MIKI seamlessly falls back
to Google Cloud Gemini TTS (gemini-3.8-flash-lite-tts).
"""

from __future__ import annotations

import base64
import io
import json
import os
import sys
import threading
import wave
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

HOST = "127.0.0.1"
PORT = 8766
MAX_BODY_BYTES = 20 * 1024 * 1024  # 20 MB cap for 10s WAV uploads

MIKI_HOME = Path.home() / ".miki-ai"
OWNER_VOICE_PATH = MIKI_HOME / "owner_voice.wav"

_tts_lock = threading.Lock()
_tts_model: Any = None
_tts_load_error: str | None = None
_gpu_checked = False
_gpu_available = False
_gpu_name = ""


def _ensure_home() -> None:
    MIKI_HOME.mkdir(parents=True, exist_ok=True)


def _detect_gpu() -> tuple[bool, str]:
    global _gpu_checked, _gpu_available, _gpu_name
    if _gpu_checked:
        return _gpu_available, _gpu_name
    _gpu_checked = True
    try:
        import torch  # type: ignore

        _gpu_available = bool(torch.cuda.is_available())
        if _gpu_available:
            _gpu_name = str(torch.cuda.get_device_name(0))
    except Exception:
        _gpu_available = False
        _gpu_name = ""
    return _gpu_available, _gpu_name


def _detect_tts_backend() -> str:
    try:
        import TTS  # type: ignore  # noqa: F401

        return "xtts-v2"
    except Exception:
        return "none"


def _get_sample_status() -> dict[str, Any]:
    exists = OWNER_VOICE_PATH.is_file() and OWNER_VOICE_PATH.stat().st_size > 1000
    return {
        "hasOwnerVoice": exists,
        "samplePath": str(OWNER_VOICE_PATH),
        "sizeBytes": OWNER_VOICE_PATH.stat().st_size if exists else 0,
    }


def _wav_duration_sec(data: bytes) -> float:
    try:
        with wave.open(io.BytesIO(data), "rb") as wf:
            frames = wf.getnframes()
            rate = wf.getframerate()
            if rate > 0:
                return round(frames / float(rate), 3)
    except Exception:
        pass
    return 0.0


def _load_xtts_model() -> tuple[Any, str | None]:
    global _tts_model, _tts_load_error
    if _tts_model is not None:
        return _tts_model, None
    if _tts_load_error is not None:
        return None, _tts_load_error
    try:
        from TTS.api import TTS  # type: ignore

        gpu_ok, _ = _detect_gpu()
        device = "cuda" if gpu_ok else "cpu"
        model_name = os.environ.get(
            "MIKI_XTTS_MODEL", "tts_models/multilingual/multi-dataset/xtts_v2"
        )
        _tts_model = TTS(model_name).to(device)
        return _tts_model, None
    except Exception as exc:
        _tts_load_error = f"{type(exc).__name__}: {exc}"
        return None, _tts_load_error


def _normalize_audio_to_wav(raw_bytes: bytes, mime_type: str) -> bytes:
    """Store WAV bytes directly; if non-WAV and ffmpeg exists on PATH, convert to 24kHz mono WAV."""
    if raw_bytes[:4] == b"RIFF" and raw_bytes[8:12] == b"WAVE":
        return raw_bytes
    if "wav" in (mime_type or "").lower() and len(raw_bytes) > 44:
        return raw_bytes
    import shutil
    import subprocess
    import tempfile

    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return raw_bytes

    suffix = ".webm" if "webm" in (mime_type or "").lower() else ".audio"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as src:
        src.write(raw_bytes)
        src_path = src.name
    dst_path = src_path + ".wav"
    try:
        subprocess.run(
            [ffmpeg_bin, "-y", "-i", src_path, "-ac", "1", "-ar", "24000", dst_path],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=20,
        )
        return Path(dst_path).read_bytes()
    except Exception:
        return raw_bytes
    finally:
        for p in (src_path, dst_path):
            try:
                Path(p).unlink(missing_ok=True)
            except Exception:
                pass


class MikiLocalAIHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        # Keep background server completely silent when launched with windowsHide: true
        return

    def _send_json(self, status_code: int, payload: dict[str, Any]) -> None:
        raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Access-Control-Allow-Origin", "http://localhost:3000")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(raw)

    def _read_json(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > MAX_BODY_BYTES:
            raise ValueError("Invalid or oversized request body.")
        body = self.rfile.read(length)
        data = json.loads(body.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("Expected JSON object.")
        return data

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.send_header("Access-Control-Allow-Origin", "http://localhost:3000")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]
        if path == "/health":
            gpu_ok, gpu_name = _detect_gpu()
            sample = _get_sample_status()
            self._send_json(
                200,
                {
                    "ok": True,
                    "service": "miki-local-ai",
                    "host": HOST,
                    "port": PORT,
                    "ttsBackend": _detect_tts_backend(),
                    "modelLoaded": _tts_model is not None,
                    "loadError": _tts_load_error,
                    "gpuAvailable": gpu_ok,
                    "gpuName": gpu_name,
                    **sample,
                },
            )
            return

        if path == "/voice-sample/status":
            self._send_json(200, {"ok": True, **_get_sample_status()})
            return

        self._send_json(404, {"ok": False, "error": "Not found."})

    def do_POST(self) -> None:  # noqa: N802
        path = self.path.split("?", 1)[0]

        if path == "/voice-sample":
            try:
                body = self._read_json()
                b64 = str(body.get("audioBase64") or "").strip()
                if "," in b64 and b64.startswith("data:"):
                    b64 = b64.split(",", 1)[1]
                if not b64:
                    self._send_json(400, {"ok": False, "error": "Missing audioBase64."})
                    return
                raw_bytes = base64.b64decode(b64, validate=True)
                if len(raw_bytes) < 1000:
                    self._send_json(400, {"ok": False, "error": "Voice sample too short."})
                    return
                mime_type = str(body.get("mimeType") or "audio/wav")
                wav_bytes = _normalize_audio_to_wav(raw_bytes, mime_type)
                _ensure_home()
                OWNER_VOICE_PATH.write_bytes(wav_bytes)
                self._send_json(
                    200,
                    {
                        "ok": True,
                        "durationSec": _wav_duration_sec(wav_bytes),
                        **_get_sample_status(),
                    },
                )
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
            return

        if path == "/tts":
            try:
                body = self._read_json()
            except Exception as exc:
                self._send_json(400, {"ok": False, "error": str(exc)})
                return

            text = str(body.get("text") or "").strip()
            if not text:
                self._send_json(400, {"ok": False, "error": "Empty text."})
                return

            language = str(body.get("language") or "en").lower().strip()
            if language not in ("en", "bn", "hi", "es", "fr", "de", "it", "pt", "ja", "zh-cn"):
                language = "en"

            sample = _get_sample_status()
            if not sample["hasOwnerVoice"]:
                self._send_json(
                    503,
                    {
                        "ok": False,
                        "reason": "missing-sample",
                        "error": "owner_voice.wav not recorded/uploaded yet.",
                    },
                )
                return

            if _detect_tts_backend() == "none":
                self._send_json(
                    503,
                    {
                        "ok": False,
                        "reason": "backend-not-installed",
                        "error": "Coqui TTS (XTTS-v2) is not installed in this Python environment.",
                    },
                )
                return

            if not _tts_lock.acquire(blocking=False):
                self._send_json(
                    503,
                    {
                        "ok": False,
                        "reason": "busy",
                        "error": "Local voice engine is busy synthesizing another clip.",
                    },
                )
                return

            import tempfile

            tmp_out = ""
            try:
                model, err = _load_xtts_model()
                if model is None:
                    self._send_json(
                        503,
                        {
                            "ok": False,
                            "reason": "model-load-failed",
                            "error": err or "Unable to load XTTS-v2 model.",
                        },
                    )
                    return

                # Standard XTTS-v2 ships native English/Hindi/etc.; allow env override for custom Bangla checkpoint
                xtts_lang = language
                if language == "bn":
                    supported = set(getattr(model, "languages", None) or [])
                    if supported and "bn" not in supported:
                        self._send_json(
                            503,
                            {
                                "ok": False,
                                "reason": "language-fallback",
                                "error": "Local XTTS-v2 model does not include Bangla (bn); falling back to Cloud Gemini TTS.",
                            },
                        )
                        return

                with tempfile.NamedTemporaryFile(delete=False, suffix=".wav") as tmp:
                    tmp_out = tmp.name

                model.tts_to_file(
                    text=text,
                    speaker_wav=str(OWNER_VOICE_PATH),
                    language=xtts_lang,
                    file_path=tmp_out,
                )
                wav_bytes = Path(tmp_out).read_bytes()
                if len(wav_bytes) < 500:
                    raise RuntimeError("Generated WAV output was empty.")

                self._send_json(
                    200,
                    {
                        "ok": True,
                        "audioBase64": base64.b64encode(wav_bytes).decode("ascii"),
                        "mimeType": "audio/wav",
                        "durationSec": _wav_duration_sec(wav_bytes),
                        "engine": "local-xtts-v2",
                    },
                )
            except Exception as exc:
                self._send_json(
                    503,
                    {
                        "ok": False,
                        "reason": "synthesis-error",
                        "error": f"{type(exc).__name__}: {exc}",
                    },
                )
            finally:
                if tmp_out:
                    try:
                        Path(tmp_out).unlink(missing_ok=True)
                    except Exception:
                        pass
                _tts_lock.release()
            return

        self._send_json(404, {"ok": False, "error": "Not found."})


def main() -> int:
    _ensure_home()
    server = ThreadingHTTPServer((HOST, PORT), MikiLocalAIHandler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
