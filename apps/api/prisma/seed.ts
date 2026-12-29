import {
  CustomerStatus,
  PrismaClient,
  ProductAvailability,
  TenantStatus,
  UserRole,
  UserStatus,
} from '@prisma/client';
import { hash } from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  const slug = process.env.SEED_TENANT_SLUG ?? 'demo-store';
  const name = process.env.SEED_TENANT_NAME ?? '演示商户';
  const email = (process.env.SEED_ADMIN_EMAIL ?? 'admin@example.com')
    .trim()
    .toLowerCase();
  const password = process.env.SEED_ADMIN_PASSWORD;

  if (!password || password.length < 12) {
    throw new Error(
      'Set SEED_ADMIN_PASSWORD to a unique password with at least 12 characters.',
    );
  }
  if (Buffer.byteLength(password, 'utf8') > 72) {
    throw new Error('SEED_ADMIN_PASSWORD must not exceed 72 UTF-8 bytes.');
  }

  const tenant = await prisma.tenant.upsert({
    where: { slug },
    create: { slug, name, status: TenantStatus.ACTIVE },
    update: { name, status: TenantStatus.ACTIVE },
  });

  const passwordHash = await hash(password, 12);
  const user = await prisma.user.upsert({
    where: {
      tenantId_email: {
        tenantId: tenant.id,
        email,
      },
    },
    create: {
      tenantId: tenant.id,
      email,
      passwordHash,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    },
    update: {
      passwordHash,
      role: UserRole.ADMIN,
      status: UserStatus.ACTIVE,
    },
  });

  const customerPassword = process.env.SEED_CUSTOMER_PASSWORD;
  if (customerPassword) {
    if (customerPassword.length < 12) {
      throw new Error(
        'SEED_CUSTOMER_PASSWORD must contain at least 12 characters.',
      );
    }
    if (Buffer.byteLength(customerPassword, 'utf8') > 72) {
      throw new Error('SEED_CUSTOMER_PASSWORD must not exceed 72 UTF-8 bytes.');
    }

    const phone = process.env.SEED_CUSTOMER_PHONE ?? '+15555550100';
    const customerPasswordHash = await hash(customerPassword, 12);
    const customer = await prisma.customer.upsert({
      where: {
        tenantId_phone: {
          tenantId: tenant.id,
          phone,
        },
      },
      create: {
        tenantId: tenant.id,
        name: process.env.SEED_CUSTOMER_NAME ?? '演示消费者',
        phone,
        passwordHash: customerPasswordHash,
      },
      update: {
        name: process.env.SEED_CUSTOMER_NAME ?? '演示消费者',
        passwordHash: customerPasswordHash,
        status: CustomerStatus.ACTIVE,
      },
    });
    console.log(`Seeded customer ${customer.name} (${customer.phone})`);
  }

  console.log(`Seeded tenant ${tenant.name} (${tenant.id})`);
  console.log(`Seeded administrator ${user.email}`);

  const agentPassword = process.env.SEED_AGENT_PASSWORD;
  if (agentPassword) {
    if (agentPassword.length < 12) {
      throw new Error('SEED_AGENT_PASSWORD must contain at least 12 characters.');
    }
    if (Buffer.byteLength(agentPassword, 'utf8') > 72) {
      throw new Error('SEED_AGENT_PASSWORD must not exceed 72 UTF-8 bytes.');
    }
    const agentEmail = (process.env.SEED_AGENT_EMAIL ?? 'agent@example.com')
      .trim()
      .toLowerCase();
    const agentPasswordHash = await hash(agentPassword, 12);
    const agent = await prisma.user.upsert({
      where: {
        tenantId_email: {
          tenantId: tenant.id,
          email: agentEmail,
        },
      },
      create: {
        tenantId: tenant.id,
        email: agentEmail,
        passwordHash: agentPasswordHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
      update: {
        passwordHash: agentPasswordHash,
        role: UserRole.AGENT,
        status: UserStatus.ACTIVE,
      },
    });
    console.log(`Seeded support agent ${agent.email}`);
  }

  await seedStorefront(tenant.id);
}

async function seedStorefront(tenantId: string) {
  await prisma.storefrontSetting.upsert({
    where: { tenantId },
    create: {
      tenantId,
      brandName: '山岚手作',
      brandMark: '岚',
      tagline: '手卷烟丝与配件的自有品牌精选',
      heroBadge: '自有品牌 · 手作精选',
      heroTitle: '把喜欢的风味，留给慢下来的时刻。',
      heroSubtitle:
        '浏览商品资料、加入购物车下单，需要协助时随时联系人工客服。',
      serviceNotice:
        '支持在线下单、模拟支付与配送；商品资料与价格以结算页为准。',
      serviceHours: '每日 09:00 - 21:00',
      onlineSalesEnabled: true,
      onlineSalesApprovalRef: 'DEMO-SANDBOX-2026',
      onlineSalesMarket: '本地演示环境',
      shippingFee: 12,
      freeShippingThreshold: 199,
      shippingNotice:
        '下单后 48 小时内发货，发货后可在订单详情查询物流轨迹。',
    },
    update: {},
  });

  const categories = [
    {
      slug: 'hand-rolling-tobacco',
      name: '手卷烟丝',
      icon: '丝',
      description: '不同切丝方式与风味走向的手卷烟丝展示。',
      sortOrder: 1,
    },
    {
      slug: 'accessories',
      name: '烟具耗材',
      icon: '具',
      description: '卷烟纸、过滤嘴与随身收纳配件。',
      sortOrder: 2,
    },
    {
      slug: 'pipes',
      name: '烟斗与品鉴',
      icon: '斗',
      description: '烟斗与品鉴相关器具展示。',
      sortOrder: 3,
    },
    {
      slug: 'demo-cart-items',
      name: '购物车测试商品',
      icon: '测',
      description: '非烟草演示商品，仅用于本地商城购物车和模拟结算测试。',
      sortOrder: 999,
    },
  ];
  const categoryIds = new Map<string, string>();
  for (const category of categories) {
    const saved = await prisma.productCategory.upsert({
      where: {
        tenantId_slug: { tenantId, slug: category.slug },
      },
      create: { tenantId, ...category, isActive: true },
      update: {
        name: category.name,
        icon: category.icon,
        description: category.description,
        sortOrder: category.sortOrder,
        isActive: true,
      },
    });
    categoryIds.set(category.slug, saved.id);
  }

  const products = [
    {
      slug: 'morning-mist-cut',
      categorySlug: 'hand-rolling-tobacco',
      name: '山岚 · 晨雾切丝',
      subtitle: '柔和顺口的基础款手卷烟丝',
      description:
        '自有配方展示款，切丝均匀、燃烧平稳。页面价格仅为参考展示价，实际咨询与售后以人工客服说明为准。',
      brand: '山岚手作',
      origin: '云南',
      spec: '40g / 袋',
      referencePrice: 68,
      availability: ProductAvailability.IN_STOCK,
      tags: ['主推', '柔和'],
      isFeatured: true,
      sortOrder: 1,
    },
    {
      slug: 'pine-wind-blend',
      categorySlug: 'hand-rolling-tobacco',
      name: '山岚 · 松风调配丝',
      subtitle: '带一点木质气息的日常调配',
      description:
        '自有调配款，风味层次偏木质与烘烤感，支持加入购物车在线购买。',
      brand: '山岚手作',
      origin: '云南',
      spec: '40g / 袋',
      referencePrice: 78,
      availability: ProductAvailability.IN_STOCK,
      tags: ['主推', '木质调'],
      isFeatured: true,
      sortOrder: 2,
    },
    {
      slug: 'valley-citrus-cut',
      categorySlug: 'hand-rolling-tobacco',
      name: '溪谷 · 柑橘调味丝',
      subtitle: '清爽明亮的果香方向',
      description:
        '自有调味展示款，开袋有轻微柑橘香气。演示数据标记为售罄状态，用于展示库存文案。',
      brand: '山岚手作',
      origin: '云南',
      spec: '40g / 袋',
      referencePrice: 72,
      availability: ProductAvailability.SOLD_OUT,
      tags: ['果香'],
      isFeatured: false,
      sortOrder: 3,
    },
    {
      slug: 'classic-fine-cut',
      categorySlug: 'hand-rolling-tobacco',
      name: '山岚 · 原味细切',
      subtitle: '细切工艺，适合慢节奏品鉴',
      description:
        '自有经典展示款，细切处理，干燥度适中。演示数据标记为预售说明状态，不产生真实交易。',
      brand: '山岚手作',
      origin: '云南',
      spec: '40g / 袋',
      referencePrice: 65,
      availability: ProductAvailability.PREORDER,
      tags: ['经典', '细切'],
      isFeatured: false,
      sortOrder: 4,
    },
    {
      slug: 'rolling-paper-set',
      categorySlug: 'accessories',
      name: '山岚 · 卷烟纸套装',
      subtitle: '慢燃纸与折叠式卷烟纸组合',
      description:
        '自有品牌配件展示，包含慢燃纸与折叠式卷烟纸。仅作资料展示与咨询，不支持在线结算。',
      brand: '山岚手作',
      origin: '浙江',
      spec: '慢燃纸 50 张 + 折叠纸 2 包',
      referencePrice: 22,
      availability: ProductAvailability.IN_STOCK,
      tags: ['配件'],
      isFeatured: false,
      sortOrder: 5,
    },
    {
      slug: 'plant-filter-tips',
      categorySlug: 'accessories',
      name: '山岚 · 植物纤维过滤嘴',
      subtitle: '可重复搭配使用的过滤配件',
      description:
        '自有品牌配件展示，植物纤维材质。演示数据标记为咨询状态，如需了解规格可联系人工客服。',
      brand: '山岚手作',
      origin: '浙江',
      spec: '100 支 / 盒',
      referencePrice: 28,
      availability: ProductAvailability.INQUIRY,
      tags: ['配件'],
      isFeatured: false,
      sortOrder: 6,
    },
    {
      slug: 'carry-case',
      categorySlug: 'accessories',
      name: '山岚 · 随身收纳盒',
      subtitle: '轻量收纳，出门携带更方便',
      description:
        '自有品牌配件，轻量硬壳收纳设计，支持加入购物车在线购买与配送。',
      brand: '山岚手作',
      origin: '浙江',
      spec: '单只装',
      referencePrice: 128,
      availability: ProductAvailability.IN_STOCK,
      tags: ['配件', '主推'],
      isFeatured: true,
      sortOrder: 7,
    },
    {
      slug: 'briar-bent-pipe',
      categorySlug: 'pipes',
      name: '山岚 · 弯柄品鉴斗',
      subtitle: '适合静置品鉴的弯柄造型',
      description:
        '自有品牌烟斗展示款，弯柄造型。商品信息仅作展示，实际选购与服务请咨询人工客服。',
      brand: '山岚手作',
      origin: '浙江',
      spec: '单只装',
      referencePrice: 368,
      availability: ProductAvailability.INQUIRY,
      tags: ['品鉴'],
      isFeatured: false,
      sortOrder: 8,
    },
  ];
  for (const item of products) {
    const categoryId = categoryIds.get(item.categorySlug);
    if (!categoryId) continue;
    await prisma.product.upsert({
      where: { tenantId_slug: { tenantId, slug: item.slug } },
      create: {
        tenantId,
        categoryId,
        name: item.name,
        slug: item.slug,
        subtitle: item.subtitle,
        description: item.description,
        brand: item.brand,
        origin: item.origin,
        spec: item.spec,
        referencePrice: item.referencePrice,
        currency: 'CNY',
        availability: item.availability,
        tags: item.tags,
        isFeatured: item.isFeatured,
        isActive: true,
        sortOrder: item.sortOrder,
      },
      update: {
        categoryId,
        name: item.name,
        subtitle: item.subtitle,
        description: item.description,
        brand: item.brand,
        origin: item.origin,
        spec: item.spec,
        referencePrice: item.referencePrice,
        currency: 'CNY',
        availability: item.availability,
        tags: item.tags,
        isFeatured: item.isFeatured,
        isActive: true,
        sortOrder: item.sortOrder,
      },
    });
  }

  const cartTestProducts = [
    {
      slug: 'demo-cart-canvas-pouch',
      name: '测试商品 · 帆布收纳袋',
      subtitle: '本地购物车流程演示商品',
      brand: '演示品牌 A',
      spec: '单只装',
      referencePrice: 1,
      sortOrder: 1,
    },
    {
      slug: 'demo-cart-travel-mug',
      name: '测试商品 · 随行杯',
      subtitle: '本地结算流程演示商品',
      brand: '演示品牌 B',
      spec: '350 ml',
      referencePrice: 2,
      sortOrder: 2,
    },
    {
      slug: 'demo-cart-notebook',
      name: '测试商品 · 记事本',
      subtitle: '本地订单履约流程演示商品',
      brand: '演示品牌 C',
      spec: 'A6 / 1 本',
      referencePrice: 3,
      sortOrder: 3,
    },
  ];
  const demoCategoryId = categoryIds.get('demo-cart-items');
  if (!demoCategoryId) throw new Error('Demo cart category was not created');
  for (const item of cartTestProducts) {
    await prisma.product.upsert({
      where: { tenantId_slug: { tenantId, slug: item.slug } },
      create: {
        tenantId,
        categoryId: demoCategoryId,
        ...item,
        description:
          '明确标记的非烟草演示商品，仅用于本地商城购物车、模拟结算与履约测试，不用于实际销售或发货。',
        currency: 'CNY',
        availability: ProductAvailability.IN_STOCK,
        onlineSaleEligible: true,
        stock: 100,
        tags: ['非烟草', '测试商品'],
        isFeatured: false,
        isActive: true,
      },
      update: {
        categoryId: demoCategoryId,
        name: item.name,
        subtitle: item.subtitle,
        brand: item.brand,
        spec: item.spec,
        referencePrice: item.referencePrice,
        description:
          '明确标记的非烟草演示商品，仅用于本地商城购物车、模拟结算与履约测试，不用于实际销售或发货。',
        currency: 'CNY',
        availability: ProductAvailability.IN_STOCK,
        onlineSaleEligible: true,
        stock: 100,
        tags: ['非烟草', '测试商品'],
        isFeatured: false,
        isActive: true,
        sortOrder: item.sortOrder,
      },
    });
  }

  const hasImportedAsukaCatalog = await prisma.product.count({
    where: { tenantId, slug: { startsWith: 'asuka-leaf-' } },
  });
  if (hasImportedAsukaCatalog > 0) {
    await prisma.product.updateMany({
      where: {
        tenantId,
        slug: {
          in: [
            'morning-mist-cut',
            'pine-wind-blend',
            'valley-citrus-cut',
            'classic-fine-cut',
            'rolling-paper-set',
            'plant-filter-tips',
            'carry-case',
            'briar-bent-pipe',
          ],
        },
      },
      data: { isActive: false, isFeatured: false },
    });
    await prisma.productCategory.updateMany({
      where: {
        tenantId,
        slug: { in: ['hand-rolling-tobacco', 'accessories', 'pipes'] },
      },
      data: { isActive: false },
    });
  }

  const announcements = [
    {
      title: '商品展示说明',
      content:
        '本页面支持商品资料查看、加入购物车下单、模拟支付与配送查询。需要帮助或申请售后，请前往“服务”联系人工客服。',
      sortOrder: 1,
    },
    {
      title: '人工服务时间',
      content:
        '每日 09:00 - 21:00 可提交咨询与售后申请，我们会按顺序处理。',
      sortOrder: 2,
    },
    {
      title: '售后进度可查询',
      content:
        '登录后可在“服务”查看本人订单、提交售后申请，并跟踪公开处理进度。',
      sortOrder: 3,
    },
  ];
  for (const announcement of announcements) {
    const existing = await prisma.storefrontAnnouncement.findFirst({
      where: { tenantId, title: announcement.title },
    });
    if (existing) {
      await prisma.storefrontAnnouncement.update({
        where: { id: existing.id },
        data: {
          content: announcement.content,
          sortOrder: announcement.sortOrder,
          isActive: true,
        },
      });
    } else {
      await prisma.storefrontAnnouncement.create({
        data: {
          tenantId,
          title: announcement.title,
          content: announcement.content,
          sortOrder: announcement.sortOrder,
          isActive: true,
        },
      });
    }
  }

  console.log(
    `Seeded storefront catalog for tenant ${tenantId} (${categories.length} categories, ${products.length + cartTestProducts.length} products)`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
