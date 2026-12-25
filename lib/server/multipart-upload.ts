import { randomUUID } from 'node:crypto';
import { createWriteStream, type WriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import type { ReadableStream as NodeReadableStream } from 'node:stream/web';

import busboy from 'busboy';
import fse from 'fs-extra';

const HEADER_OVERHEAD_BYTES = 1024 * 1024;
const MAX_FIELD_COUNT = 64;
const MAX_FIELD_BYTES = 64 * 1024;
const UPLOAD_FILE_FIELD = 'file';

export class UploadTooLargeError extends Error {
  readonly status = 413;

  constructor(message = 'Uploaded file exceeds the size limit') {
    super(message);
    this.name = 'UploadTooLargeError';
  }
}

export type ParsedMultipartUpload = {
  fields: Record<string, string>;
  file?: {
    fileName: string;
    fileSize: number;
    tempPath: string;
  };
};

export async function cleanupTempFile(filePath?: string | null): Promise<void> {
  if (!filePath) {
    return;
  }

  try {
    await fs.rm(filePath, { force: true });
  } catch {
    // 临时文件清理失败不改变主流程结果。
  }
}

export async function parseMultipartUpload(
  request: Request,
  options: { maxBytes: number; tempDir: string },
): Promise<ParsedMultipartUpload> {
  const contentLength = Number(request.headers.get('content-length'));
  if (Number.isFinite(contentLength) && contentLength > options.maxBytes + HEADER_OVERHEAD_BYTES) {
    throw new UploadTooLargeError('Uploaded file exceeds the size limit');
  }

  if (!request.body) {
    throw new Error('Missing upload body');
  }

  await fse.ensureDir(options.tempDir);

  return await new Promise<ParsedMultipartUpload>((resolve, reject) => {
    let settled = false;
    let tempFilePath: string | null = null;
    let writeStream: WriteStream | null = null;
    let activeFileStream: { destroy: () => void } | null = null;
    let writePromise: Promise<void> | null = null;
    let fileInfo: ParsedMultipartUpload['file'];
    let fileBytes = 0;
    let fieldCount = 0;

    const fields: Record<string, string> = {};
    const headers = Object.fromEntries(request.headers.entries());
    const parser = busboy({
      headers,
      limits: {
        fieldNameSize: 256,
        fieldSize: MAX_FIELD_BYTES,
        fields: MAX_FIELD_COUNT,
        files: 1,
        parts: MAX_FIELD_COUNT + 2,
      },
    });

    // SAFETY: Request.body 来自 undici，与 node:stream/web 的 ReadableStream 结构一致。
    const bodyStream = Readable.fromWeb(request.body as unknown as NodeReadableStream<Uint8Array>);

    const fail = (error: Error) => {
      if (settled) {
        return;
      }

      settled = true;
      const cleanupPath = tempFilePath;
      tempFilePath = null;

      try {
        activeFileStream?.destroy();
      } catch {
        // 流可能已经关闭。
      }
      try {
        writeStream?.destroy();
      } catch {
        // 写流可能已经关闭。
      }
      try {
        bodyStream.destroy();
      } catch {
        // 请求体流可能已经关闭。
      }
      try {
        parser.destroy();
      } catch {
        // 解析器可能已经结束。
      }

      void cleanupTempFile(cleanupPath).then(
        () => reject(error),
        () => reject(error),
      );
    };

    parser.on('field', (name, value, info) => {
      fieldCount += 1;
      if (fieldCount > MAX_FIELD_COUNT) {
        fail(new Error('Too many upload fields'));
        return;
      }
      if (info.valueTruncated || Buffer.byteLength(value, 'utf8') > MAX_FIELD_BYTES) {
        fail(new Error('Upload field is too large'));
        return;
      }
      fields[name] = value;
    });

    parser.on('file', (name, stream, info) => {
      if (settled) {
        stream.resume();
        return;
      }

      if (name !== UPLOAD_FILE_FIELD || fileInfo) {
        stream.resume();
        fail(new Error('Only one file can be uploaded with field "file"'));
        return;
      }

      const fileTempPath = path.join(options.tempDir, `upload-${randomUUID()}.tmp`);
      tempFilePath = fileTempPath;
      activeFileStream = stream;

      const ws = createWriteStream(fileTempPath);
      writeStream = ws;

      writePromise = new Promise<void>((resolveWrite, rejectWrite) => {
        ws.on('finish', () => resolveWrite());
        ws.on('error', rejectWrite);
      });
      // 避免失败路径下出现未处理的 Promise 拒绝。
      writePromise.catch(() => {});

      stream.on('data', (chunk: Buffer | string) => {
        if (settled) {
          return;
        }
        const chunkBytes = typeof chunk === 'string' ? Buffer.byteLength(chunk, 'utf8') : chunk.length;
        fileBytes += chunkBytes;
        if (fileBytes > options.maxBytes) {
          try {
            stream.unpipe(ws);
          } catch {
            // 流可能已经解除管道。
          }
          stream.destroy();
          fail(new UploadTooLargeError('Uploaded file exceeds the size limit'));
        }
      });
      stream.on('error', (error) => fail(error instanceof Error ? error : new Error('Failed to read upload file')));
      ws.on('error', (error) => fail(error));
      ws.on('finish', () => {
        if (settled || !tempFilePath) {
          return;
        }
        fileInfo = {
          fileName: info.filename ?? '',
          fileSize: fileBytes,
          tempPath: tempFilePath,
        };
      });

      stream.pipe(ws);
    });

    parser.on('fieldsLimit', () => fail(new Error('Too many upload fields')));
    parser.on('filesLimit', () => fail(new Error('Only one file can be uploaded')));
    parser.on('partsLimit', () => fail(new Error('Too many upload parts')));
    parser.on('error', (error) => fail(error instanceof Error ? error : new Error('Failed to parse upload')));
    parser.on('close', () => {
      if (settled) {
        return;
      }

      void (async () => {
        if (writePromise) {
          await writePromise;
        }
        if (settled) {
          return;
        }
        if (!fileInfo) {
          fail(new Error('Missing upload file'));
          return;
        }

        settled = true;
        tempFilePath = null;
        resolve({ fields, file: fileInfo });
      })().catch((error) => fail(error instanceof Error ? error : new Error('Failed to parse upload')));
    });

    bodyStream.on('error', (error) => fail(error instanceof Error ? error : new Error('Failed to read upload body')));
    bodyStream.pipe(parser);
  });
}
