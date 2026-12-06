import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  ClipboardList,
  Copy,
  FileText,
  Link2,
  Lock,
  MessageSquare,
  Mic,
  MicOff,
  MonitorUp,
  PhoneCall,
  PhoneOff,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  UserCheck,
  Users,
  Video,
  VideoOff,
  Wifi,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import {
  useWebRTC,
  type SharedClinicalBrief,
  type TelehealthRole,
} from '../hooks/useWebRTC';
import {
  listAppointments,
  listHealthMetrics,
  logAuditEvent,
  saveMedicalRecord,
} from '../lib/firestore';
import type { AppointmentItem, HealthMetricItem, PageRoute } from '../types/medical';

export interface VideoConsultationLaunchContext {
  roomCode?: string;
  role?: TelehealthRole;
  doctorName?: string;
  specialty?: string;
}

interface VideoConsultationPageProps {
  onNavigate?: (route: PageRoute) => void;
  launchContext?: VideoConsultationLaunchContext | null;
  isGuestProvider?: boolean;
}

interface RoomLookupResult {
  exists: boolean;
  roomCode: string;
  hasPin: boolean;
  doctorName?: string;
  specialty?: string;
  participantCount: number;
  isFull: boolean;
}

const METRIC_LABELS: Record<HealthMetricItem['metricType'], string> = {
  blood_pressure: 'Blood Pressure',
  heart_rate: 'Heart Rate',
  blood_glucose: 'Blood Glucose',
  weight: 'Weight',
  bmi: 'BMI',
  oxygen_saturation: 'SpO2',
};

function formatDuration(totalSeconds: number): string {
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  return hrs > 0 ? `${String(hrs).padStart(2, '0')}:${mm}:${ss}` : `${mm}:${ss}`;
}

export const VideoConsultationPage: React.FC<VideoConsultationPageProps> = ({
  onNavigate,
  launchContext,
  isGuestProvider = false,
}) => {
  const { user, profile } = useAuth();
  const rtc = useWebRTC();

  const [lobbyTab, setLobbyTab] = useState<'create' | 'join'>(
    launchContext?.roomCode ? 'join' : 'create'
  );
  const [role, setRole] = useState<TelehealthRole>(
    launchContext?.role || (isGuestProvider ? 'provider' : 'patient')
  );
  const [displayName, setDisplayName] = useState(
    isGuestProvider
      ? 'Dr. Healthcare Provider'
      : profile?.fullName || user?.displayName || 'Patient'
  );
  const [doctorLabel, setDoctorLabel] = useState(
    launchContext?.doctorName || 'Attending Physician'
  );
  const [specialtyLabel, setSpecialtyLabel] = useState(
    launchContext?.specialty || 'General Medicine'
  );
  const [optionalPin, setOptionalPin] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState(launchContext?.roomCode || '');
  const [joinPinInput, setJoinPinInput] = useState('');
  const [roomLookup, setRoomLookup] = useState<RoomLookupResult | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [createdRoomInfo, setCreatedRoomInfo] = useState<{
    roomCode: string;
    hasPin: boolean;
    pinPlain: string;
  } | null>(null);

  const [appointments, setAppointments] = useState<AppointmentItem[]>([]);
  const [metrics, setMetrics] = useState<HealthMetricItem[]>([]);
  const [copiedKey, setCopiedKey] = useState<'code' | 'link' | null>(null);

  // In-call UI state
  const [sideTab, setSideTab] = useState<'chat' | 'brief' | 'notes'>('chat');
  const [showSidePanel, setShowSidePanel] = useState(true);
  const [chatInput, setChatInput] = useState('');
  const [reasonForVisit, setReasonForVisit] = useState('');
  const [visitNotes, setVisitNotes] = useState('');
  const [savingNotes, setSavingNotes] = useState(false);
  const [notesSavedMsg, setNotesSavedMsg] = useState<string | null>(null);
  const [mirrorLocal, setMirrorLocal] = useState(true);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);

  const localLobbyVideoRef = useRef<HTMLVideoElement | null>(null);
  const localCallVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const chatBottomRef = useRef<HTMLDivElement | null>(null);

  // Keep display name synced when profile loads (unless guest provider)
  useEffect(() => {
    if (!isGuestProvider && (profile?.fullName || user?.displayName)) {
      setDisplayName(profile?.fullName || user?.displayName || 'Patient');
    }
  }, [isGuestProvider, profile?.fullName, user?.displayName]);

  // Sync launchContext changes (e.g. launching from Dashboard or Appointments)
  useEffect(() => {
    if (!launchContext) return;
    if (launchContext.roomCode) {
      setJoinCodeInput(launchContext.roomCode.toUpperCase());
      setLobbyTab('join');
    }
    if (launchContext.role) setRole(launchContext.role);
    if (launchContext.doctorName) setDoctorLabel(launchContext.doctorName);
    if (launchContext.specialty) setSpecialtyLabel(launchContext.specialty);
  }, [launchContext]);

  // Load signed-in patient's appointments & vitals for quick launch + opt-in clinical brief
  useEffect(() => {
    if (!user || isGuestProvider) return;
    let active = true;
    Promise.all([listAppointments(user.uid), listHealthMetrics(user.uid)])
      .then(([apts, mets]) => {
        if (!active) return;
        setAppointments(apts.filter((a) => a.status === 'scheduled'));
        setMetrics(mets);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, [isGuestProvider, user]);

  // Initialize pre-call camera & mic preview once on mount
  const mediaInitRef = useRef(false);
  useEffect(() => {
    if (mediaInitRef.current) return;
    mediaInitRef.current = true;
    rtc.startLocalMedia();
  }, [rtc]);

  // Attach localStream to whichever video element is active (lobby vs in-call PiP)
  useEffect(() => {
    const stream = rtc.localStream;
    if (localLobbyVideoRef.current) {
      localLobbyVideoRef.current.srcObject = stream;
    }
    if (localCallVideoRef.current) {
      localCallVideoRef.current.srcObject = stream;
    }
  }, [rtc.localStream, rtc.inCall]);

  // Attach remoteStream when received
  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = rtc.remoteStream;
    }
  }, [rtc.remoteStream, rtc.inCall]);

  // Auto-scroll chat messages
  useEffect(() => {
    chatBottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [rtc.messages.length]);

  // Live call duration timer
  useEffect(() => {
    if (!rtc.inCall) {
      setElapsedSeconds(0);
      return;
    }
    const timer = window.setInterval(() => {
      setElapsedSeconds((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [rtc.inCall]);

  // Look up room metadata when joinCodeInput looks complete
  const lookupRoom = useCallback(async (code: string) => {
    const cleaned = code.trim().toUpperCase();
    if (cleaned.length < 6) {
      setRoomLookup(null);
      return;
    }
    try {
      const res = await fetch(`/api/telehealth/rooms/${encodeURIComponent(cleaned)}`);
      if (!res.ok) {
        setRoomLookup(null);
        return;
      }
      const data = (await res.json()) as RoomLookupResult;
      setRoomLookup(data);
    } catch {
      setRoomLookup(null);
    }
  }, []);

  useEffect(() => {
    if (lobbyTab !== 'join') return;
    const t = window.setTimeout(() => {
      lookupRoom(joinCodeInput);
    }, 350);
    return () => window.clearTimeout(t);
  }, [joinCodeInput, lobbyTab, lookupRoom]);

  const buildInviteLink = (code: string, inviteRole: TelehealthRole = 'provider'): string => {
    const url = new URL(window.location.origin + window.location.pathname);
    url.searchParams.set('videoRoom', code);
    url.searchParams.set('role', inviteRole);
    return url.toString();
  };

  const copyToClipboard = async (text: string, key: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2200);
    } catch {
      // Fallback: ignore if clipboard API blocked in frame
    }
  };

  const handleCreateRoom = async (
    overrides?: { doctorName?: string; specialty?: string; appointmentId?: string; autoJoin?: boolean }
  ) => {
    setCreatingRoom(true);
    rtc.setCallError(null);
    try {
      const res = await fetch('/api/telehealth/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          doctorName: overrides?.doctorName || doctorLabel,
          specialty: overrides?.specialty || specialtyLabel,
          appointmentId: overrides?.appointmentId,
          pin: optionalPin.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Could not create consultation room.');
      }

      const info = {
        roomCode: String(json.roomCode),
        hasPin: Boolean(json.hasPin),
        pinPlain: optionalPin.trim(),
      };
      setCreatedRoomInfo(info);
      setJoinCodeInput(info.roomCode);

      if (user && !isGuestProvider) {
        logAuditEvent(
          'video_consultation_room_created',
          'telehealth',
          'success',
          `Created consultation room ${info.roomCode}`
        );
      }

      if (overrides?.autoJoin) {
        await rtc.joinRoom({
          roomCode: info.roomCode,
          displayName: displayName.trim() || 'Patient',
          role,
          pin: info.pinPlain || undefined,
          doctorName: overrides.doctorName || doctorLabel,
          specialty: overrides.specialty || specialtyLabel,
        });
      }
    } catch (err) {
      rtc.setCallError(err instanceof Error ? err.message : 'Unable to create consultation room.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleJoinRoom = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const cleanedCode = (
      lobbyTab === 'create' && createdRoomInfo ? createdRoomInfo.roomCode : joinCodeInput
    )
      .trim()
      .toUpperCase();

    if (!cleanedCode || cleanedCode.length < 6) {
      rtc.setCallError('Please enter a valid consultation room code.');
      return;
    }

    const pinToUse =
      lobbyTab === 'create' && createdRoomInfo ? createdRoomInfo.pinPlain : joinPinInput.trim();

    if (user && !isGuestProvider) {
      logAuditEvent(
        'video_consultation_joined',
        'telehealth',
        'success',
        `Joined consultation room ${cleanedCode} as ${role}`
      );
    }

    await rtc.joinRoom({
      roomCode: cleanedCode,
      displayName: displayName.trim() || (role === 'provider' ? 'Healthcare Provider' : 'Patient'),
      role,
      pin: pinToUse || undefined,
      doctorName: roomLookup?.doctorName || doctorLabel,
      specialty: roomLookup?.specialty || specialtyLabel,
    });
  };

  const handleEndCall = () => {
    if (user && !isGuestProvider && rtc.roomCode) {
      logAuditEvent(
        'video_consultation_ended',
        'telehealth',
        'success',
        `Ended consultation room ${rtc.roomCode} (${formatDuration(elapsedSeconds)})`
      );
    }
    rtc.leaveRoom();
  };

  const latestVitalsSummary = useMemo(() => {
    const seen = new Set<string>();
    const result: Array<{ label: string; value: string; recordedAt: string }> = [];
    for (const m of metrics) {
      if (seen.has(m.metricType)) continue;
      seen.add(m.metricType);
      const val =
        m.metricType === 'blood_pressure' && m.valueSecondary
          ? `${m.valuePrimary}/${m.valueSecondary} ${m.unit}`
          : `${m.valuePrimary} ${m.unit}`;
      result.push({
        label: METRIC_LABELS[m.metricType] || m.metricType,
        value: val,
        recordedAt: m.recordedAt,
      });
    }
    return result;
  }, [metrics]);

  const handleShareBrief = () => {
    const brief: SharedClinicalBrief = {
      patientName: profile?.fullName || displayName || 'Patient',
      age: profile?.age,
      bloodGroup: profile?.bloodGroup,
      knownAllergies: profile?.knownAllergies,
      existingConditions: profile?.existingConditions,
      currentMedications: profile?.currentMedications,
      latestVitals: latestVitalsSummary,
      reasonForVisit: reasonForVisit.trim() || undefined,
      sharedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };
    rtc.shareClinicalBrief(brief);
    if (user && !isGuestProvider) {
      logAuditEvent(
        'shared_clinical_brief',
        'telehealth',
        'success',
        `Patient shared clinical summary in room ${rtc.roomCode}`
      );
    }
  };

  const handleSaveNotesToRecords = async () => {
    if (!user || isGuestProvider) return;
    if (!user.emailVerified) {
      setNotesSavedMsg('Please verify your email address before saving health records.');
      return;
    }
    if (!visitNotes.trim()) {
      setNotesSavedMsg('Enter consultation notes before saving.');
      return;
    }
    setSavingNotes(true);
    setNotesSavedMsg(null);
    try {
      const providerTitle =
        rtc.remoteParticipant?.role === 'provider'
          ? rtc.remoteParticipant.displayName
          : rtc.roomMeta.doctorName;
      await saveMedicalRecord(user.uid, {
        title: `Video Consultation — ${providerTitle} (${rtc.roomMeta.specialty})`,
        recordType: 'doctor_note',
        category: rtc.roomMeta.specialty || 'Telehealth Consultation',
        providerName: providerTitle,
        recordDate: new Date().toISOString().slice(0, 10),
        notes: `Room: ${rtc.roomCode} · Duration: ${formatDuration(elapsedSeconds)}\n\n${visitNotes.trim()}`,
      });
      setNotesSavedMsg('Saved to My Health Records under Doctor Notes.');
    } catch (err) {
      setNotesSavedMsg(err instanceof Error ? err.message : 'Unable to save consultation notes.');
    } finally {
      setSavingNotes(false);
    }
  };

  const handleSendChat = (e: React.FormEvent) => {
    e.preventDefault();
    if (!chatInput.trim()) return;
    rtc.sendChatMessage(chatInput);
    setChatInput('');
  };

  const activeConnectionLabel = useMemo(() => {
    if (rtc.wsStatus === 'reconnecting') return 'Reconnecting signaling...';
    if (!rtc.remoteParticipant) return 'Waiting for participant to join';
    if (rtc.connectionState === 'connected') {
      return rtc.qualityStats.rttMs !== null
        ? `Encrypted P2P · ${rtc.qualityStats.rttMs} ms`
        : 'Encrypted P2P Connected';
    }
    if (rtc.connectionState === 'connecting' || rtc.connectionState === 'new') {
      return 'Establishing encrypted WebRTC media...';
    }
    if (rtc.connectionState === 'disconnected') return 'Connection interrupted — recovering...';
    if (rtc.connectionState === 'failed') return 'Re-establishing ICE connection...';
    return 'In Consultation';
  }, [rtc.connectionState, rtc.qualityStats.rttMs, rtc.remoteParticipant, rtc.wsStatus]);

  // =========================================================================
  // VIEW 1: LIVE WEBRTC CONSULTATION ROOM
  // =========================================================================
  if (rtc.inCall) {
    const inviteUrl = buildInviteLink(rtc.roomCode, role === 'patient' ? 'provider' : 'patient');

    return (
      <div className="space-y-4">
        {/* Session Header Bar */}
        <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  rtc.connectionState === 'connected'
                    ? 'bg-emerald-500'
                    : rtc.remoteParticipant
                    ? 'bg-amber-500 animate-pulse'
                    : 'bg-cyan-500 animate-pulse'
                }`}
              />
              <span className="font-mono text-sm font-bold text-[#0B1F3A] tracking-wide">
                {rtc.roomCode}
              </span>
            </div>

            <span className="text-slate-300 hidden sm:inline" aria-hidden="true">|</span>

            <span className="text-xs font-medium text-slate-700 truncate">
              {rtc.roomMeta.specialty} · {activeConnectionLabel}
            </span>

            {rtc.qualityStats.videoWidth && rtc.qualityStats.videoHeight && (
              <span className="hidden xl:inline text-[11px] font-mono text-slate-500">
                {rtc.qualityStats.videoWidth}×{rtc.qualityStats.videoHeight}
                {rtc.qualityStats.bitrateKbps ? ` · ${rtc.qualityStats.bitrateKbps} kbps` : ''}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="px-2.5 py-1 text-xs font-mono tabular-nums font-semibold text-slate-700 bg-slate-100 rounded-lg">
              {formatDuration(elapsedSeconds)}
            </span>

            <button
              type="button"
              onClick={() => copyToClipboard(inviteUrl, 'link')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded-lg transition-colors whitespace-nowrap"
            >
              {copiedKey === 'link' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  Invite Copied
                </>
              ) : (
                <>
                  <Link2 className="w-3.5 h-3.5 text-[#0891B2]" />
                  Copy Invite Link
                </>
              )}
            </button>

            {onNavigate && !isGuestProvider && (
              <button
                type="button"
                onClick={() => {
                  handleEndCall();
                  onNavigate('emergency');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg whitespace-nowrap"
              >
                <PhoneCall className="w-3.5 h-3.5" />
                112
              </button>
            )}
          </div>
        </div>

        {(rtc.callError || rtc.mediaError) && (
          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-950 flex items-center justify-between gap-2">
            <span>{rtc.callError || rtc.mediaError}</span>
          </div>
        )}

        {/* Main Video Stage + Collapsible Side Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          <div
            className={`${
              showSidePanel ? 'lg:col-span-8' : 'lg:col-span-12'
            } flex flex-col bg-[#091526] rounded-2xl overflow-hidden border border-slate-800 relative min-h-[460px] lg:min-h-[580px]`}
          >
            {/* Remote Video Layer */}
            <div className="relative flex-1 flex items-center justify-center overflow-hidden">
              <video
                ref={remoteVideoRef}
                autoPlay
                playsInline
                className={`w-full h-full object-cover ${
                  rtc.remoteStream && rtc.remoteParticipant ? 'block' : 'hidden'
                }`}
              />

              {/* Waiting / Remote Camera Off Overlay */}
              {!rtc.remoteParticipant ? (
                <div className="max-w-md mx-auto p-6 text-center space-y-4">
                  <div className="w-14 h-14 rounded-2xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center mx-auto">
                    <Users className="w-7 h-7 text-cyan-300" />
                  </div>
                  <div className="space-y-1.5">
                    <h3 className="text-lg font-semibold text-white">
                      Waiting for {role === 'patient' ? 'Healthcare Provider' : 'Patient'} to Join
                    </h3>
                    <p className="text-xs text-slate-300 leading-relaxed">
                      Share the secure room code or direct invite link below. Peer-to-peer DTLS-SRTP encrypted video connects automatically the moment the other participant joins.
                    </p>
                  </div>

                  <div className="bg-white/5 border border-white/10 rounded-xl p-4 space-y-3 text-left">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <p className="text-[11px] text-slate-400">Consultation Room Code</p>
                        <p className="text-base font-mono font-bold text-cyan-200 tracking-wider">
                          {rtc.roomCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(rtc.roomCode, 'code')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-white/10 hover:bg-white/20 rounded-lg"
                      >
                        {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        {copiedKey === 'code' ? 'Copied' : 'Copy Code'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(inviteUrl, 'link')}
                      className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-cyan-300 hover:bg-cyan-200 rounded-lg transition-colors"
                    >
                      {copiedKey === 'link' ? <Check className="w-4 h-4" /> : <Link2 className="w-4 h-4" />}
                      {copiedKey === 'link'
                        ? 'Invite Link Copied to Clipboard'
                        : `Copy ${role === 'patient' ? 'Provider' : 'Patient'} Invite Link`}
                    </button>
                    <p className="text-[11px] text-slate-400 text-center">
                      Testing solo? Open the copied invite link in a second browser window or phone to connect live over WebRTC.
                    </p>
                  </div>
                </div>
              ) : !rtc.remoteParticipant.videoEnabled && !rtc.remoteParticipant.screenSharing ? (
                <div className="text-center p-6 space-y-2">
                  <div className="w-16 h-16 rounded-full bg-slate-800 border border-slate-700 text-cyan-300 flex items-center justify-center text-lg font-bold mx-auto">
                    {rtc.remoteParticipant.displayName.slice(0, 2).toUpperCase()}
                  </div>
                  <p className="text-sm font-semibold text-white">
                    {rtc.remoteParticipant.displayName}
                  </p>
                  <p className="text-xs text-slate-400">Camera turned off · Audio active</p>
                </div>
              ) : !rtc.remoteStream ? (
                <div className="text-center p-6 space-y-2">
                  <RefreshCw className="w-7 h-7 text-cyan-300 animate-spin mx-auto" />
                  <p className="text-sm font-medium text-white">
                    Negotiating encrypted peer-to-peer video with {rtc.remoteParticipant.displayName}...
                  </p>
                </div>
              ) : null}

              {/* Remote Participant Status Nameplate */}
              {rtc.remoteParticipant && (
                <div className="absolute top-3 left-3 flex items-center gap-2 px-3 py-1.5 rounded-lg bg-slate-950/75 border border-white/10 text-xs text-white backdrop-blur-xs">
                  <span className="font-semibold">{rtc.remoteParticipant.displayName}</span>
                  <span className="text-[10px] uppercase tracking-wider text-cyan-300 font-semibold">
                    {rtc.remoteParticipant.role}
                  </span>
                  {!rtc.remoteParticipant.audioEnabled && (
                    <MicOff className="w-3.5 h-3.5 text-red-400" aria-label="Remote muted" />
                  )}
                  {rtc.remoteParticipant.screenSharing && (
                    <span className="text-[10px] text-emerald-300 font-medium">Sharing Screen</span>
                  )}
                </div>
              )}

              {/* Encryption & P2P Indicator */}
              <div className="absolute top-3 right-3 hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-950/70 border border-white/10 text-[11px] text-slate-200 backdrop-blur-xs">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
                <span>DTLS-SRTP P2P</span>
              </div>

              {/* Floating Local Picture-in-Picture Self View */}
              <div className="absolute bottom-20 right-4 w-36 sm:w-48 aspect-video rounded-xl overflow-hidden bg-slate-900 border border-white/20 shadow-lg">
                <video
                  ref={localCallVideoRef}
                  autoPlay
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${
                    rtc.localStream && rtc.videoEnabled ? 'block' : 'hidden'
                  } ${mirrorLocal && !rtc.screenSharing ? '-scale-x-100' : ''}`}
                />
                {(!rtc.localStream || !rtc.videoEnabled) && (
                  <div className="w-full h-full flex flex-col items-center justify-center bg-slate-900 text-slate-400 text-[11px] gap-1">
                    <VideoOff className="w-4 h-4" />
                    <span>Camera Off</span>
                  </div>
                )}
                <div className="absolute bottom-1.5 left-1.5 right-1.5 flex items-center justify-between gap-1">
                  <span className="px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] text-white truncate">
                    You ({role === 'provider' ? 'Provider' : 'Patient'})
                  </span>
                  <button
                    type="button"
                    onClick={() => setMirrorLocal((m) => !m)}
                    className="px-1.5 py-0.5 rounded bg-slate-950/75 text-[10px] text-slate-300 hover:text-white"
                    title="Toggle mirror preview"
                  >
                    Flip
                  </button>
                </div>
              </div>
            </div>

            {/* Bottom Call Control Dock */}
            <div className="px-4 py-3.5 bg-[#07101E] border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="hidden sm:flex items-center gap-2 text-xs text-slate-400">
                <Wifi className="w-4 h-4 text-cyan-400" />
                <span>
                  {rtc.participants.length} of 2 in room
                </span>
              </div>

              <div className="flex items-center justify-center gap-2.5 mx-auto sm:mx-0">
                <button
                  type="button"
                  onClick={rtc.toggleAudio}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    rtc.audioEnabled
                      ? 'bg-slate-800 hover:bg-slate-700 text-white'
                      : 'bg-red-600 hover:bg-red-700 text-white'
                  }`}
                  aria-label={rtc.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
                >
                  {rtc.audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span className="hidden md:inline">{rtc.audioEnabled ? 'Mute' : 'Unmute'}</span>
                </button>

                <button
                  type="button"
                  onClick={rtc.toggleVideo}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    rtc.videoEnabled
                      ? 'bg-slate-800 hover:bg-slate-700 text-white'
                      : 'bg-red-600 hover:bg-red-700 text-white'
                  }`}
                  aria-label={rtc.videoEnabled ? 'Turn camera off' : 'Turn camera on'}
                >
                  {rtc.videoEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
                  <span className="hidden md:inline">{rtc.videoEnabled ? 'Camera' : 'Cam Off'}</span>
                </button>

                <button
                  type="button"
                  onClick={rtc.toggleScreenShare}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    rtc.screenSharing
                      ? 'bg-cyan-600 hover:bg-cyan-700 text-white'
                      : 'bg-slate-800 hover:bg-slate-700 text-white'
                  }`}
                  aria-label="Share screen"
                >
                  <MonitorUp className="w-4 h-4" />
                  <span className="hidden md:inline">
                    {rtc.screenSharing ? 'Stop Share' : 'Share Report'}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowSidePanel((s) => !s)}
                  className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-colors ${
                    showSidePanel
                      ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/30'
                      : 'bg-slate-800 hover:bg-slate-700 text-white'
                  }`}
                >
                  <MessageSquare className="w-4 h-4" />
                  <span className="hidden md:inline">Panel</span>
                </button>

                <button
                  type="button"
                  onClick={handleEndCall}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-semibold bg-red-600 hover:bg-red-700 text-white transition-colors"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End Call</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Clinical Side Panel: Chat / Opt-In Health Brief / Visit Notes */}
          {showSidePanel && (
            <div className="lg:col-span-4 bg-white border border-slate-200 rounded-2xl flex flex-col overflow-hidden min-h-[460px] lg:max-h-[600px]">
              {/* Side Panel Tabs */}
              <div className="grid grid-cols-3 border-b border-slate-200 bg-slate-50 p-1 gap-1">
                <button
                  type="button"
                  onClick={() => setSideTab('chat')}
                  className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    sideTab === 'chat'
                      ? 'bg-white text-[#0B1F3A] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <MessageSquare className="w-3.5 h-3.5" />
                  Chat
                  {rtc.messages.length > 0 && (
                    <span className="text-[10px] font-mono text-[#0E7490]">
                      ({rtc.messages.length})
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('brief')}
                  className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    sideTab === 'brief'
                      ? 'bg-white text-[#0B1F3A] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <ClipboardList className="w-3.5 h-3.5" />
                  Health Brief
                </button>
                <button
                  type="button"
                  onClick={() => setSideTab('notes')}
                  className={`flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg transition-colors ${
                    sideTab === 'notes'
                      ? 'bg-white text-[#0B1F3A] shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <FileText className="w-3.5 h-3.5" />
                  Notes
                </button>
              </div>

              {/* TAB A: Live In-Call Chat */}
              {sideTab === 'chat' && (
                <div className="flex-1 flex flex-col min-h-0">
                  <div className="flex-1 overflow-y-auto p-4 space-y-3">
                    {rtc.messages.length === 0 ? (
                      <div className="py-10 text-center text-xs text-slate-500">
                        <MessageSquare className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                        <p className="font-medium text-slate-700">Live Consultation Chat</p>
                        <p className="mt-1">
                          Messages are synchronized live between patient and provider and cleared automatically when the consultation ends.
                        </p>
                      </div>
                    ) : (
                      rtc.messages.map((m) => {
                        const isMine = m.senderPeerId === rtc.localPeerId;
                        return (
                          <div
                            key={m.id}
                            className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                          >
                            <div className="flex items-center gap-1.5 text-[10px] text-slate-500 mb-0.5 px-1">
                              <span className="font-semibold text-slate-700">{m.senderName}</span>
                              <span>·</span>
                              <span className="uppercase">{m.senderRole}</span>
                            </div>
                            <div
                              className={`max-w-[85%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                                isMine
                                  ? 'bg-[#0B1F3A] text-white'
                                  : 'bg-slate-100 text-slate-900 border border-slate-200'
                              }`}
                            >
                              {m.text}
                            </div>
                          </div>
                        );
                      })
                    )}
                    <div ref={chatBottomRef} />
                  </div>

                  <form
                    onSubmit={handleSendChat}
                    className="p-3 border-t border-slate-200 flex items-center gap-2"
                  >
                    <input
                      type="text"
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      placeholder="Type a message..."
                      maxLength={1000}
                      className="flex-1 px-3 py-2 text-xs border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-cyan-600/30"
                    />
                    <button
                      type="submit"
                      disabled={!chatInput.trim()}
                      className="p-2 bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-40 text-white rounded-lg"
                      aria-label="Send chat message"
                    >
                      <Send className="w-4 h-4" />
                    </button>
                  </form>
                </div>
              )}

              {/* TAB B: Opt-In Patient Clinical Health Brief */}
              {sideTab === 'brief' && (
                <div className="flex-1 overflow-y-auto p-4 space-y-4 text-xs">
                  {role === 'patient' && !isGuestProvider ? (
                    <>
                      <div className="p-3 rounded-lg bg-sky-50 border border-sky-200 text-sky-950">
                        <p className="font-semibold">Patient-Controlled Clinical Summary</p>
                        <p className="text-sky-900 mt-0.5 leading-relaxed">
                          Your health profile is private by default. Click below to share a live summary with your provider during this session — you can revoke it anytime.
                        </p>
                      </div>

                      <div>
                        <label
                          htmlFor="visit-reason"
                          className="block font-medium text-slate-700 mb-1"
                        >
                          Primary Reason for Visit (optional)
                        </label>
                        <textarea
                          id="visit-reason"
                          rows={2}
                          value={reasonForVisit}
                          onChange={(e) => setReasonForVisit(e.target.value)}
                          placeholder="e.g., Follow-up on blood pressure readings and persistent cough..."
                          className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                        />
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 space-y-2">
                        <p className="font-semibold text-slate-900">Summary Preview</p>
                        <p className="text-slate-700">
                          <span className="text-slate-500">Patient:</span>{' '}
                          {profile?.fullName || displayName}
                          {profile?.age ? ` · Age ${profile.age}` : ''}
                          {profile?.bloodGroup ? ` · Blood Group ${profile.bloodGroup}` : ''}
                        </p>
                        <p className="text-slate-700">
                          <span className="text-slate-500">Allergies:</span>{' '}
                          {profile?.knownAllergies || 'None recorded'}
                        </p>
                        <p className="text-slate-700">
                          <span className="text-slate-500">Existing Conditions:</span>{' '}
                          {profile?.existingConditions || 'None recorded'}
                        </p>
                        <p className="text-slate-700">
                          <span className="text-slate-500">Current Medications:</span>{' '}
                          {profile?.currentMedications || 'None recorded'}
                        </p>
                        {latestVitalsSummary.length > 0 && (
                          <div className="pt-1 border-t border-slate-200">
                            <p className="text-slate-500 mb-1">Latest Recorded Vitals:</p>
                            <div className="grid grid-cols-2 gap-1.5">
                              {latestVitalsSummary.map((v) => (
                                <div key={v.label} className="bg-white border border-slate-200 rounded-md px-2 py-1">
                                  <p className="text-[10px] text-slate-500">{v.label}</p>
                                  <p className="font-mono font-semibold text-slate-900">{v.value}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={handleShareBrief}
                          className="flex-1 py-2 px-3 bg-[#0891B2] hover:bg-[#0E7490] text-white font-semibold rounded-lg"
                        >
                          {rtc.sharedBrief ? 'Update Shared Brief' : 'Share Health Brief'}
                        </button>
                        {rtc.sharedBrief && (
                          <button
                            type="button"
                            onClick={() => rtc.shareClinicalBrief(null)}
                            className="py-2 px-3 bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold rounded-lg"
                          >
                            Revoke
                          </button>
                        )}
                      </div>

                      {rtc.sharedBrief && (
                        <p className="text-[11px] text-emerald-700 flex items-center gap-1.5">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          Shared with provider at {rtc.sharedBrief.sharedAt} (auto-clears on call end)
                        </p>
                      )}
                    </>
                  ) : rtc.sharedBrief ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-[#0B1F3A]">
                          Patient Shared Clinical Brief
                        </span>
                        <span className="text-[11px] font-mono text-slate-400">
                          {rtc.sharedBrief.sharedAt}
                        </span>
                      </div>

                      <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 space-y-2.5">
                        <div>
                          <p className="text-[11px] text-slate-500">Patient</p>
                          <p className="font-semibold text-slate-950 text-sm">
                            {rtc.sharedBrief.patientName}
                            {rtc.sharedBrief.age ? `, ${rtc.sharedBrief.age} yrs` : ''}
                            {rtc.sharedBrief.bloodGroup ? ` · ${rtc.sharedBrief.bloodGroup}` : ''}
                          </p>
                        </div>

                        {rtc.sharedBrief.reasonForVisit && (
                          <div>
                            <p className="text-[11px] text-slate-500">Reason for Visit</p>
                            <p className="text-slate-800">{rtc.sharedBrief.reasonForVisit}</p>
                          </div>
                        )}

                        <div>
                          <p className="text-[11px] text-slate-500">Known Allergies</p>
                          <p className="text-slate-800">
                            {rtc.sharedBrief.knownAllergies || 'None reported'}
                          </p>
                        </div>

                        <div>
                          <p className="text-[11px] text-slate-500">Existing Conditions</p>
                          <p className="text-slate-800">
                            {rtc.sharedBrief.existingConditions || 'None reported'}
                          </p>
                        </div>

                        <div>
                          <p className="text-[11px] text-slate-500">Current Medications</p>
                          <p className="text-slate-800">
                            {rtc.sharedBrief.currentMedications || 'None reported'}
                          </p>
                        </div>

                        {rtc.sharedBrief.latestVitals && rtc.sharedBrief.latestVitals.length > 0 && (
                          <div className="pt-2 border-t border-slate-200">
                            <p className="text-[11px] text-slate-500 mb-1.5">
                              Patient-Logged Vitals
                            </p>
                            <div className="grid grid-cols-2 gap-2">
                              {rtc.sharedBrief.latestVitals.map((v) => (
                                <div key={v.label} className="bg-white border border-slate-200 rounded-lg p-2">
                                  <p className="text-[10px] text-slate-500">{v.label}</p>
                                  <p className="font-mono font-bold text-slate-900">{v.value}</p>
                                  <p className="text-[10px] text-slate-400">{v.recordedAt}</p>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    </div>
                  ) : (
                    <div className="py-10 text-center text-slate-500 space-y-1">
                      <ClipboardList className="w-7 h-7 text-slate-300 mx-auto mb-2" />
                      <p className="font-medium text-slate-700">No Clinical Brief Shared Yet</p>
                      <p>
                        The patient can optionally share their allergies, medications, and latest vitals from their panel during this call.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* TAB C: Consultation Visit Notes */}
              {sideTab === 'notes' && (
                <div className="flex-1 flex flex-col p-4 space-y-3 text-xs">
                  <p className="text-slate-600 leading-relaxed">
                    Capture key guidance, follow-up tests, or medication questions discussed during this consultation.
                  </p>
                  <textarea
                    value={visitNotes}
                    onChange={(e) => setVisitNotes(e.target.value)}
                    placeholder="Write consultation summary, doctor instructions, follow-up date..."
                    className="flex-1 w-full p-3 text-xs border border-slate-300 rounded-xl resize-none focus:outline-none focus:ring-2 focus:ring-cyan-600/30"
                  />
                  {notesSavedMsg && (
                    <p className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-lg p-2.5">
                      {notesSavedMsg}
                    </p>
                  )}
                  {user && !isGuestProvider ? (
                    <button
                      type="button"
                      disabled={savingNotes || !visitNotes.trim()}
                      onClick={handleSaveNotesToRecords}
                      className="w-full py-2.5 px-4 bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 text-white font-semibold rounded-lg"
                    >
                      {savingNotes ? 'Saving to Health Records...' : 'Save Notes to Health Records'}
                    </button>
                  ) : (
                    <p className="text-[11px] text-slate-400">
                      Notes remain local to this browser tab for guest provider sessions.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  // =========================================================================
  // VIEW 2: PRE-CALL TELEHEALTH LOBBY & DEVICE CHECK
  // =========================================================================
  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold text-[#0E7490] mb-1">
            Real-Time WebRTC Telehealth
          </p>
          <h2 className="text-xl font-bold text-slate-950">
            Live Video Consultation
          </h2>
          <p className="text-sm text-slate-600 mt-1">
            Connect face-to-face with a healthcare provider over encrypted peer-to-peer WebRTC video, share lab reports on screen, and save visit notes directly to your MediAI Health Records.
          </p>
        </div>
        {onNavigate && !isGuestProvider && (
          <button
            type="button"
            onClick={() => onNavigate('appointments')}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg whitespace-nowrap shrink-0 self-start md:self-auto"
          >
            <Calendar className="w-4 h-4" />
            Manage Appointments
          </button>
        )}
      </div>

      {/* Emergency Red-Flag Notice */}
      <div className="bg-red-50 border border-red-200 rounded-xl p-4 flex items-start gap-3 text-xs text-red-950">
        <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          <strong>Not for Medical Emergencies:</strong> Video consultations are intended for scheduled or non-urgent care. If you are experiencing chest pain, trouble breathing, stroke symptoms, or severe bleeding, call <strong>112</strong> (India) or local emergency services immediately.
        </p>
      </div>

      {/* Upcoming Scheduled Appointments (1-Click Video Room Launch for Signed-In Patients) */}
      {!isGuestProvider && appointments.length > 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-950 flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#0891B2]" />
              Launch from Upcoming Appointments
            </h3>
            <span className="text-xs text-slate-500">{appointments.length} scheduled</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {appointments.slice(0, 6).map((apt) => (
              <div
                key={apt.id}
                className="border border-slate-200 rounded-xl p-4 flex flex-col justify-between gap-3 bg-[#F8FAFC]"
              >
                <div>
                  <p className="text-[11px] font-mono text-[#0E7490] font-semibold">
                    {apt.appointmentDate} · {apt.appointmentTime} · {apt.consultationType.replace('_', ' ')}
                  </p>
                  <p className="text-sm font-bold text-slate-950 mt-0.5">{apt.doctorName}</p>
                  <p className="text-xs text-slate-600">
                    {apt.specialty} · {apt.clinicName}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={creatingRoom}
                  onClick={() =>
                    handleCreateRoom({
                      doctorName: apt.doctorName,
                      specialty: apt.specialty,
                      appointmentId: apt.id,
                      autoJoin: true,
                    })
                  }
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 rounded-lg transition-colors"
                >
                  <Video className="w-3.5 h-3.5 text-cyan-300" />
                  Start Video Room
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {rtc.callError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
          {rtc.callError}
        </div>
      )}

      {/* Main 2-Column Lobby: Room Setup (Left) + Live Camera/Mic Check (Right) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Start / Join Consultation Room */}
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          {!isGuestProvider && (
            <div className="grid grid-cols-2 p-1 bg-slate-100 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => {
                  setLobbyTab('create');
                  rtc.setCallError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  lobbyTab === 'create'
                    ? 'bg-white text-[#0B1F3A] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Start New Consultation
              </button>
              <button
                type="button"
                onClick={() => {
                  setLobbyTab('join');
                  rtc.setCallError(null);
                }}
                className={`py-2 text-xs font-semibold rounded-lg transition-colors ${
                  lobbyTab === 'join'
                    ? 'bg-white text-[#0B1F3A] shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Join with Room Code
              </button>
            </div>
          )}

          {/* Participant Identity & Role */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-name">
                Your Display Name
              </label>
              <input
                id="vc-name"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="Enter your name"
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-role">
                Joining As
              </label>
              <select
                id="vc-role"
                value={role}
                onChange={(e) => setRole(e.target.value as TelehealthRole)}
                className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
              >
                <option value="patient">Patient</option>
                <option value="provider">Healthcare Provider / Doctor</option>
              </select>
            </div>
          </div>

          {lobbyTab === 'create' && !isGuestProvider ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-doc">
                    Provider / Doctor Name
                  </label>
                  <input
                    id="vc-doc"
                    type="text"
                    maxLength={120}
                    value={doctorLabel}
                    onChange={(e) => setDoctorLabel(e.target.value)}
                    placeholder="e.g., Dr. Ananya Deshmukh"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-spec">
                    Clinical Specialty
                  </label>
                  <input
                    id="vc-spec"
                    type="text"
                    maxLength={100}
                    value={specialtyLabel}
                    onChange={(e) => setSpecialtyLabel(e.target.value)}
                    placeholder="e.g., General Physician"
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-pin">
                  Optional Room PIN (4–8 letters or numbers for extra privacy)
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                  <input
                    id="vc-pin"
                    type="text"
                    maxLength={8}
                    value={optionalPin}
                    onChange={(e) => setOptionalPin(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
                    placeholder="Leave blank for open invite link"
                    className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              {!createdRoomInfo ? (
                <div className="flex flex-wrap items-center gap-3 pt-1">
                  <button
                    type="button"
                    disabled={creatingRoom}
                    onClick={() => handleCreateRoom({ autoJoin: true })}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0B1F3A] hover:bg-[#13315C] disabled:opacity-50 rounded-lg transition-colors"
                  >
                    <Video className="w-4 h-4 text-cyan-300" />
                    {creatingRoom ? 'Creating Secure Room...' : 'Create & Enter Video Room'}
                  </button>
                  <button
                    type="button"
                    disabled={creatingRoom}
                    onClick={() => handleCreateRoom({ autoJoin: false })}
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold text-[#0B1F3A] bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                  >
                    Generate Invite Link First
                  </button>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-sky-50 border border-sky-200 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <p className="text-[11px] font-semibold text-[#0E7490]">
                        Consultation Room Ready
                      </p>
                      <p className="text-lg font-mono font-bold text-[#0B1F3A] tracking-wider">
                        {createdRoomInfo.roomCode}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard(createdRoomInfo.roomCode, 'code')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-white border border-slate-300 rounded-lg hover:bg-slate-50"
                    >
                      {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                      {copiedKey === 'code' ? 'Copied' : 'Copy Code'}
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleJoinRoom()}
                      className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] rounded-lg"
                    >
                      <Video className="w-4 h-4" />
                      Enter Consultation Room
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        copyToClipboard(
                          buildInviteLink(createdRoomInfo.roomCode, 'provider'),
                          'link'
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#0B1F3A] bg-white border border-sky-300 hover:bg-sky-100 rounded-lg"
                    >
                      {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                      {copiedKey === 'link' ? 'Provider Link Copied' : 'Copy Provider Invite Link'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <form onSubmit={handleJoinRoom} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-join-code">
                  Consultation Room Code
                </label>
                <input
                  id="vc-join-code"
                  type="text"
                  required
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                  placeholder="MED-XXXX-XXXX-XXXX"
                  className="w-full px-3 py-2 text-sm font-mono uppercase tracking-wider border border-slate-300 rounded-lg"
                />
              </div>

              {roomLookup && (
                <div
                  className={`p-3 rounded-lg border text-xs flex items-center justify-between gap-2 ${
                    roomLookup.isFull
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : roomLookup.exists
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                      : 'bg-slate-50 border-slate-200 text-slate-600'
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <Stethoscope className="w-4 h-4 shrink-0" />
                    <span>
                      {roomLookup.isFull
                        ? 'Room currently has 2 active participants (full).'
                        : roomLookup.exists
                        ? `${roomLookup.specialty} · ${roomLookup.doctorName} (${roomLookup.participantCount}/2 online)`
                        : 'New room code — joining will initialize this consultation room.'}
                    </span>
                  </div>
                  {roomLookup.hasPin && (
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-800 shrink-0">
                      <Lock className="w-3 h-3" /> PIN Required
                    </span>
                  )}
                </div>
              )}

              {(roomLookup?.hasPin || joinPinInput.length > 0) && (
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1" htmlFor="vc-join-pin">
                    Room PIN
                  </label>
                  <input
                    id="vc-join-pin"
                    type="password"
                    maxLength={8}
                    required={Boolean(roomLookup?.hasPin)}
                    value={joinPinInput}
                    onChange={(e) => setJoinPinInput(e.target.value)}
                    placeholder="Enter room PIN"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={Boolean(roomLookup?.isFull) || !joinCodeInput.trim()}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0891B2] hover:bg-[#0E7490] disabled:opacity-50 rounded-lg transition-colors"
              >
                <UserCheck className="w-4 h-4" />
                Join Live Video Consultation
              </button>
            </form>
          )}
        </div>

        {/* Right: Pre-Call Camera & Microphone Check */}
        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-950">Pre-Call Audio & Video Check</h3>
            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
              <ShieldCheck className="w-3.5 h-3.5" />
              Encrypted P2P
            </span>
          </div>

          <div className="relative aspect-video bg-[#091526] rounded-xl overflow-hidden border border-slate-200">
            <video
              ref={localLobbyVideoRef}
              autoPlay
              muted
              playsInline
              className={`w-full h-full object-cover -scale-x-100 ${
                rtc.localStream && rtc.videoEnabled ? 'block' : 'hidden'
              }`}
            />
            {(!rtc.localStream || !rtc.videoEnabled) && (
              <div className="w-full h-full flex flex-col items-center justify-center text-slate-300 p-4 text-center gap-2">
                <VideoOff className="w-7 h-7 text-slate-400" />
                <p className="text-xs font-medium">
                  {rtc.localStream ? 'Camera paused' : 'Camera preview inactive'}
                </p>
                {!rtc.localStream && (
                  <button
                    type="button"
                    onClick={() => rtc.startLocalMedia()}
                    className="mt-1 px-3 py-1.5 text-xs font-semibold text-[#0B1F3A] bg-cyan-300 hover:bg-cyan-200 rounded-lg"
                  >
                    Enable Camera & Mic
                  </button>
                )}
              </div>
            )}

            {/* Quick Pre-Call Controls */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex items-center gap-2">
              <button
                type="button"
                onClick={rtc.toggleAudio}
                className={`p-2 rounded-full border transition-colors ${
                  rtc.audioEnabled
                    ? 'bg-slate-900/80 border-white/20 text-white hover:bg-slate-800'
                    : 'bg-red-600 border-red-500 text-white'
                }`}
                aria-label={rtc.audioEnabled ? 'Mute microphone' : 'Unmute microphone'}
              >
                {rtc.audioEnabled ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={rtc.toggleVideo}
                className={`p-2 rounded-full border transition-colors ${
                  rtc.videoEnabled
                    ? 'bg-slate-900/80 border-white/20 text-white hover:bg-slate-800'
                    : 'bg-red-600 border-red-500 text-white'
                }`}
                aria-label={rtc.videoEnabled ? 'Turn camera off' : 'Turn camera on'}
              >
                {rtc.videoEnabled ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              </button>
            </div>
          </div>

          {/* Live Microphone Level Meter */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-slate-600">
              <span>Microphone input level</span>
              <span className="font-mono">{rtc.audioEnabled ? `${rtc.audioLevel}%` : 'Muted'}</span>
            </div>
            <div className="h-2 w-full bg-slate-100 rounded-full overflow-hidden">
              <div
                className="h-full bg-[#0891B2] transition-all duration-75 rounded-full"
                style={{ width: `${rtc.audioEnabled ? rtc.audioLevel : 0}%` }}
              />
            </div>
          </div>

          {rtc.mediaError && (
            <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
              {rtc.mediaError}
            </p>
          )}

          {/* Hardware Device Pickers */}
          {(rtc.videoDevices.length > 0 || rtc.audioDevices.length > 0) && (
            <div className="grid grid-cols-1 gap-2.5 pt-1">
              {rtc.videoDevices.length > 0 && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1" htmlFor="sel-cam">
                    Camera
                  </label>
                  <select
                    id="sel-cam"
                    value={rtc.selectedVideoId}
                    onChange={(e) => {
                      rtc.setSelectedVideoId(e.target.value);
                      rtc.startLocalMedia({ videoDeviceId: e.target.value });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {rtc.videoDevices.map((d, idx) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Camera ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {rtc.audioDevices.length > 0 && (
                <div>
                  <label className="block text-[11px] font-medium text-slate-600 mb-1" htmlFor="sel-mic">
                    Microphone
                  </label>
                  <select
                    id="sel-mic"
                    value={rtc.selectedAudioId}
                    onChange={(e) => {
                      rtc.setSelectedAudioId(e.target.value);
                      rtc.startLocalMedia({ audioDeviceId: e.target.value });
                    }}
                    className="w-full px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                  >
                    {rtc.audioDevices.map((d, idx) => (
                      <option key={d.deviceId} value={d.deviceId}>
                        {d.label || `Microphone ${idx + 1}`}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
