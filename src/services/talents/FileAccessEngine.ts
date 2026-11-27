import * as RNFS from '@dr.pogodin/react-native-fs';
import {Platform} from 'react-native';

import {hasAllFilesAccess} from '../../utils/fileAccess';
import {TalentEngine, TalentResult, ToolDefinition} from './types';

const DEFAULT_READ_BYTES = 200_000;
const MAX_READ_BYTES = 2_000_000;
const DEFAULT_LIST_ENTRIES = 200;
const MAX_LIST_ENTRIES = 1_000;
const DEFAULT_SEARCH_RESULTS = 25;
const MAX_SEARCH_RESULTS = 100;
const MAX_SEARCH_ENTRIES = 5_000;
const MAX_SEARCH_DEPTH = 8;

function stripFileUri(path: string): string {
  return path.startsWith('file://') ? path.slice('file://'.length) : path;
}

function normalizePath(path: string): string {
  const input = stripFileUri(path.trim()).replace(/\\/g, '/');
  const absolute = input.startsWith('/');
  const parts: string[] = [];

  for (const part of input.split('/')) {
    if (!part || part === '.') {
      continue;
    }
    if (part === '..') {
      parts.pop();
      continue;
    }
    parts.push(part);
  }

  const joined = parts.join('/');
  return absolute ? `/${joined}` : joined;
}

function joinPath(base: string, child: string): string {
  return normalizePath(`${base.replace(/\/+$/, '')}/${child}`);
}

function allowedRoots(): string[] {
  const roots = [
    RNFS.ExternalStorageDirectoryPath,
    RNFS.DocumentDirectoryPath,
    RNFS.ExternalDirectoryPath,
  ];
  const libraryDirectory = RNFS.LibraryDirectoryPath;
  if (Platform.OS === 'ios' && libraryDirectory) {
    roots.push(libraryDirectory);
  }
  return roots.filter((root): root is string => !!root).map(normalizePath);
}

function resolvePath(rawPath: string): string {
  const normalized = normalizePath(rawPath);
  if (normalized.startsWith('/')) {
    return normalized;
  }
  const base =
    Platform.OS === 'android'
      ? RNFS.ExternalStorageDirectoryPath
      : RNFS.DocumentDirectoryPath;
  return joinPath(base, normalized);
}

function isInsideRoot(path: string, root: string): boolean {
  return path === root || path.startsWith(`${root}/`);
}

function assertAllowed(path: string): void {
  const roots = allowedRoots();
  if (!roots.some(root => isInsideRoot(path, root))) {
    throw new Error(
      `Path is outside the allowed storage roots (${roots.join(', ')}).`,
    );
  }
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return 'unknown size';
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}

function clamp(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return fallback;
  }
  return Math.min(max, Math.max(min, Math.floor(parsed)));
}

async function ensureDirectory(path: string): Promise<void> {
  const parent = path.slice(0, path.lastIndexOf('/'));
  if (!parent || parent === '/') {
    return;
  }
  const parts = parent.split('/').filter(Boolean);
  let current = parent.startsWith('/') ? '' : '.';
  for (const part of parts) {
    current = `${current}/${part}`;
    if (!(await RNFS.exists(current))) {
      await RNFS.mkdir(current);
    }
  }
}

async function requireAccess(): Promise<void> {
  if (Platform.OS === 'android' && !(await hasAllFilesAccess())) {
    throw new Error(
      'Storage access is not granted. Open TechPhoneIA Settings and enable "All files access" (Acceso a todos los archivos).',
    );
  }
}

function errorResult(prefix: string, error: unknown): TalentResult {
  const message = error instanceof Error ? error.message : String(error);
  return {
    type: 'error',
    summary: `${prefix}: ${message}`,
    errorMessage: message,
  };
}

export class FileAccessEngine implements TalentEngine {
  readonly name = 'files';

  async execute(args: Record<string, any>): Promise<TalentResult> {
    const action = typeof args.action === 'string' ? args.action : '';
    const rawPath = typeof args.path === 'string' ? args.path : '';
    if (!action) {
      return {
        type: 'error',
        summary: 'files: missing "action" argument',
        errorMessage: 'action is required (list, read, write, search, info)',
      };
    }
    if (!rawPath) {
      return {
        type: 'error',
        summary: 'files: missing "path" argument',
        errorMessage: 'path is required',
      };
    }

    try {
      await requireAccess();
      const path = resolvePath(rawPath);
      assertAllowed(path);

      switch (action) {
        case 'list':
          return await this.list(path, args);
        case 'read':
          return await this.read(path, args);
        case 'write':
          return await this.write(path, args);
        case 'search':
          return await this.search(path, args);
        case 'info':
          return await this.info(path);
        default:
          return {
            type: 'error',
            summary: `files: unsupported action "${action}"`,
            errorMessage: 'Supported actions: list, read, write, search, info',
          };
      }
    } catch (error) {
      return errorResult('files', error);
    }
  }

  private async list(
    path: string,
    args: Record<string, any>,
  ): Promise<TalentResult> {
    const limit = clamp(args.limit, 1, MAX_LIST_ENTRIES, DEFAULT_LIST_ENTRIES);
    const entries = await RNFS.readDir(path);
    const sorted = entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) {
        return a.isDirectory() ? -1 : 1;
      }
      return a.name.localeCompare(b.name);
    });
    const visible = sorted.slice(0, limit);
    const lines = visible.map(entry =>
      entry.isDirectory()
        ? `[dir]  ${entry.name}/`
        : `[file] ${entry.name} (${formatBytes(entry.size)})`,
    );
    const suffix =
      sorted.length > visible.length
        ? `\n… ${sorted.length - visible.length} more entries not shown`
        : '';
    return {
      type: 'text',
      summary: `${path} (${sorted.length} entries)\n${lines.join('\n')}${suffix}`,
    };
  }

  private async read(
    path: string,
    args: Record<string, any>,
  ): Promise<TalentResult> {
    const maxBytes = clamp(
      args.maxBytes,
      1,
      MAX_READ_BYTES,
      DEFAULT_READ_BYTES,
    );
    const stat = await RNFS.stat(path);
    if (stat.isDirectory()) {
      return {
        type: 'error',
        summary: `files: ${path} is a directory. Use action "list".`,
        errorMessage: 'Cannot read a directory as a file',
      };
    }
    if (stat.size > maxBytes) {
      return {
        type: 'error',
        summary: `files: ${path} is ${formatBytes(stat.size)}, larger than the ${formatBytes(
          maxBytes,
        )} limit. Increase maxBytes or read a smaller file.`,
        errorMessage: 'File exceeds maxBytes',
      };
    }

    const content = await RNFS.readFile(path, 'utf8');
    if (content.includes('\u0000')) {
      return {
        type: 'error',
        summary: `files: ${path} looks like a binary file and cannot be read as text.`,
        errorMessage: 'Binary file',
      };
    }
    return {
      type: 'text',
      summary: `${path} (${formatBytes(stat.size)})\n---\n${content}`,
    };
  }

  private async write(
    path: string,
    args: Record<string, any>,
  ): Promise<TalentResult> {
    const content = typeof args.content === 'string' ? args.content : '';
    if (!content) {
      return {
        type: 'error',
        summary: 'files: missing "content" argument for write',
        errorMessage: 'content is required for write',
      };
    }
    await ensureDirectory(path);
    if (args.append === true && (await RNFS.exists(path))) {
      await RNFS.appendFile(path, content, 'utf8');
    } else {
      await RNFS.writeFile(path, content, 'utf8');
    }
    return {
      type: 'text',
      summary: `Wrote ${formatBytes(content.length)} to ${path}`,
    };
  }

  private async search(
    path: string,
    args: Record<string, any>,
  ): Promise<TalentResult> {
    const query = typeof args.query === 'string' ? args.query.trim() : '';
    if (!query) {
      return {
        type: 'error',
        summary: 'files: missing "query" argument for search',
        errorMessage: 'query is required for search',
      };
    }
    const maxResults = clamp(
      args.maxResults,
      1,
      MAX_SEARCH_RESULTS,
      DEFAULT_SEARCH_RESULTS,
    );
    const matches: string[] = [];
    let scanned = 0;

    const walk = async (dir: string, depth: number): Promise<void> => {
      if (
        depth > MAX_SEARCH_DEPTH ||
        matches.length >= maxResults ||
        scanned >= MAX_SEARCH_ENTRIES
      ) {
        return;
      }
      let entries: Array<{
        name: string;
        path: string;
        size: number;
        isDirectory(): boolean;
        isFile(): boolean;
      }>;
      try {
        entries = await RNFS.readDir(dir);
      } catch {
        return;
      }
      for (const entry of entries) {
        if (matches.length >= maxResults || scanned >= MAX_SEARCH_ENTRIES) {
          return;
        }
        scanned += 1;
        if (entry.name.toLowerCase().includes(query.toLowerCase())) {
          matches.push(entry.isDirectory() ? `${entry.path}/` : entry.path);
        }
        if (entry.isDirectory()) {
          await walk(entry.path, depth + 1);
        }
      }
    };

    await walk(path, 0);
    const truncated =
      matches.length >= maxResults || scanned >= MAX_SEARCH_ENTRIES;
    return {
      type: 'text',
      summary:
        matches.length === 0
          ? `No files matching "${query}" under ${path} (${scanned} entries scanned).`
          : `Matches for "${query}" under ${path} (${scanned} entries scanned${
              truncated ? ', stopped early' : ''
            }):\n${matches.join('\n')}`,
    };
  }

  private async info(path: string): Promise<TalentResult> {
    const stat = await RNFS.stat(path);
    return {
      type: 'text',
      summary: [
        `path: ${path}`,
        `type: ${stat.isDirectory() ? 'directory' : 'file'}`,
        `size: ${formatBytes(stat.size)} (${stat.size} bytes)`,
        `modified: ${stat.mtime ? stat.mtime.toISOString() : 'unknown'}`,
      ].join('\n'),
    };
  }

  toToolDefinition(): ToolDefinition {
    return {
      type: 'function',
      function: {
        name: 'files',
        description:
          'Access files on the device. Use action "list" to browse a folder, "read" to read a text file, "write" to create or overwrite a text file, "search" to find files by name, and "info" for metadata. Relative paths resolve to shared storage. Requires Android "All files access" permission.',
        parameters: {
          type: 'object',
          properties: {
            action: {
              type: 'string',
              enum: ['list', 'read', 'write', 'search', 'info'],
              description: 'Operation to perform.',
            },
            path: {
              type: 'string',
              description:
                'Absolute path or a path relative to shared storage, e.g. "Download/notes.txt".',
            },
            content: {
              type: 'string',
              description: 'Text content for action "write".',
            },
            append: {
              type: 'boolean',
              description: 'Append instead of overwriting when writing.',
            },
            query: {
              type: 'string',
              description: 'Case-insensitive filename fragment for "search".',
            },
            limit: {
              type: 'number',
              description: `Maximum entries returned by "list" (default ${DEFAULT_LIST_ENTRIES}, max ${MAX_LIST_ENTRIES}).`,
            },
            maxBytes: {
              type: 'number',
              description: `Maximum file size for "read" (default ${DEFAULT_READ_BYTES}, max ${MAX_READ_BYTES}).`,
            },
            maxResults: {
              type: 'number',
              description: `Maximum matches for "search" (default ${DEFAULT_SEARCH_RESULTS}, max ${MAX_SEARCH_RESULTS}).`,
            },
          },
          required: ['action', 'path'],
        },
      },
    };
  }

  systemPromptFragment(): string | null {
    return 'The "files" tool can browse and edit text files on this device. Prefer relative paths such as "Download/..." or "Documents/...". If it reports missing storage access, tell the user to enable "All files access" for TechPhoneIA in Android settings. Never delete files.';
  }
}
