import * as Y from 'yjs';
import * as syncProtocol from 'y-protocols/sync';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as encoding from 'lib0/encoding';
import * as decoding from 'lib0/decoding';
import type {
  AiTokenUsageSummary,
  CustomThemeDefinition,
  EntityRecord,
  EntitySchema,
  ThemeId,
  TtsCacheSummary,
  WikiPage,
  WikiSnippet,
  WorkspaceProfile,
} from '../types/wiki';

const MSG_SYNC = 0;
const MSG_AWARENESS = 1;
const MSG_AUTH = 2;
const MSG_SEED_CONTROL = 3;

const SEED_ALLOWED = 1;
const SEED_COMPLETE = 2;

const COLLAB_IDENTITY_STORAGE_KEY = 'codexia_collab_identity_v1';
const HEX_COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

export const COLLABORATOR_COLORS = [
  { label: 'Royal Blue', value: '#1a73e8' },
  { label: 'Emerald', value: '#059669' },
  { label: 'Violet', value: '#7c3aed' },
  { label: 'Rose', value: '#e11d48' },
  { label: 'Amber', value: '#d97706' },
  { label: 'Teal', value: '#0d9488' },
  { label: 'Indigo', value: '#4f46e5' },
  { label: 'Crimson', value: '#dc2626' },
  { label: 'Sky', value: '#0284c7' },
  { label: 'Orchid', value: '#c026d3' },
];

export interface CollaboratorIdentity {
  id: string;
  name: string;
  color: string;
}

export interface CollaboratorPresence extends CollaboratorIdentity {
  activePageId: string | null;
}

export type WorkspaceSocketEvent =
  | { type: 'presence'; users: CollaboratorPresence[] }
  | { type: 'page:created'; page: WikiPage }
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
  | { type: 'styles:updated'; profile: WorkspaceProfile }
  | { type: 'snippets:updated'; snippets: WikiSnippet[] }
  | { type: 'schemas:updated'; schemas: EntitySchema[] }
  | { type: 'entities:updated'; entities: EntityRecord[] }
  | { type: 'saved-colors:updated'; savedColors: string[] }
  | { type: 'token-usage:updated'; summary: AiTokenUsageSummary }
  | { type: 'tts-cache:updated'; summary: TtsCacheSummary }
  | { type: 'themes:updated'; defaultTheme: ThemeId; customThemes: CustomThemeDefinition[] }
  | { type: 'workspace:meta-updated'; profile: WorkspaceProfile }
  | { type: 'project:switched'; projectKey: string };

function randomHex(bytesLen = 6): string {
  const bytes = new Uint8Array(bytesLen);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytesLen; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function sanitizeCollaboratorColor(color: string): string {
  const trimmed = (color || '').trim();
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed : COLLABORATOR_COLORS[0].value;
}

export function sanitizeCollaboratorName(name: string): string {
  const cleaned = (name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 32);
  return cleaned || 'Author';
}

export function getCollaboratorIdentity(): CollaboratorIdentity {
  try {
    const raw = localStorage.getItem(COLLAB_IDENTITY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CollaboratorIdentity>;
      if (parsed && typeof parsed.id === 'string' && parsed.id.trim()) {
        return {
          id: parsed.id.trim().slice(0, 64),
          name: sanitizeCollaboratorName(parsed.name || 'Author'),
          color: sanitizeCollaboratorColor(parsed.color || COLLABORATOR_COLORS[0].value),
        };
      }
    }
  } catch {
    // ignore storage errors
  }

  const colorPick =
    COLLABORATOR_COLORS[Math.floor(Math.random() * COLLABORATOR_COLORS.length)].value;
  const suffix = Math.floor(10 + Math.random() * 90);
  const created: CollaboratorIdentity = {
    id: `u-${randomHex(6)}`,
    name: `Author ${suffix}`,
    color: colorPick,
  };
  saveCollaboratorIdentity(created);
  return created;
}

export function saveCollaboratorIdentity(identity: CollaboratorIdentity): CollaboratorIdentity {
  const clean: CollaboratorIdentity = {
    id: (identity.id || `u-${randomHex(6)}`).trim().slice(0, 64),
    name: sanitizeCollaboratorName(identity.name),
    color: sanitizeCollaboratorColor(identity.color),
  };
  try {
    localStorage.setItem(COLLAB_IDENTITY_STORAGE_KEY, JSON.stringify(clean));
  } catch {
    // ignore storage errors
  }
  return clean;
}

function buildWsUrl(wsPath: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${protocol}//${window.location.host}${wsPath}`;
}

export type DocSyncStatus = 'connecting' | 'connected' | 'disconnected';

interface CodexiaDocProviderOptions {
  pageId: string;
  ydoc: Y.Doc;
  getToken: () => string;
  onSeedDecision?: (shouldSeed: boolean) => void;
  onStatusChange?: (status: DocSyncStatus) => void;
}

export class CodexiaDocProvider {
  public readonly ydoc: Y.Doc;
  public readonly awareness: awarenessProtocol.Awareness;
  private readonly pageId: string;
  private readonly getToken: () => string;
  private readonly onSeedDecision?: (shouldSeed: boolean) => void;
  private readonly onStatusChange?: (status: DocSyncStatus) => void;

  private ws: WebSocket | null = null;
  private active = false;
  private reconnectTimer: number | null = null;
  private fallbackSeedTimer: number | null = null;
  private reconnectAttempts = 0;
  private seedDecisionDelivered = false;
  private authenticated = false;

  constructor(options: CodexiaDocProviderOptions) {
    this.pageId = options.pageId;
    this.ydoc = options.ydoc;
    this.getToken = options.getToken;
    this.onSeedDecision = options.onSeedDecision;
    this.onStatusChange = options.onStatusChange;
    this.awareness = new awarenessProtocol.Awareness(this.ydoc);
  }

  public start(): void {
    if (this.active) return;
    this.active = true;
    this.reconnectAttempts = 0;

    this.ydoc.on('update', this.handleYDocUpdate);
    this.awareness.on('update', this.handleAwarenessUpdate);
    window.addEventListener('beforeunload', this.handleBeforeUnload);

    if (!this.seedDecisionDelivered) {
      this.fallbackSeedTimer = window.setTimeout(() => {
        if (this.active && !this.seedDecisionDelivered) {
          this.seedDecisionDelivered = true;
          this.onSeedDecision?.(true);
        }
      }, 1800);
    }

    this.connect();
  }

  private handleBeforeUnload = () => {
    try {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.ydoc.clientID], 'local');
    } catch {
      // ignore
    }
  };

  private handleYDocUpdate = (update: Uint8Array, origin: unknown) => {
    if (origin === this || !this.active) return;
    if (!this.authenticated || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SYNC);
    syncProtocol.writeUpdate(enc, update);
    this.sendBinary(encoding.toUint8Array(enc));
  };

  private handleAwarenessUpdate = (
    { added, updated, removed }: { added: number[]; updated: number[]; removed: number[] },
    origin: unknown
  ) => {
    if (origin === this || !this.active) return;
    if (!this.authenticated || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    const changedClients = [...added, ...updated, ...removed];
    if (changedClients.length === 0) return;

    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_AWARENESS);
    encoding.writeVarUint8Array(
      enc,
      awarenessProtocol.encodeAwarenessUpdate(this.awareness, changedClients)
    );
    this.sendBinary(encoding.toUint8Array(enc));
  };

  private sendBinary(bytes: Uint8Array): void {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(new Uint8Array(bytes));
    } catch {
      // ignore transient send errors
    }
  }

  public notifySeedComplete(): void {
    if (!this.authenticated || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const enc = encoding.createEncoder();
    encoding.writeVarUint(enc, MSG_SEED_CONTROL);
    encoding.writeVarUint(enc, SEED_COMPLETE);
    this.sendBinary(encoding.toUint8Array(enc));
  }

  private connect(): void {
    if (!this.active) return;
    this.onStatusChange?.('connecting');
    this.authenticated = false;

    const url = buildWsUrl(`/ws/collab/doc/${encodeURIComponent(this.pageId)}`);
    let ws: WebSocket;
    try {
      ws = new WebSocket(url);
      ws.binaryType = 'arraybuffer';
    } catch {
      this.scheduleReconnect();
      return;
    }

    this.ws = ws;

    ws.onopen = () => {
      if (!this.active || this.ws !== ws) return;
      // Send authentication frame first before any Yjs messages
      const authEnc = encoding.createEncoder();
      encoding.writeVarUint(authEnc, MSG_AUTH);
      encoding.writeVarString(authEnc, this.getToken() || '');
      this.sendBinary(encoding.toUint8Array(authEnc));
    };

    ws.onmessage = (event) => {
      if (!this.active || this.ws !== ws) return;
      if (!(event.data instanceof ArrayBuffer)) return;
      const bytes = new Uint8Array(event.data);
      if (bytes.length === 0) return;

      try {
        const decoder = decoding.createDecoder(bytes);
        const messageType = decoding.readVarUint(decoder);

        if (!this.authenticated) {
          this.authenticated = true;
          this.reconnectAttempts = 0;
          this.onStatusChange?.('connected');

          // Push our local state vector & awareness right after server accepts auth
          const step1Enc = encoding.createEncoder();
          encoding.writeVarUint(step1Enc, MSG_SYNC);
          syncProtocol.writeSyncStep1(step1Enc, this.ydoc);
          this.sendBinary(encoding.toUint8Array(step1Enc));

          if (this.awareness.getLocalState() !== null) {
            const awEnc = encoding.createEncoder();
            encoding.writeVarUint(awEnc, MSG_AWARENESS);
            encoding.writeVarUint8Array(
              awEnc,
              awarenessProtocol.encodeAwarenessUpdate(this.awareness, [this.ydoc.clientID])
            );
            this.sendBinary(encoding.toUint8Array(awEnc));
          }
        }

        if (messageType === MSG_SYNC) {
          const encoder = encoding.createEncoder();
          encoding.writeVarUint(encoder, MSG_SYNC);
          syncProtocol.readSyncMessage(decoder, encoder, this.ydoc, this);
          if (encoding.length(encoder) > 1) {
            this.sendBinary(encoding.toUint8Array(encoder));
          }
        } else if (messageType === MSG_AWARENESS) {
          const update = decoding.readVarUint8Array(decoder);
          awarenessProtocol.applyAwarenessUpdate(this.awareness, update, this);
        } else if (messageType === MSG_SEED_CONTROL) {
          const signal = decoding.readVarUint(decoder);
          if (this.fallbackSeedTimer) {
            window.clearTimeout(this.fallbackSeedTimer);
            this.fallbackSeedTimer = null;
          }
          if (!this.seedDecisionDelivered) {
            this.seedDecisionDelivered = true;
            this.onSeedDecision?.(signal === SEED_ALLOWED);
          } else if (signal === SEED_ALLOWED && this.ydoc.getXmlFragment('default').length === 0) {
            this.onSeedDecision?.(true);
          }
        }
      } catch {
        // Ignore malformed server frames
      }
    };

    ws.onclose = (event) => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.authenticated = false;
      if (!this.active) return;
      this.onStatusChange?.('disconnected');

      // Remove remote awareness states on disconnect so stale remote cursors don't linger
      const remoteIds = Array.from(this.awareness.getStates().keys()).filter(
        (id) => id !== this.ydoc.clientID
      );
      if (remoteIds.length > 0) {
        awarenessProtocol.removeAwarenessStates(this.awareness, remoteIds, this);
      }

      // Do not spin reconnect loop if auth was rejected
      if (event.code === 4401) return;
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose will follow and schedule reconnect
    };
  }

  private scheduleReconnect(): void {
    if (!this.active || this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 500 * Math.pow(1.7, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  public stop(): void {
    if (!this.active) return;
    this.active = false;
    this.authenticated = false;

    window.removeEventListener('beforeunload', this.handleBeforeUnload);
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.fallbackSeedTimer !== null) {
      window.clearTimeout(this.fallbackSeedTimer);
      this.fallbackSeedTimer = null;
    }

    // Broadcast removal of our cursor before closing the socket
    try {
      awarenessProtocol.removeAwarenessStates(this.awareness, [this.ydoc.clientID], 'local');
    } catch {
      // ignore
    }

    this.ydoc.off('update', this.handleYDocUpdate);
    this.awareness.off('update', this.handleAwarenessUpdate);

    if (this.ws) {
      try {
        this.ws.close(1000, 'Page closed');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  public destroy(): void {
    this.stop();
  }
}

interface CodexiaWorkspaceSocketOptions {
  getToken: () => string;
  initialUser: CollaboratorIdentity;
  initialPageId: string | null;
  onEvent: (event: WorkspaceSocketEvent) => void;
  onConnectionChange?: (connected: boolean) => void;
}

export class CodexiaWorkspaceSocket {
  private readonly getToken: () => string;
  private readonly onEvent: (event: WorkspaceSocketEvent) => void;
  private readonly onConnectionChange?: (connected: boolean) => void;

  private user: CollaboratorIdentity;
  private activePageId: string | null;
  private ws: WebSocket | null = null;
  private destroyed = false;
  private authenticated = false;
  private reconnectTimer: number | null = null;
  private reconnectAttempts = 0;

  constructor(options: CodexiaWorkspaceSocketOptions) {
    this.getToken = options.getToken;
    this.user = options.initialUser;
    this.activePageId = options.initialPageId;
    this.onEvent = options.onEvent;
    this.onConnectionChange = options.onConnectionChange;
    this.connect();
  }

  public updatePresence(next: { user?: CollaboratorIdentity; activePageId?: string | null }): void {
    if (next.user) this.user = next.user;
    if ('activePageId' in next) this.activePageId = next.activePageId ?? null;
    if (this.authenticated && this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(
          JSON.stringify({
            type: 'presence:update',
            user: this.user,
            activePageId: this.activePageId,
          })
        );
      } catch {
        // ignore
      }
    }
  }

  private connect(): void {
    if (this.destroyed) return;
    this.authenticated = false;
    let ws: WebSocket;
    try {
      ws = new WebSocket(buildWsUrl('/ws/collab/workspace'));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;

    ws.onopen = () => {
      if (this.destroyed || this.ws !== ws) return;
      try {
        ws.send(
          JSON.stringify({
            type: 'auth',
            token: this.getToken() || '',
            user: this.user,
            activePageId: this.activePageId,
          })
        );
      } catch {
        // ignore
      }
    };

    ws.onmessage = (event) => {
      if (this.destroyed || this.ws !== ws) return;
      if (typeof event.data !== 'string') return;
      try {
        const parsed = JSON.parse(event.data) as { type?: string };
        if (!parsed || typeof parsed !== 'object') return;
        if (parsed.type === 'auth:ok') {
          this.authenticated = true;
          this.reconnectAttempts = 0;
          this.onConnectionChange?.(true);
          return;
        }
        this.onEvent(parsed as WorkspaceSocketEvent);
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = (event) => {
      if (this.ws === ws) {
        this.ws = null;
      }
      this.authenticated = false;
      if (this.destroyed) return;
      this.onConnectionChange?.(false);
      if (event.code === 4401) return;
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnect
    };
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) return;
    const delay = Math.min(8000, 600 * Math.pow(1.7, this.reconnectAttempts));
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delay);
  }

  public destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close(1000, 'Workspace closed');
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }
}
