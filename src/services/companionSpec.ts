/**
 * MIKI Android Companion API Contract & Offline Wake-Word Kit (Phase 8)
 * ---------------------------------------------------------------------
 * Exports truthful integration specs for an optional Android companion app
 * and offline wake-word daemon (openWakeWord / Vosk). Never claims either
 * integration is "Connected" unless actually paired.
 */

export function buildAndroidCompanionApiSpec(): string {
  const spec = {
    openapi: '3.1.0',
    info: {
      title: 'MIKI AI Companion Bridge API',
      version: '3.0.0',
      description:
        'Contract for pairing an Android companion app with MIKI PC Bridge v3. Every call requires a short-lived device token sent via Authorization Bearer header or WebSocket auth handshake.',
    },
    servers: [
      {
        url: 'wss://<your-cloudflare-tunnel-or-lan-host>',
        description: 'Replace with your active Home/Office PC Bridge v3 URL',
      },
    ],
    security: [{ DeviceBearerAuth: [] }],
    components: {
      securitySchemes: {
        DeviceBearerAuth: {
          type: 'http',
          scheme: 'bearer',
          description: 'Generated locally on your PC and held in memory (never hardcoded).',
        },
      },
    },
    paths: {
      '/ws': {
        description: 'WebSocket stream emitting telemetry and accepting auth/agent_command frames.',
        messages: {
          auth: { type: 'auth', token: '<device-token>', protocolVersion: '3.0' },
          agent_command: {
            type: 'agent_command',
            id: 'android-cmd-001',
            agent: 'system',
            action: 'open_app',
            target: 'chrome',
          },
          approval_response: {
            type: 'approval_response',
            requestId: 'apr-...',
            decision: 'approved | denied',
          },
        },
      },
    },
    notes: [
      'Do not store long-lived API keys inside the Android APK.',
      'Route Gemini / Groq / OpenRouter calls through your authenticated server proxy.',
      'High-risk actions remain paused behind the Operator Approval Gate until confirmed.',
    ],
  };

  return JSON.stringify(spec, null, 2);
}

export function buildWakeWordConfigTemplate(): string {
  const config = {
    engine: 'openWakeWord | vosk (local offline)',
    wakePhrase: 'hey miki',
    sampleRateHz: 16000,
    channels: 1,
    sensitivityThreshold: 0.55,
    cooldownSeconds: 2.5,
    privacyMode: 'local-only-audio-never-uploaded-before-wake',
    bridgeForwardAction: {
      type: 'wake_detected',
      triggerVoiceSession: true,
    },
    installHints: [
      'pip install openwakeword pyaudio websockets',
      'or pip install vosk sounddevice websockets',
      'Download a lightweight Vosk small model or openWakeWord onnx model for offline detection.',
    ],
  };

  return JSON.stringify(config, null, 2);
}
