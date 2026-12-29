#!/usr/bin/env node

import { config } from 'dotenv';
import { PrismaClient } from '@prisma/client';
import { readFile, stat } from 'node:fs/promises';
import { resolve, join, basename } from 'node:path';

config({ path: resolve('apps/api/.env') });

const SOURCE_ORIGIN = 'https://asuka-leaf.com';
const IMAGE_FIELDS = ['mainImage', 'images', 'detailImages', 'leafImages'];
const LEGACY_DEMO_PRODUCT_SLUGS = [
  'morning-mist-cut',
  'pine-wind-blend',
  'valley-citrus-cut',
  'classic-fine-cut',
  'rolling-paper-set',
  'plant-filter-tips',
  'carry-case',
  'briar-bent-pipe',
];
const LEGACY_DEMO_CATEGORY_SLUGS = [
  'hand-rolling-tobacco',
  'accessories',
  'pipes',
];
const APPLY = process.argv.includes('--apply');
const APPROVE_ONLINE_SALE = process.argv.includes('--approve-online-sale');
const TENANT_SLUG =
  process.argv.find((arg) => arg.startsWith('--tenant='))?.slice(9) ||
  process.env.IMPORT_TENANT_SLUG ||
  process.env.SEED_TENANT_SLUG ||
  'demo-store';
const IMPORT_ROOT = resolve('imports/asuka-leaf');
const MANIFEST_PATH = join(IMPORT_ROOT, 'manifest.json');
const API_IMAGE_PREFIX = '/api/v1/storefront-media/';
const prisma = new PrismaClient();

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: {
      accept: 'application/json',
      'user-agent': 'AftersaleDeskAuthorizedCatalogImport/1.0',
    },
    signal: AbortSignal.timeout(30000),
  });
  if (!response.ok) throw new Error(`Catalog source returned HTTP ${response.status}`);
  const body = await response.json();
  if (body?.code !== 200 || body?.data === undefined) {
    throw new Error('Catalog source returned an unexpected response');
  }
  return body.data;
}

async function readManifest() {
  let manifest;
  try {
    manifest = JSON.parse(await readFile(MANIFEST_PATH, 'utf8'));
  } catch {
    throw new Error(`Image manifest not found: ${MANIFEST_PATH}`);
  }
  if (
    manifest.sourceSite !== SOURCE_ORIGIN ||
    !Array.isArray(manifest.products) ||
    !Array.isArray(manifest.assets)
  ) {
    throw new Error('Image manifest does not match the authorized source');
  }
  return manifest;
}

async function readPublicCatalog() {
  const categoryUrl = new URL('/api/category/list', SOURCE_ORIGIN);
  categoryUrl.searchParams.set('storefront', 'leaf');
  const categories = await fetchJson(categoryUrl);
  await sleep(250);

  const products = [];
  const firstUrl = new URL('/api/product/list', SOURCE_ORIGIN);
  firstUrl.searchParams.set('storefront', 'leaf');
  firstUrl.searchParams.set('page', '1');
  firstUrl.searchParams.set('size', '100');
  const firstPage = await fetchJson(firstUrl);
  if (!Array.isArray(firstPage.records) || !Number.isInteger(firstPage.pages)) {
    throw new Error('Public product list returned invalid pagination');
  }
  products.push(...firstPage.records);

  for (let page = 2; page <= firstPage.pages; page += 1) {
    await sleep(250);
    const pageUrl = new URL('/api/product/list', SOURCE_ORIGIN);
    pageUrl.searchParams.set('storefront', 'leaf');
    pageUrl.searchParams.set('page', String(page));
    pageUrl.searchParams.set('size', '100');
    const pageData = await fetchJson(pageUrl);
    if (!Array.isArray(pageData.records)) {
      throw new Error(`Public product list page ${page} was invalid`);
    }
    products.push(...pageData.records);
  }
  if (products.length !== Number(firstPage.total)) {
    throw new Error(
      `Expected ${firstPage.total} public products, received ${products.length}`,
    );
  }
  return { categories, products };
}

function sourceCategoryMap(categories) {
  const map = new Map();
  for (const category of categories) {
    for (const sourceId of category.sourceCategoryIds ?? []) {
      map.set(String(sourceId), category);
    }
  }
  return map;
}

function mergeManifestImages(manifest) {
  const productMap = new Map();
  for (const row of manifest.products) {
    const productId = String(row.id);
    const entry = productMap.get(productId) ?? {
      byStorefront: new Map(),
      allUrls: [],
    };
    entry.byStorefront.set(row.storefront, row);
    for (const field of IMAGE_FIELDS) {
      for (const url of row.images?.[field] ?? []) {
        if (!entry.allUrls.includes(url)) entry.allUrls.push(url);
      }
    }
    productMap.set(productId, entry);
  }
  const assets = new Map(
    manifest.assets.map((asset) => [asset.sourceUrl, asset]),
  );
  return { productMap, assets };
}

async function mapProduct(product, categoryBySourceId, manifestData) {
  const category = categoryBySourceId.get(String(product.categoryId));
  if (!category) {
    throw new Error(
      `No public leaf category maps to source category ${product.categoryId}`,
    );
  }
  const entry = manifestData.productMap.get(String(product.id));
  if (!entry) {
    throw new Error(`Image manifest is missing product ${product.id}`);
  }
  const publicGallery = [];
  for (const sourceUrl of entry.allUrls) {
    const asset = manifestData.assets.get(sourceUrl);
    // Missing source objects (recorded in the manifest) are skipped; all files
    // that did download are still mapped locally and kept in the source archive.
    if (asset?.status === 'failed' || !asset?.localPath || !asset.sha256) continue;
    const filename = basename(asset.localPath);
    if (!/^[a-f0-9]{64}\.(?:jpg|png|webp|avif|gif)$/.test(filename)) {
      throw new Error(`Image manifest has an unsafe local file for product ${product.id}`);
    }
    if (!publicGallery.includes(`${API_IMAGE_PREFIX}${filename}`)) {
      publicGallery.push(`${API_IMAGE_PREFIX}${filename}`);
    }
  }
  const leafRow = entry.byStorefront.get('leaf');
  const preferredPrimarySourceUrl =
    leafRow?.images?.mainImage?.[0] ??
    leafRow?.images?.images?.[0] ??
    entry.allUrls[0] ??
    null;
  const preferredPrimaryAsset = preferredPrimarySourceUrl
    ? manifestData.assets.get(preferredPrimarySourceUrl)
    : null;
  const primaryAsset =
    preferredPrimaryAsset?.localPath && preferredPrimaryAsset?.sha256
      ? preferredPrimaryAsset
      : publicGallery.length
        ? { localPath: `images/${basename(publicGallery[0])}` }
        : null;
  const primaryFilename = primaryAsset?.localPath
    ? basename(primaryAsset.localPath)
    : null;

  return {
    sourceId: String(product.id),
    categorySourceId: String(product.categoryId),
    categorySlug: `asuka-leaf-${category.id}`,
    categoryName: category.name,
    categoryJp: category.nameJp ?? null,
    categorySortOrder: Number(category.sortOrder) || 0,
    name: String(product.leafName || product.name || `商品 ${product.id}`).slice(
      0,
      120,
    ),
    subtitle: product.nameJp
      ? String(product.nameJp).slice(0, 160)
      : null,
    description: String(
      product.leafDescription || product.description || product.name || '',
    ).slice(0, 20000),
    brand: String(
      product.brand || product.sfBrand || product.sfEnglishBrand || '',
    ).slice(0, 120) || null,
    origin: product.originCountry
      ? String(product.originCountry).slice(0, 120)
      : null,
    spec: product.spec ? String(product.spec).slice(0, 500) : null,
    referencePrice:
      product.price === null || product.price === undefined
        ? null
        : String(product.price),
    imageUrl: primaryFilename
      ? `${API_IMAGE_PREFIX}${primaryFilename}`
      : null,
    gallery: publicGallery,
    isFeatured: Boolean(product.isHot),
    sortOrder: Number.isInteger(Number(product.sortOrder))
      ? Number(product.sortOrder)
      : Number(product.id) || 0,
  };
}

async function ensureEveryArchivedImageExists(manifest) {
  const uniquePaths = new Set(
    manifest.assets
      .filter((asset) => asset.status !== 'failed')
      .map((asset) => asset.localPath),
  );
  for (const localPath of uniquePaths) {
    if (!localPath?.startsWith('images/')) {
      throw new Error('Image manifest contains an unexpected local path');
    }
    await stat(join(IMPORT_ROOT, localPath));
  }
}

async function main() {
  const manifest = await readManifest();
  await ensureEveryArchivedImageExists(manifest);
  const source = await readPublicCatalog();
  const categoryMap = sourceCategoryMap(source.categories);
  const manifestData = mergeManifestImages(manifest);
  const mappedProducts = source.products.map((product) =>
    mapProduct(product, categoryMap, manifestData),
  );
  const products = await Promise.all(mappedProducts);
  const noImageCount = products.filter(
    (product) => !product.imageUrl && product.gallery.length === 0,
  ).length;
  const tenant = await prisma.tenant.findUnique({
    where: { slug: TENANT_SLUG },
    select: { id: true, slug: true },
  });
  if (!tenant) throw new Error(`Target tenant "${TENANT_SLUG}" was not found`);
  const existingImportedCount = await prisma.product.count({
    where: { tenantId: tenant.id, slug: { startsWith: 'asuka-leaf-' } },
  });
  const settings = await prisma.storefrontSetting.findUnique({
    where: { tenantId: tenant.id },
    select: { onlineSalesEnabled: true },
  });
  if (!settings) {
    throw new Error('Target tenant has no storefront settings; refusing to import');
  }

  console.log(
    JSON.stringify(
      {
        mode: APPLY ? 'apply' : 'dry-run',
        tenant: tenant.slug,
        categories: source.categories.length,
        sourceProducts: products.length,
        uniqueImagePaths: manifest.scope?.uniqueImagePaths ?? manifest.assets.length,
        unavailableSourceImages: manifest.downloadFailures?.length ?? 0,
        productsWithoutImages: noImageCount,
        existingImportedProducts: existingImportedCount,
        storefrontSalesEnabledBeforeImport: settings.onlineSalesEnabled,
        availabilityForImportedProducts: 'IN_STOCK',
        stockForImportedProducts: 100,
        onlineSaleEligibleForImportedProducts: APPROVE_ONLINE_SALE,
        storefrontSalesAfterImport: false,
      },
      null,
      2,
    ),
  );
  if (!APPLY) {
    console.log('Dry run only. Re-run with --apply to write to the database.');
    return;
  }

  const categoryDefinitions = new Map();
  for (const product of products) {
    categoryDefinitions.set(product.categorySlug, {
      tenantId: tenant.id,
      slug: product.categorySlug,
      name: product.categoryName,
      description: `飞鸟烟草堂公开商品分类；当前仅供展示与资料核对。`,
      icon: product.categoryName.slice(0, 1),
      sortOrder: product.categorySortOrder,
      isActive: true,
    });
  }

  await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      await tx.$executeRawUnsafe('SET LOCAL ROLE aftersale_rls_app');

      const categoriesBySlug = new Map();
      for (const definition of categoryDefinitions.values()) {
        const category = await tx.productCategory.upsert({
          where: {
            tenantId_slug: {
              tenantId: tenant.id,
              slug: definition.slug,
            },
          },
          create: definition,
          update: {
            name: definition.name,
            description: definition.description,
            icon: definition.icon,
            sortOrder: definition.sortOrder,
            isActive: true,
          },
          select: { id: true, slug: true },
        });
        categoriesBySlug.set(category.slug, category.id);
      }

      for (let index = 0; index < products.length; index += 1) {
        const product = products[index];
        const categoryId = categoriesBySlug.get(product.categorySlug);
        if (!categoryId) {
          throw new Error(`Imported category ${product.categorySlug} was not created`);
        }
        const slug = `asuka-leaf-${product.sourceId}`;
        const data = {
          tenantId: tenant.id,
          categoryId,
          name: product.name,
          slug,
          subtitle: product.subtitle,
          description: product.description,
          brand: product.brand,
          origin: product.origin,
          spec: product.spec,
          referencePrice: product.referencePrice,
          currency: 'JPY',
          availability: 'IN_STOCK',
          stock: 100,
          onlineSaleEligible: APPROVE_ONLINE_SALE,
          imageUrl: product.imageUrl,
          gallery: product.gallery,
          tags: [],
          isFeatured: product.isFeatured,
          isActive: true,
          sortOrder: product.sortOrder,
        };
        await tx.product.upsert({
          where: {
            tenantId_slug: { tenantId: tenant.id, slug },
          },
          create: data,
          update: {
            categoryId: data.categoryId,
            name: data.name,
            subtitle: data.subtitle,
            description: data.description,
            brand: data.brand,
            origin: data.origin,
            spec: data.spec,
            referencePrice: data.referencePrice,
            currency: data.currency,
            availability: data.availability,
            ...(APPROVE_ONLINE_SALE ? { onlineSaleEligible: true } : {}),
            imageUrl: data.imageUrl,
            gallery: data.gallery,
            isFeatured: data.isFeatured,
            isActive: true,
            sortOrder: data.sortOrder,
          },
        });
        if ((index + 1) % 100 === 0 || index + 1 === products.length) {
          console.log(`[database] ${index + 1}/${products.length} products upserted`);
        }
      }

      await tx.product.updateMany({
        where: {
          tenantId: tenant.id,
          slug: { in: LEGACY_DEMO_PRODUCT_SLUGS },
        },
        data: { isActive: false, isFeatured: false },
      });
      await tx.productCategory.updateMany({
        where: {
          tenantId: tenant.id,
          slug: { in: LEGACY_DEMO_CATEGORY_SLUGS },
        },
        data: { isActive: false },
      });

      const settingUpdate = await tx.storefrontSetting.updateMany({
        where: { tenantId: tenant.id },
        data: { onlineSalesEnabled: false },
      });
      if (settingUpdate.count !== 1) {
        throw new Error('Could not disable the target storefront sales setting');
      }
    },
    { maxWait: 15000, timeout: 300000 },
  );

  const [importedCount, enabledImportedCount, finalSettings] = await prisma.$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.tenant_id', ${tenant.id}, true)`;
      await tx.$executeRawUnsafe('SET LOCAL ROLE aftersale_rls_app');
      return Promise.all([
        tx.product.count({
          where: { tenantId: tenant.id, slug: { startsWith: 'asuka-leaf-' } },
        }),
        tx.product.count({
          where: {
            tenantId: tenant.id,
            slug: { startsWith: 'asuka-leaf-' },
            onlineSaleEligible: true,
          },
        }),
        tx.storefrontSetting.findUnique({
          where: { tenantId: tenant.id },
          select: { onlineSalesEnabled: true },
        }),
      ]);
    },
    { maxWait: 15000, timeout: 30000 },
  );
  if (
    importedCount !== products.length ||
    (APPROVE_ONLINE_SALE && enabledImportedCount !== products.length) ||
    finalSettings?.onlineSalesEnabled !== false
  ) {
    throw new Error('Post-import safety verification failed');
  }
  console.log(
    `[complete] ${importedCount} products imported with IN_STOCK display and stock 100; storefront online sales disabled`,
  );
}

main()
  .catch((error) => {
    console.error(
      '[error]',
      error instanceof Error ? error.message : 'Catalog import failed',
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
