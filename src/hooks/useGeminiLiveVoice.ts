import { useCallback, useEffect, useRef, useState } from 'react';
import type { EmergencyAlertPayload, SupportedLanguage } from '../types/medical';

export type LiveVoiceName = 'Kore' | 'Zephyr' | 'Puck' | 'Charon' | 'Fenrir';

export interface LiveTranscriptItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  timestamp: string;
}

export type LiveConnectionState = 'idle' | 'connecting' | 'live' | 'error';

export interface StartLiveVoiceOptions {
  language: SupportedLanguage;
  voiceName: LiveVoiceName;
  patientContext?: string;
}

function buildLiveWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/ai-voice`;
}

function downsampleBuffer(
  input: Float32Array,
  inputRate: number,
  targetRate: number
): Float32Array {
  if (inputRate === targetRate || inputRate <= targetRate) {
    return input;
  }
  const ratio = inputRate / targetRate;
  const newLength = Math.floor(input.length / ratio);
  const output = new Float32Array(newLength);
  for (let i = 0; i < newLength; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    let count = 0;
    for (let j = start; j < end; j++) {
      sum += input[j];
      count++;
    }
    output[i] = count > 0 ? sum / count : 0;
  }
  return output;
}

function float32ToBase64Pcm16(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const clamped = Math.max(-1, Math.min(1, float32[i]));
    const int16 = clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff;
    view.setInt16(i * 2, int16, true); // Little-endian 16-bit PCM
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const byteLength = binary.length - (binary.length % 2);
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const sampleCount = byteLength / 2;
  const float32 = new Float32Array(sampleCount);
  for (let i = 0; i < sampleCount; i++) {
    float32[i] = view.getInt16(i * 2, true) / 32768;
  }
  return float32;
}

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function useGeminiLiveVoice() {
  const [status, setStatus] = useState<LiveConnectionState>('idle');
  const [muted, setMuted] = useState(false);
  const [aiSpeaking, setAiSpeaking] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [aiLevel, setAiLevel] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [emergency, setEmergency] = useState<EmergencyAlertPayload | null>(null);
  const [transcript, setTranscript] = useState<LiveTranscriptItem[]>([]);
  const [liveUserDraft, setLiveUserDraft] = useState('');
  const [liveAiDraft, setLiveAiDraft] = useState('');
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  // Refs to prevent stale closures in Web Audio / WebSocket callbacks
  const wsRef = useRef<WebSocket | null>(null);
  const sessionReadyRef = useRef(false);
  const mutedRef = useRef(false);
  mutedRef.current = muted;

  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const scriptNodeRef = useRef<ScriptProcessorNode | null>(null);
  const inputSourceRef = useRef<MediaStreamAudioSourceNode | null>(null);

  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAnalyserRef = useRef<AnalyserNode | null>(null);
  const nextStartTimeRef = useRef(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const aiMeterRafRef = useRef<number | null>(null);
  const pingTimerRef = useRef<number | null>(null);

  const userDraftRef = useRef('');
  const aiDraftRef = useRef('');

  const flushUserDraft = useCallback(() => {
    const text = userDraftRef.current.trim();
    if (!text) return;
    userDraftRef.current = '';
    setLiveUserDraft('');
    setTranscript((prev) => [
      ...prev,
      {
        id: `lu_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text,
        timestamp: nowTimeLabel(),
      },
    ]);
  }, []);

  const flushAiDraft = useCallback(() => {
    const text = aiDraftRef.current.trim();
    if (!text) return;
    aiDraftRef.current = '';
    setLiveAiDraft('');
    setTranscript((prev) => [
      ...prev,
      {
        id: `la_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'assistant',
        text,
        timestamp: nowTimeLabel(),
      },
    ]);
  }, []);

  const stopPlaybackQueue = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // Already stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setAiSpeaking(false);
    setAiLevel(0);
  }, []);

  const schedulePcmPlayback = useCallback((base64Pcm24k: string) => {
    const ctx = outputAudioCtxRef.current;
    const analyser = outputAnalyserRef.current;
    if (!ctx || !analyser) return;

    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }

    const float32 = base64Pcm16ToFloat32(base64Pcm24k);
    if (float32.length === 0) return;

    const buffer = ctx.createBuffer(1, float32.length, 24000);
    buffer.getChannelData(0).set(float32);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(analyser);

    const startTime = Math.max(ctx.currentTime + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.add(source);
    setAiSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setAiSpeaking(false);
        setAiLevel(0);
      }
    };

    source.start(startTime);
  }, []);

  const stopAudioEngine = useCallback(() => {
    stopPlaybackQueue();

    if (aiMeterRafRef.current !== null) {
      cancelAnimationFrame(aiMeterRafRef.current);
      aiMeterRafRef.current = null;
    }
    if (scriptNodeRef.current) {
      scriptNodeRef.current.onaudioprocess = null;
      scriptNodeRef.current.disconnect();
      scriptNodeRef.current = null;
    }
    if (inputSourceRef.current) {
      inputSourceRef.current.disconnect();
      inputSourceRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }
    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
      outputAnalyserRef.current = null;
    }
    setMicLevel(0);
    setAiLevel(0);
  }, [stopPlaybackQueue]);

  const disconnect = useCallback(() => {
    sessionReadyRef.current = false;
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        try {
          wsRef.current.send(JSON.stringify({ type: 'stop' }));
        } catch {
          // Ignore send failure on close
        }
      }
      wsRef.current.onclose = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    flushUserDraft();
    flushAiDraft();
    stopAudioEngine();
    setStatus('idle');
    setMuted(false);
  }, [flushAiDraft, flushUserDraft, stopAudioEngine]);

  const startSession = useCallback(
    async (opts: StartLiveVoiceOptions) => {
      disconnect();
      setError(null);
      setEmergency(null);
      setStatus('connecting');

      if (!navigator.mediaDevices?.getUserMedia) {
        setError('Microphone capture is not supported in this browser.');
        setStatus('error');
        return;
      }

      // 1. Capture microphone with echo cancellation so AI voice does not loop back
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
            channelCount: 1,
          },
          video: false,
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Microphone access denied';
        setError(`Microphone permission is required for Live AI Voice Chat (${msg}).`);
        setStatus('error');
        return;
      }

      mediaStreamRef.current = stream;

      // 2. Initialize 16kHz input and 24kHz output AudioContexts (required by Gemini Live PCM rules)
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      const inputCtx = new AudioContextCtor({ sampleRate: 16000 });
      const outputCtx = new AudioContextCtor({ sampleRate: 24000 });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;

      const outAnalyser = outputCtx.createAnalyser();
      outAnalyser.fftSize = 256;
      outAnalyser.connect(outputCtx.destination);
      outputAnalyserRef.current = outAnalyser;

      // Output RMS level animation loop
      const outData = new Uint8Array(outAnalyser.frequencyBinCount);
      const tickAiMeter = () => {
        if (!outputAnalyserRef.current) return;
        if (activeSourcesRef.current.size > 0) {
          outputAnalyserRef.current.getByteTimeDomainData(outData);
          let sum = 0;
          for (let i = 0; i < outData.length; i++) {
            const v = (outData[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / outData.length);
          setAiLevel(Math.min(100, Math.round(rms * 380)));
        } else {
          setAiLevel(0);
        }
        aiMeterRafRef.current = requestAnimationFrame(tickAiMeter);
      };
      tickAiMeter();

      // Input capture processor -> 16kHz 16-bit PCM base64 over WebSocket
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      // Connect through a zero-gain node to avoid local mic feedback while keeping onaudioprocess active
      const silentGain = inputCtx.createGain();
      silentGain.gain.value = 0;
      source.connect(processor);
      processor.connect(silentGain);
      silentGain.connect(inputCtx.destination);

      inputSourceRef.current = source;
      scriptNodeRef.current = processor;

      processor.onaudioprocess = (ev) => {
        const ws = wsRef.current;
        if (!ws || ws.readyState !== WebSocket.OPEN || !sessionReadyRef.current) {
          return;
        }
        if (mutedRef.current) {
          setMicLevel(0);
          return;
        }

        const rawChannel = ev.inputBuffer.getChannelData(0);
        let sum = 0;
        for (let i = 0; i < rawChannel.length; i++) {
          sum += rawChannel[i] * rawChannel[i];
        }
        const rms = Math.sqrt(sum / rawChannel.length);
        setMicLevel(Math.min(100, Math.round(rms * 380)));

        const pcm16k = downsampleBuffer(rawChannel, inputCtx.sampleRate, 16000);
        const base64 = float32ToBase64Pcm16(pcm16k);
        ws.send(JSON.stringify({ type: 'audio', data: base64 }));
      };

      // 3. Connect WebSocket to our server-side Gemini Live bridge
      const ws = new WebSocket(buildLiveWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            language: opts.language,
            voiceName: opts.voiceName,
            patientContext: opts.patientContext,
          })
        );

        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }

        const type = msg.type as string;

        if (type === 'ready') {
          sessionReadyRef.current = true;
          setStatus('live');
          if (inputCtx.state === 'suspended') inputCtx.resume().catch(() => {});
          if (outputCtx.state === 'suspended') outputCtx.resume().catch(() => {});
          return;
        }

        if (type === 'audio' && typeof msg.data === 'string') {
          schedulePcmPlayback(msg.data);
          return;
        }

        if (type === 'input_transcript' && typeof msg.text === 'string') {
          if (aiDraftRef.current.trim()) {
            flushAiDraft();
          }
          userDraftRef.current = `${userDraftRef.current}${msg.text}`;
          setLiveUserDraft(userDraftRef.current);
          return;
        }

        if (type === 'output_transcript' && typeof msg.text === 'string') {
          if (userDraftRef.current.trim()) {
            flushUserDraft();
          }
          aiDraftRef.current = `${aiDraftRef.current}${msg.text}`;
          setLiveAiDraft(aiDraftRef.current);
          return;
        }

        if (type === 'interrupted') {
          stopPlaybackQueue();
          flushAiDraft();
          return;
        }

        if (type === 'turn_complete') {
          flushUserDraft();
          flushAiDraft();
          return;
        }

        if (type === 'emergency' && msg.emergency) {
          setEmergency(msg.emergency as EmergencyAlertPayload);
          return;
        }

        if (type === 'error') {
          setError(String(msg.message || 'Live voice session error.'));
          sessionReadyRef.current = false;
          stopAudioEngine();
          setStatus('error');
          return;
        }

        if (type === 'closed') {
          sessionReadyRef.current = false;
          flushUserDraft();
          flushAiDraft();
          stopAudioEngine();
          setStatus('idle');
        }
      };

      ws.onerror = () => {
        setError('Unable to reach MediAI live voice server. Please check your connection and retry.');
        sessionReadyRef.current = false;
        stopAudioEngine();
        setStatus('error');
      };

      ws.onclose = () => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (sessionReadyRef.current) {
          sessionReadyRef.current = false;
          flushUserDraft();
          flushAiDraft();
          stopAudioEngine();
          setStatus('idle');
        }
      };
    },
    [disconnect, flushAiDraft, flushUserDraft, schedulePcmPlayback, stopAudioEngine, stopPlaybackQueue]
  );

  const toggleMute = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      if (mediaStreamRef.current) {
        mediaStreamRef.current.getAudioTracks().forEach((t) => {
          t.enabled = !next;
        });
      }
      if (next) setMicLevel(0);
      return next;
    });
  }, []);

  const sendLiveText = useCallback(
    (text: string) => {
      const clean = text.trim();
      const ws = wsRef.current;
      if (!clean || !ws || ws.readyState !== WebSocket.OPEN || !sessionReadyRef.current) return;
      flushAiDraft();
      flushUserDraft();
      setTranscript((prev) => [
        ...prev,
        {
          id: `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          role: 'user',
          text: clean,
          timestamp: nowTimeLabel(),
        },
      ]);
      ws.send(JSON.stringify({ type: 'text', text: clean }));
    },
    [flushAiDraft, flushUserDraft]
  );

  const updateLiveLanguage = useCallback((language: SupportedLanguage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN && sessionReadyRef.current) {
      ws.send(JSON.stringify({ type: 'update_language', language }));
    }
  }, []);

  const clearTranscript = useCallback(() => {
    userDraftRef.current = '';
    aiDraftRef.current = '';
    setLiveUserDraft('');
    setLiveAiDraft('');
    setTranscript([]);
    setEmergency(null);
  }, []);

  // Session duration timer
  useEffect(() => {
    if (status !== 'live') {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [status]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      disconnect();
    };
  }, [disconnect]);

  return {
    status,
    muted,
    aiSpeaking,
    micLevel,
    aiLevel,
    error,
    emergency,
    transcript,
    liveUserDraft,
    liveAiDraft,
    elapsedSeconds,
    startSession,
    disconnect,
    toggleMute,
    sendLiveText,
    updateLiveLanguage,
    clearTranscript,
  };
}
