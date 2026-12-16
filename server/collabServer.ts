import crypto from 'crypto';
import type http from 'http';
import type { Duplex } from 'stream';
import { WebSocket, WebSocketServer } from 'ws';
import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';

export const MSG_SYNC = 0;
export const MSG_AWARENESS = 1;
export const MSG_AUTH = 2;
export const MSG_SEED_CONTROL = 3;

export const SEED_WAIT = 0;
export const SEED_ALLOWED = 1;
export const SEED_COMPLETE = 2;

const PAGE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;
const ROOM_GC_DELAY_MS = 2 * 60 * 1000; // 2 minutes after last editor leaves
const HEARTBEAT_INTERVAL_MS = 30_000;
const AUTH_TIMEOUT_MS = 10_000;
const MAX_WS_PAYLOAD_BYTES = 4 * 1024 * 1024;
const MAX_WORKSPACE_JSON_BYTES = 32 * 1024;

export interface CollabPresenceUser {
  id: string;
  name: string;
  color: string;
  activePageId: string | null;
}

export type WorkspaceBroadcastEvent =
  | { type: 'page:created'; page: unknown }
  | {
      type: 'page:meta-updated';
      page: {
        id: string;
        title?: string;
        icon?: string;
        styleSetId?: string;
        plainText?: string;
        linkedPageIds?: string[];
        updatedAt: number;
      };
    }
  | {
      type: 'pages:reordered';
      moves: Array<{ pageId: string; parentId: string; order: number }>;
    }
  | { type: 'pages:deleted'; ids: string[] }
  | { type: 'styles:updated'; profile: unknown }
  | { type: 'snippets:updated'; snippets: unknown[] }
  | { type: 'schemas:updated'; schemas: unknown[] }
  | { type: 'entities:updated'; entities: unknown[] }
  | { type: 'saved-colors:updated'; savedColors: string[] }
  | { type: 'token-usage:updated'; summary: unknown }
  | { type: 'tts-cache:updated'; summary: unknown }
  | { type: 'themes:updated'; defaultTheme: string; customThemes: unknown[] }
  | { type: 'workspace:meta-updated'; profile: unknown }
  | { type: 'project:switched'; projectKey: string };

interface CollabServerDeps {
  isPasswordProtected: () => boolean;
  verifySessionToken: (token: string | undefined) => boolean;
  isExternalAccessAllowed: () => boolean;
  isLoopbackAddress: (addr: string | undefined) => boolean;
  getProjectKey: () => string;
}

interface DocRoom {
  key: string;
  pageId: string;
  ydoc: Y.Doc;
  awareness: awarenessProtocol.Awareness;
  conns: Map<WebSocket, Set<number>>;
  seeded: boolean;
  seedOwner: WebSocket | null;
  gcTimer: ReturnType<typeof setTimeout> | null;
}

interface WorkspaceClientState {
  ws: WebSocket;
  authenticated: boolean;
  alive: boolean;
  user: CollabPresenceUser;
}

function sanitizeCollaboratorName(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, 32);
  return cleaned || 'Author';
}

function sanitizeCollaboratorColor(raw: unknown): string {
  const value = String(raw ?? '').trim();
  return HEX_COLOR_PATTERN.test(value) ? value : '#1a73e8';
}

function sanitizeCollaboratorId(raw: unknown): string {
  const value = String(raw ?? '').trim();
  if (/^[a-zA-Z0-9_-]{4,64}$/.test(value)) {
    return value;
  }
  return `u-${crypto.randomBytes(6).toString('hex')}`;
}

function sanitizePageId(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return PAGE_ID_PATTERN.test(trimmed) ? trimmed : null;
}

function sendBinary(ws: WebSocket, data: Uint8Array): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(data, (err) => {
      if (err) {
        try {
          ws.close();
        } catch {
          // ignore
        }
      }
    });
  } catch {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }
}

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState !== WebSocket.OPEN) return;
  try {
    ws.send(JSON.stringify(payload));
  } catch {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }
}

function writeSeedControlFrame(code: number): Uint8Array {
  const enc = encoding.createEncoder();
  encoding.writeVarUint(enc, MSG_SEED_CONTROL);
  encoding.writeVarUint(enc, code);
  return encoding.toUint8Array(enc);
}

export function createCollabServer(deps: CollabServerDeps) {
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  const rooms = new Map<string, DocRoom>();
  const workspaceClients = new Map<WebSocket, WorkspaceClientState>();
  const docSocketAlive = new WeakMap<WebSocket, boolean>();

  const destroyRoom = (room: DocRoom): void => {
    if (room.gcTimer) {
      clearTimeout(room.gcTimer);
      room.gcTimer = null;
    }
    rooms.delete(room.key);
    for (const conn of room.conns.keys()) {
      try {
        conn.close(1001, 'Room closed');
      } catch {
        // ignore
      }
    }
    room.conns.clear();
    try {
      room.awareness.destroy();
    } catch {
      // ignore
    }
    try {
      room.ydoc.destroy();
    } catch {
      // ignore
    }
  };

  const getOrCreateRoom = (pageId: string): DocRoom => {
    const projectKey = deps.getProjectKey() || 'default';
    const roomKey = `${projectKey}::${pageId}`;
    const existing = rooms.get(roomKey);
    if (existing) {
      if (existing.gcTimer) {
        clearTimeout(existing.gcTimer);
        existing.gcTimer = null;
      }
      return existing;
    }

    const ydoc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(ydoc);
    awareness.setLocalState(null);

    const room: DocRoom = {
      key: roomKey,
      pageId,
      ydoc,
      awareness,
      conns: new Map(),
      seeded: false,
      seedOwner: null,
      gcTimer: null,
    };

    ydoc.on('update', (update: Uint8Array, origin: unknown) => {
      if (!room.seeded && ydoc.getXmlFragment('default').length > 0) {
        room.seeded = true;
        room.seedOwner = null;
      }
      const enc = encoding.createEncoder();
      encoding.writeVarUint(enc, MSG_SYNC);
      syncProtocol.writeUpdate(enc, update);
      const message = encoding.toUint8Array(enc);

      for (const conn of room.conns.keys()) {
        if (conn !== origin) {
          sendBinary(conn, message);
        }
      }
    });

    awareness.on(
      'update',
      (
        { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
        origin: unknown
      ) => {
        const changedClients = [...added, ...updated, ...removed];
        if (changedClients.length === 0) return;

        if (origin instanceof WebSocket) {
          const controlled = room.conns.get(origin);
          if (controlled) {
            for (const id of added) controlled.add(id);
            for (const id of removed) controlled.delete(id);
          }
        }

        const enc = encoding.createEncoder();
        encoding.writeVarUint(enc, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          enc,
          awarenessProtocol.encodeAwarenessUpdate(awareness, changedClients)
        );
        const message = encoding.toUint8Array(enc);

        for (const conn of room.conns.keys()) {
          if (conn !== origin) {
            sendBinary(conn, message);
          }
        }
      }
    );

    rooms.set(roomKey, room);
    return room;
  };

  const broadcastPresence = (): void => {
    const users: CollabPresenceUser[] = [];
    const seen = new Set<string>();
    for (const client of workspaceClients.values()) {
      if (!client.authenticated) continue;
      if (seen.has(client.user.id)) continue;
      seen.add(client.user.id);
      users.push(client.user);
    }
    const payload = { type: 'presence', users };
    for (const client of workspaceClients.values()) {
      if (client.authenticated) {
        sendJson(client.ws, payload);
      }
    }
  };

  const broadcastWorkspaceEvent = (event: WorkspaceBroadcastEvent): void => {
    for (const client of workspaceClients.values()) {
      if (client.authenticated) {
        sendJson(client.ws, event);
      }
    }
  };

  const attachDocConnection = (ws: WebSocket, pageId: string): void => {
    let authenticated = false;
    let room: DocRoom | null = null;
    docSocketAlive.set(ws, true);

    const authTimer = setTimeout(() => {
      if (!authenticated) {
        try {
          ws.close(4401, 'Authentication timeout');
        } catch {
          // ignore
        }
      }
    }, AUTH_TIMEOUT_MS);

    ws.on('pong', () => {
      docSocketAlive.set(ws, true);
    });

    const completeDocAuth = () => {
      authenticated = true;
      clearTimeout(authTimer);

      room = getOrCreateRoom(pageId);
      room.conns.set(ws, new Set());

      // Send SyncStep1 (server state vector)
      const step1Enc = encoding.createEncoder();
      encoding.writeVarUint(step1Enc, MSG_SYNC);
      syncProtocol.writeSyncStep1(step1Enc, room.ydoc);
      sendBinary(ws, encoding.toUint8Array(step1Enc));

      // Also push current full document state immediately so joining clients converge fast
      const step2Enc = encoding.createEncoder();
      encoding.writeVarUint(step2Enc, MSG_SYNC);
      syncProtocol.writeSyncStep2(step2Enc, room.ydoc);
      sendBinary(ws, encoding.toUint8Array(step2Enc));

      // Push current awareness states of all active collaborators
      const awarenessStates = room.awareness.getStates();
      if (awarenessStates.size > 0) {
        const awEnc = encoding.createEncoder();
        encoding.writeVarUint(awEnc, MSG_AWARENESS);
        encoding.writeVarUint8Array(
          awEnc,
          awarenessProtocol.encodeAwarenessUpdate(room.awareness, Array.from(awarenessStates.keys()))
        );
        sendBinary(ws, encoding.toUint8Array(awEnc));
      }

      // Single-leader initial seed permission to prevent duplicate content on simultaneous open
      const docIsEmpty = room.ydoc.getXmlFragment('default').length === 0;
      if (!room.seeded && docIsEmpty && room.seedOwner === null) {
        room.seedOwner = ws;
        sendBinary(ws, writeSeedControlFrame(SEED_ALLOWED));
      } else {
        sendBinary(ws, writeSeedControlFrame(SEED_WAIT));
      }
    };

    ws.on('message', (rawData, isBinary) => {
      if (!isBinary) return;
      const bytes =
        rawData instanceof Uint8Array
          ? rawData
          : Array.isArray(rawData)
            ? Buffer.concat(rawData)
            : new Uint8Array(rawData as ArrayBuffer);
      if (bytes.length === 0) return;

      try {
        const decoder = decoding.createDecoder(bytes);
        const messageType = decoding.readVarUint(decoder);

        if (!authenticated) {
          if (messageType !== MSG_AUTH) {
            ws.close(4401, 'Authentication required');
            return;
          }
          const token = decoding.readVarString(decoder);
          if (deps.isPasswordProtected() && !deps.verifySessionToken(token)) {
            ws.close(4401, 'Invalid session token');
            return;
          }
          completeDocAuth();
          return;
        }

        if (!room) return;

        if (messageType === MSG_SYNC) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, room.ydoc, ws);
          if (encoding.length(encoder) > 1) {
            sendBinary(ws, encoding.toUint8Array(encoder));
          }
        } else if (messageType === MSG_AWARENESS) {
          const update = decoding.readVarUint8Array(decoder);
          awarenessProtocol.applyAwarenessUpdate(room.awareness, update, ws);
        } else if (messageType === MSG_SEED_CONTROL) {
          const signal = decoding.readVarUint(decoder);
          if (signal === SEED_COMPLETE && room.seedOwner === ws) {
            room.seeded = true;
            room.seedOwner = null;
          }
        }
      } catch {
        // Ignore malformed frames without crashing the collaboration room
      }
    });

    const cleanup = () => {
      clearTimeout(authTimer);
      if (!room) return;
      const activeRoom = room;
      room = null;

      const controlledIds = activeRoom.conns.get(ws);
      activeRoom.conns.delete(ws);

      if (controlledIds && controlledIds.size > 0) {
        awarenessProtocol.removeAwarenessStates(
          activeRoom.awareness,
          Array.from(controlledIds),
          null
        );
      }

      // If the seed leader left before finishing seeding, hand off permission to another client
      if (activeRoom.seedOwner === ws) {
        activeRoom.seedOwner = null;
        if (!activeRoom.seeded && activeRoom.ydoc.getXmlFragment('default').length === 0) {
          const nextClient = activeRoom.conns.keys().next().value as WebSocket | undefined;
          if (nextClient) {
            activeRoom.seedOwner = nextClient;
            sendBinary(nextClient, writeSeedControlFrame(SEED_ALLOWED));
          }
        }
      }

      if (activeRoom.conns.size === 0 && !activeRoom.gcTimer) {
        activeRoom.gcTimer = setTimeout(() => {
          if (activeRoom.conns.size === 0) {
            destroyRoom(activeRoom);
          }
        }, ROOM_GC_DELAY_MS);
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  };

  const attachWorkspaceConnection = (ws: WebSocket): void => {
    const state: WorkspaceClientState = {
      ws,
      authenticated: false,
      alive: true,
      user: {
        id: `u-${crypto.randomBytes(6).toString('hex')}`,
        name: 'Author',
        color: '#1a73e8',
        activePageId: null,
      },
    };
    workspaceClients.set(ws, state);

    const authTimer = setTimeout(() => {
      if (!state.authenticated) {
        try {
          ws.close(4401, 'Authentication timeout');
        } catch {
          // ignore
        }
      }
    }, AUTH_TIMEOUT_MS);

    ws.on('pong', () => {
      state.alive = true;
    });

    ws.on('message', (rawData, isBinary) => {
      if (isBinary) return;
      const text = typeof rawData === 'string' ? rawData : rawData.toString('utf8');
      if (text.length > MAX_WORKSPACE_JSON_BYTES) return;

      let parsed: Record<string, unknown>;
      try {
        const obj = JSON.parse(text);
        if (!obj || typeof obj !== 'object') return;
        parsed = obj as Record<string, unknown>;
      } catch {
        return;
      }

      const msgType = typeof parsed.type === 'string' ? parsed.type : '';

      if (!state.authenticated) {
        if (msgType !== 'auth') {
          ws.close(4401, 'Authentication required');
          return;
        }
        const token = typeof parsed.token === 'string' ? parsed.token : '';
        if (deps.isPasswordProtected() && !deps.verifySessionToken(token)) {
          ws.close(4401, 'Invalid session token');
          return;
        }
        state.authenticated = true;
        clearTimeout(authTimer);

        const userObj = (parsed.user && typeof parsed.user === 'object'
          ? parsed.user
          : {}) as Record<string, unknown>;
        state.user = {
          id: sanitizeCollaboratorId(userObj.id),
          name: sanitizeCollaboratorName(userObj.name),
          color: sanitizeCollaboratorColor(userObj.color),
          activePageId: sanitizePageId(parsed.activePageId),
        };
        sendJson(ws, { type: 'auth:ok', userId: state.user.id });
        broadcastPresence();
        return;
      }

      if (msgType === 'presence:update') {
        const userObj = (parsed.user && typeof parsed.user === 'object'
          ? parsed.user
          : null) as Record<string, unknown> | null;
        if (userObj) {
          if (userObj.name !== undefined) {
            state.user.name = sanitizeCollaboratorName(userObj.name);
          }
          if (userObj.color !== undefined) {
            state.user.color = sanitizeCollaboratorColor(userObj.color);
          }
        }
        if ('activePageId' in parsed) {
          state.user.activePageId = sanitizePageId(parsed.activePageId);
        }
        broadcastPresence();
      }
    });

    const cleanup = () => {
      clearTimeout(authTimer);
      const existed = workspaceClients.delete(ws);
      if (existed && state.authenticated) {
        broadcastPresence();
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);
  };

  // Heartbeat loop to clean up stale WebSockets
  const heartbeatInterval = setInterval(() => {
    for (const [ws, client] of workspaceClients.entries()) {
      if (!client.alive) {
        try {
          ws.terminate();
        } catch {
          // ignore
        }
        continue;
      }
      client.alive = false;
      try {
        ws.ping();
      } catch {
        // ignore
      }
    }

    for (const room of rooms.values()) {
      for (const ws of room.conns.keys()) {
        if (docSocketAlive.get(ws) === false) {
          try {
            ws.terminate();
          } catch {
            // ignore
          }
          continue;
        }
        docSocketAlive.set(ws, false);
        try {
          ws.ping();
        } catch {
          // ignore
        }
      }
    }
  }, HEARTBEAT_INTERVAL_MS);
  if (typeof heartbeatInterval.unref === 'function') {
    heartbeatInterval.unref();
  }

  const handleUpgrade = (req: http.IncomingMessage, socket: Duplex, head: Buffer): boolean => {
    const rawUrl = req.url || '';
    const pathname = rawUrl.split('?')[0];
    if (!pathname.startsWith('/ws/collab/')) {
      return false;
    }

    // Enforce the same loopback / external-access guard used by Express HTTP routes
    if (!deps.isExternalAccessAllowed() && !deps.isLoopbackAddress(req.socket.remoteAddress)) {
      socket.write('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      socket.destroy();
      return true;
    }

    if (pathname === '/ws/collab/workspace') {
      wss.handleUpgrade(req, socket, head, (ws) => {
        attachWorkspaceConnection(ws);
      });
      return true;
    }

    const docPrefix = '/ws/collab/doc/';
    if (pathname.startsWith(docPrefix)) {
      const encodedPageId = pathname.slice(docPrefix.length);
      let pageId = '';
      try {
        pageId = decodeURIComponent(encodedPageId);
      } catch {
        pageId = '';
      }
      if (!PAGE_ID_PATTERN.test(pageId)) {
        socket.write('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
        socket.destroy();
        return true;
      }

      wss.handleUpgrade(req, socket, head, (ws) => {
        attachDocConnection(ws, pageId);
      });
      return true;
    }

    socket.write('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return true;
  };

  const evictPages = (pageIds: string[]): void => {
    const idSet = new Set(pageIds);
    for (const room of Array.from(rooms.values())) {
      if (idSet.has(room.pageId)) {
        destroyRoom(room);
      }
    }
  };

  const resetAllRooms = (): void => {
    for (const room of Array.from(rooms.values())) {
      destroyRoom(room);
    }
    broadcastWorkspaceEvent({
      type: 'project:switched',
      projectKey: deps.getProjectKey(),
    });
  };

  const closeAllConnections = (): void => {
    for (const room of Array.from(rooms.values())) {
      for (const conn of room.conns.keys()) {
        try {
          conn.close(1001, 'Server restarting');
        } catch {
          // ignore
        }
      }
    }
    for (const client of Array.from(workspaceClients.values())) {
      try {
        client.ws.close(1001, 'Server restarting');
      } catch {
        // ignore
      }
    }
  };

  const shutdown = (): void => {
    clearInterval(heartbeatInterval);
    for (const room of Array.from(rooms.values())) {
      destroyRoom(room);
    }
    closeAllConnections();
    try {
      wss.close();
    } catch {
      // ignore
    }
  };

  return {
    handleUpgrade,
    broadcastWorkspaceEvent,
    evictPages,
    resetAllRooms,
    closeAllConnections,
    shutdown,
  };
}
