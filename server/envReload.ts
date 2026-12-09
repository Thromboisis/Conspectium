import fs from 'fs';
import path from 'path';

const MANAGED_ENV_KEYS = new Set([
  'GEMINI_API_KEY',
  'AI_BASE_URL',
  'AI_MODEL',
  'AI_API_KEY',
  'APP_PASSWORD',
  'LOCK_DATA_DIR',
  'WIKI_DATA_DIR',
]);

// Keys that were populated from the local .env file (so clearing them in .env clears them in memory
// without ever erasing externally injected container secrets like AI Studio Secrets).
const keysLoadedFromFile = new Set<string>();

let lastSignature = '';
let watcherStarted = false;

export function getActiveEnvFilePath(): string {
  if (process.env.CODEXIA_ENV_FILE && process.env.CODEXIA_ENV_FILE.trim()) {
    return path.resolve(process.env.CODEXIA_ENV_FILE.trim());
  }
  return path.resolve(process.cwd(), '.env');
}

function parseDotEnvText(rawContent: string): Record<string, string> {
  // Strip UTF-8 BOM (common when edited with Windows Notepad)
  const content = rawContent.replace(/^\uFEFF/, '');
  const result: Record<string, string> = {};

  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) {
      line = line.slice(7).trim();
    }
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;

    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();

    if (
      (val.startsWith('"') && val.endsWith('"') && val.length >= 2) ||
      (val.startsWith("'") && val.endsWith("'") && val.length >= 2)
    ) {
      val = val.slice(1, -1).trim();
    } else {
      // Strip trailing inline comment preceded by whitespace (e.g. KEY=abc # comment)
      const commentIdx = val.search(/\s+#/);
      if (commentIdx >= 0) {
        val = val.slice(0, commentIdx).trim();
      }
    }

    if (key) {
      result[key] = val;
    }
  }

  return result;
}

export interface EnvReloadResult {
  envFilePath: string;
  exists: boolean;
  reloaded: boolean;
}

/**
 * Checks whether the active .env file changed on disk (fast stat check) and hot-reloads
 * managed configuration keys into process.env without restarting the server or desktop app.
 */
export function reloadEnvFileIfChanged(force = false): EnvReloadResult {
  const envFilePath = getActiveEnvFilePath();

  let stat: fs.Stats | null = null;
  try {
    if (fs.existsSync(envFilePath)) {
      stat = fs.statSync(envFilePath);
    }
  } catch {
    stat = null;
  }

  if (!stat || !stat.isFile()) {
    return { envFilePath, exists: false, reloaded: false };
  }

  const sig = `${envFilePath}:${stat.mtimeMs}:${stat.size}`;
  if (!force && sig === lastSignature) {
    return { envFilePath, exists: true, reloaded: false };
  }

  try {
    const raw = fs.readFileSync(envFilePath, 'utf8');
    const parsed = parseDotEnvText(raw);

    for (const key of MANAGED_ENV_KEYS) {
      const nextVal = parsed[key];
      if (typeof nextVal === 'string' && nextVal.length > 0) {
        process.env[key] = nextVal;
        keysLoadedFromFile.add(key);
      } else if (keysLoadedFromFile.has(key)) {
        delete process.env[key];
        keysLoadedFromFile.delete(key);
      }
    }

    lastSignature = sig;
    return { envFilePath, exists: true, reloaded: true };
  } catch {
    return { envFilePath, exists: true, reloaded: false };
  }
}

/**
 * Watches the directory containing the active .env file so edits saved in Notepad, VS Code,
 * or TextEdit are picked up automatically even before the next request.
 */
export function startEnvFileWatcher(): void {
  if (watcherStarted) return;
  watcherStarted = true;

  reloadEnvFileIfChanged(true);

  const envFilePath = getActiveEnvFilePath();
  const envDir = path.dirname(envFilePath);
  const envBaseName = path.basename(envFilePath);

  if (!fs.existsSync(envDir)) return;

  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  try {
    const watcher = fs.watch(envDir, (_eventType, filename) => {
      if (filename && filename.toString() !== envBaseName) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const res = reloadEnvFileIfChanged(true);
        if (res.reloaded) {
          console.log(`Reloaded configuration from ${res.envFilePath}`);
        }
      }, 150);
    });
    watcher.unref?.();
  } catch {
    // Non-fatal: per-request stat check in reloadEnvFileIfChanged still hot-reloads automatically
  }
}
