import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import {
  AuditLog,
  Prisma,
  ProductAvailability,
  TenantStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/common/database/prisma.service';
import { ApiExceptionFilter } from '../src/common/filters/api-exception.filter';

jest.setTimeout(30000);

describe('storefront catalog and compliance switch (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let tenantId: string;
  let otherTenantId: string;
  let tenantSlug: string;
  let otherTenantSlug: string;
  let adminToken: string;
  let agentToken: string;
  let activeCategoryId: string;
  let inactiveCategoryId: string;
  let activeProductId: string;
  let featuredProductId: string;
  let crossTenantProductId: string;
  let otherTenantCategoryId: string;

  const password = 'E2E-only-password-2026';
  const suffix = randomUUID().slice(0, 8);

  beforeAll(async () => {
    process.env.SLA_QUEUE_ENABLED = 'false';
    process.env.STOREFRONT_ONLINE_SALES_ENABLED = 'false';
    await ConfigModule.forRoot({ isGlobal: true });
    const testDatabaseUrl = process.env.TEST_DATABASE_URL;
    if (!testDatabaseUrl) {
      throw new Error(
        'TEST_DATABASE_URL is required. Use the isolated db-test Compose service.',
      );
    }
    if (!testDatabaseUrl.includes('aftersale_test')) {
      throw new Error('E2E tests only run against a database named aftersale_test.');
    }
    process.env.DATABASE_URL = testDatabaseUrl;
    process.env.JWT_ACCESS_SECRET ??=
      'test-only-secret-that-is-long-enough-for-jwt-signing';
    process.env.UPLOAD_DIR ??= '/tmp/aftersale-e2e-storefront-uploads';

    const { AppModule } = await import('../src/app.module');
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new ApiExceptionFilter());
    await app.listen(0);
    prisma = app.get(PrismaService);

    tenantSlug = `e2e-storefront-${suffix}`;
    otherTenantSlug = `e2e-storefront-other-${suffix}`;
    const tenant = await prisma.tenant.create({
      data: { name: 'E2E Storefront Tenant', slug: tenantSlug, status: TenantStatus.ACTIVE },
    });
    tenantId = tenant.id;
    const otherTenant = await prisma.tenant.create({
      data: {
        name: 'E2E Storefront Other Tenant',
        slug: otherTenantSlug,
        status: TenantStatus.ACTIVE,
      },
    });
    otherTenantId = otherTenant.id;

    const [adminHash, agentHash] = await Promise.all([
      hash(password, 10),
      hash(password, 10),
    ]);
    const admin = await prisma.user.create({
      data: {
        tenantId,
        email: `admin-storefront-${suffix}@example.test`,
        passwordHash: adminHash,
        role: UserRole.ADMIN,
        status: UserStatus.ACTIVE,
      },
    });
    const agent = await prisma.user.create({
      data: {
        tenantId,
        email: `agent-storefront-${suffix}@example.test`,
        passwordHash: agentHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });

    const activeCategory = await prisma.productCategory.create({
      data: {
        tenantId,
        name: '手作精选',
        slug: 'handmade',
        icon: '作',
        sortOrder: 1,
      },
    });
    activeCategoryId = activeCategory.id;
    const inactiveCategory = await prisma.productCategory.create({
      data: {
        tenantId,
        name: '隐藏分类',
        slug: 'hidden',
        sortOrder: 2,
        isActive: false,
      },
    });
    inactiveCategoryId = inactiveCategory.id;

    const activeProduct = await prisma.product.create({
      data: {
        tenantId,
        categoryId: activeCategoryId,
        name: '山岚测试商品',
        slug: `active-product-${suffix}`,
        description: '公开商品描述',
        brand: '山岚',
        referencePrice: new Prisma.Decimal('68.00'),
        availability: ProductAvailability.IN_STOCK,
        tags: ['主推'],
        sortOrder: 1,
      },
    });
    activeProductId = activeProduct.id;
    const featuredProduct = await prisma.product.create({
      data: {
        tenantId,
        categoryId: activeCategoryId,
        name: '主推展示商品',
        slug: `featured-product-${suffix}`,
        description: '主推商品描述',
        isFeatured: true,
        sortOrder: 2,
      },
    });
    featuredProductId = featuredProduct.id;
    await prisma.product.create({
      data: {
        tenantId,
        categoryId: activeCategoryId,
        name: '下架测试商品',
        slug: `hidden-product-${suffix}`,
        description: '不应公开',
        isActive: false,
        sortOrder: 3,
      },
    });
    const productInInactiveCategory = await prisma.product.create({
      data: {
        tenantId,
        categoryId: inactiveCategoryId,
        name: '隐藏分类商品',
        slug: `inactive-category-product-${suffix}`,
        description: '分类停用后不应公开',
        sortOrder: 4,
      },
    });
    const otherTenantCategory = await prisma.productCategory.create({
      data: {
        tenantId: otherTenantId,
        name: '其他租户分类',
        slug: 'other-category',
      },
    });
    otherTenantCategoryId = otherTenantCategory.id;
    const crossTenantProduct = await prisma.product.create({
      data: {
        tenantId: otherTenantId,
        categoryId: otherTenantCategory.id,
        name: '其他租户商品',
        slug: `other-tenant-product-${suffix}`,
        description: '不应泄露到主租户',
        isFeatured: true,
      },
    });
    crossTenantProductId = crossTenantProduct.id;

    await prisma.storefrontAnnouncement.createMany({
      data: [
        {
          tenantId,
          title: '公开公告',
          content: '公开公告内容',
          sortOrder: 1,
        },
        {
          tenantId,
          title: '停用公告',
          content: '不应公开',
          sortOrder: 2,
          isActive: false,
        },
        {
          tenantId: otherTenantId,
          title: '其他租户公告',
          content: '不应泄露',
          sortOrder: 1,
        },
      ],
    });
    // Keep this reference to guarantee the hidden-by-category product exists.
    expect(productInInactiveCategory.id).toBeTruthy();

    const [adminLogin, agentLogin] = await Promise.all([
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: admin.email, password })
        .expect(200),
      request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .send({ tenantId, email: agent.email, password })
        .expect(200),
    ]);
    adminToken = adminLogin.body.accessToken;
    agentToken = agentLogin.body.accessToken;
  }, 30000);

  afterAll(async () => {
    if (prisma && tenantId && otherTenantId) {
      const tenants = { in: [tenantId, otherTenantId] };
      await prisma.product.deleteMany({ where: { tenantId: tenants } });
      await prisma.productCategory.deleteMany({ where: { tenantId: tenants } });
      await prisma.storefrontAnnouncement.deleteMany({ where: { tenantId: tenants } });
      await prisma.storefrontSetting.deleteMany({ where: { tenantId: tenants } });
      await prisma.auditLog.deleteMany({ where: { tenantId: tenants } });
      await prisma.user.deleteMany({ where: { tenantId: tenants } });
      await prisma.tenant.deleteMany({
        where: { id: { in: [tenantId, otherTenantId] } },
      });
    }
    await app?.close();
  });

  it('serves a public storefront with active catalog content and online sales off by default', async () => {
    const home = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/home`)
      .expect(200);
    expect(home.body.tenant).toMatchObject({ name: 'E2E Storefront Tenant', slug: tenantSlug });
    expect(home.body.tenant).not.toHaveProperty('id');
    expect(home.body.settings.brandName).toBe('E2E Storefront Tenant');
    expect(home.body.onlineSales).toMatchObject({
      enabled: false,
      checkoutAvailable: false,
    });
    expect(home.body.onlineSales.message).toContain('仅支持商品展示');
    expect(home.body.categories).toHaveLength(1);
    expect(home.body.categories[0]).toMatchObject({
      id: activeCategoryId,
      slug: 'handmade',
      productCount: 2,
    });
    expect(home.body.featuredProducts.map((item: { id: string }) => item.id)).toEqual([
      featuredProductId,
    ]);
    expect(
      home.body.hotProducts.map((item: { id: string }) => item.id),
    ).toEqual(expect.arrayContaining([activeProductId, featuredProductId]));
    expect(home.body.hotProducts).toHaveLength(2);
    expect(home.body.announcements.map((item: { title: string }) => item.title)).toEqual([
      '公开公告',
    ]);
    expect(home.body.heroProduct.id).toBe(featuredProductId);
    expect(JSON.stringify(home.body)).not.toContain('other-tenant-product');
    expect(JSON.stringify(home.body)).not.toContain('停用公告');

    const list = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/products`)
      .query({ keyword: '山岚测试' })
      .expect(200);
    expect(list.body.items.map((item: { id: string }) => item.id)).toEqual([
      activeProductId,
    ]);
    expect(list.body.items[0]).not.toHaveProperty('tenantId');
    expect(list.body.items[0]).not.toHaveProperty('categoryId');
    expect(list.body.pagination.total).toBe(1);

    await request(app.getHttpServer())
      .get(
        `/api/v1/storefront/${tenantSlug}/products/hidden-product-${suffix}`,
      )
      .expect(404);
    await request(app.getHttpServer())
      .get(
        `/api/v1/storefront/${tenantSlug}/products/inactive-category-product-${suffix}`,
      )
      .expect(404);
    await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/products/other-tenant-product-${suffix}`)
      .expect(404);

    const detail = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/products/featured-product-${suffix}`)
      .expect(200);
    expect(detail.body).toMatchObject({
      id: featuredProductId,
      name: '主推展示商品',
      category: { id: activeCategoryId, slug: 'handmade' },
    });

    await request(app.getHttpServer())
      .get(`/api/v1/storefront/not-a-tenant-${suffix}/home`)
      .expect(404);
  });

  it('keeps storefront admin endpoints restricted to tenant administrators', async () => {
    await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/settings')
      .expect(401);
    await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/products')
      .set('Authorization', `Bearer ${agentToken}`)
      .expect(403);
    await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/categories')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ name: '代理创建分类' })
      .expect(403);
    await request(app.getHttpServer())
      .patch('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${agentToken}`)
      .send({ brandName: '非法修改' })
      .expect(403);

    const settings = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(settings.body).toMatchObject({
      onlineSalesEnabled: false,
      onlineSales: { enabled: false },
    });
  });

  it('requires a compliance reference and market before enabling online sales, and still keeps checkout closed', async () => {
    await request(app.getHttpServer())
      .patch('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ onlineSalesEnabled: true, brandName: '山岚手作' })
      .expect(400);

    const enabled = await request(app.getHttpServer())
      .patch('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        onlineSalesEnabled: true,
        brandName: '山岚手作',
        tagline: '自有品牌精选',
        serviceNotice: '仅展示商品资料，不提供在线交易。',
        onlineSalesApprovalRef: 'LEGAL-2026-E2E',
        onlineSalesMarket: '测试市场',
      })
      .expect(200);
    expect(enabled.body).toMatchObject({
      brandName: '山岚手作',
      onlineSalesEnabled: true,
      onlineSalesApprovalRef: 'LEGAL-2026-E2E',
      onlineSalesMarket: '测试市场',
      onlineSales: { enabled: false },
    });
    const reloadedSettings = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(reloadedSettings.body).toMatchObject({
      brandName: '山岚手作',
      onlineSalesEnabled: true,
      onlineSalesApprovalRef: 'LEGAL-2026-E2E',
      onlineSalesMarket: '测试市场',
    });

    const home = await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/home`)
      .expect(200);
    expect(home.body.settings.brandName).toBe('山岚手作');
    expect(home.body.onlineSales).toMatchObject({
      enabled: false,
      checkoutAvailable: false,
    });
    expect(JSON.stringify(home.body)).not.toContain('LEGAL-2026-E2E');
    expect(JSON.stringify(home.body)).not.toContain('测试市场');

    await request(app.getHttpServer())
      .patch('/api/v1/storefront-admin/settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ onlineSalesEnabled: false })
      .expect(200);
  });

  it('manages categories, products and announcements with validation and audit records', async () => {
    const categoryResponse = await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '配件耗材',
        slug: 'accessories-e2e',
        icon: '具',
        description: '配件展示',
        sortOrder: 5,
      })
      .expect(201);
    const categoryId = categoryResponse.body.id as string;

    const duplicateCategory = await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '重复标识', slug: 'accessories-e2e' })
      .expect(409);
    expect(duplicateCategory.body).toMatchObject({
      code: 'SLUG_ALREADY_EXISTS',
    });

    const updatedCategory = await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '配件耗材更新',
        slug: 'accessories-e2e-updated',
        description: '更新后的配件展示',
        sortOrder: 7,
      })
      .expect(200);
    expect(updatedCategory.body).toMatchObject({
      name: '配件耗材更新',
      slug: 'accessories-e2e-updated',
      description: '更新后的配件展示',
      sortOrder: 7,
    });

    const duplicateCategoryPatch = await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ slug: 'handmade' })
      .expect(409);
    expect(duplicateCategoryPatch.body).toMatchObject({
      code: 'SLUG_ALREADY_EXISTS',
    });

    const productResponse = await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '测试新商品',
        slug: `new-product-${suffix}`,
        categoryId,
        description: '新品描述',
        referencePrice: 128.5,
        currency: 'cny',
        availability: ProductAvailability.INQUIRY,
        tags: ['新品', '新品'],
        isFeatured: true,
        sortOrder: 6,
      })
      .expect(201);
    const productId = productResponse.body.id as string;
    expect(productResponse.body).toMatchObject({
      name: '测试新商品',
      currency: 'CNY',
      availability: 'INQUIRY',
      tags: ['新品'],
      isFeatured: true,
    });

    const duplicateProduct = await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: '重复商品',
        slug: `new-product-${suffix}`,
        categoryId,
        description: '重复 slug',
      })
      .expect(409);
    expect(duplicateProduct.body).toMatchObject({
      code: 'SLUG_ALREADY_EXISTS',
    });

    const duplicateProductPatch = await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ slug: `featured-product-${suffix}` })
      .expect(409);
    expect(duplicateProductPatch.body).toMatchObject({
      code: 'SLUG_ALREADY_EXISTS',
    });

    const updated = await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: false, isFeatured: false, availability: 'SOLD_OUT' })
      .expect(200);
    expect(updated.body).toMatchObject({
      isActive: false,
      isFeatured: false,
      availability: 'SOLD_OUT',
    });
    const reloadedProduct = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/products')
      .query({ keyword: `new-product-${suffix}` })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(reloadedProduct.body.items).toHaveLength(1);
    expect(reloadedProduct.body.items[0]).toMatchObject({
      id: productId,
      isActive: false,
      isFeatured: false,
      availability: 'SOLD_OUT',
    });

    await request(app.getHttpServer())
      .get(`/api/v1/storefront/${tenantSlug}/products/new-product-${suffix}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/products/${crossTenantProductId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '越权修改' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/products/${crossTenantProductId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/categories/${otherTenantCategoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ name: '越权修改分类' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/categories/${otherTenantCategoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);
    const otherTenantAnnouncement = await prisma.storefrontAnnouncement.findFirstOrThrow(
      { where: { tenantId: otherTenantId } },
    );
    await request(app.getHttpServer())
      .patch(
        `/api/v1/storefront-admin/announcements/${otherTenantAnnouncement.id}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '越权修改公告' })
      .expect(404);
    await request(app.getHttpServer())
      .delete(
        `/api/v1/storefront-admin/announcements/${otherTenantAnnouncement.id}`,
      )
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(404);

    await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ isActive: true, isFeatured: false, availability: 'IN_STOCK' })
      .expect(200);

    const filtered = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/products')
      .query({ categoryId, status: 'active' })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(filtered.body.items.map((item: { id: string }) => item.id)).toEqual([
      productId,
    ]);

    const nonEmptyCategory = await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(409);
    expect(nonEmptyCategory.body).toMatchObject({
      code: 'CATEGORY_HAS_PRODUCTS',
    });
    expect(String(nonEmptyCategory.body.message)).toContain('先移走或删除');

    const announcement = await request(app.getHttpServer())
      .post('/api/v1/storefront-admin/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '新公告', content: '新公告内容', sortOrder: 9 })
      .expect(201);
    const updatedAnnouncement = await request(app.getHttpServer())
      .patch(`/api/v1/storefront-admin/announcements/${announcement.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ title: '更新公告', content: '更新后的公告内容', isActive: false })
      .expect(200);
    expect(updatedAnnouncement.body).toMatchObject({
      title: '更新公告',
      content: '更新后的公告内容',
      isActive: false,
    });
    const listedAnnouncements = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      listedAnnouncements.body.find(
        (item: { id: string }) => item.id === announcement.body.id,
      ),
    ).toMatchObject({ title: '更新公告', content: '更新后的公告内容' });
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/announcements/${announcement.body.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/products/${productId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    await request(app.getHttpServer())
      .delete(`/api/v1/storefront-admin/categories/${categoryId}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);

    const afterDeleteProducts = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/products')
      .query({ keyword: `new-product-${suffix}` })
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(afterDeleteProducts.body.items).toHaveLength(0);
    const afterDeleteCategories = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/categories')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      afterDeleteCategories.body.some(
        (item: { id: string }) => item.id === categoryId,
      ),
    ).toBe(false);
    const afterDeleteAnnouncements = await request(app.getHttpServer())
      .get('/api/v1/storefront-admin/announcements')
      .set('Authorization', `Bearer ${adminToken}`)
      .expect(200);
    expect(
      afterDeleteAnnouncements.body.some(
        (item: { id: string }) => item.id === announcement.body.id,
      ),
    ).toBe(false);

    const audits = await prisma.auditLog.findMany({
      where: { tenantId, entityType: 'STOREFRONT' },
      orderBy: { createdAt: 'asc' },
    });
    const actions = audits.map((log: AuditLog) => log.action);
    expect(actions).toEqual(
      expect.arrayContaining([
        'STOREFRONT_SETTINGS_UPDATED',
        'STOREFRONT_CATEGORY_CREATED',
        'STOREFRONT_CATEGORY_UPDATED',
        'STOREFRONT_PRODUCT_CREATED',
        'STOREFRONT_PRODUCT_UPDATED',
        'STOREFRONT_PRODUCT_DELETED',
        'STOREFRONT_ANNOUNCEMENT_CREATED',
        'STOREFRONT_ANNOUNCEMENT_UPDATED',
        'STOREFRONT_ANNOUNCEMENT_DELETED',
        'STOREFRONT_CATEGORY_DELETED',
      ]),
    );
  });

  it('enforces PostgreSQL RLS on the new storefront tables', async () => {
    const rows = await prisma.withTenant(otherTenantId, () =>
      prisma.product.findMany(),
    );
    expect(rows.every((row) => row.tenantId === otherTenantId)).toBe(true);
    expect(rows.some((row) => row.id === activeProductId)).toBe(false);
    expect(rows.some((row) => row.id === crossTenantProductId)).toBe(true);

    await expect(
      prisma.withTenant(otherTenantId, () =>
        prisma.product.findUniqueOrThrow({ where: { id: activeProductId } }),
      ),
    ).rejects.toThrow();

    const leakAttempt = await prisma.withTenant(otherTenantId, async () => {
      const categories = await prisma.productCategory.findMany();
      const announcements = await prisma.storefrontAnnouncement.findMany();
      return {
        categories: categories.map((item) => item.tenantId),
        announcements: announcements.map((item) => item.tenantId),
      };
    });
    expect(leakAttempt.categories.every((id) => id === otherTenantId)).toBe(true);
    expect(leakAttempt.announcements.every((id) => id === otherTenantId)).toBe(true);

    await expect(
      prisma.withTenant(otherTenantId, () =>
        prisma.productCategory.create({
          data: {
            tenantId,
            name: '跨租户写入',
            slug: `cross-tenant-write-${suffix}`,
          },
        }),
      ),
    ).rejects.toThrow();
  });
});
