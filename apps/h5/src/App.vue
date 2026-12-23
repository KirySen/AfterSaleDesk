<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import {
  storefrontApi,
  type StorefrontHome,
  type StorefrontProduct,
  type StorefrontProductDetail,
} from './api';
import ProductCard from './components/ProductCard.vue';
import ProductDetailSheet from './components/ProductDetailSheet.vue';
import ProductVisual from './components/ProductVisual.vue';
import SupportWorkspace, {
  type SupportDraft,
} from './components/SupportWorkspace.vue';

type TabKey = 'home' | 'catalog' | 'favorites' | 'service';

const TENANT_KEY = 'aftersale.storefront.tenant';
const FAVORITES_PREFIX = 'aftersale.storefront.favorites.';
const DEFAULT_TENANT =
  (import.meta.env.VITE_STOREFRONT_TENANT as string | undefined) ||
  'demo-store';

function initialTenantRef() {
  const fromUrl = new URLSearchParams(window.location.search).get('tenant');
  return (
    fromUrl?.trim() ||
    localStorage.getItem(TENANT_KEY) ||
    DEFAULT_TENANT
  );
}

const tenantRef = ref(initialTenantRef());
const tenantInput = ref(tenantRef.value);
const home = ref<StorefrontHome | null>(null);
const loading = ref(true);
const loadError = ref('');
const activeTab = ref<TabKey>('home');

const catalog = reactive({
  category: '',
  keyword: '',
  items: [] as StorefrontProduct[],
  page: 1,
  total: 0,
  totalPages: 0,
  loading: false,
  loaded: false,
});
const searchInput = ref('');

const favorites = ref<string[]>([]);
const favoriteProducts = ref<StorefrontProduct[]>([]);
const favoritesLoading = ref(false);

const selectedProduct = ref<StorefrontProductDetail | null>(null);
const productLoading = ref(false);
const announcementOpen = ref(false);
const announcementIndex = ref(0);
const toast = ref('');
let toastTimer: number | undefined;

const serviceDraft = reactive<SupportDraft>({
  subject: '',
  description: '',
  orderId: '',
  nonce: 0,
});

const brand = computed(() => {
  return (
    home.value?.settings ?? {
      brandName: '山岚手作',
      brandMark: '岚',
      tagline: '手卷烟丝与配件的自有品牌精选',
      heroBadge: '自有品牌精选',
      heroTitle: '把喜欢的风味，留给慢下来的时刻。',
      heroSubtitle: '',
      serviceNotice: '当前为商品展示模式，不提供在线下单、支付或配送承诺。',
      serviceHours: '每日 09:00 - 21:00',
    }
  );
});

const currentAnnouncement = computed(() => {
  if (!home.value?.announcements.length) return null;
  return home.value.announcements[announcementIndex.value] ?? null;
});

const heroPriceText = computed(() => {
  const product = home.value?.heroProduct;
  if (!product) return '';
  return formatPrice(product);
});

function showToast(message: string) {
  toast.value = message;
  if (toastTimer) window.clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    toast.value = '';
  }, 2600);
}

function formatPrice(product: Pick<
  StorefrontProduct,
  'referencePrice' | 'currency'
>) {
  if (
    product.referencePrice === null ||
    product.referencePrice === undefined ||
    product.referencePrice === ''
  ) {
    return '咨询参考价';
  }
  const value = Number(product.referencePrice);
  const formatted = Number.isFinite(value)
    ? value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
    : String(product.referencePrice);
  return `${product.currency} ${formatted}`;
}

function favoritesKey() {
  return `${FAVORITES_PREFIX}${home.value?.tenant.id ?? tenantRef.value}`;
}

function loadFavorites() {
  try {
    const raw = JSON.parse(localStorage.getItem(favoritesKey()) ?? '[]');
    favorites.value = Array.isArray(raw)
      ? raw.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    favorites.value = [];
  }
  favoriteProducts.value = [];
}

function saveFavorites() {
  localStorage.setItem(favoritesKey(), JSON.stringify(favorites.value));
}

function isFavorite(slug: string) {
  return favorites.value.includes(slug);
}

async function toggleFavorite(slug: string, name?: string) {
  if (isFavorite(slug)) {
    favorites.value = favorites.value.filter((item) => item !== slug);
    favoriteProducts.value = favoriteProducts.value.filter(
      (item) => item.slug !== slug,
    );
    showToast(name ? `已取消收藏「${name}」` : '已取消收藏');
  } else {
    favorites.value = [...favorites.value, slug];
    showToast(name ? `已收藏「${name}」` : '已加入收藏');
  }
  saveFavorites();
  if (activeTab.value === 'favorites' && isFavorite(slug)) {
    await loadFavoriteProducts();
  }
}

async function loadFavoriteProducts() {
  if (!favorites.value.length) {
    favoriteProducts.value = [];
    return;
  }
  favoritesLoading.value = true;
  try {
    const results = await Promise.allSettled(
      favorites.value.map((slug) => storefrontApi.product(tenantRef.value, slug)),
    );
    favoriteProducts.value = results.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    );
  } finally {
    favoritesLoading.value = false;
  }
}

async function loadHome() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await storefrontApi.home(tenantRef.value);
    home.value = result;
    tenantRef.value = result.tenant.slug;
    tenantInput.value = result.tenant.slug;
    localStorage.setItem(TENANT_KEY, result.tenant.slug);
    catalog.loaded = false;
    catalog.items = [];
    loadFavorites();
    if (URLSearchParams && window.location.search) {
      const url = new URL(window.location.href);
      if (url.searchParams.get('tenant') !== result.tenant.slug) {
        url.searchParams.set('tenant', result.tenant.slug);
        window.history.replaceState({}, '', url.toString());
      }
    }
  } catch (error) {
    home.value = null;
    loadError.value =
      error instanceof Error
        ? error.message
        : '品牌商城暂不可用，请稍后再试';
  } finally {
    loading.value = false;
  }
}

function applyTenant() {
  const next = tenantInput.value.trim() || DEFAULT_TENANT;
  tenantRef.value = next;
  localStorage.setItem(TENANT_KEY, next);
  activeTab.value = 'home';
  void loadHome();
}

async function loadProducts(reset: boolean) {
  if (reset) {
    catalog.page = 1;
    catalog.items = [];
  }
  catalog.loading = true;
  try {
    const result = await storefrontApi.products(tenantRef.value, {
      category: catalog.category || undefined,
      keyword: catalog.keyword || undefined,
      page: catalog.page,
      pageSize: 12,
    });
    catalog.items = reset
      ? result.items
      : [...catalog.items, ...result.items];
    catalog.total = result.pagination.total;
    catalog.totalPages = result.pagination.totalPages;
    catalog.loaded = true;
  } catch (error) {
    showToast(error instanceof Error ? error.message : '商品加载失败');
  } finally {
    catalog.loading = false;
  }
}

function goCatalog() {
  activeTab.value = 'catalog';
  if (!catalog.loaded) void loadProducts(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function selectCategory(slug: string) {
  catalog.category = slug;
  catalog.keyword = '';
  searchInput.value = '';
  activeTab.value = 'catalog';
  void loadProducts(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function submitSearch() {
  catalog.keyword = searchInput.value.trim();
  catalog.category = '';
  activeTab.value = 'catalog';
  void loadProducts(true);
}

function clearFilters() {
  catalog.category = '';
  catalog.keyword = '';
  searchInput.value = '';
  void loadProducts(true);
}

function loadMore() {
  if (catalog.loading || catalog.page >= catalog.totalPages) return;
  catalog.page += 1;
  void loadProducts(false);
}

function goService() {
  activeTab.value = 'service';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function openProduct(slug: string) {
  productLoading.value = true;
  try {
    selectedProduct.value = await storefrontApi.product(
      tenantRef.value,
      slug,
    );
  } catch (error) {
    showToast(error instanceof Error ? error.message : '商品详情加载失败');
  } finally {
    productLoading.value = false;
  }
}

function closeProduct() {
  selectedProduct.value = null;
}

function consultProduct(product: Pick<StorefrontProduct, 'name' | 'spec'>) {
  selectedProduct.value = null;
  serviceDraft.subject = `商品咨询：${product.name}`;
  serviceDraft.description = `我想了解「${product.name}」${product.spec ? `（${product.spec}）` : ''}的规格与相关资料。`;
  serviceDraft.orderId = '';
  serviceDraft.nonce += 1;
  activeTab.value = 'service';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function consultSelected() {
  if (!selectedProduct.value) return;
  consultProduct(selectedProduct.value);
}

function openAnnouncement(index = 0) {
  announcementIndex.value = index;
  announcementOpen.value = true;
}

watch(activeTab, (tab) => {
  if (tab === 'catalog' && !catalog.loaded) void loadProducts(true);
  if (tab === 'favorites') void loadFavoriteProducts();
  if (tab === 'service') window.scrollTo({ top: 0 });
});

onMounted(loadHome);
</script>

<template>
  <div class="app-shell">
    <header class="mobile-header">
      <button
        type="button"
        class="brand-lockup"
        @click="activeTab = 'home'"
      >
        <span class="brand-mark">{{ brand.brandMark }}</span>
        <span class="brand-copy">
          <strong>{{ brand.brandName }}</strong>
          <small>{{ brand.tagline }}</small>
        </span>
      </button>
      <div class="header-actions">
        <button
          type="button"
          class="header-service"
          @click="goService"
        >
          <span>◌</span> 客服
        </button>
      </div>
    </header>

    <div
      v-if="loading"
      class="boot-state"
    >
      <span class="boot-mark">{{ brand.brandMark }}</span>
      <strong>正在打开 {{ brand.brandName }}…</strong>
      <small>仅展示商品资料与人工服务入口</small>
    </div>

    <section
      v-else-if="!home"
      class="tenant-gate"
    >
      <p class="eyebrow">
        BRAND STOREFRONT
      </p>
      <h1>进入品牌展示页</h1>
      <p>
        请输入商户标识（slug 或商户 ID）。演示环境默认使用
        <code>demo-store</code>。
      </p>
      <form
        class="tenant-form"
        @submit.prevent="applyTenant"
      >
        <label>
          商户标识
          <input
            v-model.trim="tenantInput"
            placeholder="demo-store"
            required
          >
        </label>
        <p
          v-if="loadError"
          class="notice error"
        >
          {{ loadError }}
        </p>
        <button class="button primary full">
          进入展示页
        </button>
      </form>
    </section>

    <template v-else>
      <button
        v-if="home.announcements.length"
        type="button"
        class="announcement-bar"
        @click="openAnnouncement(0)"
      >
        <span class="notice-pill">公告</span>
        <span class="announcement-title">{{ home.announcements[0].title }}</span>
        <span class="announcement-arrow">›</span>
      </button>

      <main class="tab-content">
        <template v-if="activeTab === 'home'">
          <section class="hero-card">
            <div class="hero-copy">
              <span class="hero-badge">{{ home.settings.heroBadge || '自有品牌精选' }}</span>
              <h1>{{ home.settings.heroTitle || home.settings.brandName }}</h1>
              <p>{{ home.settings.heroSubtitle }}</p>
              <div class="hero-actions">
                <button
                  v-if="home.heroProduct"
                  type="button"
                  class="button primary"
                  @click="openProduct(home.heroProduct.slug)"
                >
                  查看主推商品
                </button>
                <button
                  type="button"
                  class="button secondary"
                  @click="goCatalog"
                >
                  浏览全部商品
                </button>
              </div>
            </div>
            <button
              v-if="home.heroProduct"
              type="button"
              class="hero-product"
              :aria-label="`查看 ${home.heroProduct.name}`"
              @click="openProduct(home.heroProduct.slug)"
            >
              <ProductVisual
                :product="home.heroProduct"
                variant="hero"
              />
              <span class="hero-product-caption">
                <small>{{ home.heroProduct.name }}</small>
                <strong>{{ heroPriceText }}</strong>
              </span>
            </button>
          </section>

          <section class="compliance-card">
            <span class="compliance-dot" />
            <div>
              <strong>商品展示模式</strong>
              <p>{{ home.settings.serviceNotice }}</p>
              <p>{{ home.onlineSales.message }}</p>
            </div>
          </section>

          <section class="trust-grid">
            <div class="trust-item">
              <span>01</span>
              <strong>自有品牌</strong>
              <small>资料统一整理</small>
            </div>
            <div class="trust-item">
              <span>02</span>
              <strong>规格清晰</strong>
              <small>参考价明确标注</small>
            </div>
            <div class="trust-item">
              <span>03</span>
              <strong>人工客服</strong>
              <small>咨询按序回应</small>
            </div>
            <div class="trust-item">
              <span>04</span>
              <strong>售后可追踪</strong>
              <small>本人工单可查</small>
            </div>
          </section>

          <section class="home-section">
            <div class="section-heading-row">
              <div>
                <p class="eyebrow">
                  CATEGORIES
                </p>
                <h2>分类导览</h2>
              </div>
              <button
                type="button"
                class="text-link"
                @click="goCatalog"
              >
                全部 {{ home.productCount }} 件
              </button>
            </div>
            <div
              v-if="home.categories.length"
              class="category-grid"
            >
              <button
                v-for="category in home.categories"
                :key="category.id"
                type="button"
                class="category-tile"
                @click="selectCategory(category.slug)"
              >
                <span class="category-icon">{{ category.icon || category.name.slice(0, 1) }}</span>
                <strong>{{ category.name }}</strong>
                <small>{{ category.productCount }} 件商品</small>
              </button>
            </div>
            <p
              v-else
              class="muted"
            >
              暂无上架分类。
            </p>
          </section>

          <section
            v-if="home.featuredProducts.length"
            class="home-section"
          >
            <div class="section-heading-row">
              <div>
                <p class="eyebrow">
                  FEATURED
                </p>
                <h2>精选推荐</h2>
              </div>
              <button
                type="button"
                class="text-link"
                @click="goCatalog"
              >
                查看全部
              </button>
            </div>
            <div class="featured-scroller">
              <div
                v-for="product in home.featuredProducts"
                :key="product.slug"
                class="featured-item"
              >
                <ProductCard
                  :product="product"
                  :favorite="isFavorite(product.slug)"
                  @view="openProduct(product.slug)"
                  @favorite="toggleFavorite(product.slug, product.name)"
                  @consult="consultProduct(product)"
                />
              </div>
            </div>
          </section>

          <section class="home-section">
            <div class="section-heading-row">
              <div>
                <p class="eyebrow">
                  PRODUCT NOTES
                </p>
                <h2>商品一览</h2>
              </div>
              <span class="section-count">{{ home.hotProducts.length }} / {{ home.productCount }}</span>
            </div>
            <div
              v-if="home.hotProducts.length"
              class="product-grid"
            >
              <ProductCard
                v-for="product in home.hotProducts"
                :key="product.slug"
                :product="product"
                :favorite="isFavorite(product.slug)"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
              />
            </div>
            <div
              v-else
              class="empty-state"
            >
              <strong>暂无展示商品</strong>
              <span>商户上架商品后会显示在这里。</span>
            </div>
          </section>

          <section class="service-hours-card">
            <div>
              <p class="eyebrow">
                SERVICE HOURS
              </p>
              <h2>人工服务时间</h2>
              <p>{{ home.settings.serviceHours }}</p>
              <small>可提交商品咨询、售后申请并查看处理进度。</small>
            </div>
            <button
              type="button"
              class="button secondary"
              @click="goService"
            >
              联系客服
            </button>
          </section>
        </template>

        <template v-else-if="activeTab === 'catalog'">
          <section class="catalog-view">
            <div class="view-heading">
              <p class="eyebrow">
                CATALOG
              </p>
              <h2>全部商品</h2>
              <p>共 {{ catalog.total }} 件展示商品，价格均为参考展示价。</p>
            </div>
            <form
              class="search-row"
              @submit.prevent="submitSearch"
            >
              <input
                v-model.trim="searchInput"
                maxlength="100"
                placeholder="搜索名称、品牌或规格"
              >
              <button class="button primary">
                搜索
              </button>
            </form>
            <div class="chip-row">
              <button
                type="button"
                class="chip"
                :class="{ active: !catalog.category }"
                @click="selectCategory('')"
              >
                全部
              </button>
              <button
                v-for="category in home.categories"
                :key="category.id"
                type="button"
                class="chip"
                :class="{ active: catalog.category === category.slug }"
                @click="selectCategory(category.slug)"
              >
                {{ category.name }}
              </button>
            </div>
            <p
              v-if="catalog.keyword"
              class="filter-note"
            >
              搜索“{{ catalog.keyword }}” · {{ catalog.total }} 个结果
              <button
                type="button"
                class="text-link"
                @click="clearFilters"
              >
                清除
              </button>
            </p>
            <div
              v-if="catalog.loading && !catalog.items.length"
              class="list-loading"
            >
              正在加载商品…
            </div>
            <div
              v-else-if="catalog.items.length"
              class="product-grid"
            >
              <ProductCard
                v-for="product in catalog.items"
                :key="product.slug"
                :product="product"
                :favorite="isFavorite(product.slug)"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
              />
            </div>
            <div
              v-else
              class="empty-state"
            >
              <strong>没有找到匹配商品</strong>
              <span>换个关键词，或查看其他分类。</span>
              <button
                type="button"
                class="button secondary"
                @click="clearFilters"
              >
                清除筛选
              </button>
            </div>
            <div
              v-if="catalog.items.length && catalog.page < catalog.totalPages"
              class="load-more-row"
            >
              <button
                type="button"
                class="button secondary"
                :disabled="catalog.loading"
                @click="loadMore"
              >
                {{ catalog.loading ? '加载中…' : '加载更多' }}
              </button>
            </div>
            <p
              v-else-if="catalog.items.length"
              class="list-end"
            >
              已展示全部 {{ catalog.total }} 件商品
            </p>
          </section>
        </template>

        <template v-else-if="activeTab === 'favorites'">
          <section class="favorites-view">
            <div class="view-heading">
              <p class="eyebrow">
                FAVORITES
              </p>
              <h2>我的收藏 <span class="count">{{ favorites.length }}</span></h2>
              <p>收藏仅保存在当前设备，用于快速回看展示商品。</p>
            </div>
            <div
              v-if="favoritesLoading"
              class="list-loading"
            >
              正在加载收藏…
            </div>
            <div
              v-else-if="favoriteProducts.length"
              class="product-grid"
            >
              <ProductCard
                v-for="product in favoriteProducts"
                :key="product.slug"
                :product="product"
                :favorite="true"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
              />
            </div>
            <div
              v-else
              class="empty-state favorites-empty"
            >
              <span class="empty-icon">♡</span>
              <strong>还没有收藏商品</strong>
              <span>在商品卡片或详情页点按爱心即可收藏。</span>
              <button
                type="button"
                class="button primary"
                @click="goCatalog"
              >
                去逛逛
              </button>
            </div>
          </section>
        </template>

        <template v-else>
          <section class="service-view">
            <SupportWorkspace
              :tenant-id="home.tenant.id"
              :draft="serviceDraft"
            />
          </section>
        </template>
      </main>

      <footer class="app-footer">
        <span>{{ home.settings.brandName }}</span>
        <span>商品资料展示 · 人工服务与售后支持</span>
      </footer>

      <div
        v-if="productLoading"
        class="loading-overlay"
      >
        正在加载商品详情…
      </div>

      <nav
        class="bottom-nav"
        aria-label="主导航"
      >
        <button
          type="button"
          :class="{ active: activeTab === 'home' }"
          @click="activeTab = 'home'"
        >
          <span class="nav-glyph">⌂</span>
          <small>首页</small>
        </button>
        <button
          type="button"
          :class="{ active: activeTab === 'catalog' }"
          @click="goCatalog"
        >
          <span class="nav-glyph">▦</span>
          <small>分类</small>
        </button>
        <button
          type="button"
          :class="{ active: activeTab === 'favorites' }"
          @click="activeTab = 'favorites'"
        >
          <span class="nav-glyph">♡</span>
          <small>收藏</small>
          <span
            v-if="favorites.length"
            class="nav-badge"
          >{{ favorites.length }}</span>
        </button>
        <button
          type="button"
          :class="{ active: activeTab === 'service' }"
          @click="goService"
        >
          <span class="nav-glyph">◌</span>
          <small>服务</small>
        </button>
      </nav>
    </template>

    <div
      v-if="announcementOpen && home"
      class="modal-backdrop"
      @click.self="announcementOpen = false"
    >
      <div class="announcement-modal">
        <header class="announcement-modal-header">
          <strong>商城公告</strong>
          <button
            type="button"
            class="icon-button"
            aria-label="关闭公告"
            @click="announcementOpen = false"
          >
            ✕
          </button>
        </header>
        <div
          v-if="currentAnnouncement"
          class="announcement-body"
        >
          <div class="announcement-tabs">
            <button
              v-for="(item, index) in home.announcements"
              :key="item.id"
              type="button"
              :class="{ active: index === announcementIndex }"
              @click="announcementIndex = index"
            >
              {{ index + 1 }}
            </button>
          </div>
          <h3>{{ currentAnnouncement.title }}</h3>
          <p>{{ currentAnnouncement.content }}</p>
          <div class="announcement-nav">
            <button
              type="button"
              class="button secondary"
              :disabled="announcementIndex <= 0"
              @click="announcementIndex -= 1"
            >
              上一条
            </button>
            <span>{{ announcementIndex + 1 }} / {{ home.announcements.length }}</span>
            <button
              type="button"
              class="button secondary"
              :disabled="announcementIndex >= home.announcements.length - 1"
              @click="announcementIndex += 1"
            >
              下一条
            </button>
          </div>
        </div>
      </div>
    </div>

    <ProductDetailSheet
      v-if="selectedProduct"
      :product="selectedProduct"
      :favorite="isFavorite(selectedProduct.slug)"
      :favorites="favorites"
      :service-notice="home?.settings.serviceNotice ?? ''"
      :online-sales-message="home?.onlineSales.message ?? ''"
      @close="closeProduct"
      @favorite="toggleFavorite(selectedProduct.slug, selectedProduct.name)"
      @consult="consultSelected"
      @view="openProduct($event.slug)"
      @favorite-related="toggleFavorite($event)"
      @consult-related="consultProduct($event)"
    />

    <div
      v-if="toast"
      class="toast"
      role="status"
    >
      {{ toast }}
    </div>
  </div>
</template>
