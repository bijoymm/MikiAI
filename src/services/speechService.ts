/**
 * MIKI Browser Speech Service (Web Speech API)
 * --------------------------------------------
 * Real Text-to-Speech (window.speechSynthesis) and Speech-to-Text
 * (SpeechRecognition / webkitSpeechRecognition) with clean cancellation,
 * preferred voice selection, and graceful error handling.
 */

export interface SpeechCallbacks {
  onStart?: () => void;
  onEnd?: () => void;
  onError?: (message: string) => void;
}

export interface RecognitionCallbacks {
  onInterim?: (transcript: string) => void;
  onFinal: (transcript: string) => void;
  onError?: (message: string, code: string) => void;
  onEnd?: () => void;
}

export interface VoiceRecognitionHandle {
  stop: () => void;
  abort: () => void;
}

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  0: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent {
  resultIndex: number;
  results: ArrayLike<BrowserSpeechRecognitionResult>;
}

interface BrowserSpeechRecognitionErrorEvent {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

interface SpeechWindow extends Window {
  SpeechRecognition?: BrowserSpeechRecognitionCtor;
  webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
}

/**
 * Strips light markdown/formatting characters so spoken audio sounds natural.
 */
export function cleanTextForSpeech(raw: string): string {
  return raw
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^#+\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Maps Web Speech Recognition error codes to clear, friendly operator messages.
 */
export function getSpeechRecognitionErrorMessage(code: string): string {
  switch (code) {
    case 'not-allowed':
    case 'service-not-allowed':
      return 'Microphone permission denied. Allow mic access in your browser settings to speak commands.';
    case 'no-speech':
      return 'No speech detected. Try clicking TALK TO MIKI and speaking clearly.';
    case 'audio-capture':
      return 'No working microphone detected on this device.';
    case 'network':
      return 'Speech recognition network error. Please check your connection.';
    case 'aborted':
      return 'Voice listening canceled.';
    default:
      return 'Unable to capture voice input. Please try again.';
  }
}

/**
 * Selects a natural-sounding English voice when available.
 */
export function pickPreferredVoice<T extends { name: string; lang: string }>(
  voices: readonly T[]
): T | null {
  if (!voices.length) return null;
  const preferredNames = [
    'google us english',
    'google uk english female',
    'aria',
    'jenny',
    'samantha',
    'natural',
    'zira',
  ];
  for (const hint of preferredNames) {
    const match = voices.find(
      (v) => v.lang.toLowerCase().startsWith('en') && v.name.toLowerCase().includes(hint)
    );
    if (match) return match;
  }
  return (
    voices.find((v) => v.lang.toLowerCase().startsWith('en-us')) ??
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ??
    voices[0]
  );
}

export function isSpeechSynthesisSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'speechSynthesis' in window &&
    typeof window.SpeechSynthesisUtterance === 'function'
  );
}

function getSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as SpeechWindow;
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionCtor() !== null;
}

let activeSafetyTimer: number | null = null;

function clearSafetyTimer() {
  if (activeSafetyTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activeSafetyTimer);
    activeSafetyTimer = null;
  }
}

/**
 * Immediately stops any active speech synthesis audio playback.
 */
export function cancelSpeech(): void {
  clearSafetyTimer();
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech synthesis cancel exceptions
  }
}

/**
 * Speaks the provided text out loud through the browser's Web Speech API.
 * Gracefully handles unsupported browsers or blocked audio autoplay.
 */
export function speakText(text: string, callbacks?: SpeechCallbacks): void {
  const cleaned = cleanTextForSpeech(text);
  if (!cleaned) {
    callbacks?.onEnd?.();
    return;
  }

  if (!isSpeechSynthesisSupported()) {
    callbacks?.onError?.('Text-to-speech is not supported in this browser.');
    callbacks?.onEnd?.();
    return;
  }

  cancelSpeech();

  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    clearSafetyTimer();
    callbacks?.onEnd?.();
  };

  try {
    const utterance = new window.SpeechSynthesisUtterance(cleaned);
    utterance.lang = 'en-US';
    utterance.rate = 1.0;
    utterance.pitch = 1.0;

    const voices = window.speechSynthesis.getVoices?.() ?? [];
    const chosen = pickPreferredVoice(voices);
    if (chosen) {
      utterance.voice = chosen;
    }

    utterance.onstart = () => {
      callbacks?.onStart?.();
    };

    utterance.onend = () => {
      finish();
    };

    utterance.onerror = (event) => {
      const code = event?.error ?? '';
      if (code === 'canceled' || code === 'interrupted') {
        finish();
        return;
      }
      if (code === 'not-allowed') {
        callbacks?.onError?.(
          'Audio playback was blocked by browser autoplay settings. Click the page and try again.'
        );
      } else {
        callbacks?.onError?.('Unable to play spoken audio output.');
      }
      finish();
    };

    // Safety fallback in case a browser fails to emit onend
    const maxDurationMs = Math.max(12000, cleaned.length * 140);
    activeSafetyTimer = window.setTimeout(finish, maxDurationMs);

    window.speechSynthesis.speak(utterance);
  } catch {
    callbacks?.onError?.('Unable to start spoken audio playback.');
    finish();
  }
}

/**
 * Starts real microphone listening via SpeechRecognition / webkitSpeechRecognition.
 * Returns a handle allowing clean stop/abort on STOP SESSION or unmount.
 */
export function startVoiceRecognition(
  callbacks: RecognitionCallbacks
): VoiceRecognitionHandle | null {
  const Ctor = getSpeechRecognitionCtor();
  if (!Ctor) {
    return null;
  }

  let recognition: BrowserSpeechRecognition;
  try {
    recognition = new Ctor();
  } catch {
    callbacks.onError?.('Unable to initialize microphone speech recognition.', 'init-failed');
    return null;
  }

  recognition.lang = 'en-US';
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.continuous = false;

  let finalized = false;

  recognition.onresult = (event) => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const chunk = result?.[0]?.transcript ?? '';
      if (result?.isFinal) {
        finalText += chunk;
      } else {
        interim += chunk;
      }
    }

    const trimmedFinal = finalText.trim();
    if (trimmedFinal && !finalized) {
      finalized = true;
      callbacks.onFinal(trimmedFinal);
      return;
    }

    const trimmedInterim = interim.trim();
    if (trimmedInterim && !finalized) {
      callbacks.onInterim?.(trimmedInterim);
    }
  };

  recognition.onerror = (event) => {
    const code = event?.error ?? 'unknown';
    if (finalized) return;
    callbacks.onError?.(getSpeechRecognitionErrorMessage(code), code);
  };

  recognition.onend = () => {
    callbacks.onEnd?.();
  };

  try {
    recognition.start();
  } catch {
    callbacks.onError?.(
      'Unable to start microphone listening. Check microphone permissions and try again.',
      'start-failed'
    );
    return null;
  }

  return {
    stop: () => {
      try {
        recognition.stop();
      } catch {
        // Ignore stop errors if already ended
      }
    },
    abort: () => {
      finalized = true;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      try {
        recognition.abort();
      } catch {
        // Ignore abort errors if already ended
      }
    },
  };
}
