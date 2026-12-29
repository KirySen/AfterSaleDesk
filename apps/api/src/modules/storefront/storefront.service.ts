import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  Prisma,
  Product,
  ProductCategory,
  StorefrontAnnouncement,
  StorefrontSetting,
  TenantStatus,
} from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { PrismaService } from '../../common/database/prisma.service';
import { AuthenticatedUser } from '../auth/auth.types';
import { AuthenticatedCustomer } from '../customer/customer.types';
import { resolveOnlineSalesState } from './domain/online-sales-gate';
import { isStorefrontLearningMode } from './domain/storefront-learning-mode';
import { CreateAnnouncementDto, UpdateAnnouncementDto } from './dto/announcement.dto';
import {
  CreateProductCategoryDto,
  UpdateProductCategoryDto,
} from './dto/category.dto';
import {
  AdminListProductsDto,
  CreateProductDto,
  ListStorefrontProductsDto,
  UpdateProductDto,
} from './dto/product.dto';
import { UpdateStorefrontSettingsDto } from './dto/update-storefront-settings.dto';

const productInclude = {
  category: {
    select: { id: true, name: true, slug: true, icon: true },
  },
} satisfies Prisma.ProductInclude;

const categoryInclude = {
  _count: {
    select: {
      products: { where: { isActive: true } },
    },
  },
} satisfies Prisma.ProductCategoryInclude;

type TenantRef = { id: string; name: string; slug: string };

type ProductWithCategory = Product & {
  category: { id: string; name: string; slug: string; icon: string | null };
};

type CategoryWithCount = ProductCategory & { _count: { products: number } };

function normalizeOptionalText(value: string | null | undefined) {
  if (value === undefined) return undefined;
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function normalizeStringArray(value: Prisma.JsonValue | undefined): string[] {
  if (!Array.isArray(value)) return [];
  const unique = new Set<string>();
  for (const entry of value) {
    if (typeof entry === 'string' && entry.trim()) unique.add(entry.trim());
  }
  return [...unique];
}

function normalizeStringList(values: string[] | undefined) {
  if (values === undefined) return undefined;
  const unique = new Set<string>();
  for (const value of values) {
    if (value.trim()) unique.add(value.trim());
  }
  return [...unique];
}

function normalizeSlug(raw: string | undefined, prefix: string) {
  const candidate = (raw ?? '').trim().toLowerCase();
  if (/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(candidate)) return candidate;
  return `${prefix}-${randomBytes(4).toString('hex')}`;
}

@Injectable()
export class StorefrontService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
  ) {}

  private async resolveTenant(ref: string): Promise<TenantRef> {
    const trimmed = ref.trim();
    if (!trimmed || trimmed.length > 100) {
      throw new NotFoundException('Storefront not found');
    }
    const tenant = await this.prisma.tenant.findFirst({
      where: {
        status: TenantStatus.ACTIVE,
        OR: [{ id: trimmed }, { slug: trimmed }],
      },
      select: { id: true, name: true, slug: true },
    });
    if (!tenant) {
      throw new NotFoundException('Storefront not found');
    }
    return tenant;
  }

  private onlineSalesState(setting: {
    onlineSalesEnabled: boolean;
    onlineSalesApprovalRef: string | null;
    onlineSalesMarket: string | null;
  }) {
    const state = resolveOnlineSalesState({
      enabled: setting.onlineSalesEnabled,
      approvalRef: setting.onlineSalesApprovalRef,
      market: setting.onlineSalesMarket,
      runtimeFlag: this.config.get<string>('STOREFRONT_ONLINE_SALES_ENABLED'),
    });
    if (!this.learningModeEnabled()) return state;
    return {
      enabled: true,
      checkoutAvailable: true,
      reason: '本地个人学习模式：允许练习购物流程，付款仅为模拟，不会真实扣款。',
    };
  }

  private learningModeEnabled() {
    const paymentDriver = (
      this.config.get<string>('PAYMENT_DRIVER') ?? 'mock'
    )
      .trim()
      .toLowerCase();
    return isStorefrontLearningMode({
      nodeEnv: this.config.get<string>('NODE_ENV'),
      configured: this.config.get<string>('STOREFRONT_LEARNING_MODE'),
      paymentDriver,
    });
  }

  private defaultSettingsData(tenantId: string, tenantName?: string) {
    const brandName = tenantName?.trim() || '山岚手作';
    return {
      tenantId,
      brandName,
      brandMark: brandName.slice(0, 1),
      tagline: '手卷烟丝与配件的自有品牌精选',
      heroBadge: '自有品牌精选',
      heroTitle: '把喜欢的风味，留给慢下来的时刻。',
      heroSubtitle: '浏览商品资料、加入购物车下单，需要协助时随时联系人工客服。',
      serviceNotice: '支持在线下单、模拟支付与配送；商品资料与价格以结算页为准。',
      serviceHours: '每日 09:00 - 21:00',
      onlineSalesEnabled: false,
      onlineSalesApprovalRef: null,
      onlineSalesMarket: null,
      shippingFee: new Prisma.Decimal('12.00'),
      freeShippingThreshold: new Prisma.Decimal('199.00'),
      shippingNotice: '下单后 48 小时内发货，发货后可在订单详情查询物流轨迹。',
    };
  }

  private presentPublicSettings(
    setting: Pick<
      StorefrontSetting,
      | 'brandName'
      | 'brandMark'
      | 'tagline'
      | 'heroBadge'
      | 'heroTitle'
      | 'heroSubtitle'
      | 'serviceNotice'
      | 'serviceHours'
      | 'onlineSalesEnabled'
      | 'onlineSalesApprovalRef'
      | 'onlineSalesMarket'
      | 'shippingFee'
      | 'freeShippingThreshold'
      | 'shippingNotice'
    >,
  ) {
    return {
      brandName: setting.brandName,
      brandMark: setting.brandMark,
      tagline: setting.tagline,
      heroBadge: setting.heroBadge,
      heroTitle: setting.heroTitle,
      heroSubtitle: setting.heroSubtitle,
      serviceNotice: setting.serviceNotice,
      serviceHours: setting.serviceHours,
      shippingFee: setting.shippingFee,
      freeShippingThreshold: setting.freeShippingThreshold,
      shippingNotice: setting.shippingNotice,
    };
  }

  private presentPublicOnlineSales(setting: {
    onlineSalesEnabled: boolean;
    onlineSalesApprovalRef: string | null;
    onlineSalesMarket: string | null;
  }) {
    const state = this.onlineSalesState(setting);
    const learningMode = this.learningModeEnabled();
    return {
      enabled: state.enabled,
      checkoutAvailable: state.checkoutAvailable,
      learningMode,
      message: learningMode
        ? state.reason
        : state.enabled
        ? '线上交易已开放，支持购物车、下单、模拟支付与配送。'
        : state.reason,
    };
  }

  private presentAdminSettings(setting: StorefrontSetting) {
    const state = this.onlineSalesState(setting);
    return {
      brandName: setting.brandName,
      brandMark: setting.brandMark,
      tagline: setting.tagline,
      heroBadge: setting.heroBadge,
      heroTitle: setting.heroTitle,
      heroSubtitle: setting.heroSubtitle,
      serviceNotice: setting.serviceNotice,
      serviceHours: setting.serviceHours,
      onlineSalesEnabled: setting.onlineSalesEnabled,
      onlineSalesApprovalRef: setting.onlineSalesApprovalRef,
      onlineSalesMarket: setting.onlineSalesMarket,
      learningMode: this.learningModeEnabled(),
      shippingFee: setting.shippingFee,
      freeShippingThreshold: setting.freeShippingThreshold,
      shippingNotice: setting.shippingNotice,
      onlineSales: state,
      updatedAt: setting.updatedAt,
    };
  }

  private presentPublicProduct(product: ProductWithCategory) {
    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      subtitle: product.subtitle,
      description: product.description,
      brand: product.brand,
      origin: product.origin,
      spec: product.spec,
      referencePrice: product.referencePrice,
      currency: product.currency,
      availability: product.availability,
      onlineSaleEligible: product.onlineSaleEligible,
      stock: product.stock,
      imageUrl: product.imageUrl,
      gallery: normalizeStringArray(product.gallery),
      tags: normalizeStringArray(product.tags),
      isFeatured: product.isFeatured,
      sortOrder: product.sortOrder,
      category: product.category,
    };
  }

  private presentPublicCategory(category: CategoryWithCount) {
    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: category.description,
      icon: category.icon,
      sortOrder: category.sortOrder,
      productCount: category._count.products,
    };
  }

  private presentAnnouncement(announcement: StorefrontAnnouncement) {
    return {
      id: announcement.id,
      title: announcement.title,
      content: announcement.content,
      sortOrder: announcement.sortOrder,
      isActive: announcement.isActive,
      createdAt: announcement.createdAt,
      updatedAt: announcement.updatedAt,
    };
  }

  async getHome(tenantRef: string) {
    const tenant = await this.resolveTenant(tenantRef);
    return this.prisma.withTenant(tenant.id, async () => {
      const [storedSetting, announcements, categories, featuredProducts, hotProducts, productCount] =
        await Promise.all([
          this.prisma.storefrontSetting.findUnique({
            where: { tenantId: tenant.id },
          }),
          this.prisma.storefrontAnnouncement.findMany({
            where: { tenantId: tenant.id, isActive: true },
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
            take: 12,
          }),
          this.prisma.productCategory.findMany({
            where: { tenantId: tenant.id, isActive: true },
            include: categoryInclude,
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
          }),
          this.prisma.product.findMany({
            where: {
              tenantId: tenant.id,
              isActive: true,
              isFeatured: true,
              category: { is: { isActive: true } },
            },
            include: productInclude,
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
            take: 6,
          }),
          this.prisma.product.findMany({
            where: {
              tenantId: tenant.id,
              isActive: true,
              category: { is: { isActive: true } },
            },
            include: productInclude,
            orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
            take: 8,
          }),
          this.prisma.product.count({
            where: {
              tenantId: tenant.id,
              isActive: true,
              category: { is: { isActive: true } },
            },
          }),
        ]);

      const setting =
        storedSetting ?? this.defaultSettingsData(tenant.id, tenant.name);
      const presentedSetting = this.presentPublicSettings(setting);
      const featured = featuredProducts.map((product) =>
        this.presentPublicProduct(product),
      );
      const hot = hotProducts.map((product) => this.presentPublicProduct(product));

      return {
        tenant: { name: tenant.name, slug: tenant.slug },
        settings: presentedSetting,
        paymentDriver:
          (this.config.get<string>('PAYMENT_DRIVER') ?? 'mock')
            .trim()
            .toLowerCase() === 'alipay'
            ? 'alipay'
            : 'mock',
        learningMode: this.learningModeEnabled(),
        onlineSales: this.presentPublicOnlineSales(setting),
        announcements: announcements.map((item) =>
          this.presentAnnouncement(item),
        ),
        categories: categories.map((category) =>
          this.presentPublicCategory(category),
        ),
        featuredProducts: featured,
        hotProducts: hot,
        heroProduct: featured[0] ?? hot[0] ?? null,
        productCount,
      };
    });
  }

  async listCategories(tenantRef: string) {
    const tenant = await this.resolveTenant(tenantRef);
    return this.prisma.withTenant(tenant.id, async () => {
      const categories = await this.prisma.productCategory.findMany({
        where: { tenantId: tenant.id, isActive: true },
        include: categoryInclude,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
      });
      return categories.map((category) => this.presentPublicCategory(category));
    });
  }

  async listCategoryBrands(tenantRef: string, categorySlug: string) {
    const tenant = await this.resolveTenant(tenantRef);
    return this.prisma.withTenant(tenant.id, async () => {
      const category = await this.prisma.productCategory.findFirst({
        where: {
          tenantId: tenant.id,
          slug: categorySlug,
          isActive: true,
        },
        select: { id: true },
      });
      if (!category) return [];

      const rows = await this.prisma.product.findMany({
        where: {
          tenantId: tenant.id,
          categoryId: category.id,
          isActive: true,
          brand: { not: null },
        },
        select: { brand: true },
        distinct: ['brand'],
        orderBy: { brand: 'asc' },
      });
      return rows
        .map((row) => row.brand?.trim() ?? '')
        .filter((brand) => brand.length > 0)
        .sort((left, right) => left.localeCompare(right, 'zh-CN'));
    });
  }

  async listProducts(tenantRef: string, query: ListStorefrontProductsDto) {
    const tenant = await this.resolveTenant(tenantRef);
    return this.prisma.withTenant(tenant.id, async () => {
      const keyword = query.keyword?.trim();
      const categorySlug = query.category?.trim();
      const brand = query.brand?.trim();
      const where: Prisma.ProductWhereInput = {
        tenantId: tenant.id,
        isActive: true,
        ...(categorySlug
          ? {
              category: {
                is: { slug: categorySlug, isActive: true },
              },
            }
          : { category: { is: { isActive: true } } }),
        ...(keyword
          ? {
              OR: [
                { name: { contains: keyword, mode: 'insensitive' } },
                { subtitle: { contains: keyword, mode: 'insensitive' } },
                { brand: { contains: keyword, mode: 'insensitive' } },
                { spec: { contains: keyword, mode: 'insensitive' } },
              ],
            }
          : {}),
        ...(brand ? { brand: { equals: brand, mode: 'insensitive' as const } } : {}),
      };
      const page = query.page ?? 1;
      const pageSize = query.pageSize ?? 12;
      const [items, total] = await Promise.all([
        this.prisma.product.findMany({
          where,
          include: productInclude,
          orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
          skip: (page - 1) * pageSize,
          take: pageSize,
        }),
        this.prisma.product.count({ where }),
      ]);
      return {
        items: items.map((product) => this.presentPublicProduct(product)),
        pagination: {
          page,
          pageSize,
          total,
          totalPages: Math.ceil(total / pageSize),
        },
      };
    });
  }

  async getProduct(tenantRef: string, slugOrId: string) {
    const tenant = await this.resolveTenant(tenantRef);
    return this.prisma.withTenant(tenant.id, async () => {
      const product = await this.prisma.product.findFirst({
        where: {
          tenantId: tenant.id,
          isActive: true,
          category: { is: { isActive: true } },
          OR: [{ slug: slugOrId }, { id: slugOrId }],
        },
        include: productInclude,
      });
      if (!product) {
        throw new NotFoundException('Product not found');
      }
      const related = await this.prisma.product.findMany({
        where: {
          tenantId: tenant.id,
          categoryId: product.categoryId,
          isActive: true,
          category: { is: { isActive: true } },
          id: { not: product.id },
        },
        include: productInclude,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        take: 4,
      });
      return {
        ...this.presentPublicProduct(product),
        related: related.map((item) => this.presentPublicProduct(item)),
      };
    });
  }

  private async requireTenantCustomer(
    tenantRef: string,
    customer: AuthenticatedCustomer,
  ) {
    const tenant = await this.resolveTenant(tenantRef);
    if (tenant.id !== customer.tenantId) {
      throw new ForbiddenException({
        code: 'STORE_ACCESS_DENIED',
        message: '当前登录账户不属于该品牌商城',
      });
    }
    return tenant;
  }

  private async findFavoriteProduct(
    tenantId: string,
    slug: string,
  ) {
    const product = await this.prisma.product.findFirst({
      where: {
        tenantId,
        slug: slug.trim(),
        isActive: true,
        category: { is: { isActive: true } },
      },
      include: productInclude,
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  async listCustomerFavorites(
    tenantRef: string,
    customer: AuthenticatedCustomer,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const favorites = await this.prisma.customerFavorite.findMany({
        where: {
          tenantId: tenant.id,
          customerId: customer.id,
          product: {
            is: {
              isActive: true,
              category: { is: { isActive: true } },
            },
          },
        },
        include: { product: { include: productInclude } },
        orderBy: { createdAt: 'desc' },
      });
      return favorites.map((favorite) =>
        this.presentPublicProduct(favorite.product),
      );
    });
  }

  async addCustomerFavorite(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    slug: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const product = await this.findFavoriteProduct(tenant.id, slug);
      await this.prisma.customerFavorite.upsert({
        where: {
          tenantId_customerId_productId: {
            tenantId: tenant.id,
            customerId: customer.id,
            productId: product.id,
          },
        },
        create: {
          tenantId: tenant.id,
          customerId: customer.id,
          productId: product.id,
        },
        update: {},
      });
      return this.presentPublicProduct(product);
    });
  }

  async removeCustomerFavorite(
    tenantRef: string,
    customer: AuthenticatedCustomer,
    slug: string,
  ) {
    const tenant = await this.requireTenantCustomer(tenantRef, customer);
    return this.prisma.withTenant(tenant.id, async () => {
      const product = await this.prisma.product.findFirst({
        where: { tenantId: tenant.id, slug: slug.trim() },
        select: { id: true },
      });
      if (product) {
        await this.prisma.customerFavorite.deleteMany({
          where: {
            tenantId: tenant.id,
            customerId: customer.id,
            productId: product.id,
          },
        });
      }
      return { slug: slug.trim(), favorited: false };
    });
  }

  async getAdminSettings(actor: AuthenticatedUser) {
    const setting = await this.ensureSettings(actor.tenantId);
    return this.presentAdminSettings(setting);
  }

  async updateSettings(
    actor: AuthenticatedUser,
    input: UpdateStorefrontSettingsDto,
  ) {
    const existing = await this.ensureSettings(actor.tenantId);
    const nextApprovalRef =
      input.onlineSalesApprovalRef === undefined
        ? existing.onlineSalesApprovalRef
        : normalizeOptionalText(input.onlineSalesApprovalRef);
    const nextMarket =
      input.onlineSalesMarket === undefined
        ? existing.onlineSalesMarket
        : normalizeOptionalText(input.onlineSalesMarket);
    const nextEnabled = input.onlineSalesEnabled ?? existing.onlineSalesEnabled;
    if (nextEnabled && (!nextApprovalRef || !nextMarket)) {
      throw new BadRequestException(
        'Enabling online sales requires a written compliance conclusion reference and target market',
      );
    }
    const setting = await this.prisma.storefrontSetting.update({
      where: { tenantId: actor.tenantId },
      data: {
        ...(input.brandName !== undefined
          ? { brandName: input.brandName.trim() }
          : {}),
        ...(input.brandMark !== undefined
          ? { brandMark: input.brandMark.trim() || existing.brandName.slice(0, 1) }
          : {}),
        ...(input.tagline !== undefined
          ? { tagline: input.tagline.trim() }
          : {}),
        ...(input.heroBadge !== undefined
          ? { heroBadge: input.heroBadge.trim() }
          : {}),
        ...(input.heroTitle !== undefined
          ? { heroTitle: input.heroTitle.trim() }
          : {}),
        ...(input.heroSubtitle !== undefined
          ? { heroSubtitle: input.heroSubtitle.trim() }
          : {}),
        ...(input.serviceNotice !== undefined
          ? { serviceNotice: input.serviceNotice.trim() }
          : {}),
        ...(input.serviceHours !== undefined
          ? { serviceHours: input.serviceHours.trim() }
          : {}),
        ...(input.shippingFee !== undefined
          ? { shippingFee: new Prisma.Decimal(input.shippingFee.toFixed(2)) }
          : {}),
        ...(input.freeShippingThreshold !== undefined
          ? {
              freeShippingThreshold:
                input.freeShippingThreshold === null
                  ? null
                  : new Prisma.Decimal(
                      input.freeShippingThreshold.toFixed(2),
                    ),
            }
          : {}),
        ...(input.shippingNotice !== undefined
          ? { shippingNotice: input.shippingNotice.trim() }
          : {}),
        onlineSalesEnabled: nextEnabled,
        onlineSalesApprovalRef: nextApprovalRef,
        onlineSalesMarket: nextMarket,
      },
    });
    await this.writeAudit(actor, 'STOREFRONT_SETTINGS_UPDATED', setting.id, {
      onlineSalesEnabled: setting.onlineSalesEnabled,
      hasApprovalRef: Boolean(setting.onlineSalesApprovalRef),
    });
    return this.presentAdminSettings(setting);
  }

  async listAdminCategories(actor: AuthenticatedUser) {
    const categories = await this.prisma.productCategory.findMany({
      where: { tenantId: actor.tenantId },
      include: categoryInclude,
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return categories.map((category) => ({
      ...category,
      productCount: category._count.products,
      _count: undefined,
    }));
  }

  async createCategory(
    actor: AuthenticatedUser,
    input: CreateProductCategoryDto,
  ) {
    try {
      const category = await this.prisma.productCategory.create({
        data: {
          tenantId: actor.tenantId,
          name: input.name.trim(),
          slug: normalizeSlug(input.slug, 'category'),
          description: normalizeOptionalText(input.description) ?? null,
          icon: normalizeOptionalText(input.icon) ?? null,
          sortOrder: input.sortOrder ?? 0,
          isActive: input.isActive ?? true,
        },
      });
      await this.writeAudit(actor, 'STOREFRONT_CATEGORY_CREATED', category.id, {
        name: category.name,
      });
      return category;
    } catch (error) {
      this.rethrowUnique(error, 'SLUG_ALREADY_EXISTS', '分类 Slug 已存在，请更换后重试');
      throw error;
    }
  }

  async updateCategory(
    actor: AuthenticatedUser,
    categoryId: string,
    input: UpdateProductCategoryDto,
  ) {
    const existing = await this.findCategory(actor.tenantId, categoryId);
    try {
      const category = await this.prisma.productCategory.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.description !== undefined
            ? { description: normalizeOptionalText(input.description) }
            : {}),
          ...(input.icon !== undefined
            ? { icon: normalizeOptionalText(input.icon) }
            : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
        },
      });
      await this.writeAudit(actor, 'STOREFRONT_CATEGORY_UPDATED', category.id, {
        isActive: category.isActive,
      });
      return category;
    } catch (error) {
      this.rethrowUnique(error, 'SLUG_ALREADY_EXISTS', '分类 Slug 已存在，请更换后重试');
      throw error;
    }
  }

  async deleteCategory(actor: AuthenticatedUser, categoryId: string) {
    const existing = await this.findCategory(actor.tenantId, categoryId);
    const productCount = await this.prisma.product.count({
      where: { tenantId: actor.tenantId, categoryId: existing.id },
    });
    if (productCount > 0) {
      throw new ConflictException({
        code: 'CATEGORY_HAS_PRODUCTS',
        message: '该分类下仍有商品，请先移走或删除这些商品后再删除分类',
      });
    }
    await this.prisma.productCategory.delete({ where: { id: existing.id } });
    await this.writeAudit(actor, 'STOREFRONT_CATEGORY_DELETED', existing.id, {
      name: existing.name,
    });
    return { success: true };
  }

  async listAdminProducts(
    actor: AuthenticatedUser,
    filters: AdminListProductsDto,
  ) {
    const keyword = filters.keyword?.trim();
    const where: Prisma.ProductWhereInput = {
      tenantId: actor.tenantId,
      ...(filters.categoryId ? { categoryId: filters.categoryId } : {}),
      ...(filters.status === 'active'
        ? { isActive: true }
        : filters.status === 'inactive'
          ? { isActive: false }
          : {}),
      ...(keyword
        ? {
            OR: [
              { name: { contains: keyword, mode: 'insensitive' } },
              { slug: { contains: keyword, mode: 'insensitive' } },
              { brand: { contains: keyword, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    const page = filters.page ?? 1;
    const pageSize = filters.pageSize ?? 20;
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({
        where,
        include: productInclude,
        orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.prisma.product.count({ where }),
    ]);
    return {
      items: items.map((product) => ({
        ...product,
        gallery: normalizeStringArray(product.gallery),
        tags: normalizeStringArray(product.tags),
      })),
      pagination: {
        page,
        pageSize,
        total,
        totalPages: Math.ceil(total / pageSize),
      },
    };
  }

  async createProduct(actor: AuthenticatedUser, input: CreateProductDto) {
    await this.findCategory(actor.tenantId, input.categoryId);
    try {
      const product = await this.prisma.product.create({
        data: {
          tenantId: actor.tenantId,
          categoryId: input.categoryId,
          name: input.name.trim(),
          slug: normalizeSlug(input.slug, 'product'),
          subtitle: normalizeOptionalText(input.subtitle) ?? null,
          description: input.description.trim(),
          brand: normalizeOptionalText(input.brand) ?? null,
          origin: normalizeOptionalText(input.origin) ?? null,
          spec: normalizeOptionalText(input.spec) ?? null,
          referencePrice:
            input.referencePrice === undefined || input.referencePrice === null
              ? null
              : new Prisma.Decimal(input.referencePrice.toFixed(2)),
          currency: input.currency?.trim().toUpperCase() || 'CNY',
          availability: input.availability ?? 'IN_STOCK',
          onlineSaleEligible: input.onlineSaleEligible ?? false,
          stock: input.stock ?? 0,
          imageUrl: normalizeOptionalText(input.imageUrl) ?? null,
          gallery: normalizeStringList(input.gallery) ?? [],
          tags: normalizeStringList(input.tags) ?? [],
          isFeatured: input.isFeatured ?? false,
          isActive: input.isActive ?? true,
          sortOrder: input.sortOrder ?? 0,
        },
        include: productInclude,
      });
      await this.writeAudit(actor, 'STOREFRONT_PRODUCT_CREATED', product.id, {
        name: product.name,
        isActive: product.isActive,
      });
      return { ...product, gallery: normalizeStringArray(product.gallery), tags: normalizeStringArray(product.tags) };
    } catch (error) {
      this.rethrowUnique(error, 'SLUG_ALREADY_EXISTS', '商品 Slug 已存在，请更换后重试');
      throw error;
    }
  }

  async updateProduct(
    actor: AuthenticatedUser,
    productId: string,
    input: UpdateProductDto,
  ) {
    const existing = await this.findProduct(actor.tenantId, productId);
    if (input.categoryId !== undefined) {
      await this.findCategory(actor.tenantId, input.categoryId);
    }
    try {
      const product = await this.prisma.product.update({
        where: { id: existing.id },
        data: {
          ...(input.name !== undefined ? { name: input.name.trim() } : {}),
          ...(input.slug !== undefined ? { slug: input.slug } : {}),
          ...(input.categoryId !== undefined
            ? { categoryId: input.categoryId }
            : {}),
          ...(input.subtitle !== undefined
            ? { subtitle: normalizeOptionalText(input.subtitle) }
            : {}),
          ...(input.description !== undefined
            ? { description: input.description.trim() }
            : {}),
          ...(input.brand !== undefined
            ? { brand: normalizeOptionalText(input.brand) }
            : {}),
          ...(input.origin !== undefined
            ? { origin: normalizeOptionalText(input.origin) }
            : {}),
          ...(input.spec !== undefined
            ? { spec: normalizeOptionalText(input.spec) }
            : {}),
          ...(input.referencePrice !== undefined
            ? {
                referencePrice:
                  input.referencePrice === null
                    ? null
                    : new Prisma.Decimal(input.referencePrice.toFixed(2)),
              }
            : {}),
          ...(input.currency !== undefined
            ? { currency: input.currency.trim().toUpperCase() || 'CNY' }
            : {}),
          ...(input.availability !== undefined
            ? { availability: input.availability }
            : {}),
          ...(input.onlineSaleEligible !== undefined
            ? { onlineSaleEligible: input.onlineSaleEligible }
            : {}),
          ...(input.stock !== undefined ? { stock: input.stock } : {}),
          ...(input.imageUrl !== undefined
            ? { imageUrl: normalizeOptionalText(input.imageUrl) }
            : {}),
          ...(input.gallery !== undefined
            ? { gallery: normalizeStringList(input.gallery) ?? [] }
            : {}),
          ...(input.tags !== undefined
            ? { tags: normalizeStringList(input.tags) ?? [] }
            : {}),
          ...(input.isFeatured !== undefined
            ? { isFeatured: input.isFeatured }
            : {}),
          ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
        },
        include: productInclude,
      });
      await this.writeAudit(actor, 'STOREFRONT_PRODUCT_UPDATED', product.id, {
        isActive: product.isActive,
        isFeatured: product.isFeatured,
      });
      return { ...product, gallery: normalizeStringArray(product.gallery), tags: normalizeStringArray(product.tags) };
    } catch (error) {
      this.rethrowUnique(error, 'SLUG_ALREADY_EXISTS', '商品 Slug 已存在，请更换后重试');
      throw error;
    }
  }

  async deleteProduct(actor: AuthenticatedUser, productId: string) {
    const existing = await this.findProduct(actor.tenantId, productId);
    await this.prisma.product.delete({ where: { id: existing.id } });
    await this.writeAudit(actor, 'STOREFRONT_PRODUCT_DELETED', existing.id, {
      name: existing.name,
    });
    return { success: true };
  }

  async listAdminAnnouncements(actor: AuthenticatedUser) {
    const items = await this.prisma.storefrontAnnouncement.findMany({
      where: { tenantId: actor.tenantId },
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'desc' }],
    });
    return items.map((item) => this.presentAnnouncement(item));
  }

  async createAnnouncement(
    actor: AuthenticatedUser,
    input: CreateAnnouncementDto,
  ) {
    const announcement = await this.prisma.storefrontAnnouncement.create({
      data: {
        tenantId: actor.tenantId,
        title: input.title.trim(),
        content: input.content.trim(),
        sortOrder: input.sortOrder ?? 0,
        isActive: input.isActive ?? true,
      },
    });
    await this.writeAudit(
      actor,
      'STOREFRONT_ANNOUNCEMENT_CREATED',
      announcement.id,
      { title: announcement.title },
    );
    return this.presentAnnouncement(announcement);
  }

  async updateAnnouncement(
    actor: AuthenticatedUser,
    announcementId: string,
    input: UpdateAnnouncementDto,
  ) {
    const existing = await this.findAnnouncement(actor.tenantId, announcementId);
    const announcement = await this.prisma.storefrontAnnouncement.update({
      where: { id: existing.id },
      data: {
        ...(input.title !== undefined ? { title: input.title.trim() } : {}),
        ...(input.content !== undefined
          ? { content: input.content.trim() }
          : {}),
        ...(input.sortOrder !== undefined
          ? { sortOrder: input.sortOrder }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
    });
    await this.writeAudit(
      actor,
      'STOREFRONT_ANNOUNCEMENT_UPDATED',
      announcement.id,
      { isActive: announcement.isActive },
    );
    return this.presentAnnouncement(announcement);
  }

  async deleteAnnouncement(actor: AuthenticatedUser, announcementId: string) {
    const existing = await this.findAnnouncement(actor.tenantId, announcementId);
    await this.prisma.storefrontAnnouncement.delete({
      where: { id: existing.id },
    });
    await this.writeAudit(
      actor,
      'STOREFRONT_ANNOUNCEMENT_DELETED',
      existing.id,
      { title: existing.title },
    );
    return { success: true };
  }

  private async ensureSettings(tenantId: string) {
    const existing = await this.prisma.storefrontSetting.findUnique({
      where: { tenantId },
    });
    if (existing) return existing;
    const tenant = await this.prisma.tenant.findFirst({
      where: { id: tenantId },
      select: { name: true },
    });
    try {
      return await this.prisma.storefrontSetting.create({
        data: this.defaultSettingsData(tenantId, tenant?.name),
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return this.prisma.storefrontSetting.findUniqueOrThrow({
          where: { tenantId },
        });
      }
      throw error;
    }
  }

  private async findCategory(tenantId: string, categoryId: string) {
    const category = await this.prisma.productCategory.findFirst({
      where: { id: categoryId, tenantId },
    });
    if (!category) throw new NotFoundException('Category not found');
    return category;
  }

  private async findProduct(tenantId: string, productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, tenantId },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  private async findAnnouncement(tenantId: string, announcementId: string) {
    const announcement = await this.prisma.storefrontAnnouncement.findFirst({
      where: { id: announcementId, tenantId },
    });
    if (!announcement) throw new NotFoundException('Announcement not found');
    return announcement;
  }

  private rethrowUnique(
    error: unknown,
    code: string,
    message: string,
  ): void {
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw new ConflictException({ code, message });
    }
  }

  private async writeAudit(
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    metadata: Prisma.InputJsonObject,
  ) {
    await this.prisma.auditLog.create({
      data: {
        tenantId: actor.tenantId,
        actorId: actor.id,
        actorType: 'USER',
        actorRole: actor.role,
        action,
        entityType: 'STOREFRONT',
        entityId,
        metadata,
      },
    });
  }
}
