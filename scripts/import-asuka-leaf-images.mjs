#!/usr/bin/env node

import { createHash } from 'node:crypto';
import {
  mkdir,
  readFile,
  rename,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const SOURCE_ORIGIN = 'https://asuka-leaf.com';
const IMAGE_HOST = 'asuka-market-files.obs.ap-southeast-1.myhuaweicloud.com';
const STOREFRONTS = ['leaf', 'market'];
const IMAGE_FIELDS = ['mainImage', 'images', 'detailImages', 'leafImages'];
const PAGE_SIZE = 100;
const MAX_IMAGE_BYTES = 25 * 1024 * 1024;
const DOWNLOAD_CONCURRENCY = 3;
const MIN_REQUEST_INTERVAL_MS = 180;
const OUTPUT_DIR = resolve(
  process.argv.find((arg) => arg.startsWith('--output='))?.slice(9) ??
    'imports/asuka-leaf',
);
const DRY_RUN = process.argv.includes('--dry-run');
const IMAGE_DIR = join(OUTPUT_DIR, 'images');
const MANIFEST_PATH = join(OUTPUT_DIR, 'manifest.json');
const PROGRESS_PATH = join(OUTPUT_DIR, '.import-progress.json');

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

function parseImageList(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value.filter((item) => typeof item === 'string');
  if (typeof value !== 'string') return [];
  const trimmed = value.trim();
  if (!trimmed) return [];
  try {
    const parsed = JSON.parse(trimmed);
    if (Array.isArray(parsed)) {
      return parsed.filter((item) => typeof item === 'string');
    }
    if (typeof parsed === 'string') return [parsed];
    if (parsed === null) return [];
    return [];
  } catch {
    // Some API fields are plain image URLs instead of serialized JSON.
  }
  return [trimmed];
}

function normalizeImageUrl(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' || url.hostname !== IMAGE_HOST) return null;
  url.search = '';
  url.hash = '';
  return url;
}

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'AftersaleDeskAuthorizedImageImport/1.0',
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) {
    throw new Error(`Public source returned HTTP ${response.status}`);
  }
  const body = await response.json();
  if (body?.code !== 200 || body?.data === undefined) {
    throw new Error('Public source returned an unexpected response');
  }
  return body.data;
}

async function collectSourceData() {
  const products = [];
  const categories = [];
  const currentSignedUrls = new Map();
  const failures = [];

  for (const storefront of STOREFRONTS) {
    const categoryUrl = new URL('/api/category/list', SOURCE_ORIGIN);
    categoryUrl.searchParams.set('storefront', storefront);
    try {
      const rows = await fetchJson(categoryUrl);
      categories.push(
        ...rows.map((row) => ({
          storefront,
          id: String(row.id),
          name: row.name ?? null,
          nameJp: row.nameJp ?? null,
          parentId: row.parentId ?? null,
          sortOrder: row.sortOrder ?? null,
        })),
      );
    } catch (error) {
      failures.push({
        kind: 'category-list',
        storefront,
        message: error instanceof Error ? error.message : 'Request failed',
      });
    }
    await sleep(250);

    const firstPageUrl = new URL('/api/product/list', SOURCE_ORIGIN);
    firstPageUrl.searchParams.set('storefront', storefront);
    firstPageUrl.searchParams.set('page', '1');
    firstPageUrl.searchParams.set('size', String(PAGE_SIZE));
    const firstPage = await fetchJson(firstPageUrl);
    const pageCount = Number(firstPage.pages);
    const total = Number(firstPage.total);
    if (
      !Number.isInteger(pageCount) ||
      pageCount < 1 ||
      !Number.isInteger(total) ||
      total < 0 ||
      !Array.isArray(firstPage.records)
    ) {
      throw new Error(`Unexpected product pagination for storefront "${storefront}"`);
    }

    for (let page = 1; page <= pageCount; page += 1) {
      let pageData = firstPage;
      if (page > 1) {
        await sleep(250);
        const pageUrl = new URL('/api/product/list', SOURCE_ORIGIN);
        pageUrl.searchParams.set('storefront', storefront);
        pageUrl.searchParams.set('page', String(page));
        pageUrl.searchParams.set('size', String(PAGE_SIZE));
        pageData = await fetchJson(pageUrl);
      }

      for (const product of pageData.records ?? []) {
        const item = {
          storefront,
          id: String(product.id),
          categoryId:
            product.categoryId === null || product.categoryId === undefined
              ? null
              : String(product.categoryId),
          name: product.name ?? null,
          nameJp: product.nameJp ?? null,
          leafName: product.leafName ?? null,
          images: {},
        };
        for (const field of IMAGE_FIELDS) {
          const urls = field === 'mainImage'
            ? (typeof product.mainImage === 'string' ? [product.mainImage] : [])
            : parseImageList(product[field]);
          item.images[field] = [];
          for (const [index, rawUrl] of urls.entries()) {
            const canonicalUrl = normalizeImageUrl(rawUrl);
            if (!canonicalUrl) {
              if (rawUrl) {
                failures.push({
                  kind: 'image-url',
                  storefront,
                  productId: item.id,
                  field,
                  index,
                  message: 'Image URL was not an HTTPS URL on the approved image host',
                });
              }
              continue;
            }
            const sourceUrl = canonicalUrl.toString();
            currentSignedUrls.set(sourceUrl, rawUrl);
            item.images[field].push(sourceUrl);
          }
        }
        products.push(item);
      }
      console.log(
        `[source] ${storefront}: page ${page}/${pageCount}, ${products.filter((item) => item.storefront === storefront).length} rows collected`,
      );
    }

    const rowsForStore = products.filter((product) => product.storefront === storefront);
    if (rowsForStore.length !== total) {
      throw new Error(
        `Storefront "${storefront}" announced ${total} products but returned ${rowsForStore.length}`,
      );
    }
  }

  const references = new Map();
  for (const product of products) {
    for (const [field, urls] of Object.entries(product.images)) {
      urls.forEach((sourceUrl, index) => {
        const refs = references.get(sourceUrl) ?? [];
        refs.push({
          storefront: product.storefront,
          productId: product.id,
          categoryId: product.categoryId,
          field,
          index,
        });
        references.set(sourceUrl, refs);
      });
    }
  }

  return {
    products,
    categories,
    references,
    currentSignedUrls,
    failures,
  };
}

async function loadExistingManifest() {
  for (const manifestPath of [MANIFEST_PATH, PROGRESS_PATH]) {
    try {
      const parsed = JSON.parse(await readFile(manifestPath, 'utf8'));
      if (Array.isArray(parsed.assets)) {
        return new Map(
          parsed.assets.map((asset) => [asset.sourceUrl, asset]),
        );
      }
    } catch {
      // Continue with the next checkpoint or an empty import state.
    }
  }
  return new Map();
}

function extensionFor(pathname, contentType) {
  const ext = extname(pathname).toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.avif', '.gif', '.svg'].includes(ext)) {
    return ext === '.jpeg' ? '.jpg' : ext;
  }
  const mime = contentType.split(';', 1)[0].trim().toLowerCase();
  return (
    {
      'image/jpeg': '.jpg',
      'image/png': '.png',
      'image/webp': '.webp',
      'image/avif': '.avif',
      'image/gif': '.gif',
      'image/svg+xml': '.svg',
    }[mime] ?? '.img'
  );
}

async function downloadImage(sourceUrl, signedUrl) {
  let lastError;
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      const response = await fetch(signedUrl, {
        headers: {
          accept: 'image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8',
          'user-agent': 'AftersaleDeskAuthorizedImageImport/1.0',
        },
        signal: AbortSignal.timeout(45000),
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const finalUrl = new URL(response.url);
      if (finalUrl.hostname !== IMAGE_HOST) {
        throw new Error('Image response redirected outside the approved host');
      }
      const contentType = response.headers.get('content-type') ?? '';
      if (!contentType.toLowerCase().startsWith('image/')) {
        throw new Error(`Unexpected content type "${contentType.slice(0, 80)}"`);
      }
      const declaredLength = Number(response.headers.get('content-length') ?? 0);
      if (declaredLength > MAX_IMAGE_BYTES) {
        throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
      }

      const chunks = [];
      let bytes = 0;
      for await (const chunk of response.body) {
        bytes += chunk.length;
        if (bytes > MAX_IMAGE_BYTES) {
          await response.body.cancel().catch(() => undefined);
          throw new Error(`Image exceeds ${MAX_IMAGE_BYTES} bytes`);
        }
        chunks.push(chunk);
      }
      if (bytes === 0) throw new Error('Image response was empty');
      const buffer = Buffer.concat(chunks);
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      const extension = extensionFor(new URL(sourceUrl).pathname, contentType);
      const filename = `${sha256}${extension}`;
      const destination = join(IMAGE_DIR, filename);
      try {
        await stat(destination);
      } catch {
        const temporary = `${destination}.${process.pid}.part`;
        await writeFile(temporary, buffer, { flag: 'wx' });
        await rename(temporary, destination);
      }
      return {
        sourceUrl,
        localPath: `images/${filename}`,
        sha256,
        bytes,
        contentType: contentType.split(';', 1)[0].trim().toLowerCase(),
        references: [],
        status: 'downloaded',
      };
    } catch (error) {
      lastError = error;
      if (attempt < 4) await sleep(400 * attempt);
    }
  }
  return {
    sourceUrl,
    localPath: null,
    sha256: null,
    bytes: 0,
    contentType: null,
    references: [],
    status: 'failed',
    error: lastError instanceof Error ? lastError.message : 'Download failed',
  };
}

async function downloadAll(sourceData, existingAssets) {
  await mkdir(IMAGE_DIR, { recursive: true });
  const urls = [...sourceData.references.keys()];
  const results = new Array(urls.length);
  let cursor = 0;
  let downloadedCount = 0;
  let skippedCount = 0;
  let processedCount = 0;
  let lastRequestStart = 0;
  let checkpointQueue = Promise.resolve();

  async function paceRequests() {
    const now = Date.now();
    const nextStart = Math.max(now, lastRequestStart + MIN_REQUEST_INTERVAL_MS);
    lastRequestStart = nextStart;
    if (nextStart > now) await sleep(nextStart - now);
  }

  async function worker() {
    while (true) {
      const index = cursor;
      cursor += 1;
      if (index >= urls.length) return;
      const sourceUrl = urls[index];
      const references = sourceData.references.get(sourceUrl);
      const previous = existingAssets.get(sourceUrl);
      if (previous?.localPath && previous?.sha256) {
        const existingPath = join(OUTPUT_DIR, previous.localPath);
        try {
          const file = await stat(existingPath);
          if (file.size === previous.bytes) {
            results[index] = {
              ...previous,
              references,
              status: 'already-present',
            };
            skippedCount += 1;
            processedCount += 1;
            continue;
          }
        } catch {
          // Re-fetch missing or incomplete local assets.
        }
      }

      await paceRequests();
      const asset = await downloadImage(
        sourceUrl,
        sourceData.currentSignedUrls.get(sourceUrl),
      );
      asset.references = references;
      results[index] = asset;
      if (asset.status === 'downloaded') downloadedCount += 1;
      processedCount += 1;
      if (processedCount % 50 === 0) {
        const checkpointAssets = results.filter(
          (item) => item && item.status !== 'failed',
        );
        checkpointQueue = checkpointQueue.then(async () => {
          await mkdir(OUTPUT_DIR, { recursive: true });
          const temporary = `${PROGRESS_PATH}.${process.pid}.tmp`;
          await writeFile(
            temporary,
            `${JSON.stringify({
              sourceSite: SOURCE_ORIGIN,
              updatedAt: new Date().toISOString(),
              assets: checkpointAssets,
            })}\n`,
            'utf8',
          );
          await rename(temporary, PROGRESS_PATH);
        });
      }
      if (processedCount % 100 === 0 || processedCount === urls.length) {
        console.log(
          `[images] ${processedCount}/${urls.length} processed; ${downloadedCount} downloaded, ${skippedCount} already present`,
        );
      }
    }
  }

  await Promise.all(
    Array.from({ length: DOWNLOAD_CONCURRENCY }, () => worker()),
  );
  await checkpointQueue;
  return results;
}

async function saveManifest(manifest) {
  await mkdir(OUTPUT_DIR, { recursive: true });
  const temporary = `${MANIFEST_PATH}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8');
  await rename(temporary, MANIFEST_PATH);
}

async function main() {
  console.log(`[source] Reading public catalog from ${SOURCE_ORIGIN}`);
  const sourceData = await collectSourceData();
  const imageReferenceCount = [...sourceData.references.values()].reduce(
    (total, references) => total + references.length,
    0,
  );
  console.log(
    `[summary] ${sourceData.products.length} product views, ${sourceData.categories.length} categories, ${sourceData.references.size} unique image URLs, ${imageReferenceCount} image references`,
  );

  if (DRY_RUN) {
    console.log('[dry-run] No files were downloaded.');
    return;
  }

  const existingAssets = await loadExistingManifest();
  const assets = await downloadAll(sourceData, existingAssets);

  const staticAssets = [];
  const faviconResponse = await fetch(`${SOURCE_ORIGIN}/favicon.svg?v=20260629`, {
    headers: { 'user-agent': 'AftersaleDeskAuthorizedImageImport/1.0' },
    signal: AbortSignal.timeout(30000),
  }).catch(() => null);
  if (faviconResponse?.ok) {
    const contentType = faviconResponse.headers.get('content-type') ?? '';
    const finalUrl = new URL(faviconResponse.url);
    if (
      finalUrl.origin === SOURCE_ORIGIN &&
      contentType.toLowerCase().includes('svg')
    ) {
      const data = Buffer.from(await faviconResponse.arrayBuffer());
      const sha256 = createHash('sha256').update(data).digest('hex');
      const filename = `favicon-${sha256}.svg`;
      const staticDirectory = join(OUTPUT_DIR, 'static');
      await mkdir(staticDirectory, { recursive: true });
      const destination = join(staticDirectory, filename);
      await writeFile(destination, data);
      staticAssets.push({
        sourceUrl: `${SOURCE_ORIGIN}/favicon.svg`,
        localPath: `static/${filename}`,
        sha256,
        bytes: data.length,
        contentType: 'image/svg+xml',
      });
    }
  }

  const finalManifest = {
    sourceSite: SOURCE_ORIGIN,
    generatedAt: new Date().toISOString(),
    scope: {
      storefronts: STOREFRONTS,
      productViews: sourceData.products.length,
      uniqueProductIds: new Set(sourceData.products.map((item) => item.id)).size,
      categories: sourceData.categories.length,
      imageFields: IMAGE_FIELDS,
      imageReferenceCount,
      uniqueImagePaths: sourceData.references.size,
    },
    categories: sourceData.categories,
    products: sourceData.products,
    assets,
    staticAssets,
    sourceCollectionWarnings: sourceData.failures,
    downloadFailures: assets
      .filter((asset) => asset.status === 'failed')
      .map(({ sourceUrl, error, references }) => ({
        sourceUrl,
        error,
        references,
      })),
  };
  await saveManifest(finalManifest);
  await unlink(PROGRESS_PATH).catch(() => undefined);

  const successful = assets.filter((asset) => asset.status !== 'failed');
  const savedFiles = new Map(
    successful.map((asset) => [asset.localPath, asset.bytes]),
  );
  const totalBytes = [...savedFiles.values()].reduce(
    (total, bytes) => total + bytes,
    0,
  );
  console.log(
    `[complete] ${successful.length}/${assets.length} image paths available; ${savedFiles.size} deduplicated files, ${(totalBytes / 1024 ** 3).toFixed(2)} GiB; manifest: ${MANIFEST_PATH}`,
  );
  if (finalManifest.downloadFailures.length > 0) {
    console.error(
      `[incomplete] ${finalManifest.downloadFailures.length} image paths failed; rerun the command to retry missing assets.`,
    );
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(
    '[error]',
    error instanceof Error ? error.message : 'Image import failed',
  );
  process.exitCode = 1;
});
