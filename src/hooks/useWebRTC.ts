import { useCallback, useEffect, useRef, useState } from 'react';

export type TelehealthRole = 'patient' | 'provider';

export interface SharedClinicalBrief {
  patientName: string;
  age?: number;
  bloodGroup?: string;
  knownAllergies?: string;
  existingConditions?: string;
  currentMedications?: string;
  latestVitals?: Array<{ label: string; value: string; recordedAt: string }>;
  reasonForVisit?: string;
  sharedAt: string;
}

export interface RoomChatMessage {
  id: string;
  senderPeerId: string;
  senderName: string;
  senderRole: TelehealthRole;
  text: string;
  timestamp: string;
}

export interface RoomParticipantSummary {
  peerId: string;
  displayName: string;
  role: TelehealthRole;
  audioEnabled: boolean;
  videoEnabled: boolean;
  screenSharing: boolean;
  joinedAt: string;
}

export interface ConnectionQualityStats {
  rttMs: number | null;
  videoWidth: number | null;
  videoHeight: number | null;
  bitrateKbps: number | null;
  iceState: RTCIceConnectionState;
}

export interface JoinRoomOptions {
  roomCode: string;
  displayName: string;
  role: TelehealthRole;
  pin?: string;
  doctorName?: string;
  specialty?: string;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
  ],
  iceCandidatePoolSize: 6,
};

function buildWsUrl(): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}/ws/telehealth`;
}

export function useWebRTC() {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [audioEnabled, setAudioEnabled] = useState(true);
  const [videoEnabled, setVideoEnabled] = useState(true);
  const [screenSharing, setScreenSharing] = useState(false);
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [audioLevel, setAudioLevel] = useState(0);

  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [audioDevices, setAudioDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedVideoId, setSelectedVideoId] = useState<string>('');
  const [selectedAudioId, setSelectedAudioId] = useState<string>('');

  const [wsStatus, setWsStatus] = useState<'disconnected' | 'connecting' | 'connected' | 'reconnecting'>('disconnected');
  const [inCall, setInCall] = useState(false);
  const [roomCode, setRoomCode] = useState('');
  const [roomMeta, setRoomMeta] = useState<{ doctorName: string; specialty: string; hasPin: boolean }>({
    doctorName: 'Healthcare Provider',
    specialty: 'General Consultation',
    hasPin: false,
  });
  const [localPeerId, setLocalPeerId] = useState<string | null>(null);
  const [participants, setParticipants] = useState<RoomParticipantSummary[]>([]);
  const [messages, setMessages] = useState<RoomChatMessage[]>([]);
  const [sharedBrief, setSharedBrief] = useState<SharedClinicalBrief | null>(null);
  const [callError, setCallError] = useState<string | null>(null);
  const [connectionState, setConnectionState] = useState<RTCPeerConnectionState>('new');
  const [qualityStats, setQualityStats] = useState<ConnectionQualityStats>({
    rttMs: null,
    videoWidth: null,
    videoHeight: null,
    bitrateKbps: null,
    iceState: 'new',
  });

  // Mutable refs for WebRTC & WebSocket lifecycle
  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const joinOptionsRef = useRef<JoinRoomOptions | null>(null);
  const intentionalCloseRef = useRef(false);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef(0);
  const pingTimerRef = useRef<number | null>(null);
  const statsTimerRef = useRef<number | null>(null);
  const prevBytesRef = useRef<{ bytes: number; ts: number } | null>(null);

  // Audio level meter refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRafRef = useRef<number | null>(null);

  // Perfect Negotiation flags
  const isPoliteRef = useRef(false);
  const makingOfferRef = useRef(false);
  const ignoreOfferRef = useRef(false);
  const isSettingRemoteAnswerRef = useRef(false);
  const pendingIceCandidatesRef = useRef<RTCIceCandidateInit[]>([]);

  const audioEnabledRef = useRef(audioEnabled);
  const videoEnabledRef = useRef(videoEnabled);
  const screenSharingRef = useRef(screenSharing);
  audioEnabledRef.current = audioEnabled;
  videoEnabledRef.current = videoEnabled;
  screenSharingRef.current = screenSharing;

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      const vids = devices.filter((d) => d.kind === 'videoinput');
      const auds = devices.filter((d) => d.kind === 'audioinput');
      setVideoDevices(vids);
      setAudioDevices(auds);
      if (vids.length > 0 && !selectedVideoId) setSelectedVideoId(vids[0].deviceId);
      if (auds.length > 0 && !selectedAudioId) setSelectedAudioId(auds[0].deviceId);
    } catch {
      // Ignore device enumeration errors prior to permission grant
    }
  }, [selectedAudioId, selectedVideoId]);

  const stopAudioMeter = useCallback(() => {
    if (analyserRafRef.current !== null) {
      cancelAnimationFrame(analyserRafRef.current);
      analyserRafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const startAudioMeter = useCallback(
    (stream: MediaStream) => {
      stopAudioMeter();
      const audioTrack = stream.getAudioTracks()[0];
      if (!audioTrack) return;
      try {
        const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextCtor) return;
        const ctx = new AudioContextCtor();
        const source = ctx.createMediaStreamSource(new MediaStream([audioTrack]));
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        source.connect(analyser);
        audioCtxRef.current = ctx;

        const dataArray = new Uint8Array(analyser.frequencyBinCount);
        const tick = () => {
          if (!audioCtxRef.current) return;
          analyser.getByteTimeDomainData(dataArray);
          let sum = 0;
          for (let i = 0; i < dataArray.length; i++) {
            const v = (dataArray[i] - 128) / 128;
            sum += v * v;
          }
          const rms = Math.sqrt(sum / dataArray.length);
          setAudioLevel(Math.min(100, Math.round(rms * 350)));
          analyserRafRef.current = requestAnimationFrame(tick);
        };
        tick();
      } catch {
        // Non-critical meter failure
      }
    },
    [stopAudioMeter]
  );

  const sendWs = useCallback((payload: Record<string, unknown>) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const startLocalMedia = useCallback(
    async (opts?: { videoDeviceId?: string; audioDeviceId?: string; audioOnly?: boolean }) => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Camera and microphone APIs are not supported in this browser.');
        return null;
      }

      setMediaError(null);
      const vidId = opts?.videoDeviceId ?? selectedVideoId;
      const audId = opts?.audioDeviceId ?? selectedAudioId;

      const audioConstraint: MediaTrackConstraints | boolean = audId
        ? { deviceId: { exact: audId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        : { echoCancellation: true, noiseSuppression: true, autoGainControl: true };

      const videoConstraint: MediaTrackConstraints | boolean = opts?.audioOnly
        ? false
        : vidId
        ? { deviceId: { exact: vidId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
        : { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: 'user' };

      let stream: MediaStream | null = null;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: audioConstraint,
          video: videoConstraint,
        });
      } catch (primaryErr) {
        // Graceful fallback to audio-only if camera is unavailable
        if (!opts?.audioOnly) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({
              audio: audioConstraint,
              video: false,
            });
            setVideoEnabled(false);
            setMediaError('Camera unavailable — joined with audio only. You can enable a camera or share screen.');
          } catch {
            const msg = primaryErr instanceof Error ? primaryErr.message : 'Permission denied';
            setMediaError(`Unable to access camera or microphone (${msg}). Check browser permissions.`);
            return null;
          }
        } else {
          const msg = primaryErr instanceof Error ? primaryErr.message : 'Permission denied';
          setMediaError(`Unable to access microphone (${msg}).`);
          return null;
        }
      }

      // Stop old tracks if switching devices
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((t) => t.stop());
      }

      // Preserve mute/video states
      stream.getAudioTracks().forEach((t) => {
        t.enabled = audioEnabledRef.current;
      });
      stream.getVideoTracks().forEach((t) => {
        t.enabled = videoEnabledRef.current;
      });

      localStreamRef.current = stream;
      setLocalStream(stream);
      startAudioMeter(stream);
      await refreshDevices();

      // Replace tracks on active RTCPeerConnection if already in call
      if (pcRef.current) {
        const senders = pcRef.current.getSenders();
        const newAudio = stream.getAudioTracks()[0];
        const newVideo = stream.getVideoTracks()[0];
        if (newAudio) {
          const audioSender = senders.find((s) => s.track?.kind === 'audio');
          if (audioSender) await audioSender.replaceTrack(newAudio);
          else pcRef.current.addTrack(newAudio, stream);
        }
        if (newVideo && !screenSharingRef.current) {
          const videoSender = senders.find((s) => s.track?.kind === 'video');
          if (videoSender) await videoSender.replaceTrack(newVideo);
          else pcRef.current.addTrack(newVideo, stream);
        }
      }

      return stream;
    },
    [refreshDevices, selectedAudioId, selectedVideoId, startAudioMeter]
  );

  const stopLocalMedia = useCallback(() => {
    stopAudioMeter();
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
      setLocalStream(null);
    }
  }, [stopAudioMeter]);

  const closePeerConnection = useCallback(() => {
    if (statsTimerRef.current !== null) {
      window.clearInterval(statsTimerRef.current);
      statsTimerRef.current = null;
    }
    prevBytesRef.current = null;
    pendingIceCandidatesRef.current = [];
    makingOfferRef.current = false;
    ignoreOfferRef.current = false;
    isSettingRemoteAnswerRef.current = false;

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onnegotiationneeded = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.oniceconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }
    setRemoteStream(null);
    setConnectionState('new');
    setQualityStats({
      rttMs: null,
      videoWidth: null,
      videoHeight: null,
      bitrateKbps: null,
      iceState: 'new',
    });
  }, []);

  const createPeerConnection = useCallback(() => {
    closePeerConnection();
    const pc = new RTCPeerConnection(RTC_CONFIG);
    pcRef.current = pc;

    const inboundStream = new MediaStream();

    // Attach local camera/mic tracks (or screen track if currently sharing)
    const activeLocal = localStreamRef.current;
    const activeScreenVideo = screenStreamRef.current?.getVideoTracks()[0];
    if (activeLocal) {
      for (const track of activeLocal.getTracks()) {
        if (track.kind === 'video' && activeScreenVideo) {
          pc.addTrack(activeScreenVideo, activeLocal);
        } else {
          pc.addTrack(track, activeLocal);
        }
      }
    } else {
      // Allow receive-only call even if user has no camera/mic hardware
      pc.addTransceiver('audio', { direction: 'recvonly' });
      pc.addTransceiver('video', { direction: 'recvonly' });
    }

    pc.ontrack = (event) => {
      if (event.streams && event.streams[0]) {
        setRemoteStream(event.streams[0]);
      } else {
        inboundStream.addTrack(event.track);
        setRemoteStream(new MediaStream(inboundStream.getTracks()));
      }
    };

    pc.onicecandidate = (event) => {
      if (event.candidate) {
        sendWs({
          type: 'rtc:signal',
          candidate: event.candidate.toJSON(),
        });
      }
    };

    pc.onnegotiationneeded = async () => {
      try {
        makingOfferRef.current = true;
        await pc.setLocalDescription();
        if (pc.localDescription) {
          sendWs({
            type: 'rtc:signal',
            description: {
              type: pc.localDescription.type,
              sdp: pc.localDescription.sdp,
            },
          });
        }
      } catch (err) {
        console.error('WebRTC negotiation error:', err);
      } finally {
        makingOfferRef.current = false;
      }
    };

    pc.onconnectionstatechange = () => {
      setConnectionState(pc.connectionState);
      if (pc.connectionState === 'failed') {
        pc.restartIce();
      }
    };

    pc.oniceconnectionstatechange = () => {
      setQualityStats((prev) => ({ ...prev, iceState: pc.iceConnectionState }));
      if (pc.iceConnectionState === 'failed') {
        pc.restartIce();
      }
    };

    // Real-time WebRTC telemetry from browser RTCPeerConnection.getStats()
    statsTimerRef.current = window.setInterval(async () => {
      if (!pcRef.current || pcRef.current.connectionState !== 'connected') return;
      try {
        const stats = await pcRef.current.getStats();
        let rttMs: number | null = null;
        let videoWidth: number | null = null;
        let videoHeight: number | null = null;
        let totalInboundBytes = 0;

        stats.forEach((report) => {
          if (report.type === 'candidate-pair' && report.state === 'succeeded' && typeof report.currentRoundTripTime === 'number') {
            rttMs = Math.round(report.currentRoundTripTime * 1000);
          }
          if (report.type === 'inbound-rtp' && report.kind === 'video') {
            if (typeof report.frameWidth === 'number') videoWidth = report.frameWidth;
            if (typeof report.frameHeight === 'number') videoHeight = report.frameHeight;
            if (typeof report.bytesReceived === 'number') totalInboundBytes = report.bytesReceived;
          }
        });

        let bitrateKbps: number | null = null;
        const now = Date.now();
        if (totalInboundBytes > 0 && prevBytesRef.current) {
          const deltaBytes = totalInboundBytes - prevBytesRef.current.bytes;
          const deltaSec = (now - prevBytesRef.current.ts) / 1000;
          if (deltaSec > 0 && deltaBytes >= 0) {
            bitrateKbps = Math.round((deltaBytes * 8) / deltaSec / 1000);
          }
        }
        if (totalInboundBytes > 0) {
          prevBytesRef.current = { bytes: totalInboundBytes, ts: now };
        }

        setQualityStats({
          rttMs,
          videoWidth,
          videoHeight,
          bitrateKbps,
          iceState: pcRef.current.iceConnectionState,
        });
      } catch {
        // Ignore transient getStats errors
      }
    }, 3000);

    return pc;
  }, [closePeerConnection, sendWs]);

  const handleSignalMessage = useCallback(
    async (description?: RTCSessionDescriptionInit, candidate?: RTCIceCandidateInit | null) => {
      const pc = pcRef.current || createPeerConnection();
      try {
        if (description) {
          const readyForOffer =
            !makingOfferRef.current &&
            (pc.signalingState === 'stable' || isSettingRemoteAnswerRef.current);
          const offerCollision = description.type === 'offer' && !readyForOffer;

          ignoreOfferRef.current = !isPoliteRef.current && offerCollision;
          if (ignoreOfferRef.current) {
            return;
          }

          isSettingRemoteAnswerRef.current = description.type === 'answer';
          await pc.setRemoteDescription(description);
          isSettingRemoteAnswerRef.current = false;

          // Flush queued ICE candidates
          while (pendingIceCandidatesRef.current.length > 0) {
            const queued = pendingIceCandidatesRef.current.shift();
            if (queued) {
              await pc.addIceCandidate(queued).catch(() => {});
            }
          }

          if (description.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              sendWs({
                type: 'rtc:signal',
                description: {
                  type: pc.localDescription.type,
                  sdp: pc.localDescription.sdp,
                },
              });
            }
          }
        } else if (candidate) {
          if (!pc.remoteDescription) {
            pendingIceCandidatesRef.current.push(candidate);
          } else {
            try {
              await pc.addIceCandidate(candidate);
            } catch (err) {
              if (!ignoreOfferRef.current) throw err;
            }
          }
        }
      } catch (err) {
        console.error('WebRTC signaling handling failed:', err);
      }
    },
    [createPeerConnection, sendWs]
  );

  const connectWebSocket = useCallback(
    (opts: JoinRoomOptions) => {
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
        wsRef.current = null;
      }

      setWsStatus(reconnectAttemptRef.current > 0 ? 'reconnecting' : 'connecting');
      const ws = new WebSocket(buildWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttemptRef.current = 0;
        setWsStatus('connected');
        setCallError(null);
        ws.send(
          JSON.stringify({
            type: 'room:join',
            roomCode: opts.roomCode.trim().toUpperCase(),
            displayName: opts.displayName.trim(),
            role: opts.role,
            pin: opts.pin?.trim() || undefined,
            doctorName: opts.doctorName,
            specialty: opts.specialty,
          })
        );

        if (pingTimerRef.current !== null) window.clearInterval(pingTimerRef.current);
        pingTimerRef.current = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping' }));
          }
        }, 25_000);
      };

      ws.onmessage = async (event) => {
        let data: Record<string, unknown>;
        try {
          data = JSON.parse(String(event.data));
        } catch {
          return;
        }

        const type = data.type as string;

        if (type === 'error') {
          const errMsg = String(data.message || 'Signaling error occurred.');
          setCallError(errMsg);
          if (data.code === 'INVALID_PIN' || data.code === 'ROOM_FULL') {
            intentionalCloseRef.current = true;
            setInCall(false);
            ws.close();
          }
          return;
        }

        if (type === 'room:joined') {
          const joinedCode = String(data.roomCode || opts.roomCode);
          const peerId = String(data.peerId || '');
          const polite = Boolean(data.isPolite);
          const list = (data.participants as RoomParticipantSummary[]) || [];
          const existingMsgs = (data.messages as RoomChatMessage[]) || [];
          const brief = (data.sharedClinicalBrief as SharedClinicalBrief | null) ?? null;

          isPoliteRef.current = polite;
          setLocalPeerId(peerId);
          setRoomCode(joinedCode);
          setRoomMeta({
            doctorName: String(data.doctorName || opts.doctorName || 'Healthcare Provider'),
            specialty: String(data.specialty || opts.specialty || 'General Consultation'),
            hasPin: Boolean(data.hasPin),
          });
          setParticipants(list);
          setMessages(existingMsgs);
          setSharedBrief(brief);
          setInCall(true);

          // Sync our current local mute/camera state right away
          sendWs({
            type: 'media:state',
            audioEnabled: audioEnabledRef.current,
            videoEnabled: videoEnabledRef.current,
            screenSharing: screenSharingRef.current,
          });

          // If another participant is already present, initialize RTCPeerConnection
          if (list.length >= 2) {
            createPeerConnection();
          }
          return;
        }

        if (type === 'peer:joined') {
          const list = (data.participants as RoomParticipantSummary[]) || [];
          setParticipants(list);
          // Peer 1 (impolite) creates RTCPeerConnection and triggers negotiationneeded -> sends offer
          createPeerConnection();
          return;
        }

        if (type === 'peer:left') {
          const list = (data.participants as RoomParticipantSummary[]) || [];
          setParticipants(list);
          closePeerConnection();
          return;
        }

        if (type === 'peer:media-state') {
          const targetPeerId = String(data.peerId || '');
          setParticipants((prev) =>
            prev.map((p) =>
              p.peerId === targetPeerId
                ? {
                    ...p,
                    audioEnabled: Boolean(data.audioEnabled),
                    videoEnabled: Boolean(data.videoEnabled),
                    screenSharing: Boolean(data.screenSharing),
                  }
                : p
            )
          );
          return;
        }

        if (type === 'rtc:signal') {
          await handleSignalMessage(
            data.description as RTCSessionDescriptionInit | undefined,
            data.candidate as RTCIceCandidateInit | null | undefined
          );
          return;
        }

        if (type === 'chat:message') {
          const incoming = data.message as RoomChatMessage;
          if (!incoming?.id) return;
          // Idempotent append by message ID
          setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [...prev, incoming]));
          return;
        }

        if (type === 'brief:updated') {
          setSharedBrief((data.brief as SharedClinicalBrief | null) ?? null);
        }
      };

      ws.onclose = () => {
        if (pingTimerRef.current !== null) {
          window.clearInterval(pingTimerRef.current);
          pingTimerRef.current = null;
        }
        if (intentionalCloseRef.current || !joinOptionsRef.current) {
          setWsStatus('disconnected');
          return;
        }

        // Auto-reconnect with exponential backoff
        const attempt = reconnectAttemptRef.current + 1;
        reconnectAttemptRef.current = attempt;
        if (attempt <= 5) {
          setWsStatus('reconnecting');
          const delay = Math.min(8000, 1000 * attempt);
          reconnectTimerRef.current = window.setTimeout(() => {
            if (joinOptionsRef.current && !intentionalCloseRef.current) {
              connectWebSocket(joinOptionsRef.current);
            }
          }, delay);
        } else {
          setWsStatus('disconnected');
          setCallError('Signaling connection lost. Please rejoin the consultation room.');
        }
      };

      ws.onerror = () => {
        // Error is followed by onclose which manages reconnection
      };
    },
    [closePeerConnection, createPeerConnection, handleSignalMessage, sendWs]
  );

  const joinRoom = useCallback(
    async (opts: JoinRoomOptions) => {
      setCallError(null);
      intentionalCloseRef.current = false;
      reconnectAttemptRef.current = 0;
      joinOptionsRef.current = opts;

      // Ensure local media is initialized before connecting if not yet active
      if (!localStreamRef.current) {
        await startLocalMedia();
      }

      connectWebSocket(opts);
    },
    [connectWebSocket, startLocalMedia]
  );

  const leaveRoom = useCallback(() => {
    intentionalCloseRef.current = true;
    joinOptionsRef.current = null;
    if (reconnectTimerRef.current !== null) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    if (pingTimerRef.current !== null) {
      window.clearInterval(pingTimerRef.current);
      pingTimerRef.current = null;
    }
    if (wsRef.current) {
      if (wsRef.current.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({ type: 'room:leave' }));
      }
      wsRef.current.onclose = null;
      wsRef.current.close();
      wsRef.current = null;
    }
    closePeerConnection();
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
      setScreenSharing(false);
    }
    setInCall(false);
    setWsStatus('disconnected');
    setParticipants([]);
    setMessages([]);
    setSharedBrief(null);
    setLocalPeerId(null);
  }, [closePeerConnection]);

  const toggleAudio = useCallback(() => {
    const next = !audioEnabledRef.current;
    setAudioEnabled(next);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    sendWs({
      type: 'media:state',
      audioEnabled: next,
      videoEnabled: videoEnabledRef.current,
      screenSharing: screenSharingRef.current,
    });
  }, [sendWs]);

  const toggleVideo = useCallback(() => {
    const next = !videoEnabledRef.current;
    setVideoEnabled(next);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((t) => {
        t.enabled = next;
      });
    }
    sendWs({
      type: 'media:state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: next,
      screenSharing: screenSharingRef.current,
    });
  }, [sendWs]);

  const stopScreenShare = useCallback(async () => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    setScreenSharing(false);

    const camTrack = localStreamRef.current?.getVideoTracks()[0];
    if (pcRef.current && camTrack) {
      const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(camTrack).catch(() => {});
      }
    }

    sendWs({
      type: 'media:state',
      audioEnabled: audioEnabledRef.current,
      videoEnabled: videoEnabledRef.current,
      screenSharing: false,
    });
  }, [sendWs]);

  const toggleScreenShare = useCallback(async () => {
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setCallError('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = displayStream;
      setScreenSharing(true);

      if (pcRef.current) {
        const videoSender = pcRef.current.getSenders().find((s) => s.track?.kind === 'video');
        if (videoSender) {
          await videoSender.replaceTrack(screenTrack);
        } else {
          pcRef.current.addTrack(screenTrack, displayStream);
        }
      }

      screenTrack.onended = () => {
        stopScreenShare();
      };

      sendWs({
        type: 'media:state',
        audioEnabled: audioEnabledRef.current,
        videoEnabled: videoEnabledRef.current,
        screenSharing: true,
      });
    } catch {
      // User cancelled screen picker
    }
  }, [sendWs, stopScreenShare]);

  const sendChatMessage = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      sendWs({ type: 'chat:send', id, text: trimmed });
    },
    [sendWs]
  );

  const shareClinicalBrief = useCallback(
    (brief: SharedClinicalBrief | null) => {
      sendWs({ type: 'brief:share', brief });
    },
    [sendWs]
  );

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      leaveRoom();
      stopLocalMedia();
    };
  }, [leaveRoom, stopLocalMedia]);

  const remoteParticipant = participants.find((p) => p.peerId !== localPeerId) || null;

  return {
    localStream,
    remoteStream,
    audioEnabled,
    videoEnabled,
    screenSharing,
    mediaError,
    audioLevel,
    videoDevices,
    audioDevices,
    selectedVideoId,
    selectedAudioId,
    setSelectedVideoId,
    setSelectedAudioId,
    wsStatus,
    inCall,
    roomCode,
    roomMeta,
    localPeerId,
    participants,
    remoteParticipant,
    messages,
    sharedBrief,
    callError,
    setCallError,
    connectionState,
    qualityStats,
    startLocalMedia,
    stopLocalMedia,
    joinRoom,
    leaveRoom,
    toggleAudio,
    toggleVideo,
    toggleScreenShare,
    sendChatMessage,
    shareClinicalBrief,
  };
}
