import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import type { IncomingMessage, Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';
import {
  CORE_MEDICAL_SAFETY_SYSTEM_PROMPT,
  detectEmergencyRedFlags,
  getLanguageDirective,
  type SupportedLanguage,
} from './safety.ts';

const LIVE_VOICE_MODEL = 'gemini-4-live';
const ALLOWED_VOICES = ['Kore', 'Zephyr', 'Puck', 'Charon', 'Fenrir'] as const;
type AllowedVoice = (typeof ALLOWED_VOICES)[number];

const MAX_CONCURRENT_SESSIONS_PER_IP = 4;
const MAX_SESSION_DURATION_MS = 15 * 60 * 1000;

let cachedLiveAi: GoogleGenAI | null = null;

function getLiveAiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Please configure it in Settings > Secrets.'
    );
  }
  if (!cachedLiveAi) {
    // Dedicated module-scope liveAi client with v1beta (required for BidiGenerateContent / Live API)
    cachedLiveAi = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedLiveAi;
}

const clientMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('start'),
    language: z.enum(['en', 'hi', 'hinglish']).default('en'),
    voiceName: z.enum(ALLOWED_VOICES).default('Kore'),
    patientContext: z.string().trim().max(1500).optional(),
  }),
  z.object({
    type: z.literal('audio'),
    data: z.string().min(16).max(200_000),
  }),
  z.object({
    type: z.literal('text'),
    text: z.string().trim().min(1).max(2000),
  }),
  z.object({
    type: z.literal('update_language'),
    language: z.enum(['en', 'hi', 'hinglish']),
  }),
  z.object({
    type: z.literal('stop'),
  }),
  z.object({
    type: z.literal('ping'),
  }),
]);

function buildVoiceSystemInstruction(
  language: SupportedLanguage,
  patientContext?: string
): string {
  return [
    CORE_MEDICAL_SAFETY_SYSTEM_PROMPT,
    `REAL-TIME VOICE CONSULTATION STYLE:
- You are Medi AI speaking live in a calm, empathetic, natural voice conversation with a patient.
- Keep spoken responses clear, warm, and concise (typically 2 to 4 short sentences per turn) so they are easy to listen to — avoid bullet symbols, markdown asterisks, or robotic lists when speaking aloud.
- Ask 1 relevant clarifying follow-up question when helpful to understand symptom duration, severity, or context.
- Clearly frame observations as preliminary health education, never a definitive diagnosis, and never prescribe or tell the patient to stop prescribed medications.
- If the patient mentions any emergency red-flag symptom (chest pain, trouble breathing, stroke signs, severe bleeding, unconsciousness, suicidal crisis), calmly and urgently advise calling 112 (India) or local emergency services immediately.`,
    getLanguageDirective(language),
    patientContext
      ? `Patient background (shared with explicit user consent for this session): ${patientContext}`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function isOriginAllowed(req: IncomingMessage): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const originUrl = new URL(origin);
    const forwardedHost = (req.headers['x-forwarded-host'] as string | undefined)
      ?.split(',')[0]
      ?.trim();
    const hostHeader = forwardedHost || req.headers.host || '';
    const expectedHostname = hostHeader.split(':')[0].toLowerCase();
    const originHost = originUrl.hostname.toLowerCase();
    if (
      originHost === 'localhost' ||
      originHost === '127.0.0.1' ||
      originHost === expectedHostname
    ) {
      return true;
    }
    if (
      expectedHostname &&
      originHost.endsWith('.run.app') &&
      expectedHostname.endsWith('.run.app')
    ) {
      return originHost === expectedHostname;
    }
    return false;
  } catch {
    return false;
  }
}

function getClientIp(req: IncomingMessage): string {
  const xff = req.headers['x-forwarded-for'];
  if (typeof xff === 'string' && xff.trim()) {
    return xff.split(',')[0].trim();
  }
  return req.socket.remoteAddress || 'unknown';
}

function sendJson(socket: WebSocket, payload: Record<string, unknown>): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

const activeSessionsByIp = new Map<string, number>();

export function getLiveVoiceStats(): { activeLiveVoiceSessions: number } {
  let total = 0;
  for (const count of activeSessionsByIp.values()) {
    total += count;
  }
  return { activeLiveVoiceSessions: total };
}

export function attachLiveVoiceBridge(httpServer: HttpServer): void {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 256 * 1024,
  });

  httpServer.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    let pathname = '';
    try {
      const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      pathname = parsedUrl.pathname;
    } catch {
      socket.destroy();
      return;
    }

    if (pathname !== '/ws/ai-voice') {
      return;
    }

    if (!isOriginAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    const ip = getClientIp(req);
    const currentCount = activeSessionsByIp.get(ip) || 0;
    if (currentCount >= MAX_CONCURRENT_SESSIONS_PER_IP) {
      socket.write('HTTP/1.1 429 Too Many Requests\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (clientWs: WebSocket, req: IncomingMessage) => {
    const ip = getClientIp(req);
    activeSessionsByIp.set(ip, (activeSessionsByIp.get(ip) || 0) + 1);

    let liveSession: Awaited<ReturnType<GoogleGenAI['live']['connect']>> | null = null;
    let sessionLanguage: SupportedLanguage = 'en';
    let sessionPatientContext: string | undefined;
    let accumulatedUserSpeech = '';
    let isClosing = false;
    let maxDurationTimer: ReturnType<typeof setTimeout> | null = null;

    const cleanupSession = () => {
      if (maxDurationTimer) {
        clearTimeout(maxDurationTimer);
        maxDurationTimer = null;
      }
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // Ignore close errors on already-closed session
        }
        liveSession = null;
      }
      accumulatedUserSpeech = '';
    };

    const decrementIpCounter = () => {
      if (isClosing) return;
      isClosing = true;
      cleanupSession();
      const next = (activeSessionsByIp.get(ip) || 1) - 1;
      if (next <= 0) activeSessionsByIp.delete(ip);
      else activeSessionsByIp.set(ip, next);
    };

    const startLiveSession = async (
      language: SupportedLanguage,
      voiceName: AllowedVoice,
      patientContext?: string
    ) => {
      cleanupSession();
      sessionLanguage = language;
      sessionPatientContext = patientContext;

      let liveAi: GoogleGenAI;
      try {
        liveAi = getLiveAiClient();
      } catch (err) {
        sendJson(clientWs, {
          type: 'error',
          message: err instanceof Error ? err.message : 'Gemini API key is not configured.',
        });
        return;
      }

      try {
        const session = await liveAi.live.connect({
          model: LIVE_VOICE_MODEL,
          config: {
            responseModalities: [Modality.AUDIO],
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            speechConfig: {
              voiceConfig: {
                prebuiltVoiceConfig: { voiceName },
              },
            },
            systemInstruction: buildVoiceSystemInstruction(language, patientContext),
          },
          callbacks: {
            onmessage: (message: LiveServerMessage) => {
              const content = message.serverContent;
              if (!content) return;

              // User live speech transcription + immediate server-side emergency red-flag check
              if (content.inputTranscription?.text) {
                const chunk = content.inputTranscription.text;
                accumulatedUserSpeech = `${accumulatedUserSpeech} ${chunk}`.trim().slice(-600);
                sendJson(clientWs, {
                  type: 'input_transcript',
                  text: chunk,
                });

                const emergency = detectEmergencyRedFlags(accumulatedUserSpeech, sessionLanguage);
                if (emergency.isEmergency) {
                  sendJson(clientWs, {
                    type: 'emergency',
                    emergency,
                  });
                }
              }

              // Model live output transcription
              if (content.outputTranscription?.text) {
                sendJson(clientWs, {
                  type: 'output_transcript',
                  text: content.outputTranscription.text,
                });
              }

              // 24kHz PCM audio chunks from Gemini Live
              for (const part of content.modelTurn?.parts ?? []) {
                if (part.inlineData?.data) {
                  sendJson(clientWs, {
                    type: 'audio',
                    data: part.inlineData.data,
                  });
                }
              }

              // Barge-in / user interruption
              if (content.interrupted) {
                sendJson(clientWs, { type: 'interrupted' });
              }

              // Turn completion marker
              if (content.turnComplete) {
                accumulatedUserSpeech = '';
                sendJson(clientWs, { type: 'turn_complete' });
              }
            },
            onerror: (err: unknown) => {
              const rawMsg =
                err && typeof err === 'object' && 'message' in err
                  ? String((err as { message?: unknown }).message)
                  : 'Live voice session encountered an upstream error.';
              sendJson(clientWs, {
                type: 'error',
                message: rawMsg.includes('API_KEY') || rawMsg.includes('403')
                  ? 'Gemini API authentication failed. Please check GEMINI_API_KEY in Settings > Secrets.'
                  : rawMsg,
              });
            },
            onclose: () => {
              if (liveSession === session) {
                liveSession = null;
                sendJson(clientWs, { type: 'closed' });
              }
            },
          },
        });

        // Guard against client disconnecting while connect() was awaiting
        if (isClosing || clientWs.readyState !== WebSocket.OPEN) {
          session.close();
          return;
        }

        liveSession = session;
        sendJson(clientWs, {
          type: 'ready',
          model: LIVE_VOICE_MODEL,
          voiceName,
          language,
        });
        maxDurationTimer = setTimeout(() => {
          sendJson(clientWs, {
            type: 'error',
            message: 'Voice session reached the 15-minute continuous limit. Click Start to begin a fresh session.',
          });
          cleanupSession();
        }, MAX_SESSION_DURATION_MS);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to start Gemini Live voice session.';
        sendJson(clientWs, {
          type: 'error',
          message:
            msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')
              ? 'Gemini AI authentication failed. Please verify your GEMINI_API_KEY in Settings > Secrets.'
              : msg,
        });
      }
    };

    clientWs.on('message', async (raw) => {
      let json: unknown;
      try {
        json = JSON.parse(raw.toString('utf8'));
      } catch {
        sendJson(clientWs, { type: 'error', message: 'Invalid JSON payload.' });
        return;
      }

      const parsed = clientMessageSchema.safeParse(json);
      if (!parsed.success) {
        sendJson(clientWs, { type: 'error', message: 'Invalid voice chat payload.' });
        return;
      }

      const msg = parsed.data;

      if (msg.type === 'ping') {
        sendJson(clientWs, { type: 'pong', ts: Date.now() });
        return;
      }

      if (msg.type === 'start') {
        await startLiveSession(msg.language, msg.voiceName, msg.patientContext);
        return;
      }

      if (msg.type === 'stop') {
        cleanupSession();
        sendJson(clientWs, { type: 'closed' });
        return;
      }

      if (!liveSession) {
        return;
      }

      if (msg.type === 'audio') {
        try {
          liveSession.sendRealtimeInput({
            audio: {
              data: msg.data,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        } catch {
          // Session closed transiently
        }
        return;
      }

      if (msg.type === 'text') {
        const emergency = detectEmergencyRedFlags(msg.text, sessionLanguage);
        if (emergency.isEmergency) {
          sendJson(clientWs, { type: 'emergency', emergency });
        }
        try {
          liveSession.sendClientContent({
            turns: [{ role: 'user', parts: [{ text: msg.text }] }],
            turnComplete: true,
          });
        } catch {
          sendJson(clientWs, { type: 'error', message: 'Unable to send text to live session.' });
        }
        return;
      }

      if (msg.type === 'update_language') {
        sessionLanguage = msg.language;
        try {
          liveSession.sendContextUpdate({
            systemInstruction: buildVoiceSystemInstruction(
              sessionLanguage,
              sessionPatientContext
            ),
          });
          sendJson(clientWs, { type: 'language_updated', language: sessionLanguage });
        } catch {
          // Ignore if session is closing
        }
      }
    });

    clientWs.on('close', () => {
      decrementIpCounter();
    });

    clientWs.on('error', () => {
      decrementIpCounter();
    });
  });
}
