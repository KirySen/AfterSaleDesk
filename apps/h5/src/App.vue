<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import {
  customerApi,
  getToken,
  orderStatusLabels,
  requestLoading,
  storefrontApi,
  type CustomerOrder,
  type StorefrontCart,
  type StorefrontHome,
  type StorefrontProduct,
  type StorefrontProductDetail,
} from './api';
import BrandLogo from './components/BrandLogo.vue';
import ProductCard from './components/ProductCard.vue';
import ProductDetailSheet from './components/ProductDetailSheet.vue';
import ProductVisual from './components/ProductVisual.vue';
import SupportWorkspace, {
  type SupportDraft,
} from './components/SupportWorkspace.vue';

type TabKey = 'home' | 'catalog' | 'favorites' | 'cart' | 'service';

const TENANT_KEY = 'aftersale.storefront.tenant';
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
const home = ref<StorefrontHome | null>(null);
const loading = ref(true);
const loadError = ref('');
const activeTab = ref<TabKey>('home');

const catalog = reactive({
  category: '',
  brand: '',
  brands: [] as string[],
  brandsLoading: false,
  keyword: '',
  items: [] as StorefrontProduct[],
  page: 1,
  total: 0,
  totalPages: 0,
  loading: false,
  loaded: false,
});
const searchInput = ref('');
const BRAND_FILTER_COLLAPSED_LIMIT = 6;
const brandFilterExpanded = ref(false);
const visibleCatalogBrands = computed(() => {
  if (
    brandFilterExpanded.value ||
    catalog.brands.length <= BRAND_FILTER_COLLAPSED_LIMIT
  ) {
    return catalog.brands;
  }
  const visible = catalog.brands.slice(0, BRAND_FILTER_COLLAPSED_LIMIT);
  if (
    catalog.brand &&
    catalog.brands.includes(catalog.brand) &&
    !visible.includes(catalog.brand)
  ) {
    visible.push(catalog.brand);
  }
  return visible;
});
const hasMoreCatalogBrands = computed(
  () => catalog.brands.length > BRAND_FILTER_COLLAPSED_LIMIT,
);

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

const customerLoggedIn = ref(Boolean(getToken()));
const cart = ref<StorefrontCart | null>(null);
const cartLoading = ref(false);
const cartError = ref('');
const cartItemBusy = ref<string | null>(null);
const addingProductId = ref<string | null>(null);
const checkoutStep = ref<'cart' | 'checkout' | 'order'>('cart');
const checkoutSubmitting = ref(false);
const checkoutError = ref('');
const checkoutForm = reactive({
  shippingName: '',
  shippingPhone: '',
  shippingAddress: '',
});
const activeOrder = ref<CustomerOrder | null>(null);
const paymentBusy = ref(false);
const paymentError = ref('');
const clockNow = ref(Date.now());
let reservationClock: number | undefined;

const checkoutAvailable = computed(() =>
  Boolean(home.value?.onlineSales.checkoutAvailable),
);
const cartItems = computed(() => cart.value?.items ?? []);
const cartCount = computed(() => Number(cart.value?.itemCount ?? 0));
const unavailableCartItems = computed(() =>
  cartItems.value.filter((item) => !item.available),
);
const reservationCountdown = computed(() => {
  const order = activeOrder.value;
  if (
    !order ||
    order.status !== 'PENDING_PAYMENT' ||
    !order.stockReservationExpiresAt
  ) {
    return null;
  }
  const expiresAt = new Date(order.stockReservationExpiresAt).getTime();
  if (!Number.isFinite(expiresAt)) return null;
  const remainingMs = expiresAt - clockNow.value;
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return {
    expired: remainingMs <= 0,
    text: `${minutes}:${seconds}`,
    deadline: new Date(expiresAt).toLocaleTimeString('zh-CN', {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }),
  };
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
      serviceNotice: '支持在线下单与配送；商品资料与价格以结算页为准。',
      serviceHours: '每日 09:00 - 21:00',
      shippingFee: '12.00',
      freeShippingThreshold: '199.00',
      shippingNotice: '下单后 48 小时内发货，发货后可在订单详情查询物流轨迹。',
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

function formatCartAmount(
  value: string | number | null | undefined,
  currency = 'CNY',
) {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = Number(value);
  const formatted = Number.isFinite(numeric)
    ? numeric.toLocaleString('zh-CN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : String(value);
  return `${currency} ${formatted}`;
}

async function loadCart(silent = false) {
  if (!customerLoggedIn.value || !checkoutAvailable.value || !getToken()) {
    cart.value = null;
    return;
  }
  cartLoading.value = true;
  if (!silent) cartError.value = '';
  try {
    cart.value = await customerApi.cart(tenantRef.value);
    cartError.value = '';
  } catch (error) {
    cart.value = null;
    if (!silent) {
      cartError.value =
        error instanceof Error ? error.message : '购物车加载失败';
    }
  } finally {
    cartLoading.value = false;
  }
}

function syncCustomerSession() {
  const loggedIn = Boolean(getToken());
  customerLoggedIn.value = loggedIn;
  if (!loggedIn) {
    cart.value = null;
    activeOrder.value = null;
    checkoutStep.value = 'cart';
    favorites.value = [];
    favoriteProducts.value = [];
    return;
  }
  void loadFavorites();
  if (checkoutAvailable.value) void loadCart(true);
}

async function addToCart(
  product: Pick<StorefrontProduct, 'id' | 'name'>,
  quantity = 1,
) {
  if (!checkoutAvailable.value) {
    showToast('线上交易暂未开放');
    return;
  }
  if (!customerLoggedIn.value || !getToken()) {
    showToast('请先在服务页登录后加入购物车');
    activeTab.value = 'service';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  if (!product.id || addingProductId.value) return;
  addingProductId.value = product.id;
  try {
    cart.value = await customerApi.addCartItem(
      tenantRef.value,
      product.id,
      quantity,
    );
    showToast(`已加入购物车：${product.name}`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : '加入购物车失败');
  } finally {
    addingProductId.value = null;
  }
}

function resetQuantityInput(
  item: StorefrontCart['items'][number],
  input?: HTMLInputElement | null,
) {
  if (input) input.value = String(item.quantity);
}

async function updateCartQuantity(
  item: StorefrontCart['items'][number],
  quantity: number,
  input?: HTMLInputElement | null,
) {
  if (quantity < 1) {
    if (input) {
      resetQuantityInput(item, input);
      showToast('数量至少为 1 件，如需移除请点击移除');
      return;
    }
    await removeCartItem(item);
    return;
  }
  if (quantity > 99) {
    resetQuantityInput(item, input);
    showToast('单件商品最多购买 99 件');
    return;
  }
  if (quantity === item.quantity) {
    resetQuantityInput(item, input);
    return;
  }
  const stock = item.product.stock ?? 0;
  // Increases are checked against stock immediately. Decreases are always
  // allowed so an item whose stock was lowered can be adjusted back down.
  if (quantity > stock && quantity > item.quantity) {
    resetQuantityInput(item, input);
    showToast(
      stock <= 0
        ? `库存不足：${item.product.name} 当前已无库存，请移除商品`
        : `库存不足：${item.product.name} 当前可用 ${stock} 件`,
    );
    return;
  }
  if (cartItemBusy.value) {
    resetQuantityInput(item, input);
    return;
  }
  cartItemBusy.value = item.productId;
  try {
    cart.value = await customerApi.updateCartItem(
      tenantRef.value,
      item.productId,
      quantity,
    );
  } catch (error) {
    resetQuantityInput(item, input);
    showToast(error instanceof Error ? error.message : '数量更新失败');
    await loadCart(true);
  } finally {
    cartItemBusy.value = null;
  }
}

function commitCartQuantity(
  item: StorefrontCart['items'][number],
  event: Event,
) {
  const input = event.target as HTMLInputElement;
  const raw = input.value.trim();
  const parsed = Number(raw);
  if (!/^\d+$/.test(raw) || !Number.isInteger(parsed)) {
    resetQuantityInput(item, input);
    showToast('请输入 1 至 99 的整数数量');
    return;
  }
  void updateCartQuantity(item, parsed, input);
}

function submitCartQuantity(
  item: StorefrontCart['items'][number],
  event: KeyboardEvent,
) {
  (event.target as HTMLInputElement).blur();
}

async function removeCartItem(item: StorefrontCart['items'][number]) {
  if (cartItemBusy.value) return;
  cartItemBusy.value = item.productId;
  try {
    cart.value = await customerApi.removeCartItem(
      tenantRef.value,
      item.productId,
    );
    showToast(`已移除：${item.product.name}`);
  } catch (error) {
    showToast(error instanceof Error ? error.message : '移除商品失败');
  } finally {
    cartItemBusy.value = null;
  }
}

async function clearCart() {
  if (!cartItems.value.length) return;
  if (!window.confirm('确定清空购物车吗？')) return;
  try {
    cart.value = await customerApi.clearCart(tenantRef.value);
    showToast('购物车已清空');
  } catch (error) {
    showToast(error instanceof Error ? error.message : '清空购物车失败');
  }
}

function openCart() {
  activeTab.value = 'cart';
  void loadCart().then(() => {
    if (activeOrder.value && !cartItems.value.length) {
      checkoutStep.value = 'order';
    } else if (checkoutStep.value === 'order' && cartItems.value.length) {
      checkoutStep.value = 'cart';
    }
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function startCheckout() {
  if (!customerLoggedIn.value || !getToken()) {
    showToast('请先登录后结算');
    activeTab.value = 'service';
    return;
  }
  if (!cartItems.value.length) {
    showToast('购物车为空');
    return;
  }
  const unavailable = cartItems.value.filter((item) => !item.available);
  if (unavailable.length) {
    showToast(
      `请先移除或调整以下商品：${unavailable
        .map((item) => `${item.product.name}（${item.unavailableReason ?? '暂不可购买'}）`)
        .join('、')}`,
    );
    return;
  }
  checkoutError.value = '';
  checkoutStep.value = 'checkout';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function submitCheckout() {
  if (checkoutSubmitting.value) return;
  checkoutError.value = '';
  if (!checkoutForm.shippingName.trim()) {
    checkoutError.value = '请填写收货人姓名';
    return;
  }
  if (!/^\+?[0-9]{7,15}$/.test(checkoutForm.shippingPhone.trim())) {
    checkoutError.value = '请填写正确的收货手机号';
    return;
  }
  if (checkoutForm.shippingAddress.trim().length < 5) {
    checkoutError.value = '请填写完整的收货地址';
    return;
  }
  checkoutSubmitting.value = true;
  try {
    const order = await customerApi.createOrder(tenantRef.value, {
      shippingName: checkoutForm.shippingName.trim(),
      shippingPhone: checkoutForm.shippingPhone.trim(),
      shippingAddress: checkoutForm.shippingAddress.trim(),
    });
    activeOrder.value = order;
    paymentError.value = '';
    cart.value = null;
    checkoutStep.value = 'order';
    showToast('订单已提交，请在 15 分钟内完成付款');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  } catch (error) {
    checkoutError.value =
      error instanceof Error ? error.message : '订单提交失败';
    await loadCart(true);
  } finally {
    checkoutSubmitting.value = false;
  }
}

async function refreshActiveOrder() {
  if (!activeOrder.value || paymentBusy.value) return;
  paymentBusy.value = true;
  paymentError.value = '';
  try {
    activeOrder.value = await customerApi.order(activeOrder.value.id);
    showToast(
      activeOrder.value.status === 'PENDING_PAYMENT'
        ? '订单待付款，请在 15 分钟内完成支付'
        : activeOrder.value.status === 'PAID'
          ? '支付成功，订单已付款'
          : activeOrder.value.status === 'CANCELLED'
            ? '订单已取消'
            : '订单状态已更新',
    );
  } catch (error) {
    paymentError.value =
      error instanceof Error ? error.message : '刷新订单状态失败';
  } finally {
    paymentBusy.value = false;
  }
}

async function payOrder(order: CustomerOrder) {
  if (paymentBusy.value) return;
  paymentBusy.value = true;
  paymentError.value = '';
  try {
    const intent = await customerApi.createPayment(tenantRef.value, order.id);
    if (intent.gateway.driver === 'alipay') {
      if (!intent.gateway.checkoutUrl) {
        throw new Error('暂时无法获取支付宝收银台地址，请刷新后重试');
      }
      window.location.assign(intent.gateway.checkoutUrl);
      return;
    }
    const result = await customerApi.confirmPayment(
      tenantRef.value,
      order.id,
      intent.payment.id,
      'SUCCESS',
    );
    activeOrder.value = result.order;
    if (result.success) {
      showToast('支付成功，订单已付款');
    } else {
      paymentError.value = result.message || '支付未完成，请重试';
    }
  } catch (error) {
    paymentError.value =
      error instanceof Error ? error.message : '支付失败，请重试';
  } finally {
    paymentBusy.value = false;
  }
}

async function cancelActiveOrder() {
  if (!activeOrder.value) return;
  if (!window.confirm('确定取消这笔订单吗？')) return;
  paymentBusy.value = true;
  paymentError.value = '';
  try {
    activeOrder.value = await customerApi.cancelOrder(
      tenantRef.value,
      activeOrder.value.id,
    );
    showToast('订单已取消');
  } catch (error) {
    paymentError.value =
      error instanceof Error ? error.message : '取消订单失败';
  } finally {
    paymentBusy.value = false;
  }
}

function continueShopping() {
  activeOrder.value = null;
  checkoutStep.value = 'cart';
  activeTab.value = 'home';
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function restoreAlipayReturn() {
  const params = new URLSearchParams(window.location.search);
  const orderId = params.get('orderId');
  if (
    params.get('paymentReturn') !== '1' ||
    !orderId ||
    !customerLoggedIn.value
  ) {
    return;
  }
  try {
    activeOrder.value = await customerApi.order(orderId);
    checkoutStep.value = 'order';
    activeTab.value = 'cart';
    paymentError.value =
      activeOrder.value.status === 'PAID'
        ? ''
        : '支付宝付款结果正在确认中，请稍后刷新订单状态。';
    if (activeOrder.value.status === 'PAID') {
      showToast('支付宝付款成功');
    }
  } catch {
    paymentError.value =
      '已返回商城，但暂时无法读取付款结果。请登录后在订单详情刷新状态。';
    activeTab.value = 'service';
  }
}

function isFavorite(slug: string) {
  return favorites.value.includes(slug);
}

async function loadFavorites() {
  if (!getToken()) {
    favorites.value = [];
    favoriteProducts.value = [];
    return;
  }
  favoritesLoading.value = true;
  try {
    const items = await customerApi.favorites(tenantRef.value);
    favoriteProducts.value = items;
    favorites.value = items.map((item) => item.slug);
  } catch (error) {
    favorites.value = [];
    favoriteProducts.value = [];
    showToast(error instanceof Error ? error.message : '收藏加载失败');
  } finally {
    favoritesLoading.value = false;
  }
}

async function loadFavoriteProducts() {
  await loadFavorites();
}

async function toggleFavorite(slug: string, name?: string) {
  if (!customerLoggedIn.value || !getToken()) {
    showToast('请先在服务页登录后收藏');
    activeTab.value = 'service';
    window.scrollTo({ top: 0, behavior: 'smooth' });
    return;
  }
  const wasFavorite = isFavorite(slug);
  if (wasFavorite) {
    favorites.value = favorites.value.filter((item) => item !== slug);
    favoriteProducts.value = favoriteProducts.value.filter(
      (item) => item.slug !== slug,
    );
  } else {
    favorites.value = [...favorites.value, slug];
  }
  try {
    if (wasFavorite) {
      await customerApi.removeFavorite(tenantRef.value, slug);
      showToast(name ? `已取消收藏「${name}」` : '已取消收藏');
    } else {
      const product = await customerApi.addFavorite(tenantRef.value, slug);
      favoriteProducts.value = [
        product,
        ...favoriteProducts.value.filter((item) => item.slug !== slug),
      ];
      showToast(name ? `已收藏「${name}」` : '已加入收藏');
    }
  } catch (error) {
    favorites.value = wasFavorite
      ? [...favorites.value, slug]
      : favorites.value.filter((item) => item !== slug);
    favoriteProducts.value = favoriteProducts.value.filter(
      (item) => item.slug !== slug,
    );
    if (wasFavorite) await loadFavorites();
    showToast(error instanceof Error ? error.message : '收藏操作失败');
  }
}

async function loadHome() {
  loading.value = true;
  loadError.value = '';
  try {
    const result = await storefrontApi.home(tenantRef.value);
    home.value = result;
    document.title = `${result.settings.brandName} · 在线商城`;
    tenantRef.value = result.tenant.slug;
    localStorage.setItem(TENANT_KEY, result.tenant.slug);
    catalog.loaded = false;
    catalog.items = [];
    catalog.brand = '';
    catalog.brands = [];
    void loadFavorites();
    if (result.onlineSales.checkoutAvailable && customerLoggedIn.value) {
      void loadCart(true);
    } else {
      cart.value = null;
    }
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

async function loadProducts(reset: boolean) {
  if (reset) {
    catalog.page = 1;
    catalog.items = [];
  }
  catalog.loading = true;
  try {
    const result = await storefrontApi.products(tenantRef.value, {
      category: catalog.category || undefined,
      brand: catalog.brand || undefined,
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
  catalog.brand = '';
  catalog.brands = [];
  catalog.keyword = '';
  brandFilterExpanded.value = false;
  searchInput.value = '';
  activeTab.value = 'catalog';
  void loadCategoryBrands(slug);
  void loadProducts(true);
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

async function loadCategoryBrands(categorySlug: string) {
  if (!categorySlug) {
    catalog.brandsLoading = false;
    return;
  }
  catalog.brandsLoading = true;
  try {
    const brands = await storefrontApi.categoryBrands(
      tenantRef.value,
      categorySlug,
    );
    if (catalog.category === categorySlug) catalog.brands = brands;
  } catch (error) {
    if (catalog.category === categorySlug) {
      showToast(error instanceof Error ? error.message : '品牌筛选加载失败');
    }
  } finally {
    if (catalog.category === categorySlug) catalog.brandsLoading = false;
  }
}

function selectBrand(brand: string) {
  catalog.brand = brand;
  void loadProducts(true);
}

function toggleBrandFilter() {
  brandFilterExpanded.value = !brandFilterExpanded.value;
}

function submitSearch() {
  catalog.keyword = searchInput.value.trim();
  catalog.category = '';
  catalog.brand = '';
  catalog.brands = [];
  brandFilterExpanded.value = false;
  activeTab.value = 'catalog';
  void loadProducts(true);
}

function clearFilters() {
  catalog.category = '';
  catalog.brand = '';
  catalog.brands = [];
  brandFilterExpanded.value = false;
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
  if (tab === 'cart') void loadCart();
  if (tab === 'service') window.scrollTo({ top: 0 });
});

onMounted(() => {
  window.addEventListener('aftersale:customer-session', syncCustomerSession);
  reservationClock = window.setInterval(() => {
    clockNow.value = Date.now();
  }, 1000);
  void (async () => {
    await loadHome();
    await restoreAlipayReturn();
  })();
});

onBeforeUnmount(() => {
  window.removeEventListener('aftersale:customer-session', syncCustomerSession);
  if (toastTimer) window.clearTimeout(toastTimer);
  if (reservationClock) window.clearInterval(reservationClock);
});
</script>

<template>
  <div class="app-shell">
    <header class="mobile-header">
      <button
        type="button"
        class="brand-lockup"
        @click="activeTab = 'home'"
      >
        <span class="brand-mark"><BrandLogo /></span>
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
          <svg
            class="header-service-icon"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          >
            <path d="M4 14v-2a8 8 0 0 1 16 0v2" />
            <rect
              x="2.5"
              y="13"
              width="4"
              height="6"
              rx="2"
            />
            <rect
              x="17.5"
              y="13"
              width="4"
              height="6"
              rx="2"
            />
            <path d="M20 19a3 3 0 0 1-3 3h-2" />
          </svg>
          客服
        </button>
      </div>
    </header>

    <div
      v-if="requestLoading && !loading"
      class="request-loading-indicator"
      role="status"
      aria-live="polite"
    >
      <span
        class="request-loading-spinner"
        aria-hidden="true"
      />
      加载中…
    </div>

    <div
      v-if="loading"
      class="boot-state"
    >
      <span class="boot-mark"><BrandLogo /></span>
      <strong>正在打开 {{ brand.brandName }}…</strong>
      <small>商品展示、在线下单与人工服务</small>
    </div>

    <section
      v-else-if="!home"
      class="tenant-gate"
    >
      <p class="eyebrow">
        BRAND STOREFRONT
      </p>
      <h1>进入品牌展示页</h1>
      <p>品牌展示页暂时无法连接，请稍后重试或联系人工客服。</p>
      <p
        v-if="loadError"
        class="notice error"
      >
        {{ loadError }}
      </p>
      <button
        type="button"
        class="button primary"
        @click="loadHome"
      >
        重新加载
      </button>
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
                <span class="hero-product-info">
                  <span class="hero-product-label">主推商品</span>
                  <strong class="hero-product-name">{{ home.heroProduct.name }}</strong>
                  <span class="hero-product-price">
                    <small>参考价</small>
                    <strong>{{ heroPriceText }}</strong>
                  </span>
                </span>
                <span
                  class="hero-product-cta"
                  aria-hidden="true"
                >查看详情 ›</span>
              </span>
            </button>
            <div class="hero-copy">
              <span class="hero-badge">{{ home.settings.heroBadge || '自有品牌精选' }}</span>
              <h1>{{ home.settings.heroTitle || home.settings.brandName }}</h1>
              <p>{{ home.settings.heroSubtitle }}</p>
              <div class="hero-actions">
                <button
                  type="button"
                  class="button secondary"
                  @click="goCatalog"
                >
                  浏览全部商品
                </button>
              </div>
            </div>
          </section>

          <!-- <section class="compliance-card">
            <span class="compliance-dot" />
            <div>
              <strong>
                {{
                  home.learningMode
                    ? '个人学习模式 · 模拟付款'
                    : checkoutAvailable
                      ? '线上交易已开放'
                      : '商品展示模式'
                }}
              </strong>
              <p>{{ home.settings.serviceNotice }}</p>
              <p>{{ home.onlineSales.message }}</p>
              <p v-if="checkoutAvailable">
                配送说明：{{ home.settings.shippingNotice }}
              </p>
            </div>
          </section> -->

          <!-- <section class="trust-grid">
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
          </section> -->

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
                  :checkout-available="checkoutAvailable"
                  :learning-mode="home.learningMode"
                  @view="openProduct(product.slug)"
                  @favorite="toggleFavorite(product.slug, product.name)"
                  @consult="consultProduct(product)"
                  @add-to-cart="addToCart(product)"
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
                :checkout-available="checkoutAvailable"
                :learning-mode="home.learningMode"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
                @add-to-cart="addToCart(product)"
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
              <p>共 {{ catalog.total }} 件商品，{{ checkoutAvailable ? '支持加入购物车与在线下单。' : '价格均为参考展示价。' }}</p>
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
            <section
              v-if="catalog.category"
              class="brand-filter"
              aria-label="品牌筛选"
            >
              <div class="brand-filter-head">
                <strong>品牌</strong>
                <button
                  v-if="hasMoreCatalogBrands"
                  type="button"
                  class="brand-filter-toggle"
                  :aria-expanded="brandFilterExpanded"
                  aria-controls="brand-filter-options"
                  @click="toggleBrandFilter"
                >
                  {{ brandFilterExpanded ? '收起' : `展开全部（${catalog.brands.length}）` }}
                </button>
              </div>
              <div
                id="brand-filter-options"
                class="chip-row brand-chip-row"
              >
                <button
                  type="button"
                  class="chip"
                  :class="{ active: !catalog.brand }"
                  :aria-pressed="!catalog.brand"
                  @click="selectBrand('')"
                >
                  全部品牌
                </button>
                <button
                  v-for="brandOption in visibleCatalogBrands"
                  :key="brandOption"
                  type="button"
                  class="chip"
                  :class="{ active: catalog.brand === brandOption }"
                  :aria-pressed="catalog.brand === brandOption"
                  @click="selectBrand(brandOption)"
                >
                  {{ brandOption }}
                </button>
              </div>
              <small v-if="catalog.brandsLoading">正在读取品牌…</small>
              <small v-else-if="!catalog.brands.length">当前分类暂无品牌选项</small>
            </section>
            <p
              v-if="catalog.keyword || catalog.brand"
              class="filter-note"
            >
              {{ catalog.keyword ? `搜索“${catalog.keyword}”` : `品牌“${catalog.brand}”` }}
              · {{ catalog.total }} 个结果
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
                :checkout-available="checkoutAvailable"
                :learning-mode="home.learningMode"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
                @add-to-cart="addToCart(product)"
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
              <p>{{ customerLoggedIn ? '收藏保存在当前账号，可在其他设备登录后同步查看。' : '登录后可查看当前账号收藏的商品。' }}</p>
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
                :checkout-available="checkoutAvailable"
                :learning-mode="home.learningMode"
                @view="openProduct(product.slug)"
                @favorite="toggleFavorite(product.slug, product.name)"
                @consult="consultProduct(product)"
                @add-to-cart="addToCart(product)"
              />
            </div>
            <div
              v-else-if="!customerLoggedIn"
              class="empty-state favorites-empty"
            >
              <span class="empty-icon">♡</span>
              <strong>登录后查看收藏</strong>
              <span>收藏会保存在当前账号内，登录后自动同步。</span>
              <button
                type="button"
                class="button primary"
                @click="goService"
              >
                去登录
              </button>
            </div>
            <div
              v-else
              class="empty-state favorites-empty"
            >
              <span class="empty-icon">♡</span>
              <strong>还没有收藏商品</strong>
              <span>在商品卡片或详情页点按爱心即可收藏到当前账号。</span>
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

        <template v-else-if="activeTab === 'cart'">
          <section class="cart-view">
            <div class="view-heading">
              <p class="eyebrow">
                CART & CHECKOUT
              </p>
              <h2>购物车 <span class="count">{{ cartCount }}</span></h2>
              <p>有库存即可下单；下单后库存为你保留 15 分钟，超时未付款将自动取消并释放库存。</p>
            </div>
            <div
              v-if="!customerLoggedIn"
              class="card cart-login-card"
            >
              <strong>登录后使用购物车</strong>
              <p class="muted">
                购物车与订单绑定当前消费者账户，登录后可在本品牌商城下单、付款并查看配送进度。
              </p>
              <button
                type="button"
                class="button primary full"
                @click="goService"
              >
                去登录 / 注册
              </button>
            </div>
            <template v-else>
              <p
                v-if="cartError"
                class="notice error"
                role="alert"
              >
                {{ cartError }}
              </p>
              <div
                v-if="checkoutStep === 'order' && activeOrder"
                class="card order-confirm-card"
              >
                <div class="order-confirm-heading">
                  <div>
                    <p class="eyebrow">
                      ORDER {{ activeOrder.orderNo }}
                    </p>
                    <h3>订单已创建</h3>
                  </div>
                  <span class="status">{{ orderStatusLabels[activeOrder.status] ?? activeOrder.status }}</span>
                </div>
                <div class="order-address-box">
                  <strong>{{ activeOrder.shippingName }} · {{ activeOrder.shippingPhone }}</strong>
                  <p>{{ activeOrder.shippingAddress }}</p>
                  <small v-if="activeOrder.logisticsSummary">物流：{{ activeOrder.logisticsSummary }}</small>
                </div>
                <div class="order-confirm-items">
                  <div
                    v-for="item in activeOrder.items"
                    :key="item.id"
                    class="order-confirm-item"
                  >
                    <span>{{ item.title }} × {{ item.quantity }}</span>
                    <span>{{ formatCartAmount(item.unitAmount, activeOrder.currency) }}</span>
                  </div>
                </div>
                <div class="cart-summary-lines">
                  <div class="summary-row">
                    <span>商品小计</span>
                    <span>{{ formatCartAmount(activeOrder.subtotalAmount ?? activeOrder.amount, activeOrder.currency) }}</span>
                  </div>
                  <div class="summary-row">
                    <span>运费</span>
                    <span>{{ Number(activeOrder.shippingFee ?? 0) > 0 ? formatCartAmount(activeOrder.shippingFee, activeOrder.currency) : '包邮' }}</span>
                  </div>
                  <div class="summary-total">
                    <span>应付总额</span>
                    <strong>{{ formatCartAmount(activeOrder.amount, activeOrder.currency) }}</strong>
                  </div>
                </div>
                <div
                  v-if="activeOrder.status === 'PENDING_PAYMENT'"
                  class="payment-box"
                >
                  <div class="payment-heading">
                    <strong>
                      {{ home.paymentDriver === 'alipay' ? '支付宝付款' : '模拟支付（本地沙箱）' }}
                    </strong>
                    <span
                      v-if="home.paymentDriver !== 'alipay'"
                      class="tag"
                    >不会真实扣款</span>
                  </div>
                  <p
                    v-if="reservationCountdown"
                    class="reservation-countdown"
                    :class="{ expired: reservationCountdown.expired }"
                    role="status"
                  >
                    {{
                      reservationCountdown.expired
                        ? '付款时限已到，库存正在释放，请刷新订单状态确认'
                        : `剩余付款时间 ${reservationCountdown.text}（库存保留至 ${reservationCountdown.deadline}）`
                    }}
                  </p>
                  <p class="muted">
                    {{
                      home.paymentDriver === 'alipay'
                        ? '将跳转支付宝收银台完成付款；返回后可刷新订单状态。请在 15 分钟内完成付款，超时库存将自动释放。'
                        : '点击下方按钮模拟支付成功；失败可再次发起支付。请在 15 分钟内完成付款，超时订单将自动取消并释放库存。'
                    }}
                  </p>
                  <p
                    v-if="paymentError"
                    class="notice error"
                    role="alert"
                  >
                    {{ paymentError }}
                  </p>
                  <button
                    type="button"
                    class="button primary full"
                    :disabled="paymentBusy"
                    @click="payOrder(activeOrder)"
                  >
                    {{
                      paymentBusy
                        ? '正在处理支付…'
                        : home.paymentDriver === 'alipay'
                          ? '前往支付宝付款'
                          : '模拟支付成功'
                    }}
                  </button>
                  <button
                    type="button"
                    class="text-button"
                    :disabled="paymentBusy"
                    @click="refreshActiveOrder"
                  >
                    {{ paymentBusy ? '正在刷新…' : '刷新订单状态' }}
                  </button>
                  <button
                    type="button"
                    class="text-button"
                    :disabled="paymentBusy"
                    @click="cancelActiveOrder"
                  >
                    取消订单
                  </button>
                </div>
                <div
                  v-else-if="activeOrder.status === 'PAID'"
                  class="notice success"
                >
                  支付成功，等待商家发货。发货后可在“我的订单”查看物流单号。
                </div>
                <div
                  v-else-if="activeOrder.status === 'SHIPPED'"
                  class="notice success"
                >
                  订单已发货：{{ activeOrder.logisticsSummary }}
                </div>
                <div
                  v-else
                  class="notice success"
                >
                  当前订单状态：{{ orderStatusLabels[activeOrder.status] ?? activeOrder.status }}
                </div>
                <div class="order-confirm-actions">
                  <button
                    type="button"
                    class="button secondary full"
                    @click="goService"
                  >
                    查看我的订单
                  </button>
                  <button
                    type="button"
                    class="text-button"
                    @click="continueShopping"
                  >
                    继续逛逛
                  </button>
                </div>
              </div>

              <template v-else-if="cartLoading && !cart">
                <div class="list-loading">
                  正在加载购物车…
                </div>
              </template>

              <template v-else-if="cartItems.length && checkoutStep === 'checkout'">
                <form
                  class="card checkout-card"
                  @submit.prevent="submitCheckout"
                >
                  <div class="section-title">
                    <div>
                      <p class="eyebrow">
                        CHECKOUT
                      </p>
                      <h2>填写收货信息</h2>
                    </div>
                    <span class="step-number">01</span>
                  </div>
                  <label>
                    收货人
                    <input
                      v-model.trim="checkoutForm.shippingName"
                      required
                      maxlength="60"
                      autocomplete="name"
                      placeholder="收货人姓名"
                    >
                  </label>
                  <label>
                    手机号
                    <input
                      v-model.trim="checkoutForm.shippingPhone"
                      type="tel"
                      inputmode="tel"
                      required
                      maxlength="20"
                      autocomplete="tel"
                      placeholder="用于配送联系的手机号"
                    >
                  </label>
                  <label>
                    详细收货地址
                    <textarea
                      v-model.trim="checkoutForm.shippingAddress"
                      required
                      rows="3"
                      maxlength="300"
                      autocomplete="street-address"
                      placeholder="省市区、街道、门牌号"
                    />
                  </label>
                  <div class="cart-summary-lines">
                    <div class="summary-row">
                      <span>商品小计（{{ cartCount }} 件）</span>
                      <span>{{ formatCartAmount(cart?.subtotal, cart?.currency) }}</span>
                    </div>
                    <div class="summary-row">
                      <span>运费</span>
                      <span>{{ Number(cart?.shippingFee ?? 0) > 0 ? formatCartAmount(cart?.shippingFee, cart?.currency) : '包邮' }}</span>
                    </div>
                    <div class="summary-total">
                      <span>应付总额</span>
                      <strong>{{ formatCartAmount(cart?.total, cart?.currency) }}</strong>
                    </div>
                  </div>
                  <p
                    v-if="checkoutError"
                    class="notice error"
                    role="alert"
                  >
                    {{ checkoutError }}
                  </p>
                  <button
                    type="submit"
                    class="button primary full"
                    :disabled="checkoutSubmitting"
                  >
                    {{ checkoutSubmitting ? '正在提交订单…' : '提交订单' }}
                  </button>
                  <button
                    type="button"
                    class="text-button"
                    @click="checkoutStep = 'cart'"
                  >
                    返回购物车
                  </button>
                </form>
              </template>

              <template v-else-if="cartItems.length">
                <p
                  v-if="unavailableCartItems.length"
                  class="notice error cart-unavailable-notice"
                  role="alert"
                >
                  以下商品暂不可结算，请先删除或调整数量：{{
                    unavailableCartItems
                      .map((item) => `${item.product.name}（${item.unavailableReason ?? '暂不可购买'}）`)
                      .join('、')
                  }}
                </p>
                <div class="cart-item-list">
                  <article
                    v-for="item in cartItems"
                    :key="item.productId"
                    class="card cart-item"
                  >
                    <div class="cart-item-visual">
                      <ProductVisual :product="item.product" />
                    </div>
                    <div class="cart-item-main">
                      <div class="cart-item-heading">
                        <strong>{{ item.product.name }}</strong>
                        <span>{{ formatCartAmount(item.lineTotal, item.product.currency) }}</span>
                      </div>
                      <small>
                        {{ item.product.category.name }}
                        <template v-if="item.product.spec"> · {{ item.product.spec }}</template>
                      </small>
                      <span
                        v-if="!item.available"
                        class="cart-unavailable"
                      >{{ item.unavailableReason }}</span>
                      <div class="cart-item-controls">
                        <div class="qty-stepper">
                          <button
                            type="button"
                            :disabled="cartItemBusy === item.productId"
                            aria-label="减少数量"
                            @click="updateCartQuantity(item, item.quantity - 1)"
                          >
                            −
                          </button>
                          <input
                            class="cart-qty-input"
                            type="text"
                            inputmode="numeric"
                            pattern="[0-9]*"
                            autocomplete="off"
                            :value="item.quantity"
                            :disabled="cartItemBusy === item.productId"
                            :aria-label="`${item.product.name} 数量`"
                            @change="commitCartQuantity(item, $event)"
                            @keydown.enter.prevent="submitCartQuantity(item, $event)"
                          >
                          <button
                            type="button"
                            :disabled="cartItemBusy === item.productId || item.quantity >= 99"
                            aria-label="增加数量"
                            @click="updateCartQuantity(item, item.quantity + 1)"
                          >
                            +
                          </button>
                        </div>
                        <button
                          type="button"
                          class="text-button"
                          :disabled="cartItemBusy === item.productId"
                          @click="removeCartItem(item)"
                        >
                          移除
                        </button>
                      </div>
                    </div>
                  </article>
                </div>
                <div class="card cart-summary">
                  <div class="summary-row">
                    <span>商品小计</span>
                    <span>{{ formatCartAmount(cart?.subtotal, cart?.currency) }}</span>
                  </div>
                  <div class="summary-row">
                    <span>运费</span>
                    <span>{{ Number(cart?.shippingFee ?? 0) > 0 ? formatCartAmount(cart?.shippingFee, cart?.currency) : '包邮' }}</span>
                  </div>
                  <p
                    v-if="cart?.freeShippingRemaining"
                    class="shipping-hint"
                  >
                    再购 {{ formatCartAmount(cart.freeShippingRemaining, cart.currency) }} 即可包邮
                  </p>
                  <p class="shipping-notice">
                    {{ cart?.shippingNotice }}
                  </p>
                  <div class="summary-total">
                    <span>应付总额</span>
                    <strong>{{ formatCartAmount(cart?.total, cart?.currency) }}</strong>
                  </div>
                  <button
                    type="button"
                    class="button primary full"
                    :disabled="cartItems.some((item) => !item.available)"
                    @click="startCheckout"
                  >
                    去结算
                  </button>
                  <button
                    type="button"
                    class="text-button"
                    @click="clearCart"
                  >
                    清空购物车
                  </button>
                </div>
              </template>

              <div
                v-else
                class="empty-state favorites-empty"
              >
                <span class="empty-icon">▤</span>
                <strong>购物车还是空的</strong>
                <span>去商品页挑选喜欢的商品加入购物车吧。</span>
                <button
                  type="button"
                  class="button primary"
                  @click="goCatalog"
                >
                  去逛逛
                </button>
              </div>
            </template>
          </section>
        </template>

        <template v-else>
          <section class="service-view">
            <SupportWorkspace
              :draft="serviceDraft"
              :tenant-ref="home.tenant.slug"
              :brand-name="home.settings.brandName"
            />
          </section>
        </template>
      </main>

      <footer class="app-footer">
        <span>{{ home.settings.brandName }}</span>
        <span>在线下单 · 安全付款 · 人工服务与售后支持</span>
      </footer>

      <div
        v-if="productLoading"
        class="loading-overlay"
      >
        正在加载商品详情…
      </div>

      <nav
        class="bottom-nav"
        :class="{ 'with-cart': checkoutAvailable }"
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
          v-if="checkoutAvailable"
          type="button"
          :class="{ active: activeTab === 'cart' }"
          @click="openCart"
        >
          <span class="nav-glyph">▤</span>
          <small>购物车</small>
          <span
            v-if="cartCount > 0"
            class="nav-badge"
          >{{ cartCount > 99 ? '99+' : cartCount }}</span>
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
      :checkout-available="checkoutAvailable"
      :learning-mode="home?.learningMode ?? false"
      :shipping-notice="home?.settings.shippingNotice ?? ''"
      :adding="addingProductId === selectedProduct.id"
      @close="closeProduct"
      @favorite="toggleFavorite(selectedProduct.slug, selectedProduct.name)"
      @consult="consultSelected"
      @add-to-cart="addToCart(selectedProduct)"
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
