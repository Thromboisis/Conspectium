import { execFile } from 'child_process';
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { promisify } from 'util';
import { estimateAiTokenCost } from '../src/lib/aiPricing';
import { computeSpeechTextHash, prepareHtmlForSpeech } from '../src/lib/ttsUtils';
import {
  DEFAULT_TTS_CACHE_QUOTA_BYTES,
  type AiTokenUsage,
  type TtsCachedAudioEntry,
  type TtsCacheFormat,
  type TtsCacheKind,
  type TtsCacheSummary,
  type TtsCacheWarningLevel,
} from '../src/types/wiki';
import { createRevision, getActiveDataDir, getPage, listRevisions } from './localStore';

const execFileAsync = promisify(execFile);

const TTS_FILENAME_RE = /^tts-[a-zA-Z0-9_-]{4,100}\.(mp4|wav|mp3)$/i;
const BATCH_ID_RE = /^[a-zA-Z0-9_-]{8,80}$/;
const MIN_QUOTA_BYTES = 10 * 1024 * 1024; // 10 MB
const MAX_QUOTA_BYTES = 1000 * 1024 * 1024 * 1024; // 1000 GB
const BATCH_STAGING_TTL_MS = 15 * 60 * 1000;
const MAX_CACHE_ENTRIES = 5000;

export type TtsUrlSigner = (filename: string, downloadTitle?: string) => {
  audioUrl: string;
  downloadUrl: string;
};

interface StoredTtsCacheEntry {
  id: string;
  kind: TtsCacheKind;
  label: string;
  promptText?: string;
  textExcerpt: string;
  voiceId: string;
  model: string;
  pageId?: string;
  pageTitle?: string;
  revisionId?: string;
  contentHash: string;
  filename: string;
  format: TtsCacheFormat;
  mimeType: string;
  byteSize: number;
  durationSec?: number;
  tokenUsage?: AiTokenUsage;
  estimatedCostUsd?: number | null;
  createdAt: number;
  lastPlayedAt?: number;
}

interface TtsCacheIndexFile {
  version: 1;
  quotaBytes: number;
  preferredFormat: TtsCacheFormat;
  entries: StoredTtsCacheEntry[];
}

function resolveMediaBinary(envVarName: 'FFMPEG_PATH' | 'FFPROBE_PATH', binName: 'ffmpeg' | 'ffprobe'): string {
  const explicit = (process.env[envVarName] || '').trim();
  if (explicit) return explicit;

  const isWin = process.platform === 'win32';
  const exeName = isWin ? `${binName}.exe` : binName;
  const candidates: string[] = [];

  if (isWin) {
    const localAppData = process.env.LOCALAPPDATA || '';
    const userProfile = process.env.USERPROFILE || os.homedir();
    const programFiles = process.env.ProgramFiles || 'C:\\Program Files';
    const choco = process.env.ChocolateyInstall || 'C:\\ProgramData\\chocolatey';
    if (localAppData) {
      candidates.push(path.join(localAppData, 'Microsoft', 'WinGet', 'Links', exeName));
      // Also inspect actual WinGet package bin folders in case WinGet Links hasn't refreshed in Explorer/PATH
      const wingetPackagesDir = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages');
      try {
        if (fs.existsSync(wingetPackagesDir)) {
          for (const pkgDirName of fs.readdirSync(wingetPackagesDir)) {
            if (!/ffmpeg/i.test(pkgDirName)) continue;
            const pkgDir = path.join(wingetPackagesDir, pkgDirName);
            candidates.push(path.join(pkgDir, 'bin', exeName));
            try {
              for (const subName of fs.readdirSync(pkgDir)) {
                const subPath = path.join(pkgDir, subName);
                candidates.push(path.join(subPath, 'bin', exeName));
                candidates.push(path.join(subPath, exeName));
              }
            } catch {
              // ignore subdirectory read failures
            }
          }
        }
      } catch {
        // ignore WinGet package scan failures
      }
    }
    if (userProfile) {
      candidates.push(
        path.join(userProfile, 'scoop', 'apps', 'ffmpeg', 'current', 'bin', exeName),
        path.join(userProfile, 'scoop', 'shims', exeName),
        path.join(userProfile, 'ffmpeg', 'bin', exeName)
      );
    }
    candidates.push(
      path.join('C:\\ffmpeg\\bin', exeName),
      path.join('C:\\Tools\\ffmpeg\\bin', exeName),
      path.join(programFiles, 'ffmpeg', 'bin', exeName),
      path.join(choco, 'bin', exeName),
      path.join(choco, 'lib', 'ffmpeg', 'tools', 'ffmpeg', 'bin', exeName)
    );
  } else {
    candidates.push(
      path.join('/opt/homebrew/bin', exeName),
      path.join('/usr/local/bin', exeName),
      path.join('/usr/bin', exeName),
      path.join('/bin', exeName),
      path.join('/snap/bin', exeName)
    );
  }

  for (const candidate of candidates) {
    try {
      if (fs.existsSync(candidate)) {
        return candidate;
      }
    } catch {
      // ignore permission/stat errors
    }
  }

  return binName;
}

function getFfmpegBin(): string {
  return resolveMediaBinary('FFMPEG_PATH', 'ffmpeg');
}

function getFfprobeBin(): string {
  return resolveMediaBinary('FFPROBE_PATH', 'ffprobe');
}

let cachedFfmpegAvailable: boolean | null = null;
let lastFfmpegProbeAt = 0;

export async function isFfmpegAvailable(): Promise<boolean> {
  if (cachedFfmpegAvailable === true) {
    return true;
  }
  const now = Date.now();
  if (cachedFfmpegAvailable === false && now - lastFfmpegProbeAt < 15000) {
    return false;
  }
  lastFfmpegProbeAt = now;
  try {
    await execFileAsync(getFfmpegBin(), ['-version'], { timeout: 4000 });
    cachedFfmpegAvailable = true;
  } catch {
    cachedFfmpegAvailable = false;
  }
  return cachedFfmpegAvailable;
}

export function getFfmpegAvailableSync(): boolean {
  return cachedFfmpegAvailable === true;
}

// Kick off background probe right away so initial workspace summary knows ffmpeg capability
void isFfmpegAvailable();

function getTtsCacheRoot(dataDir: string): string {
  return path.join(dataDir, 'tts-cache');
}

function getTtsCacheFilesDir(dataDir: string): string {
  return path.join(getTtsCacheRoot(dataDir), 'files');
}

function getTtsCacheIndexFile(dataDir: string): string {
  return path.join(getTtsCacheRoot(dataDir), 'index.json');
}

function getBatchStagingRoot(): string {
  return path.join(os.tmpdir(), 'conspectium-tts-batches');
}

function assertSafeInside(baseDir: string, targetPath: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (resolvedTarget !== resolvedBase && !resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Invalid TTS cache file path outside workspace.');
  }
  return resolvedTarget;
}

function writeJsonAtomic(filePath: string, data: unknown): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = path.join(dir, `.tmp-${crypto.randomBytes(6).toString('hex')}.json`);
  try {
    fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf8');
    moveFileCrossDeviceSafe(tmpPath, filePath);
  } finally {
    try {
      if (fs.existsSync(tmpPath)) {
        fs.unlinkSync(tmpPath);
      }
    } catch {
      // ignore temp cleanup errors
    }
  }
}

export function isValidTtsCacheFilename(filename: string): boolean {
  return typeof filename === 'string' && TTS_FILENAME_RE.test(filename);
}

export function clampQuotaBytes(raw: unknown): number {
  const num = Number(raw);
  if (!Number.isFinite(num) || num <= 0) return DEFAULT_TTS_CACHE_QUOTA_BYTES;
  return Math.max(MIN_QUOTA_BYTES, Math.min(MAX_QUOTA_BYTES, Math.round(num)));
}

function sanitizeFormat(raw: unknown): TtsCacheFormat {
  return raw === 'wav' ? 'wav' : 'mp4';
}

function sanitizeKind(raw: unknown): TtsCacheKind {
  if (raw === 'page' || raw === 'chat-response' || raw === 'inline-response' || raw === 'selection') {
    return raw;
  }
  return 'selection';
}

function readIndexFile(dataDir: string): TtsCacheIndexFile {
  const indexPath = getTtsCacheIndexFile(dataDir);
  if (!fs.existsSync(indexPath)) {
    return {
      version: 1,
      quotaBytes: DEFAULT_TTS_CACHE_QUOTA_BYTES,
      preferredFormat: 'mp4',
      entries: [],
    };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(indexPath, 'utf8')) as Partial<TtsCacheIndexFile>;
    const rawEntries = Array.isArray(parsed.entries) ? parsed.entries : [];
    const filesDir = getTtsCacheFilesDir(dataDir);
    const validEntries: StoredTtsCacheEntry[] = [];
    for (const item of rawEntries.slice(0, MAX_CACHE_ENTRIES)) {
      if (!item || typeof item !== 'object') continue;
      if (typeof item.id !== 'string' || !item.id.trim()) continue;
      if (typeof item.filename !== 'string' || !isValidTtsCacheFilename(item.filename)) continue;
      if (typeof item.contentHash !== 'string' || !item.contentHash.trim()) continue;
      const diskPath = assertSafeInside(filesDir, path.join(filesDir, item.filename));
      let statSize = typeof item.byteSize === 'number' && Number.isFinite(item.byteSize) ? item.byteSize : 0;
      try {
        if (!fs.existsSync(diskPath)) continue;
        const st = fs.statSync(diskPath);
        if (!st.isFile() || st.size <= 0) continue;
        statSize = st.size;
      } catch {
        continue;
      }
      const ext = path.extname(item.filename).replace(/^\./, '').toLowerCase();
      const format: TtsCacheFormat = ext === 'mp4' ? 'mp4' : 'wav';
      validEntries.push({
        id: item.id.trim(),
        kind: sanitizeKind(item.kind),
        label: String(item.label || 'Cached Audio').slice(0, 200),
        promptText:
          typeof item.promptText === 'string' && item.promptText.trim()
            ? item.promptText.trim().slice(0, 2000)
            : undefined,
        textExcerpt: String(item.textExcerpt || '').slice(0, 500),
        voiceId: String(item.voiceId || 'Kore').slice(0, 80),
        model: String(item.model || '').slice(0, 120),
        pageId:
          typeof item.pageId === 'string' && item.pageId.trim() ? item.pageId.trim().slice(0, 128) : undefined,
        pageTitle:
          typeof item.pageTitle === 'string' && item.pageTitle.trim()
            ? item.pageTitle.trim().slice(0, 200)
            : undefined,
        revisionId:
          typeof item.revisionId === 'string' && item.revisionId.trim()
            ? item.revisionId.trim().slice(0, 128)
            : undefined,
        contentHash: item.contentHash.trim().slice(0, 128),
        filename: item.filename,
        format,
        mimeType: format === 'mp4' ? 'audio/mp4' : ext === 'mp3' ? 'audio/mpeg' : 'audio/wav',
        byteSize: statSize,
        durationSec:
          typeof item.durationSec === 'number' && Number.isFinite(item.durationSec) && item.durationSec > 0
            ? Number(item.durationSec.toFixed(2))
            : undefined,
        tokenUsage: item.tokenUsage,
        estimatedCostUsd:
          item.estimatedCostUsd === null || typeof item.estimatedCostUsd === 'number'
            ? item.estimatedCostUsd
            : undefined,
        createdAt:
          typeof item.createdAt === 'number' && Number.isFinite(item.createdAt)
            ? item.createdAt
            : Date.now(),
        lastPlayedAt:
          typeof item.lastPlayedAt === 'number' && Number.isFinite(item.lastPlayedAt)
            ? item.lastPlayedAt
            : undefined,
      });
    }
    validEntries.sort((a, b) => b.createdAt - a.createdAt);
    return {
      version: 1,
      quotaBytes: clampQuotaBytes(parsed.quotaBytes),
      preferredFormat: sanitizeFormat(parsed.preferredFormat),
      entries: validEntries,
    };
  } catch {
    return {
      version: 1,
      quotaBytes: DEFAULT_TTS_CACHE_QUOTA_BYTES,
      preferredFormat: 'mp4',
      entries: [],
    };
  }
}

function saveIndexFile(dataDir: string, index: TtsCacheIndexFile): void {
  writeJsonAtomic(getTtsCacheIndexFile(dataDir), index);
}

export function buildSummaryFromIndex(
  index: TtsCacheIndexFile,
  ffmpegAvailable: boolean,
  signer: TtsUrlSigner
): TtsCacheSummary {
  const usedBytes = index.entries.reduce((sum, e) => sum + (e.byteSize || 0), 0);
  const quotaBytes = clampQuotaBytes(index.quotaBytes);
  const ratio = quotaBytes > 0 ? usedBytes / quotaBytes : 0;
  const percentUsed = Number((ratio * 100).toFixed(1));
  const warningLevel: TtsCacheWarningLevel =
    usedBytes >= quotaBytes ? 'exceeded' : ratio >= 0.85 ? 'near' : 'ok';

  const entries: TtsCachedAudioEntry[] = index.entries.map((e) => {
    const downloadBase = e.pageTitle ? `${e.pageTitle}-${e.voiceId}` : `${e.label}-${e.voiceId}`;
    const urls = signer(e.filename, downloadBase);
    return {
      ...e,
      audioUrl: urls.audioUrl,
      downloadUrl: urls.downloadUrl,
    };
  });

  return {
    quotaBytes,
    usedBytes,
    percentUsed,
    warningLevel,
    preferredFormat: index.preferredFormat,
    ffmpegAvailable,
    entryCount: entries.length,
    entries,
  };
}

export async function getTtsCacheSummary(signer: TtsUrlSigner): Promise<TtsCacheSummary> {
  const dataDir = getActiveDataDir();
  const ffmpeg = await isFfmpegAvailable();
  if (!dataDir) {
    return {
      quotaBytes: DEFAULT_TTS_CACHE_QUOTA_BYTES,
      usedBytes: 0,
      percentUsed: 0,
      warningLevel: 'ok',
      preferredFormat: 'mp4',
      ffmpegAvailable: ffmpeg,
      entryCount: 0,
      entries: [],
    };
  }
  const index = readIndexFile(dataDir);
  return buildSummaryFromIndex(index, ffmpeg, signer);
}

export function getTtsCachePreferences(): {
  quotaBytes: number;
  preferredFormat: TtsCacheFormat;
} {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    return { quotaBytes: DEFAULT_TTS_CACHE_QUOTA_BYTES, preferredFormat: 'mp4' };
  }
  const idx = readIndexFile(dataDir);
  return { quotaBytes: idx.quotaBytes, preferredFormat: idx.preferredFormat };
}

export async function updateTtsCacheSettings(
  updates: { quotaBytes?: number; preferredFormat?: TtsCacheFormat },
  signer: TtsUrlSigner
): Promise<TtsCacheSummary> {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  const ffmpeg = await isFfmpegAvailable();
  const index = readIndexFile(dataDir);
  if (updates.quotaBytes !== undefined) {
    index.quotaBytes = clampQuotaBytes(updates.quotaBytes);
  }
  if (updates.preferredFormat === 'mp4' || updates.preferredFormat === 'wav') {
    index.preferredFormat = updates.preferredFormat;
  }
  saveIndexFile(dataDir, index);
  return buildSummaryFromIndex(index, ffmpeg, signer);
}

export async function findMatchingCachedAudio(
  params: {
    kind: TtsCacheKind;
    contentHash: string;
    voiceId: string;
    pageId?: string | null;
  },
  signer: TtsUrlSigner
): Promise<TtsCachedAudioEntry | null> {
  const dataDir = getActiveDataDir();
  if (!dataDir) return null;
  const hash = String(params.contentHash || '').trim();
  const voice = String(params.voiceId || '').trim();
  if (!hash || !voice) return null;

  const index = readIndexFile(dataDir);
  const pageIdClean = typeof params.pageId === 'string' && params.pageId.trim() ? params.pageId.trim() : undefined;

  const match = index.entries.find((e) => {
    if (e.contentHash !== hash || e.voiceId !== voice) return false;
    if (params.kind === 'page') {
      return e.kind === 'page' && (!pageIdClean || e.pageId === pageIdClean);
    }
    return e.kind === params.kind || (!pageIdClean && e.kind !== 'page');
  });

  if (!match) return null;

  // For page audio, ensure the audio matches a page/version that still belongs to this contentHash
  if (params.kind === 'page' && pageIdClean) {
    try {
      const livePage = getPage(pageIdClean);
      if (livePage) {
        const liveHash = computeSpeechTextHash(
          prepareHtmlForSpeech(livePage.contentHtml, livePage.title)
        );
        if (liveHash !== hash) {
          // Live page changed away from this audio's content hash -> do not treat as live page hit
          return null;
        }
      }
    } catch {
      // ignore
    }
  }

  match.lastPlayedAt = Date.now();
  saveIndexFile(dataDir, index);
  const downloadBase = match.pageTitle ? `${match.pageTitle}-${match.voiceId}` : `${match.label}-${match.voiceId}`;
  const urls = signer(match.filename, downloadBase);
  return {
    ...match,
    audioUrl: urls.audioUrl,
    downloadUrl: urls.downloadUrl,
  };
}

export async function touchCachedAudioPlayed(
  entryId: string,
  signer: TtsUrlSigner
): Promise<TtsCacheSummary | null> {
  const dataDir = getActiveDataDir();
  if (!dataDir) return null;
  const ffmpeg = await isFfmpegAvailable();
  const index = readIndexFile(dataDir);
  const found = index.entries.find((e) => e.id === entryId);
  if (!found) return null;
  found.lastPlayedAt = Date.now();
  saveIndexFile(dataDir, index);
  return buildSummaryFromIndex(index, ffmpeg, signer);
}

function cleanStaleBatches(): void {
  const root = getBatchStagingRoot();
  if (!fs.existsSync(root)) return;
  const now = Date.now();
  try {
    for (const dirName of fs.readdirSync(root)) {
      const dirPath = path.join(root, dirName);
      try {
        const st = fs.statSync(dirPath);
        if (now - st.mtimeMs > BATCH_STAGING_TTL_MS) {
          fs.rmSync(dirPath, { recursive: true, force: true });
        }
      } catch {
        // ignore
      }
    }
  } catch {
    // ignore
  }
}

export function extForMimeType(mimeType: string): 'wav' | 'mp3' | 'ogg' {
  const m = String(mimeType || '').toLowerCase();
  if (m.includes('mp3') || m.includes('mpeg')) return 'mp3';
  if (m.includes('ogg')) return 'ogg';
  return 'wav';
}

export function saveTempBatchChunk(params: {
  batchId: string;
  chunkIndex: number;
  buffer: Buffer;
  mimeType: string;
}): void {
  const batchId = String(params.batchId || '').trim();
  if (!BATCH_ID_RE.test(batchId)) {
    throw new Error('Invalid audio staging batch ID.');
  }
  const idx = Math.max(0, Math.floor(Number(params.chunkIndex) || 0));
  if (idx > 500) {
    throw new Error('Chunk index out of range.');
  }
  cleanStaleBatches();
  const batchDir = assertSafeInside(getBatchStagingRoot(), path.join(getBatchStagingRoot(), batchId));
  fs.mkdirSync(batchDir, { recursive: true });
  const ext = extForMimeType(params.mimeType);
  const filename = `chunk-${String(idx).padStart(4, '0')}.${ext}`;
  const target = assertSafeInside(batchDir, path.join(batchDir, filename));
  fs.writeFileSync(target, params.buffer);
}

export function discardTempBatch(batchId: string): void {
  const clean = String(batchId || '').trim();
  if (!BATCH_ID_RE.test(clean)) return;
  try {
    const batchDir = assertSafeInside(getBatchStagingRoot(), path.join(getBatchStagingRoot(), clean));
    if (fs.existsSync(batchDir)) {
      fs.rmSync(batchDir, { recursive: true, force: true });
    }
  } catch {
    // ignore
  }
}

function concatWavBuffers(buffers: Buffer[]): Buffer | null {
  if (buffers.length === 0) return null;
  if (buffers.length === 1) return buffers[0];
  // Check that every buffer starts with a valid 44-byte RIFF WAVE PCM header
  const pcmChunks: Buffer[] = [];
  let templateHeader: Buffer | null = null;
  for (const buf of buffers) {
    if (buf.length <= 44) return null;
    if (buf.subarray(0, 4).toString('ascii') !== 'RIFF' || buf.subarray(8, 12).toString('ascii') !== 'WAVE') {
      return null;
    }
    const dataMarkerIndex = buf.indexOf(Buffer.from('data'), 12);
    if (dataMarkerIndex < 0 || dataMarkerIndex + 8 > buf.length) {
      return null;
    }
    const pcmStart = dataMarkerIndex + 8;
    if (!templateHeader) {
      templateHeader = Buffer.from(buf.subarray(0, pcmStart));
    }
    pcmChunks.push(buf.subarray(pcmStart));
  }
  if (!templateHeader) return null;
  const pcmCombined = Buffer.concat(pcmChunks);
  const out = Buffer.concat([templateHeader, pcmCombined]);
  // Patch RIFF total size (offset 4) and data chunk size (last 4 bytes of templateHeader)
  out.writeUInt32LE(Math.max(0, out.length - 8), 4);
  out.writeUInt32LE(pcmCombined.length, templateHeader.length - 4);
  return out;
}

function estimateWavDurationSec(buf: Buffer): number | undefined {
  if (buf.length <= 44) return undefined;
  if (buf.subarray(0, 4).toString('ascii') !== 'RIFF') return undefined;
  const byteRate = buf.readUInt32LE(28);
  if (!Number.isFinite(byteRate) || byteRate <= 0) return undefined;
  return Number(((buf.length - 44) / byteRate).toFixed(2));
}

async function probeAudioDurationSec(filePath: string): Promise<number | undefined> {
  try {
    const { stdout } = await execFileAsync(
      getFfprobeBin(),
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=noprint_wrappers=1:nokey=1',
        filePath,
      ],
      { timeout: 6000 }
    );
    const parsed = Number.parseFloat(String(stdout || '').trim());
    if (Number.isFinite(parsed) && parsed > 0) {
      return Number(parsed.toFixed(2));
    }
  } catch {
    // ignore
  }
  return undefined;
}

function formatConcatFileLine(inputPath: string): string {
  const normalized = inputPath.replace(/\\/g, '/').replace(/'/g, "'\\''");
  return `file '${normalized}'`;
}

function moveFileCrossDeviceSafe(srcPath: string, destPath: string): void {
  try {
    fs.renameSync(srcPath, destPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'EXDEV' || code === 'EPERM' || code === 'EBUSY' || code === 'EACCES') {
      fs.copyFileSync(srcPath, destPath);
      try {
        fs.unlinkSync(srcPath);
      } catch {
        // ignore temp cleanup failure
      }
      return;
    }
    throw err;
  }
}

async function execFfmpeg(args: string[], timeoutMs: number): Promise<void> {
  try {
    await execFileAsync(getFfmpegBin(), args, { timeout: timeoutMs });
  } catch (err) {
    const errObj = err as Error & { stderr?: string | Buffer };
    const stderrText =
      typeof errObj?.stderr === 'string'
        ? errObj.stderr
        : Buffer.isBuffer(errObj?.stderr)
          ? errObj.stderr.toString('utf8')
          : '';
    const lastLine = stderrText
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
      .slice(-2)
      .join(' | ');
    const baseMsg = err instanceof Error ? err.message : String(err);
    throw new Error(lastLine ? `${baseMsg} (${lastLine})` : baseMsg);
  }
}

async function transcodeToMp4File(inputPaths: string[], outputFilePath: string): Promise<void> {
  if (inputPaths.length === 0) {
    throw new Error('No audio inputs provided for MP4 encoding.');
  }

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conspectium-mp4-'));
  const tmpOut = path.join(workDir, 'output.mp4');
  try {
    if (inputPaths.length === 1) {
      await execFfmpeg(
        [
          '-y',
          '-i',
          inputPaths[0],
          '-vn',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-ar',
          '24000',
          '-movflags',
          '+faststart',
          '-f',
          'mp4',
          tmpOut,
        ],
        90000
      );
    } else {
      const listPath = path.join(workDir, 'concat.txt');
      const listLines = inputPaths.map(formatConcatFileLine);
      fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
      await execFfmpeg(
        [
          '-y',
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          listPath,
          '-vn',
          '-c:a',
          'aac',
          '-b:a',
          '96k',
          '-ar',
          '24000',
          '-movflags',
          '+faststart',
          '-f',
          'mp4',
          tmpOut,
        ],
        120000
      );
    }
    if (!fs.existsSync(tmpOut) || fs.statSync(tmpOut).size <= 0) {
      throw new Error('ffmpeg finished without producing an MP4 file.');
    }
    moveFileCrossDeviceSafe(tmpOut, outputFilePath);
  } finally {
    try {
      fs.rmSync(workDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup errors
    }
  }
}

/**
 * Ensures cached page audio anchors permanently to a PageRevision snapshot
 * whenever the cached audio's content hash matches the live page (or an existing revision).
 */
function ensurePageRevisionForSpeechHash(params: {
  pageId?: string | null;
  contentHash: string;
  voiceId: string;
}): string | undefined {
  const pageId = typeof params.pageId === 'string' && params.pageId.trim() ? params.pageId.trim() : '';
  const targetHash = String(params.contentHash || '').trim();
  if (!pageId || !targetHash) return undefined;

  try {
    const revisions = listRevisions(pageId);
    for (const rev of revisions) {
      const revHash = computeSpeechTextHash(prepareHtmlForSpeech(rev.contentHtml, rev.title));
      if (revHash === targetHash) {
        return rev.id;
      }
    }

    const page = getPage(pageId);
    if (!page) return undefined;
    const liveHash = computeSpeechTextHash(prepareHtmlForSpeech(page.contentHtml, page.title));
    if (liveHash !== targetHash) {
      // Live page text was already modified while audio was generating; do not anchor stale audio to new text
      return undefined;
    }

    const createdRev = createRevision({
      pageId,
      title: page.title || 'Untitled Page',
      contentHtml: page.contentHtml,
      summary: `Voiced version (${params.voiceId})`,
    });
    return createdRev.id;
  } catch {
    return undefined;
  }
}

export async function createCachedAudioFromChunkFiles(
  params: {
    inputFiles: Array<{ filePath: string; mimeType: string }>;
    kind: TtsCacheKind;
    label: string;
    promptText?: string;
    textExcerpt: string;
    voiceId: string;
    model: string;
    pageId?: string | null;
    pageTitle?: string;
    contentHash: string;
    tokenUsage?: AiTokenUsage;
  },
  signer: TtsUrlSigner
): Promise<{ entry: TtsCachedAudioEntry; summary: TtsCacheSummary; warning?: string }> {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  if (params.inputFiles.length === 0) {
    throw new Error('No audio data available to cache.');
  }

  const index = readIndexFile(dataDir);
  const ffmpeg = await isFfmpegAvailable();
  const filesDir = getTtsCacheFilesDir(dataDir);
  fs.mkdirSync(filesDir, { recursive: true });

  const id = `tts-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`;
  let wantMp4 = index.preferredFormat === 'mp4' && ffmpeg;

  let finalFilename = '';
  let finalFormat: TtsCacheFormat = wantMp4 ? 'mp4' : 'wav';
  let finalMime = wantMp4 ? 'audio/mp4' : 'audio/wav';
  let durationSec: number | undefined;
  let mp4FallbackWarning: string | undefined;

  if (wantMp4) {
    try {
      finalFilename = `${id}.mp4`;
      const outPath = assertSafeInside(filesDir, path.join(filesDir, finalFilename));
      await transcodeToMp4File(
        params.inputFiles.map((f) => f.filePath),
        outPath
      );
      durationSec = await probeAudioDurationSec(outPath);
    } catch (mp4Err) {
      const detail = mp4Err instanceof Error ? mp4Err.message : String(mp4Err);
      console.error('[TTS Cache] MP4 encoding failed, falling back to WAV:', detail);
      mp4FallbackWarning = `MP4 encoding failed (${detail.slice(0, 120)}); saved as WAV instead.`;
      wantMp4 = false;
    }
  }

  if (!wantMp4) {
    const buffers = params.inputFiles.map((f) => fs.readFileSync(f.filePath));
    const firstExt = extForMimeType(params.inputFiles[0].mimeType);
    const mergedWav = firstExt === 'wav' ? concatWavBuffers(buffers) : null;

    if (mergedWav) {
      finalFilename = `${id}.wav`;
      finalFormat = 'wav';
      finalMime = 'audio/wav';
      const outPath = assertSafeInside(filesDir, path.join(filesDir, finalFilename));
      fs.writeFileSync(outPath, mergedWav);
      durationSec = estimateWavDurationSec(mergedWav);
    } else if (ffmpeg) {
      // Fallback: concatenate non-WAV chunks into WAV via ffmpeg
      finalFilename = `${id}.wav`;
      finalFormat = 'wav';
      finalMime = 'audio/wav';
      const outPath = assertSafeInside(filesDir, path.join(filesDir, finalFilename));
      const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'conspectium-wav-'));
      const listPath = path.join(workDir, 'concat.txt');
      const tmpWav = path.join(workDir, 'output.wav');
      const listLines = params.inputFiles.map((f) => formatConcatFileLine(f.filePath));
      fs.writeFileSync(listPath, listLines.join('\n'), 'utf8');
      try {
        await execFileAsync(
          getFfmpegBin(),
          ['-y', '-f', 'concat', '-safe', '0', '-i', listPath, tmpWav],
          { timeout: 90000 }
        );
        moveFileCrossDeviceSafe(tmpWav, outPath);
      } finally {
        try {
          fs.rmSync(workDir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
      durationSec = await probeAudioDurationSec(outPath);
    } else {
      const ext = firstExt === 'mp3' ? 'mp3' : 'wav';
      finalFilename = `${id}.${ext}`;
      finalFormat = 'wav';
      finalMime = ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';
      const outPath = assertSafeInside(filesDir, path.join(filesDir, finalFilename));
      fs.writeFileSync(outPath, Buffer.concat(buffers));
    }
  }

  const finalPath = assertSafeInside(filesDir, path.join(filesDir, finalFilename));
  const stat = fs.statSync(finalPath);
  const pageIdClean =
    typeof params.pageId === 'string' && params.pageId.trim() ? params.pageId.trim().slice(0, 128) : undefined;
  const revisionId =
    params.kind === 'page' && pageIdClean
      ? ensurePageRevisionForSpeechHash({
          pageId: pageIdClean,
          contentHash: params.contentHash,
          voiceId: params.voiceId,
        })
      : undefined;

  const costEstimate = params.tokenUsage
    ? estimateAiTokenCost(params.model, {
        promptTokens: params.tokenUsage.promptTokens,
        outputTokens: params.tokenUsage.outputTokens,
        thoughtsTokens: params.tokenUsage.thoughtsTokens,
        totalTokens: params.tokenUsage.totalTokens,
      })
    : null;

  const now = Date.now();
  const newEntry: StoredTtsCacheEntry = {
    id,
    kind: sanitizeKind(params.kind),
    label: String(params.label || 'Read Aloud').trim().slice(0, 200) || 'Read Aloud',
    promptText:
      typeof params.promptText === 'string' && params.promptText.trim()
        ? params.promptText.trim().slice(0, 2000)
        : undefined,
    textExcerpt: String(params.textExcerpt || '').replace(/\s+/g, ' ').trim().slice(0, 320),
    voiceId: String(params.voiceId || 'Kore').trim().slice(0, 80),
    model: String(params.model || '').trim().slice(0, 120),
    pageId: pageIdClean,
    pageTitle:
      typeof params.pageTitle === 'string' && params.pageTitle.trim()
        ? params.pageTitle.trim().slice(0, 200)
        : undefined,
    revisionId,
    contentHash: String(params.contentHash || '').trim().slice(0, 128),
    filename: finalFilename,
    format: finalFormat,
    mimeType: finalMime,
    byteSize: stat.size,
    durationSec,
    tokenUsage: params.tokenUsage,
    estimatedCostUsd: costEstimate ? costEstimate.estimatedCostUsd : undefined,
    createdAt: now,
    lastPlayedAt: now,
  };

  // Replace any older duplicate entry with the exact same (kind, contentHash, voiceId, pageId)
  const replacedFiles: string[] = [];
  index.entries = index.entries.filter((existing) => {
    const sameTarget =
      existing.kind === newEntry.kind &&
      existing.contentHash === newEntry.contentHash &&
      existing.voiceId === newEntry.voiceId &&
      existing.pageId === newEntry.pageId;
    if (sameTarget) {
      replacedFiles.push(existing.filename);
      return false;
    }
    return true;
  });

  for (const oldFile of replacedFiles) {
    try {
      const oldPath = assertSafeInside(filesDir, path.join(filesDir, oldFile));
      if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
    } catch {
      // ignore
    }
  }

  index.entries = [newEntry, ...index.entries].slice(0, MAX_CACHE_ENTRIES);
  saveIndexFile(dataDir, index);

  const summary = buildSummaryFromIndex(index, ffmpeg, signer);
  const fullEntry = summary.entries.find((e) => e.id === newEntry.id) || {
    ...newEntry,
    ...signer(newEntry.filename, newEntry.pageTitle || newEntry.label),
  };
  return { entry: fullEntry, summary, warning: mp4FallbackWarning };
}

export async function createCachedAudioFromSingleBuffer(
  params: {
    buffer: Buffer;
    mimeType: string;
    kind: TtsCacheKind;
    label: string;
    promptText?: string;
    textExcerpt: string;
    voiceId: string;
    model: string;
    pageId?: string | null;
    pageTitle?: string;
    contentHash: string;
    tokenUsage?: AiTokenUsage;
  },
  signer: TtsUrlSigner
): Promise<{ entry: TtsCachedAudioEntry; summary: TtsCacheSummary; warning?: string }> {
  const tempDir = path.join(
    getBatchStagingRoot(),
    `single-${Date.now().toString(36)}-${crypto.randomBytes(4).toString('hex')}`
  );
  fs.mkdirSync(tempDir, { recursive: true });
  try {
    const ext = extForMimeType(params.mimeType);
    const tmpFile = path.join(tempDir, `chunk-0000.${ext}`);
    fs.writeFileSync(tmpFile, params.buffer);
    return await createCachedAudioFromChunkFiles(
      {
        inputFiles: [{ filePath: tmpFile, mimeType: params.mimeType }],
        kind: params.kind,
        label: params.label,
        promptText: params.promptText,
        textExcerpt: params.textExcerpt,
        voiceId: params.voiceId,
        model: params.model,
        pageId: params.pageId,
        pageTitle: params.pageTitle,
        contentHash: params.contentHash,
        tokenUsage: params.tokenUsage,
      },
      signer
    );
  } finally {
    try {
      fs.rmSync(tempDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

export async function finalizeTempBatchToCache(
  params: {
    batchId: string;
    chunkCount: number;
    kind: TtsCacheKind;
    label: string;
    promptText?: string;
    textExcerpt: string;
    voiceId: string;
    model: string;
    pageId?: string | null;
    pageTitle?: string;
    contentHash: string;
    tokenUsage?: AiTokenUsage;
  },
  signer: TtsUrlSigner
): Promise<{ entry: TtsCachedAudioEntry; summary: TtsCacheSummary; warning?: string }> {
  const batchId = String(params.batchId || '').trim();
  if (!BATCH_ID_RE.test(batchId)) {
    throw new Error('Invalid audio staging batch ID.');
  }
  const batchDir = assertSafeInside(getBatchStagingRoot(), path.join(getBatchStagingRoot(), batchId));
  if (!fs.existsSync(batchDir)) {
    throw new Error('Staged audio chunks expired or were not found.');
  }

  try {
    const files = fs
      .readdirSync(batchDir)
      .filter((f) => /^chunk-\d{4}\.(wav|mp3|ogg)$/i.test(f))
      .sort();
    if (files.length === 0) {
      throw new Error('No staged audio chunks found.');
    }

    const inputFiles = files.map((f) => {
      const ext = path.extname(f).toLowerCase();
      return {
        filePath: assertSafeInside(batchDir, path.join(batchDir, f)),
        mimeType: ext === '.mp3' ? 'audio/mpeg' : ext === '.ogg' ? 'audio/ogg' : 'audio/wav',
      };
    });

    return await createCachedAudioFromChunkFiles(
      {
        inputFiles,
        kind: params.kind,
        label: params.label,
        promptText: params.promptText,
        textExcerpt: params.textExcerpt,
        voiceId: params.voiceId,
        model: params.model,
        pageId: params.pageId,
        pageTitle: params.pageTitle,
        contentHash: params.contentHash,
        tokenUsage: params.tokenUsage,
      },
      signer
    );
  } finally {
    discardTempBatch(batchId);
  }
}

export async function deleteCachedAudioEntry(
  entryId: string,
  signer: TtsUrlSigner
): Promise<TtsCacheSummary> {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  const ffmpeg = await isFfmpegAvailable();
  const index = readIndexFile(dataDir);
  const filesDir = getTtsCacheFilesDir(dataDir);
  const target = index.entries.find((e) => e.id === entryId);
  if (target) {
    try {
      const filePath = assertSafeInside(filesDir, path.join(filesDir, target.filename));
      if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
    } catch {
      // ignore
    }
    index.entries = index.entries.filter((e) => e.id !== entryId);
    saveIndexFile(dataDir, index);
  }
  return buildSummaryFromIndex(index, ffmpeg, signer);
}

export async function pruneSupersededPageAudio(
  signer: TtsUrlSigner
): Promise<{ deletedCount: number; summary: TtsCacheSummary }> {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  const ffmpeg = await isFfmpegAvailable();
  const index = readIndexFile(dataDir);
  const filesDir = getTtsCacheFilesDir(dataDir);

  // Cache live page hashes once per pageId
  const liveHashByPageId = new Map<string, string | null>();
  let deletedCount = 0;

  const remaining: StoredTtsCacheEntry[] = [];
  for (const entry of index.entries) {
    if (entry.kind !== 'page' || !entry.pageId) {
      remaining.push(entry);
      continue;
    }

    let liveHash = liveHashByPageId.get(entry.pageId);
    if (liveHash === undefined) {
      try {
        const page = getPage(entry.pageId);
        liveHash = page
          ? computeSpeechTextHash(prepareHtmlForSpeech(page.contentHtml, page.title))
          : null;
      } catch {
        liveHash = null;
      }
      liveHashByPageId.set(entry.pageId, liveHash);
    }

    const isSuperseded = liveHash === null || liveHash !== entry.contentHash;
    if (isSuperseded) {
      deletedCount += 1;
      try {
        const fp = assertSafeInside(filesDir, path.join(filesDir, entry.filename));
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } catch {
        // ignore
      }
    } else {
      remaining.push(entry);
    }
  }

  index.entries = remaining;
  saveIndexFile(dataDir, index);
  return {
    deletedCount,
    summary: buildSummaryFromIndex(index, ffmpeg, signer),
  };
}

export async function clearAllCachedAudio(signer: TtsUrlSigner): Promise<TtsCacheSummary> {
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  const ffmpeg = await isFfmpegAvailable();
  const index = readIndexFile(dataDir);
  const filesDir = getTtsCacheFilesDir(dataDir);
  if (fs.existsSync(filesDir)) {
    for (const file of fs.readdirSync(filesDir)) {
      try {
        const fp = assertSafeInside(filesDir, path.join(filesDir, file));
        if (fs.existsSync(fp)) fs.unlinkSync(fp);
      } catch {
        // ignore
      }
    }
  }
  index.entries = [];
  saveIndexFile(dataDir, index);
  return buildSummaryFromIndex(index, ffmpeg, signer);
}

export function resolveCachedAudioFilePath(filename: string): {
  filePath: string;
  mimeType: string;
} {
  if (!isValidTtsCacheFilename(filename)) {
    throw new Error('Invalid cached audio filename.');
  }
  const dataDir = getActiveDataDir();
  if (!dataDir) {
    throw new Error('No Conspectium project is currently open.');
  }
  const filesDir = getTtsCacheFilesDir(dataDir);
  const target = assertSafeInside(filesDir, path.join(filesDir, filename));
  if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
    throw new Error('Cached audio file not found.');
  }
  const ext = path.extname(filename).replace(/^\./, '').toLowerCase();
  const mimeType =
    ext === 'mp4' ? 'audio/mp4' : ext === 'mp3' ? 'audio/mpeg' : 'audio/wav';
  return { filePath: target, mimeType };
}
