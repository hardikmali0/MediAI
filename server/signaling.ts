import crypto from 'crypto';
import type { Express, Request, Response } from 'express';
import rateLimit from 'express-rate-limit';
import type { IncomingMessage, Server as HttpServer } from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import { z } from 'zod';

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

interface ConnectedPeer extends RoomParticipantSummary {
  socket: WebSocket;
  isAlive: boolean;
  msgTimestamps: number[];
}

interface ConsultationRoom {
  code: string;
  pinSalt?: string;
  pinHash?: string;
  hasPin: boolean;
  doctorName: string;
  specialty: string;
  appointmentId?: string;
  createdAt: number;
  lastActivityAt: number;
  peers: Map<string, ConnectedPeer>;
  messages: RoomChatMessage[];
  sharedClinicalBrief: SharedClinicalBrief | null;
}

const ROOM_CODE_REGEX = /^[A-Z0-9-]{6,24}$/;
const MAX_PEERS_PER_ROOM = 2;
const MAX_MESSAGES_PER_ROOM = 50;
const ROOM_TTL_MS = 30 * 60 * 1000;

const createRoomSchema = z.object({
  doctorName: z.string().trim().max(120).optional(),
  specialty: z.string().trim().max(100).optional(),
  appointmentId: z.string().trim().max(80).optional(),
  pin: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{4,8}$/, 'PIN must be 4 to 8 letters or digits.')
    .optional()
    .or(z.literal('')),
});

const clinicalBriefSchema = z.object({
  patientName: z.string().trim().min(1).max(120),
  age: z.number().int().min(0).max(130).optional(),
  bloodGroup: z.string().trim().max(16).optional(),
  knownAllergies: z.string().trim().max(800).optional(),
  existingConditions: z.string().trim().max(800).optional(),
  currentMedications: z.string().trim().max(800).optional(),
  latestVitals: z
    .array(
      z.object({
        label: z.string().trim().max(50),
        value: z.string().trim().max(50),
        recordedAt: z.string().trim().max(40),
      })
    )
    .max(8)
    .optional(),
  reasonForVisit: z.string().trim().max(500).optional(),
  sharedAt: z.string().trim().max(40),
});

const wsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('room:join'),
    roomCode: z.string().trim().toUpperCase().regex(ROOM_CODE_REGEX),
    displayName: z.string().trim().min(1).max(80),
    role: z.enum(['patient', 'provider']),
    pin: z.string().trim().max(12).optional(),
    doctorName: z.string().trim().max(120).optional(),
    specialty: z.string().trim().max(100).optional(),
  }),
  z.object({
    type: z.literal('rtc:signal'),
    description: z
      .object({
        type: z.enum(['offer', 'answer', 'pranswer', 'rollback']),
        sdp: z.string().max(90_000).optional(),
      })
      .optional(),
    candidate: z
      .object({
        candidate: z.string().max(4000),
        sdpMid: z.string().max(100).nullable().optional(),
        sdpMLineIndex: z.number().int().min(0).max(64).nullable().optional(),
        usernameFragment: z.string().max(256).nullable().optional(),
      })
      .nullable()
      .optional(),
  }),
  z.object({
    type: z.literal('media:state'),
    audioEnabled: z.boolean(),
    videoEnabled: z.boolean(),
    screenSharing: z.boolean(),
  }),
  z.object({
    type: z.literal('chat:send'),
    id: z.string().trim().min(4).max(64),
    text: z.string().trim().min(1).max(1000),
  }),
  z.object({
    type: z.literal('brief:share'),
    brief: clinicalBriefSchema.nullable(),
  }),
  z.object({
    type: z.literal('room:leave'),
  }),
  z.object({
    type: z.literal('ping'),
  }),
]);

const rooms = new Map<string, ConsultationRoom>();

function generateRoomCode(): string {
  const raw = crypto.randomBytes(6).toString('hex').toUpperCase();
  return `MED-${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8, 12)}`;
}

function hashPin(pin: string, salt: string): string {
  return crypto.createHash('sha256').update(`${salt}:${pin}`).digest('hex');
}

function verifyPin(pin: string | undefined, room: ConsultationRoom): boolean {
  if (!room.hasPin || !room.pinSalt || !room.pinHash) return true;
  if (!pin) return false;
  const candidate = hashPin(pin, room.pinSalt);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(room.pinHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function serializeParticipant(peer: ConnectedPeer): RoomParticipantSummary {
  return {
    peerId: peer.peerId,
    displayName: peer.displayName,
    role: peer.role,
    audioEnabled: peer.audioEnabled,
    videoEnabled: peer.videoEnabled,
    screenSharing: peer.screenSharing,
    joinedAt: peer.joinedAt,
  };
}

function sendJson(socket: WebSocket, payload: Record<string, unknown>): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcastToRoom(
  room: ConsultationRoom,
  payload: Record<string, unknown>,
  excludePeerId?: string
): void {
  const serialized = JSON.stringify(payload);
  for (const peer of room.peers.values()) {
    if (excludePeerId && peer.peerId === excludePeerId) continue;
    if (peer.socket.readyState === WebSocket.OPEN) {
      peer.socket.send(serialized);
    }
  }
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
    // Allow AI Studio preview domains on same Cloud Run suffix
    if (expectedHostname && originHost.endsWith('.run.app') && expectedHostname.endsWith('.run.app')) {
      return originHost === expectedHostname;
    }
    return false;
  } catch {
    return false;
  }
}

function checkSocketRateLimit(peer: ConnectedPeer): boolean {
  const now = Date.now();
  peer.msgTimestamps = peer.msgTimestamps.filter((t) => now - t < 10_000);
  if (peer.msgTimestamps.length >= 80) {
    return false;
  }
  peer.msgTimestamps.push(now);
  return true;
}

export function getTelehealthStats(): { activeRooms: number; activeParticipants: number } {
  let activeParticipants = 0;
  for (const r of rooms.values()) {
    activeParticipants += r.peers.size;
  }
  return { activeRooms: rooms.size, activeParticipants };
}

export function attachTelehealthSignaling(httpServer: HttpServer, app: Express): void {
  const roomLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many consultation room requests. Please wait a moment and try again.' },
  });

  // Create a secure 1-on-1 clinical video consultation room
  app.post('/api/telehealth/rooms', roomLimiter, (req: Request, res: Response) => {
    const parsed = createRoomSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      res.status(400).json({
        error: parsed.error.issues[0]?.message || 'Invalid room configuration.',
      });
      return;
    }

    const code = generateRoomCode();
    const pin = parsed.data.pin?.trim() || '';
    const hasPin = pin.length > 0;
    const pinSalt = hasPin ? crypto.randomBytes(16).toString('hex') : undefined;
    const pinHash = hasPin && pinSalt ? hashPin(pin, pinSalt) : undefined;

    const room: ConsultationRoom = {
      code,
      pinSalt,
      pinHash,
      hasPin,
      doctorName: parsed.data.doctorName || 'Healthcare Provider',
      specialty: parsed.data.specialty || 'General Consultation',
      appointmentId: parsed.data.appointmentId,
      createdAt: Date.now(),
      lastActivityAt: Date.now(),
      peers: new Map(),
      messages: [],
      sharedClinicalBrief: null,
    };

    rooms.set(code, room);
    res.status(201).json({
      roomCode: room.code,
      hasPin: room.hasPin,
      doctorName: room.doctorName,
      specialty: room.specialty,
      createdAt: room.createdAt,
    });
  });

  // Check room availability (non-PII metadata only)
  app.get('/api/telehealth/rooms/:code', roomLimiter, (req: Request, res: Response) => {
    const rawCode = String(req.params.code || '').trim().toUpperCase();
    if (!ROOM_CODE_REGEX.test(rawCode)) {
      res.status(400).json({ error: 'Invalid room code format.' });
      return;
    }

    const room = rooms.get(rawCode);
    if (!room) {
      res.json({
        exists: false,
        roomCode: rawCode,
        hasPin: false,
        participantCount: 0,
        isFull: false,
      });
      return;
    }

    res.json({
      exists: true,
      roomCode: room.code,
      hasPin: room.hasPin,
      doctorName: room.doctorName,
      specialty: room.specialty,
      participantCount: room.peers.size,
      isFull: room.peers.size >= MAX_PEERS_PER_ROOM,
    });
  });

  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: 128 * 1024,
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

    if (pathname !== '/ws/telehealth') {
      return;
    }

    if (!isOriginAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      socket.destroy();
      return;
    }

    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  });

  wss.on('connection', (socket: WebSocket) => {
    const peerId = `peer_${crypto.randomBytes(6).toString('hex')}`;
    let activeRoom: ConsultationRoom | null = null;
    let activePeer: ConnectedPeer | null = null;

    const leaveCurrentRoom = () => {
      if (!activeRoom || !activePeer) return;
      const room = activeRoom;
      const peer = activePeer;
      room.peers.delete(peer.peerId);
      room.lastActivityAt = Date.now();

      // Clear clinical brief when patient leaves so no PHI persists after departure
      if (peer.role === 'patient' && room.sharedClinicalBrief) {
        room.sharedClinicalBrief = null;
        broadcastToRoom(room, { type: 'brief:updated', brief: null });
      }

      broadcastToRoom(room, {
        type: 'peer:left',
        peerId: peer.peerId,
        displayName: peer.displayName,
        role: peer.role,
        participants: Array.from(room.peers.values()).map(serializeParticipant),
      });

      // Immediately purge ephemeral messages if room becomes empty
      if (room.peers.size === 0) {
        room.messages = [];
        room.sharedClinicalBrief = null;
      }

      activeRoom = null;
      activePeer = null;
    };

    socket.on('pong', () => {
      if (activePeer) activePeer.isAlive = true;
    });

    socket.on('message', (rawData) => {
      let json: unknown;
      try {
        json = JSON.parse(rawData.toString('utf8'));
      } catch {
        sendJson(socket, { type: 'error', message: 'Malformed signaling message.' });
        return;
      }

      const parsed = wsMessageSchema.safeParse(json);
      if (!parsed.success) {
        sendJson(socket, { type: 'error', message: 'Invalid signaling payload.' });
        return;
      }

      const msg = parsed.data;

      if (msg.type === 'ping') {
        if (activePeer) activePeer.isAlive = true;
        sendJson(socket, { type: 'pong', ts: Date.now() });
        return;
      }

      if (activePeer && !checkSocketRateLimit(activePeer)) {
        sendJson(socket, {
          type: 'error',
          message: 'Signaling rate limit exceeded. Please slow down.',
        });
        return;
      }

      if (msg.type === 'room:join') {
        if (activeRoom) {
          leaveCurrentRoom();
        }

        let room = rooms.get(msg.roomCode);
        if (!room) {
          // Allow direct room join to initialize an active session room for valid formatted code
          room = {
            code: msg.roomCode,
            hasPin: false,
            doctorName: msg.doctorName || 'Healthcare Provider',
            specialty: msg.specialty || 'General Consultation',
            createdAt: Date.now(),
            lastActivityAt: Date.now(),
            peers: new Map(),
            messages: [],
            sharedClinicalBrief: null,
          };
          rooms.set(msg.roomCode, room);
        }

        // Remove any closed sockets before checking capacity
        for (const [id, p] of room.peers.entries()) {
          if (p.socket.readyState !== WebSocket.OPEN) {
            room.peers.delete(id);
          }
        }

        if (!verifyPin(msg.pin, room)) {
          sendJson(socket, {
            type: 'error',
            code: 'INVALID_PIN',
            message: 'Incorrect room PIN. Please verify the PIN shared by the consultation host.',
          });
          return;
        }

        if (room.peers.size >= MAX_PEERS_PER_ROOM) {
          sendJson(socket, {
            type: 'error',
            code: 'ROOM_FULL',
            message: 'This 1-on-1 clinical consultation room already has two active participants.',
          });
          return;
        }

        const isPolite = room.peers.size > 0;
        const peer: ConnectedPeer = {
          peerId,
          displayName: msg.displayName,
          role: msg.role,
          audioEnabled: true,
          videoEnabled: true,
          screenSharing: false,
          joinedAt: new Date().toISOString(),
          socket,
          isAlive: true,
          msgTimestamps: [],
        };

        room.peers.set(peerId, peer);
        room.lastActivityAt = Date.now();
        activeRoom = room;
        activePeer = peer;

        const participants = Array.from(room.peers.values()).map(serializeParticipant);

        sendJson(socket, {
          type: 'room:joined',
          peerId,
          roomCode: room.code,
          isPolite,
          hasPin: room.hasPin,
          doctorName: room.doctorName,
          specialty: room.specialty,
          participants,
          messages: room.messages,
          sharedClinicalBrief: room.sharedClinicalBrief,
        });

        broadcastToRoom(
          room,
          {
            type: 'peer:joined',
            peer: serializeParticipant(peer),
            participants,
          },
          peerId
        );
        return;
      }

      if (!activeRoom || !activePeer) {
        sendJson(socket, { type: 'error', message: 'You must join a consultation room first.' });
        return;
      }

      activeRoom.lastActivityAt = Date.now();

      if (msg.type === 'rtc:signal') {
        broadcastToRoom(
          activeRoom,
          {
            type: 'rtc:signal',
            fromPeerId: activePeer.peerId,
            description: msg.description,
            candidate: msg.candidate,
          },
          activePeer.peerId
        );
        return;
      }

      if (msg.type === 'media:state') {
        activePeer.audioEnabled = msg.audioEnabled;
        activePeer.videoEnabled = msg.videoEnabled;
        activePeer.screenSharing = msg.screenSharing;
        broadcastToRoom(
          activeRoom,
          {
            type: 'peer:media-state',
            peerId: activePeer.peerId,
            audioEnabled: msg.audioEnabled,
            videoEnabled: msg.videoEnabled,
            screenSharing: msg.screenSharing,
          },
          activePeer.peerId
        );
        return;
      }

      if (msg.type === 'chat:send') {
        // Idempotent duplicate check
        if (activeRoom.messages.some((m) => m.id === msg.id)) {
          return;
        }
        const chatItem: RoomChatMessage = {
          id: msg.id,
          senderPeerId: activePeer.peerId,
          senderName: activePeer.displayName,
          senderRole: activePeer.role,
          text: msg.text,
          timestamp: new Date().toISOString(),
        };
        activeRoom.messages.push(chatItem);
        if (activeRoom.messages.length > MAX_MESSAGES_PER_ROOM) {
          activeRoom.messages = activeRoom.messages.slice(-MAX_MESSAGES_PER_ROOM);
        }
        broadcastToRoom(activeRoom, {
          type: 'chat:message',
          message: chatItem,
        });
        return;
      }

      if (msg.type === 'brief:share') {
        if (activePeer.role !== 'patient') {
          sendJson(socket, {
            type: 'error',
            message: 'Only the patient can share or revoke their clinical health summary.',
          });
          return;
        }
        activeRoom.sharedClinicalBrief = msg.brief;
        broadcastToRoom(activeRoom, {
          type: 'brief:updated',
          brief: activeRoom.sharedClinicalBrief,
        });
        return;
      }

      if (msg.type === 'room:leave') {
        leaveCurrentRoom();
      }
    });

    socket.on('close', () => {
      leaveCurrentRoom();
    });

    socket.on('error', () => {
      leaveCurrentRoom();
    });
  });

  // Periodic stale socket heartbeat & idle room cleanup
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      for (const [pid, peer] of room.peers.entries()) {
        if (peer.socket.readyState !== WebSocket.OPEN) {
          room.peers.delete(pid);
          continue;
        }
        if (!peer.isAlive) {
          peer.socket.terminate();
          room.peers.delete(pid);
          continue;
        }
        peer.isAlive = false;
        peer.socket.ping();
      }
      if (room.peers.size === 0 && now - room.lastActivityAt > ROOM_TTL_MS) {
        rooms.delete(code);
      }
    }
  }, 60_000);

  cleanupTimer.unref();
}
