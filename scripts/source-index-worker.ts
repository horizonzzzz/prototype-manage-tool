import fs from 'node:fs/promises';

import { buildSourceIndexArtifact } from '@/lib/server/source-index-builder';

function parseOptionalNumber(value: string | undefined) {
  if (!value) {
    return undefined;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

async function main() {
  const rootPath = process.env.SOURCE_INDEX_ROOT_PATH;
  const outputPath = process.env.SOURCE_INDEX_OUTPUT_PATH;
  const versionId = Number(process.env.SOURCE_INDEX_VERSION_ID);

  if (!rootPath || !outputPath || !Number.isInteger(versionId)) {
    throw new Error('Missing source index worker arguments');
  }

  const artifact = await buildSourceIndexArtifact(rootPath, versionId, {
    maxFiles: parseOptionalNumber(process.env.SOURCE_INDEX_MAX_FILES),
    maxTotalBytes: parseOptionalNumber(process.env.SOURCE_INDEX_MAX_TOTAL_BYTES),
  });
  await fs.writeFile(outputPath, JSON.stringify(artifact), 'utf8');
}

main().then(
  () => process.exit(0),
  (error: unknown) => {
    console.error(error instanceof Error ? (error.stack ?? error.message) : String(error));
    process.exit(1);
  },
);
