"""Create a WAV using the built-in eSpeak NG voice, never a personal sample."""
import ctypes as c
import io
import json
import sys
import wave
from pathlib import Path

import espeakng_loader


def render(text: str, language: str) -> bytes:
    if not text.strip() or len(text) > 4000 or language not in ("bn", "en"):
        raise ValueError("Invalid narration")
    lib = c.CDLL(str(espeakng_loader.get_library_path()))
    data_dir = str(Path(espeakng_loader.get_data_path()).parent).encode("utf-8")
    rate = lib.espeak_Initialize(2, 0, data_dir, 0x8000)  # synchronous audio, no device
    if rate <= 0 or lib.espeak_SetVoiceByName(language.encode("ascii")) != 0:
        raise RuntimeError("Speech voice unavailable")
    samples = bytearray()

    @c.CFUNCTYPE(c.c_int, c.c_void_p, c.c_int, c.c_void_p)
    def collect(data, count, _events):
        if data and count > 0:
            samples.extend(c.string_at(data, count * 2))
        return 0

    lib.espeak_SetSynthCallback(collect)
    raw = text.encode("utf-8")
    # UTF-8 input only. Do not interpret SSML or inline phoneme commands.
    result = lib.espeak_Synth(raw, c.c_size_t(len(raw) + 1), 0, 1, 0, 1, None, None)
    if result or not samples:
        raise RuntimeError("Speech synthesis failed")
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        wav.writeframes(samples)
    return output.getvalue()


if __name__ == "__main__":
    request = json.loads(sys.stdin.buffer.read(20000))
    sys.stdout.buffer.write(render(request["text"], request["language"]))
