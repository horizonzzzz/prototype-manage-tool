import { zip, type AsyncZippable } from 'fflate';

export const DEFAULT_UPLOAD_MAX_BYTES = 200 * 1024 * 1024;
export const MAX_FOLDER_DEPTH = 32;
export const MAX_FOLDER_FILES = 10_000;

export const IGNORED_UPLOAD_DIRECTORIES = new Set(['node_modules', '.git', '__MACOSX']);
export const IGNORED_UPLOAD_FILES = new Set(['.DS_Store', 'Thumbs.db']);

export type FolderFileEntry = {
  relativePath: string;
  file: File;
};

export type FolderZipResult = {
  zipFile: File;
  folderName: string;
  fileCount: number;
  skippedCount: number;
};

export type FolderZipProgress = {
  phase: 'reading' | 'compressing';
  completed: number;
  total: number;
};

export type FolderUploadErrorCode =
  | 'multiple_items'
  | 'unsupported_file'
  | 'empty_folder'
  | 'no_uploadable_files'
  | 'too_many_files'
  | 'max_depth_exceeded'
  | 'exceeds_max_size'
  | 'aborted'
  | 'read_failed';

export class FolderUploadError extends Error {
  readonly code: FolderUploadErrorCode;
  readonly detail?: Record<string, number | string>;

  constructor(code: FolderUploadErrorCode, message: string, detail?: Record<string, number | string>) {
    super(message);
    this.name = 'FolderUploadError';
    this.code = code;
    this.detail = detail;
  }
}

export type PackageFolderOptions = {
  folderName?: string;
  maxBytes?: number;
  maxFiles?: number;
  maxDepth?: number;
  initialSkippedCount?: number;
  signal?: AbortSignal;
  onProgress?: (progress: FolderZipProgress) => void;
  maxUncompressedBytes?: number;
};

export function normalizeRelativePath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .split('/')
    .filter((segment) => segment.length > 0 && segment !== '.')
    .join('/');
}

function getPathSegments(rawPath: string): string[] {
  return normalizeRelativePath(rawPath).split('/').filter(Boolean);
}

export function isIgnoredDirectoryName(name: string): boolean {
  return IGNORED_UPLOAD_DIRECTORIES.has(name);
}

export function shouldIgnoreUploadPath(relativePath: string): boolean {
  const segments = getPathSegments(relativePath);
  if (segments.length === 0) {
    return true;
  }

  for (const segment of segments) {
    if (IGNORED_UPLOAD_DIRECTORIES.has(segment)) {
      return true;
    }
  }

  const fileName = segments[segments.length - 1];
  return IGNORED_UPLOAD_FILES.has(fileName);
}

export function isZipFileName(fileName: string): boolean {
  return fileName.trim().toLowerCase().endsWith('.zip');
}

export function sanitizeFolderArchiveBaseName(rawName: string): string {
  const cleaned = rawName
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\.+/g, (match) => (match.length > 1 ? '-' : '.'))
    .replace(/^[.\s-]+|[.\s-]+$/g, '');

  return cleaned || 'prototype';
}

export function extractFolderName(entries: FolderFileEntry[]): string {
  for (const entry of entries) {
    const segments = getPathSegments(entry.relativePath);
    if (segments.length > 1) {
      return sanitizeFolderArchiveBaseName(segments[0]);
    }
  }

  return 'prototype';
}

export function collectEntriesFromFileList(fileList: FileList | File[]): FolderFileEntry[] {
  const files = Array.from(fileList);
  return files.map((file) => ({
    relativePath: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name,
    file,
  }));
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new FolderUploadError('aborted', 'Folder packaging cancelled');
  }
}

export async function packageFolderEntriesToZip(
  entries: FolderFileEntry[],
  options: PackageFolderOptions = {},
): Promise<FolderZipResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_UPLOAD_MAX_BYTES;
  const maxFiles = options.maxFiles ?? MAX_FOLDER_FILES;
  const maxDepth = options.maxDepth ?? MAX_FOLDER_DEPTH;
  const maxUncompressedBytes = options.maxUncompressedBytes ?? maxBytes * 5;
  let skippedCount = options.initialSkippedCount ?? 0;

  if (entries.length === 0) {
    if (skippedCount > 0) {
      throw new FolderUploadError('no_uploadable_files', 'No uploadable files found in folder');
    }
    throw new FolderUploadError('empty_folder', 'Folder is empty');
  }

  const validEntries: Array<{ normalizedPath: string; file: File }> = [];
  for (const entry of entries) {
    const normalizedPath = normalizeRelativePath(entry.relativePath);
    if (!normalizedPath || shouldIgnoreUploadPath(normalizedPath)) {
      skippedCount += 1;
      continue;
    }

    const segments = normalizedPath.split('/');
    if (segments.some((segment) => segment === '..')) {
      skippedCount += 1;
      continue;
    }

    if (segments.length > maxDepth) {
      throw new FolderUploadError('max_depth_exceeded', `Folder depth exceeds ${maxDepth}`, { maxDepth });
    }

    validEntries.push({ normalizedPath, file: entry.file });
    if (validEntries.length > maxFiles) {
      throw new FolderUploadError('too_many_files', `Folder contains more than ${maxFiles} files`, { maxFiles });
    }
  }

  if (validEntries.length === 0) {
    throw new FolderUploadError('no_uploadable_files', 'No uploadable files found in folder');
  }

  throwIfAborted(options.signal);

  const maxMb = Math.round(maxBytes / (1024 * 1024));
  const totalBytes = validEntries.reduce((sum, item) => sum + item.file.size, 0);
  if (totalBytes > maxUncompressedBytes) {
    throw new FolderUploadError('exceeds_max_size', `Archive exceeds ${maxMb}MB limit`, { maxMb });
  }

  const folderName = options.folderName
    ? sanitizeFolderArchiveBaseName(options.folderName)
    : extractFolderName(validEntries.map((item) => ({ relativePath: item.normalizedPath, file: item.file })));

  const zipInput: AsyncZippable = {};
  let loadedBytes = 0;
  options.onProgress?.({ phase: 'reading', completed: 0, total: totalBytes });

  for (const item of validEntries) {
    throwIfAborted(options.signal);
    const buffer = await item.file.arrayBuffer();
    throwIfAborted(options.signal);
    loadedBytes += buffer.byteLength;
    if (loadedBytes > maxUncompressedBytes) {
      throw new FolderUploadError('exceeds_max_size', `Archive exceeds ${maxMb}MB limit`, { maxMb });
    }
    zipInput[item.normalizedPath] = new Uint8Array(buffer);
    options.onProgress?.({ phase: 'reading', completed: loadedBytes, total: totalBytes });
  }

  throwIfAborted(options.signal);
  options.onProgress?.({ phase: 'compressing', completed: 0, total: validEntries.length });

  const zipped = await new Promise<Uint8Array>((resolve, reject) => {
    let settled = false;
    let terminate: (() => void) | null = null;
    const onAbort = () => {
      if (settled) {
        return;
      }
      settled = true;
      terminate?.();
      reject(new FolderUploadError('aborted', 'Folder packaging cancelled'));
    };

    if (options.signal?.aborted) {
      onAbort();
      return;
    }

    options.signal?.addEventListener('abort', onAbort, { once: true });
    terminate = zip(zipInput, { level: 6 }, (error: Error | null, data: Uint8Array) => {
      options.signal?.removeEventListener('abort', onAbort);
      if (settled) {
        return;
      }
      settled = true;
      if (error) {
        reject(error);
        return;
      }

      resolve(data);
    });
  });

  throwIfAborted(options.signal);
  options.onProgress?.({ phase: 'compressing', completed: validEntries.length, total: validEntries.length });

  if (zipped.byteLength > maxBytes) {
    throw new FolderUploadError('exceeds_max_size', `Archive exceeds ${maxMb}MB limit`, { maxMb });
  }

  const zipBytes = new Uint8Array(zipped.byteLength);
  zipBytes.set(zipped);
  const zipFile = new File([zipBytes.buffer], `${folderName}.zip`, { type: 'application/zip' });
  return {
    zipFile,
    folderName,
    fileCount: validEntries.length,
    skippedCount,
  };
}

type WebkitEntryLike = {
  isFile: boolean;
  isDirectory: boolean;
  name: string;
  file?: (success: (file: File) => void, error?: (err: unknown) => void) => void;
  createReader?: () => {
    readEntries: (success: (entries: WebkitEntryLike[]) => void, error?: (err: unknown) => void) => void;
  };
};

type DataTransferItemWithEntry = DataTransferItem & {
  webkitGetAsEntry?: () => WebkitEntryLike | null;
};

export type DropSelection =
  | { kind: 'zip'; file: File }
  | { kind: 'directory'; entry: WebkitEntryLike }
  | { kind: 'empty' };

/**
 * 必须在 drop 事件的同步调用栈内读取 webkitGetAsEntry()，
 * 浏览器会在事件返回后清空 dataTransfer.items。
 */
export function resolveDropSelection(dataTransfer: DataTransfer): DropSelection {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  if (items.length > 0) {
    const fileItems = items.filter((item) => item.kind === 'file');
    if (fileItems.length > 1) {
      throw new FolderUploadError('multiple_items', 'Please drop a single zip file or folder');
    }

    if (fileItems.length === 1) {
      const item = fileItems[0] as DataTransferItemWithEntry;
      const entry = typeof item.webkitGetAsEntry === 'function' ? item.webkitGetAsEntry() : null;
      if (entry?.isDirectory) {
        return { kind: 'directory', entry };
      }

      const file = item.getAsFile() ?? dataTransfer.files[0] ?? null;
      if (!file) {
        return { kind: 'empty' };
      }

      if (!isZipFileName(file.name)) {
        throw new FolderUploadError('unsupported_file', 'Only zip files or folders are supported');
      }

      return { kind: 'zip', file };
    }
  }

  const files = dataTransfer.files ? Array.from(dataTransfer.files) : [];
  if (files.length === 0) {
    return { kind: 'empty' };
  }

  if (files.length > 1) {
    throw new FolderUploadError('multiple_items', 'Please drop a single zip file or folder');
  }

  const file = files[0];
  if (!isZipFileName(file.name)) {
    throw new FolderUploadError('unsupported_file', 'Only zip files or folders are supported');
  }

  return { kind: 'zip', file };
}

function readAllDirectoryEntries(directoryEntry: WebkitEntryLike): Promise<WebkitEntryLike[]> {
  return new Promise((resolve, reject) => {
    if (typeof directoryEntry.createReader !== 'function') {
      reject(new FolderUploadError('read_failed', 'Unable to read directory entries'));
      return;
    }

    const reader = directoryEntry.createReader();
    const collected: WebkitEntryLike[] = [];

    // 浏览器单次 readEntries() 最多返回 100 条记录，必须循环读取直到返回空数组。
    const readBatch = () => {
      reader.readEntries(
        (batch) => {
          if (batch.length === 0) {
            resolve(collected);
            return;
          }

          collected.push(...batch);
          readBatch();
        },
        (error) => {
          reject(error instanceof FolderUploadError ? error : new FolderUploadError('read_failed', 'Unable to read directory entries'));
        },
      );
    };

    readBatch();
  });
}

function readEntryFile(fileEntry: WebkitEntryLike): Promise<File> {
  return new Promise((resolve, reject) => {
    if (typeof fileEntry.file !== 'function') {
      reject(new FolderUploadError('read_failed', 'Unable to read file entry'));
      return;
    }

    fileEntry.file(resolve, (error) => {
      reject(error instanceof FolderUploadError ? error : new FolderUploadError('read_failed', 'Unable to read file entry'));
    });
  });
}

export async function collectEntriesFromDirectoryEntry(
  rootEntry: WebkitEntryLike,
  options: { maxFiles?: number; maxDepth?: number } = {},
): Promise<{ entries: FolderFileEntry[]; folderName: string; skippedCount: number }> {
  const maxFiles = options.maxFiles ?? MAX_FOLDER_FILES;
  const maxDepth = options.maxDepth ?? MAX_FOLDER_DEPTH;
  const entries: FolderFileEntry[] = [];
  let skippedCount = 0;

  async function walk(entry: WebkitEntryLike, relativePath: string, depth: number): Promise<void> {
    if (depth > maxDepth) {
      throw new FolderUploadError('max_depth_exceeded', `Folder depth exceeds ${maxDepth}`, { maxDepth });
    }

    if (entry.isDirectory) {
      if (depth > 1 && isIgnoredDirectoryName(entry.name)) {
        skippedCount += 1;
        return;
      }

      const children = await readAllDirectoryEntries(entry);
      for (const child of children) {
        const childPath = relativePath ? `${relativePath}/${child.name}` : child.name;
        await walk(child, childPath, depth + 1);
      }
      return;
    }

    if (!entry.isFile) {
      return;
    }

    if (shouldIgnoreUploadPath(relativePath)) {
      skippedCount += 1;
      return;
    }

    if (entries.length >= maxFiles) {
      throw new FolderUploadError('too_many_files', `Folder contains more than ${maxFiles} files`, { maxFiles });
    }

    const file = await readEntryFile(entry);
    entries.push({ relativePath, file });
  }

  await walk(rootEntry, rootEntry.name, 1);

  return {
    entries,
    folderName: sanitizeFolderArchiveBaseName(rootEntry.name),
    skippedCount,
  };
}
