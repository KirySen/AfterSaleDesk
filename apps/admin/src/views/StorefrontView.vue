<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import {
  api,
  ApiError,
  type Page,
  type ProductAvailability,
  type StorefrontAnnouncement,
  type StorefrontCategory,
  type StorefrontProductRecord,
  type StorefrontSettings,
} from '../api/http';

const activeTab = ref<'settings' | 'products' | 'categories' | 'announcements'>(
  'products',
);

const settingsLoading = ref(false);
const settingsSaving = ref(false);
const settingsError = ref('');
const settings = reactive<StorefrontSettings>({
  brandName: '',
  brandMark: '',
  tagline: '',
  heroBadge: '',
  heroTitle: '',
  heroSubtitle: '',
  serviceNotice: '',
  serviceHours: '',
  onlineSalesEnabled: false,
  onlineSalesApprovalRef: null,
  onlineSalesMarket: null,
  shippingFee: '12.00',
  freeShippingThreshold: '199.00',
  shippingNotice: '',
  onlineSales: { enabled: false, checkoutAvailable: false, reason: '' },
  updatedAt: '',
});
const settingsForm = reactive({
  brandName: '',
  brandMark: '',
  tagline: '',
  heroBadge: '',
  heroTitle: '',
  heroSubtitle: '',
  serviceNotice: '',
  serviceHours: '',
  onlineSalesEnabled: false,
  onlineSalesApprovalRef: '',
  onlineSalesMarket: '',
  shippingFee: '',
  freeShippingThreshold: '',
  shippingNotice: '',
});

const categories = ref<StorefrontCategory[]>([]);
const categoriesLoading = ref(false);
const categoryDialog = ref(false);
const categorySaving = ref(false);
const categoryFormError = ref('');
const categoryRowsBusy = reactive<Record<string, boolean>>({});
const editingCategoryId = ref<string | null>(null);
const categoryForm = reactive({
  name: '',
  slug: '',
  description: '',
  icon: '',
  sortOrder: 0,
  isActive: true,
});

const productRows = ref<StorefrontProductRecord[]>([]);
const productsLoading = ref(false);
const productPagination = reactive({ page: 1, pageSize: 20, total: 0 });
const productFilters = reactive({ keyword: '', categoryId: '', status: '' });
const productDialog = ref(false);
const productSaving = ref(false);
const productImageUploading = ref(false);
const productImageInput = ref<HTMLInputElement | null>(null);
const productImageUploadMode = ref<'main' | 'gallery'>('main');
const productFormError = ref('');
const productRowsBusy = reactive<Record<string, boolean>>({});
const editingProductId = ref<string | null>(null);
const productForm = reactive({
  name: '',
  slug: '',
  categoryId: '',
  subtitle: '',
  description: '',
  brand: '',
  origin: '',
  spec: '',
  referencePrice: '' as string | number,
  currency: 'CNY',
  availability: 'IN_STOCK' as ProductAvailability,
  onlineSaleEligible: false,
  stock: 0,
  imageUrl: '',
  gallery: '',
  tags: '',
  isFeatured: false,
  isActive: true,
  sortOrder: 0,
});
const productCartBlockers = computed(() => {
  const blockers: string[] = [];
  if (!productForm.isActive) blockers.push('商品当前已下架');
  if (!settings.learningMode && !productForm.onlineSaleEligible) {
    blockers.push('未获准线上销售');
  }
  const price = String(productForm.referencePrice ?? '').trim();
  if (!price || !Number.isFinite(Number(price)) || Number(price) < 0) {
    blockers.push('尚未设置有效的参考售价');
  }
  if (productForm.availability === 'INQUIRY') {
    blockers.push('展示状态为“咨询可选”');
  } else if (productForm.availability === 'SOLD_OUT') {
    blockers.push('展示状态为“暂时售罄”');
  }
  if (!Number.isFinite(Number(productForm.stock)) || Number(productForm.stock) <= 0) {
    blockers.push('库存为 0');
  }
  if (!settings.onlineSales.checkoutAvailable) {
    blockers.push('商城线上交易总开关未开放');
  }
  return blockers;
});

const announcements = ref<StorefrontAnnouncement[]>([]);
const announcementsLoading = ref(false);
const announcementDialog = ref(false);
const announcementSaving = ref(false);
const announcementFormError = ref('');
const announcementRowsBusy = reactive<Record<string, boolean>>({});
const editingAnnouncementId = ref<string | null>(null);
const announcementForm = reactive({
  title: '',
  content: '',
  sortOrder: 0,
  isActive: true,
});

function formatActionError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    if (error.code === 'CATEGORY_HAS_PRODUCTS') {
      return '该分类下仍有商品，请先移走或删除这些商品后再删除分类。';
    }
    if (error.code === 'SLUG_ALREADY_EXISTS') {
      return error.message || 'Slug 已存在，请更换后重试。';
    }
    if (error.status === 409) {
      return error.message || '数据冲突，请刷新后重试。';
    }
    return error.message || fallback;
  }
  return error instanceof Error ? error.message : fallback;
}

const availabilityLabels: Record<ProductAvailability, string> = {
  IN_STOCK: '现货展示',
  SOLD_OUT: '暂时售罄',
  PREORDER: '预售说明',
  INQUIRY: '咨询可选',
};

const availabilityOptions = Object.entries(availabilityLabels).map(
  ([value, label]) => ({ value, label }),
);
const activeCategoryOptions = computed(() =>
  categories.value.map((item) => ({
    value: item.id,
    label: item.isActive ? item.name : `${item.name}（已停用）`,
  })),
);

function formatPrice(value: string | number | null) {
  if (value === null || value === undefined || value === '') return '—';
  const numeric = Number(value);
  return Number.isFinite(numeric)
    ? numeric.toLocaleString('zh-CN', { minimumFractionDigits: 0, maximumFractionDigits: 2 })
    : String(value);
}

async function loadSettings() {
  settingsLoading.value = true;
  try {
    const result = await api.get<StorefrontSettings>('/storefront-admin/settings');
    Object.assign(settings, result);
    settingsError.value = '';
    settingsForm.brandName = result.brandName;
    settingsForm.brandMark = result.brandMark;
    settingsForm.tagline = result.tagline;
    settingsForm.heroBadge = result.heroBadge;
    settingsForm.heroTitle = result.heroTitle;
    settingsForm.heroSubtitle = result.heroSubtitle;
    settingsForm.serviceNotice = result.serviceNotice;
    settingsForm.serviceHours = result.serviceHours;
    settingsForm.onlineSalesEnabled = result.onlineSalesEnabled;
    settingsForm.onlineSalesApprovalRef = result.onlineSalesApprovalRef ?? '';
    settingsForm.onlineSalesMarket = result.onlineSalesMarket ?? '';
    settingsForm.shippingFee = String(result.shippingFee ?? '');
    settingsForm.freeShippingThreshold =
      result.freeShippingThreshold === null ||
      result.freeShippingThreshold === undefined
        ? ''
        : String(result.freeShippingThreshold);
    settingsForm.shippingNotice = result.shippingNotice ?? '';
  } catch (error) {
    const message = formatActionError(error, '品牌设置加载失败');
    settingsError.value = message;
    ElMessage.error(message);
  } finally {
    settingsLoading.value = false;
  }
}

async function saveSettings() {
  if (!settingsForm.brandName.trim()) {
    ElMessage.warning('请填写品牌名称');
    return;
  }
  if (
    settingsForm.onlineSalesEnabled &&
    (!settingsForm.onlineSalesApprovalRef.trim() ||
      !settingsForm.onlineSalesMarket.trim())
  ) {
    ElMessage.warning('开启线上交易前，请填写目标市场与书面合规结论编号');
    return;
  }
  const shippingFee = Number(settingsForm.shippingFee || '0');
  if (!Number.isFinite(shippingFee) || shippingFee < 0) {
    ElMessage.warning('统一运费必须为非负数字');
    return;
  }
  let freeShippingThreshold: number | null = null;
  if (settingsForm.freeShippingThreshold.trim() !== '') {
    freeShippingThreshold = Number(settingsForm.freeShippingThreshold);
    if (!Number.isFinite(freeShippingThreshold) || freeShippingThreshold < 0) {
      ElMessage.warning('满额包邮门槛必须为非负数字，或留空表示不启用');
      return;
    }
  }
  settingsSaving.value = true;
  settingsError.value = '';
  try {
    const saved = await api.patch<StorefrontSettings>(
      '/storefront-admin/settings',
      {
        brandName: settingsForm.brandName.trim(),
        brandMark: settingsForm.brandMark.trim(),
        tagline: settingsForm.tagline.trim(),
        heroBadge: settingsForm.heroBadge.trim(),
        heroTitle: settingsForm.heroTitle.trim(),
        heroSubtitle: settingsForm.heroSubtitle.trim(),
        serviceNotice: settingsForm.serviceNotice.trim(),
        serviceHours: settingsForm.serviceHours.trim(),
        onlineSalesEnabled: settingsForm.onlineSalesEnabled,
        onlineSalesApprovalRef: settingsForm.onlineSalesApprovalRef.trim(),
        onlineSalesMarket: settingsForm.onlineSalesMarket.trim(),
        shippingFee,
        freeShippingThreshold,
        shippingNotice: settingsForm.shippingNotice.trim(),
      },
    );
    Object.assign(settings, saved);
    settingsForm.brandName = saved.brandName;
    settingsForm.brandMark = saved.brandMark;
    settingsForm.tagline = saved.tagline;
    settingsForm.heroBadge = saved.heroBadge;
    settingsForm.heroTitle = saved.heroTitle;
    settingsForm.heroSubtitle = saved.heroSubtitle;
    settingsForm.serviceNotice = saved.serviceNotice;
    settingsForm.serviceHours = saved.serviceHours;
    settingsForm.onlineSalesEnabled = saved.onlineSalesEnabled;
    settingsForm.onlineSalesApprovalRef = saved.onlineSalesApprovalRef ?? '';
    settingsForm.onlineSalesMarket = saved.onlineSalesMarket ?? '';
    settingsForm.shippingFee = String(saved.shippingFee ?? '');
    settingsForm.freeShippingThreshold =
      saved.freeShippingThreshold === null ||
      saved.freeShippingThreshold === undefined
        ? ''
        : String(saved.freeShippingThreshold);
    settingsForm.shippingNotice = saved.shippingNotice ?? '';
    ElMessage.success('品牌设置已保存');
  } catch (error) {
    const message = formatActionError(error, '保存失败');
    settingsError.value = message;
    ElMessage.error(message);
  } finally {
    settingsSaving.value = false;
  }
}

async function loadCategories() {
  categoriesLoading.value = true;
  try {
    categories.value = await api.get<StorefrontCategory[]>(
      '/storefront-admin/categories',
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '分类加载失败');
  } finally {
    categoriesLoading.value = false;
  }
}

function openCategoryDialog(category?: StorefrontCategory) {
  editingCategoryId.value = category?.id ?? null;
  categoryForm.name = category?.name ?? '';
  categoryForm.slug = category?.slug ?? '';
  categoryForm.description = category?.description ?? '';
  categoryForm.icon = category?.icon ?? '';
  categoryForm.sortOrder = category?.sortOrder ?? 0;
  categoryForm.isActive = category?.isActive ?? true;
  categoryFormError.value = '';
  categoryDialog.value = true;
}

async function saveCategory() {
  if (!categoryForm.name.trim()) {
    ElMessage.warning('请填写分类名称');
    return;
  }
  categorySaving.value = true;
  categoryFormError.value = '';
  try {
    const payload = {
      name: categoryForm.name.trim(),
      ...(categoryForm.slug.trim() ? { slug: categoryForm.slug.trim() } : {}),
      description: categoryForm.description.trim(),
      icon: categoryForm.icon.trim(),
      sortOrder: categoryForm.sortOrder,
      isActive: categoryForm.isActive,
    };
    if (editingCategoryId.value) {
      await api.patch(
        `/storefront-admin/categories/${editingCategoryId.value}`,
        payload,
      );
      ElMessage.success('分类已更新');
    } else {
      await api.post('/storefront-admin/categories', payload);
      ElMessage.success('分类已创建');
    }
    categoryDialog.value = false;
    await loadCategories();
  } catch (error) {
    const message = formatActionError(error, '保存失败');
    categoryFormError.value = message;
    ElMessage.error(message);
  } finally {
    categorySaving.value = false;
  }
}

async function toggleCategory(category: StorefrontCategory) {
  if (categoryRowsBusy[category.id]) return;
  const previous = category.isActive;
  category.isActive = !previous;
  categoryRowsBusy[category.id] = true;
  try {
    const updated = await api.patch<StorefrontCategory>(
      `/storefront-admin/categories/${category.id}`,
      { isActive: category.isActive },
    );
    category.isActive = updated.isActive;
    ElMessage.success(updated.isActive ? '分类已启用' : '分类已停用');
  } catch (error) {
    category.isActive = previous;
    ElMessage.error(formatActionError(error, '更新失败'));
  } finally {
    categoryRowsBusy[category.id] = false;
  }
}

async function removeCategory(category: StorefrontCategory) {
  try {
    await ElMessageBox.confirm(
      `确定删除分类「${category.name}」吗？分类下存在商品时无法删除。`,
      '删除分类',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await api.delete(`/storefront-admin/categories/${category.id}`);
    ElMessage.success('分类已删除');
    await Promise.all([loadCategories(), loadProducts()]);
  } catch (error) {
    ElMessage.error(formatActionError(error, '删除失败'));
  }
}

async function loadProducts() {
  productsLoading.value = true;
  try {
    const query = new URLSearchParams({
      page: String(productPagination.page),
      pageSize: String(productPagination.pageSize),
    });
    if (productFilters.keyword.trim()) query.set('keyword', productFilters.keyword.trim());
    if (productFilters.categoryId) query.set('categoryId', productFilters.categoryId);
    if (productFilters.status) query.set('status', productFilters.status);
    const result = await api.get<Page<StorefrontProductRecord>>(
      `/storefront-admin/products?${query}`,
    );
    productRows.value = result.items;
    Object.assign(productPagination, result.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '商品加载失败');
  } finally {
    productsLoading.value = false;
  }
}

function searchProducts() {
  productPagination.page = 1;
  void loadProducts();
}

function resetProductFilters() {
  productFilters.keyword = '';
  productFilters.categoryId = '';
  productFilters.status = '';
  searchProducts();
}

function openProductDialog(product?: StorefrontProductRecord) {
  if (!product && !categories.value.length) {
    ElMessage.warning('请先创建至少一个分类');
    return;
  }
  editingProductId.value = product?.id ?? null;
  productForm.name = product?.name ?? '';
  productForm.slug = product?.slug ?? '';
  productForm.categoryId =
    product?.categoryId ??
    (categories.value.find((item) => item.isActive)?.id ?? categories.value[0]?.id ?? '');
  productForm.subtitle = product?.subtitle ?? '';
  productForm.description = product?.description ?? '';
  productForm.brand = product?.brand ?? '';
  productForm.origin = product?.origin ?? '';
  productForm.spec = product?.spec ?? '';
  productForm.referencePrice = product?.referencePrice ?? '';
  productForm.currency = product?.currency ?? 'CNY';
  productForm.availability = product?.availability ?? 'IN_STOCK';
  productForm.onlineSaleEligible = product?.onlineSaleEligible ?? false;
  productForm.stock = product?.stock ?? 0;
  productForm.imageUrl = product?.imageUrl ?? '';
  productForm.gallery = (product?.gallery ?? []).join('\n');
  productForm.tags = (product?.tags ?? []).join(', ');
  productForm.isFeatured = product?.isFeatured ?? false;
  productForm.isActive = product?.isActive ?? true;
  productForm.sortOrder = product?.sortOrder ?? 0;
  productFormError.value = '';
  productImageUploadMode.value = 'main';
  productDialog.value = true;
}

function chooseProductImages(mode: 'main' | 'gallery') {
  productImageUploadMode.value = mode;
  productImageInput.value?.click();
}

async function uploadProductImages(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = Array.from(input.files ?? []);
  input.value = '';
  if (!files.length) return;

  const gallery = productForm.gallery
    .split(/\n|,/)
    .map((item) => item.trim())
    .filter(Boolean);
  if (gallery.length + files.length > 12) {
    ElMessage.warning('商品图集最多保存 12 张图片');
    return;
  }

  productImageUploading.value = true;
  try {
    for (const [index, file] of files.entries()) {
      const form = new FormData();
      form.append('file', file);
      const uploaded = await api.upload<{ url: string }>(
        '/storefront-admin/products/images',
        form,
      );
      if (productImageUploadMode.value === 'main' && index === 0) {
        productForm.imageUrl = uploaded.url;
      }
      if (!gallery.includes(uploaded.url)) gallery.push(uploaded.url);
    }
    productForm.gallery = gallery.join('\n');
    ElMessage.success(`已上传 ${files.length} 张商品图片`);
  } catch (error) {
    const message = formatActionError(error, '商品图片上传失败');
    productFormError.value = message;
    ElMessage.error(message);
  } finally {
    productImageUploading.value = false;
  }
}

async function saveProduct() {
  if (!productForm.name.trim()) {
    ElMessage.warning('请填写商品名称');
    return;
  }
  if (!productForm.categoryId) {
    ElMessage.warning('请选择所属分类');
    return;
  }
  if (!productForm.description.trim()) {
    ElMessage.warning('请填写商品描述');
    return;
  }
  const priceValue = String(productForm.referencePrice ?? '').trim();
  let referencePrice: number | null = null;
  if (priceValue) {
    const numeric = Number(priceValue);
    if (!Number.isFinite(numeric) || numeric < 0) {
      ElMessage.warning('参考展示价必须为非负数字');
      return;
    }
    referencePrice = numeric;
  }
  if (
    !Number.isFinite(Number(productForm.stock)) ||
    !Number.isInteger(Number(productForm.stock)) ||
    Number(productForm.stock) < 0
  ) {
    ElMessage.warning('库存必须为非负整数');
    return;
  }
  productSaving.value = true;
  productFormError.value = '';
  try {
    const gallery = productForm.gallery
      .split(/\n|,/)
      .map((item) => item.trim())
      .filter(Boolean);
    const tags = productForm.tags
      .split(/[,，]/)
      .map((item) => item.trim())
      .filter(Boolean);
    const payload = {
      name: productForm.name.trim(),
      ...(productForm.slug.trim() ? { slug: productForm.slug.trim() } : {}),
      categoryId: productForm.categoryId,
      subtitle: productForm.subtitle.trim(),
      description: productForm.description.trim(),
      brand: productForm.brand.trim(),
      origin: productForm.origin.trim(),
      spec: productForm.spec.trim(),
      referencePrice,
      currency: productForm.currency.trim() || 'CNY',
      availability: productForm.availability,
      onlineSaleEligible: productForm.onlineSaleEligible,
      stock: Number(productForm.stock),
      imageUrl: productForm.imageUrl.trim(),
      gallery,
      tags,
      isFeatured: productForm.isFeatured,
      isActive: productForm.isActive,
      sortOrder: productForm.sortOrder,
    };
    if (editingProductId.value) {
      await api.patch(`/storefront-admin/products/${editingProductId.value}`, payload);
      ElMessage.success('商品已更新');
    } else {
      await api.post('/storefront-admin/products', payload);
      ElMessage.success('商品已创建');
    }
    productDialog.value = false;
    await Promise.all([loadProducts(), loadCategories()]);
  } catch (error) {
    const message = formatActionError(error, '保存失败');
    productFormError.value = message;
    ElMessage.error(message);
  } finally {
    productSaving.value = false;
  }
}

async function toggleProductActive(product: StorefrontProductRecord) {
  if (productRowsBusy[product.id]) return;
  const previous = product.isActive;
  product.isActive = !previous;
  productRowsBusy[product.id] = true;
  try {
    const updated = await api.patch<StorefrontProductRecord>(
      `/storefront-admin/products/${product.id}`,
      { isActive: product.isActive },
    );
    product.isActive = updated.isActive;
    ElMessage.success(updated.isActive ? '商品已上架' : '商品已下架');
  } catch (error) {
    product.isActive = previous;
    ElMessage.error(formatActionError(error, '更新失败'));
  } finally {
    productRowsBusy[product.id] = false;
  }
}

async function toggleProductFeatured(product: StorefrontProductRecord) {
  if (productRowsBusy[product.id]) return;
  const previous = product.isFeatured;
  product.isFeatured = !previous;
  productRowsBusy[product.id] = true;
  try {
    const updated = await api.patch<StorefrontProductRecord>(
      `/storefront-admin/products/${product.id}`,
      { isFeatured: product.isFeatured },
    );
    product.isFeatured = updated.isFeatured;
    ElMessage.success(updated.isFeatured ? '已设为首页精选' : '已取消首页精选');
  } catch (error) {
    product.isFeatured = previous;
    ElMessage.error(formatActionError(error, '更新失败'));
  } finally {
    productRowsBusy[product.id] = false;
  }
}

async function removeProduct(product: StorefrontProductRecord) {
  try {
    await ElMessageBox.confirm(
      `确定删除商品「${product.name}」吗？此操作不可恢复。`,
      '删除商品',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await api.delete(`/storefront-admin/products/${product.id}`);
    ElMessage.success('商品已删除');
    await Promise.all([loadProducts(), loadCategories()]);
  } catch (error) {
    ElMessage.error(formatActionError(error, '删除失败'));
  }
}

async function loadAnnouncements() {
  announcementsLoading.value = true;
  try {
    announcements.value = await api.get<StorefrontAnnouncement[]>(
      '/storefront-admin/announcements',
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '公告加载失败');
  } finally {
    announcementsLoading.value = false;
  }
}

function openAnnouncementDialog(item?: StorefrontAnnouncement) {
  editingAnnouncementId.value = item?.id ?? null;
  announcementForm.title = item?.title ?? '';
  announcementForm.content = item?.content ?? '';
  announcementForm.sortOrder = item?.sortOrder ?? 0;
  announcementForm.isActive = item?.isActive ?? true;
  announcementFormError.value = '';
  announcementDialog.value = true;
}

async function saveAnnouncement() {
  if (!announcementForm.title.trim()) {
    ElMessage.warning('请填写公告标题');
    return;
  }
  if (!announcementForm.content.trim()) {
    ElMessage.warning('请填写公告内容');
    return;
  }
  announcementSaving.value = true;
  announcementFormError.value = '';
  try {
    const payload = {
      title: announcementForm.title.trim(),
      content: announcementForm.content.trim(),
      sortOrder: announcementForm.sortOrder,
      isActive: announcementForm.isActive,
    };
    if (editingAnnouncementId.value) {
      await api.patch(
        `/storefront-admin/announcements/${editingAnnouncementId.value}`,
        payload,
      );
      ElMessage.success('公告已更新');
    } else {
      await api.post('/storefront-admin/announcements', payload);
      ElMessage.success('公告已创建');
    }
    announcementDialog.value = false;
    await loadAnnouncements();
  } catch (error) {
    const message = formatActionError(error, '保存失败');
    announcementFormError.value = message;
    ElMessage.error(message);
  } finally {
    announcementSaving.value = false;
  }
}

async function toggleAnnouncement(item: StorefrontAnnouncement) {
  if (announcementRowsBusy[item.id]) return;
  const previous = item.isActive;
  item.isActive = !previous;
  announcementRowsBusy[item.id] = true;
  try {
    const updated = await api.patch<StorefrontAnnouncement>(
      `/storefront-admin/announcements/${item.id}`,
      { isActive: item.isActive },
    );
    item.isActive = updated.isActive;
    ElMessage.success(updated.isActive ? '公告已展示' : '公告已隐藏');
  } catch (error) {
    item.isActive = previous;
    ElMessage.error(formatActionError(error, '更新失败'));
  } finally {
    announcementRowsBusy[item.id] = false;
  }
}

async function removeAnnouncement(item: StorefrontAnnouncement) {
  try {
    await ElMessageBox.confirm(
      `确定删除公告「${item.title}」吗？`,
      '删除公告',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' },
    );
  } catch {
    return;
  }
  try {
    await api.delete(`/storefront-admin/announcements/${item.id}`);
    ElMessage.success('公告已删除');
    await loadAnnouncements();
  } catch (error) {
    ElMessage.error(formatActionError(error, '删除失败'));
  }
}

async function refreshAll() {
  await Promise.all([
    loadSettings(),
    loadCategories(),
    loadProducts(),
    loadAnnouncements(),
  ]);
}

watch(
  () => productPagination.page,
  () => void loadProducts(),
);

onMounted(async () => {
  await Promise.all([
    loadSettings(),
    loadCategories(),
    loadProducts(),
    loadAnnouncements(),
  ]);
});
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        STOREFRONT
      </p>
      <h1>品牌商城内容</h1>
      <p>维护移动端品牌商城的商品、分类、公告、配送与合规交易设置；线上交易受合规结论和平台开关双重控制。</p>
    </div>
    <el-button
      :loading="productsLoading || categoriesLoading || announcementsLoading"
      @click="refreshAll"
    >
      刷新
    </el-button>
  </section>

  <el-alert
    v-if="settings.onlineSales"
    class="storefront-alert"
    :title="settings.learningMode ? '个人学习模式：仅模拟交易' : settings.onlineSales.checkoutAvailable ? '线上交易已开放' : (settings.onlineSales.enabled ? '已记录线上交易合规结论，等待平台开关' : '当前仅展示商品，线上交易关闭')"
    :description="settings.onlineSales.reason"
    :type="settings.onlineSales.checkoutAvailable ? 'warning' : 'info'"
    :closable="false"
    show-icon
  />

  <el-tabs v-model="activeTab">
    <el-tab-pane
      label="商品管理"
      name="products"
    >
      <el-card
        class="filter-card"
        shadow="never"
      >
        <div class="filter-row">
          <el-input
            v-model.trim="productFilters.keyword"
            placeholder="商品名称 / slug / 品牌"
            clearable
            @keyup.enter="searchProducts"
          />
          <el-select
            v-model="productFilters.categoryId"
            placeholder="全部分类"
            clearable
            @change="searchProducts"
          >
            <el-option
              v-for="item in categories"
              :key="item.id"
              :label="item.name"
              :value="item.id"
            />
          </el-select>
          <el-select
            v-model="productFilters.status"
            placeholder="全部状态"
            clearable
            @change="searchProducts"
          >
            <el-option
              label="已上架"
              value="active"
            />
            <el-option
              label="已下架"
              value="inactive"
            />
          </el-select>
          <el-button
            type="primary"
            @click="searchProducts"
          >
            查询
          </el-button>
          <el-button @click="resetProductFilters">
            重置
          </el-button>
          <el-button
            type="primary"
            plain
            @click="openProductDialog()"
          >
            新建商品
          </el-button>
        </div>
      </el-card>

      <el-card
        class="table-card"
        shadow="never"
      >
        <el-table
          v-loading="productsLoading"
          :data="productRows"
        >
          <el-table-column
            label="商品"
            min-width="210"
          >
            <template #default="{ row }">
              <div class="storefront-product-cell">
                <strong>{{ row.name }}</strong>
                <small>{{ row.slug }} · {{ row.category.name }}</small>
              </div>
            </template>
          </el-table-column>
          <el-table-column
            label="参考展示价"
            width="120"
          >
            <template #default="{ row }">
              {{ row.currency }} {{ formatPrice(row.referencePrice) }}
            </template>
          </el-table-column>
          <el-table-column
            label="库存"
            width="90"
          >
            <template #default="{ row }">
              <el-tag
                size="small"
                :type="Number(row.stock) > 0 ? 'success' : 'warning'"
                effect="plain"
              >
                {{ row.stock ?? 0 }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="展示状态"
            width="110"
          >
            <template #default="{ row }">
              <el-tag
                size="small"
                effect="plain"
              >
                {{ availabilityLabels[row.availability as ProductAvailability] }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column
            label="上架"
            width="80"
          >
            <template #default="{ row }">
              <el-switch
                :model-value="row.isActive"
                :loading="Boolean(productRowsBusy[row.id])"
                :disabled="Boolean(productRowsBusy[row.id])"
                @change="toggleProductActive(row)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="精选"
            width="80"
          >
            <template #default="{ row }">
              <el-switch
                :model-value="row.isFeatured"
                :loading="Boolean(productRowsBusy[row.id])"
                :disabled="Boolean(productRowsBusy[row.id])"
                @change="toggleProductFeatured(row)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="排序"
            prop="sortOrder"
            width="70"
          />
          <el-table-column
            label="操作"
            width="140"
            fixed="right"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                @click="openProductDialog(row)"
              >
                编辑
              </el-button>
              <el-button
                link
                type="danger"
                @click="removeProduct(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
        <div
          v-if="productPagination.total"
          class="pagination-row"
        >
          <span>共 {{ productPagination.total }} 件商品</span>
          <el-pagination
            v-model:current-page="productPagination.page"
            layout="prev, pager, next"
            :page-size="productPagination.pageSize"
            :total="productPagination.total"
          />
        </div>
      </el-card>
    </el-tab-pane>

    <el-tab-pane
      label="分类管理"
      name="categories"
    >
      <el-card
        class="table-card"
        shadow="never"
      >
        <div class="storefront-tab-toolbar">
          <span>共 {{ categories.length }} 个分类</span>
          <el-button
            type="primary"
            plain
            @click="openCategoryDialog()"
          >
            新建分类
          </el-button>
        </div>
        <el-table
          v-loading="categoriesLoading"
          :data="categories"
        >
          <el-table-column
            label="图标"
            width="70"
          >
            <template #default="{ row }">
              {{ row.icon || '—' }}
            </template>
          </el-table-column>
          <el-table-column
            label="名称"
            prop="name"
            min-width="130"
          />
          <el-table-column
            label="Slug"
            prop="slug"
            min-width="150"
          />
          <el-table-column
            label="商品数"
            width="90"
          >
            <template #default="{ row }">
              {{ row.productCount ?? 0 }}
            </template>
          </el-table-column>
          <el-table-column
            label="排序"
            prop="sortOrder"
            width="70"
          />
          <el-table-column
            label="启用"
            width="80"
          >
            <template #default="{ row }">
              <el-switch
                :model-value="row.isActive"
                :loading="Boolean(categoryRowsBusy[row.id])"
                :disabled="Boolean(categoryRowsBusy[row.id])"
                @change="toggleCategory(row)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="140"
            fixed="right"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                @click="openCategoryDialog(row)"
              >
                编辑
              </el-button>
              <el-button
                link
                type="danger"
                @click="removeCategory(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </el-tab-pane>

    <el-tab-pane
      label="公告管理"
      name="announcements"
    >
      <el-card
        class="table-card"
        shadow="never"
      >
        <div class="storefront-tab-toolbar">
          <span>共 {{ announcements.length }} 条公告</span>
          <el-button
            type="primary"
            plain
            @click="openAnnouncementDialog()"
          >
            新建公告
          </el-button>
        </div>
        <el-table
          v-loading="announcementsLoading"
          :data="announcements"
        >
          <el-table-column
            label="标题"
            prop="title"
            min-width="160"
          />
          <el-table-column
            label="内容预览"
            min-width="240"
          >
            <template #default="{ row }">
              <span class="storefront-announcement-preview">{{ row.content }}</span>
            </template>
          </el-table-column>
          <el-table-column
            label="排序"
            prop="sortOrder"
            width="70"
          />
          <el-table-column
            label="展示"
            width="80"
          >
            <template #default="{ row }">
              <el-switch
                :model-value="row.isActive"
                :loading="Boolean(announcementRowsBusy[row.id])"
                :disabled="Boolean(announcementRowsBusy[row.id])"
                @change="toggleAnnouncement(row)"
              />
            </template>
          </el-table-column>
          <el-table-column
            label="操作"
            width="140"
            fixed="right"
          >
            <template #default="{ row }">
              <el-button
                link
                type="primary"
                @click="openAnnouncementDialog(row)"
              >
                编辑
              </el-button>
              <el-button
                link
                type="danger"
                @click="removeAnnouncement(row)"
              >
                删除
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </el-tab-pane>

    <el-tab-pane
      label="品牌与合规设置"
      name="settings"
    >
      <el-card
        v-loading="settingsLoading"
        class="panel-card"
        shadow="never"
      >
        <el-form label-position="top">
          <div class="storefront-form-grid">
            <el-form-item label="品牌名称">
              <el-input
                v-model.trim="settingsForm.brandName"
                maxlength="60"
              />
            </el-form-item>
            <el-form-item label="品牌标记（1-2 字）">
              <el-input
                v-model.trim="settingsForm.brandMark"
                maxlength="4"
              />
            </el-form-item>
            <el-form-item
              label="品牌副标"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.tagline"
                maxlength="160"
              />
            </el-form-item>
            <el-form-item
              label="首屏标签"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.heroBadge"
                maxlength="40"
              />
            </el-form-item>
            <el-form-item
              label="首屏标题"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.heroTitle"
                maxlength="120"
              />
            </el-form-item>
            <el-form-item
              label="首屏说明"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.heroSubtitle"
                type="textarea"
                :rows="2"
                maxlength="300"
              />
            </el-form-item>
            <el-form-item
              label="展示与合规提示"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.serviceNotice"
                type="textarea"
                :rows="3"
                maxlength="500"
              />
            </el-form-item>
            <el-form-item label="人工服务时间">
              <el-input
                v-model.trim="settingsForm.serviceHours"
                maxlength="80"
              />
            </el-form-item>
          </div>

          <el-divider content-position="left">
            线上交易合规前置条件
          </el-divider>
          <el-alert
            type="warning"
            :closable="false"
            show-icon
            title="开启后开放获准商品的购物车、下单、付款与配送流程"
            :description="settings.learningMode ? '本地开发环境正在使用 mock 学习模式：有价格且可售的商品均可练习购物流程，不会产生真实扣款。设置 NODE_ENV=production 或启用支付宝后，此模式自动关闭，真实支付仅接受逐件获准的商品。' : '商品默认不允许线上销售，需逐件确认属于非烟草且获准线上销售后再勾选；服务端仍受 STOREFRONT_ONLINE_SALES_ENABLED 控制。mock 仅用于本地演示，真实收款需配置已签约的支付宝手机网站支付。'"
          />
          <div class="storefront-form-grid storefront-compliance-grid">
            <el-form-item label="统一运费（元）">
              <el-input
                v-model.trim="settingsForm.shippingFee"
                inputmode="decimal"
                placeholder="例如：12"
              />
            </el-form-item>
            <el-form-item label="满额包邮门槛（元，留空不包邮）">
              <el-input
                v-model.trim="settingsForm.freeShippingThreshold"
                inputmode="decimal"
                placeholder="例如：199"
              />
            </el-form-item>
            <el-form-item
              label="配送与发货说明"
              class="span-2"
            >
              <el-input
                v-model.trim="settingsForm.shippingNotice"
                type="textarea"
                :rows="2"
                maxlength="300"
                placeholder="例如：下单后 48 小时内发货"
              />
            </el-form-item>
          </div>
          <div class="storefront-form-grid storefront-compliance-grid">
            <el-form-item label="目标市场">
              <el-input
                v-model.trim="settingsForm.onlineSalesMarket"
                maxlength="80"
                placeholder="例如：中国大陆 / 日本"
              />
            </el-form-item>
            <el-form-item label="书面合规结论编号或存档引用">
              <el-input
                v-model.trim="settingsForm.onlineSalesApprovalRef"
                maxlength="200"
                placeholder="例如：LEGAL-2026-001"
              />
            </el-form-item>
            <el-form-item label="商户线上交易开关">
              <el-switch
                v-model="settingsForm.onlineSalesEnabled"
                active-text="开启"
                inactive-text="关闭"
              />
            </el-form-item>
          </div>
          <p class="storefront-compliance-note">
            当前生效状态：{{ settings.onlineSales.checkoutAvailable ? '线上交易已开放' : (settings.onlineSales.enabled ? '已记录合规结论，等待平台开关' : '关闭') }} · {{ settings.onlineSales.reason }}
          </p>
          <el-alert
            v-if="settingsError"
            class="storefront-form-error"
            :title="settingsError"
            type="error"
            :closable="false"
            show-icon
          />
          <el-button
            type="primary"
            :loading="settingsSaving"
            @click="saveSettings"
          >
            保存设置
          </el-button>
        </el-form>
      </el-card>
    </el-tab-pane>
  </el-tabs>

  <el-dialog
    v-model="productDialog"
    :title="editingProductId ? '编辑商品' : '新建商品'"
    width="min(680px, 92vw)"
  >
    <el-alert
      v-if="productFormError"
      class="storefront-form-error"
      :title="productFormError"
      type="error"
      :closable="false"
      show-icon
    />
    <el-form label-position="top">
      <div class="storefront-form-grid">
        <el-form-item
          label="商品名称"
          required
        >
          <el-input
            v-model.trim="productForm.name"
            maxlength="120"
          />
        </el-form-item>
        <el-form-item label="Slug（留空自动生成）">
          <el-input
            v-model.trim="productForm.slug"
            maxlength="100"
          />
        </el-form-item>
        <el-form-item
          label="所属分类"
          required
        >
          <el-select
            v-model="productForm.categoryId"
            style="width: 100%"
          >
            <el-option
              v-for="item in activeCategoryOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="展示状态">
          <el-select
            v-model="productForm.availability"
            style="width: 100%"
          >
            <el-option
              v-for="item in availabilityOptions"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item
          label="副标题"
          class="span-2"
        >
          <el-input
            v-model.trim="productForm.subtitle"
            maxlength="160"
          />
        </el-form-item>
        <el-form-item
          label="商品描述"
          required
          class="span-2"
        >
          <el-input
            v-model.trim="productForm.description"
            type="textarea"
            :rows="4"
            maxlength="5000"
          />
        </el-form-item>
        <el-form-item label="品牌">
          <el-input
            v-model.trim="productForm.brand"
            maxlength="80"
          />
        </el-form-item>
        <el-form-item label="产地">
          <el-input
            v-model.trim="productForm.origin"
            maxlength="80"
          />
        </el-form-item>
        <el-form-item label="规格">
          <el-input
            v-model.trim="productForm.spec"
            maxlength="120"
          />
        </el-form-item>
        <el-form-item label="销售单价（元，留空仅咨询）">
          <el-input
            v-model="productForm.referencePrice"
            placeholder="留空表示仅咨询不下单"
          />
        </el-form-item>
        <el-form-item label="币种">
          <el-input
            v-model.trim="productForm.currency"
            maxlength="8"
          />
        </el-form-item>
        <el-form-item label="库存">
          <el-input-number
            v-model="productForm.stock"
            :min="0"
            :max="999999"
            :step="1"
          />
        </el-form-item>
        <el-form-item label="排序">
          <el-input-number
            v-model="productForm.sortOrder"
            :min="0"
            :max="9999"
          />
        </el-form-item>
        <el-form-item
          label="上传商品图片"
          class="span-2"
        >
          <div class="storefront-product-image-upload">
            <input
              ref="productImageInput"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              hidden
              @change="uploadProductImages"
            >
            <el-button
              :loading="productImageUploading"
              :disabled="productImageUploading"
              @click="chooseProductImages('main')"
            >
              上传并设为主图
            </el-button>
            <el-button
              :loading="productImageUploading"
              :disabled="productImageUploading"
              @click="chooseProductImages('gallery')"
            >
              仅添加到图集
            </el-button>
            <span class="storefront-form-hint">JPEG、PNG、WebP，单张最大 5 MB。主图上传会替换当前主图；图集上传不会替换主图。</span>
            <div
              v-if="productForm.imageUrl"
              class="storefront-product-image-preview"
            >
              <img
                :src="productForm.imageUrl"
                alt="商品主图预览"
              >
              <span>主图预览</span>
            </div>
          </div>
        </el-form-item>
        <el-form-item
          label="主图 URL"
          class="span-2"
        >
          <el-input
            v-model.trim="productForm.imageUrl"
            maxlength="500"
          />
        </el-form-item>
        <el-form-item
          label="图集 URL（换行分隔）"
          class="span-2"
        >
          <el-input
            v-model="productForm.gallery"
            type="textarea"
            :rows="2"
          />
        </el-form-item>
        <el-form-item
          label="标签（逗号分隔）"
          class="span-2"
        >
          <el-input v-model="productForm.tags" />
        </el-form-item>
        <el-form-item label="上架展示">
          <el-switch v-model="productForm.isActive" />
        </el-form-item>
        <el-form-item label="获准线上销售（非烟草）">
          <el-switch v-model="productForm.onlineSaleEligible" />
          <small class="storefront-form-hint">
            此开关不会自动改变商品展示状态或价格；上传主图也不会解锁加购。
          </small>
          <el-alert
            :title="productCartBlockers.length
              ? `暂不可加入购物车：${productCartBlockers.join('、')}`
              : '当前商品条件已满足加购要求。'"
            :type="productCartBlockers.length ? 'warning' : 'success'"
            :closable="false"
            show-icon
          />
        </el-form-item>
        <el-form-item label="首页精选">
          <el-switch v-model="productForm.isFeatured" />
        </el-form-item>
      </div>
    </el-form>
    <template #footer>
      <el-button @click="productDialog = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="productSaving"
        @click="saveProduct"
      >
        保存
      </el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="categoryDialog"
    :title="editingCategoryId ? '编辑分类' : '新建分类'"
    width="min(480px, 92vw)"
  >
    <el-alert
      v-if="categoryFormError"
      class="storefront-form-error"
      :title="categoryFormError"
      type="error"
      :closable="false"
      show-icon
    />
    <el-form label-position="top">
      <el-form-item
        label="分类名称"
        required
      >
        <el-input
          v-model.trim="categoryForm.name"
          maxlength="60"
        />
      </el-form-item>
      <el-form-item label="Slug（仅小写字母、数字与连字符）">
        <el-input
          v-model.trim="categoryForm.slug"
          maxlength="80"
        />
      </el-form-item>
      <el-form-item label="图标字符">
        <el-input
          v-model.trim="categoryForm.icon"
          maxlength="20"
        />
      </el-form-item>
      <el-form-item label="描述">
        <el-input
          v-model.trim="categoryForm.description"
          type="textarea"
          :rows="3"
          maxlength="500"
        />
      </el-form-item>
      <el-form-item label="排序">
        <el-input-number
          v-model="categoryForm.sortOrder"
          :min="0"
          :max="9999"
        />
      </el-form-item>
      <el-form-item label="启用">
        <el-switch v-model="categoryForm.isActive" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="categoryDialog = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="categorySaving"
        @click="saveCategory"
      >
        保存
      </el-button>
    </template>
  </el-dialog>

  <el-dialog
    v-model="announcementDialog"
    :title="editingAnnouncementId ? '编辑公告' : '新建公告'"
    width="min(520px, 92vw)"
  >
    <el-alert
      v-if="announcementFormError"
      class="storefront-form-error"
      :title="announcementFormError"
      type="error"
      :closable="false"
      show-icon
    />
    <el-form label-position="top">
      <el-form-item
        label="公告标题"
        required
      >
        <el-input
          v-model.trim="announcementForm.title"
          maxlength="120"
        />
      </el-form-item>
      <el-form-item
        label="公告内容"
        required
      >
        <el-input
          v-model.trim="announcementForm.content"
          type="textarea"
          :rows="5"
          maxlength="5000"
        />
      </el-form-item>
      <el-form-item label="排序">
        <el-input-number
          v-model="announcementForm.sortOrder"
          :min="0"
          :max="9999"
        />
      </el-form-item>
      <el-form-item label="展示">
        <el-switch v-model="announcementForm.isActive" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="announcementDialog = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="announcementSaving"
        @click="saveAnnouncement"
      >
        保存
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.storefront-alert { margin-bottom: 16px; }
.storefront-tab-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 13px 2px;
  color: #7d8999;
  font-size: 11px;
}
.storefront-product-cell { display: grid; gap: 3px; }
.storefront-product-cell strong { color: #344054; font-size: 12px; }
.storefront-product-cell small { color: #98a2b3; font-size: 10px; }
.storefront-announcement-preview {
  display: block;
  overflow: hidden;
  color: #667085;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.storefront-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 16px;
}
.storefront-form-grid .span-2 { grid-column: span 2; }
.storefront-compliance-grid { margin-top: 16px; }
.storefront-compliance-note {
  margin: 0 0 16px;
  color: #7d8999;
  font-size: 11px;
  line-height: 1.7;
}
.storefront-form-error { margin-bottom: 14px; }
.storefront-product-image-upload {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
}
.storefront-product-image-upload .storefront-form-hint {
  margin-left: 0;
  max-width: 430px;
}
.storefront-product-image-preview {
  display: flex;
  align-items: center;
  gap: 8px;
  color: #667085;
  font-size: 11px;
}
.storefront-product-image-preview img {
  width: 56px;
  height: 56px;
  border: 1px solid #e4e7ec;
  border-radius: 8px;
  object-fit: cover;
}
.storefront-form-hint {
  display: block;
  margin-left: 8px;
  max-width: 290px;
  color: #8a7958;
  font-size: 10px;
  line-height: 1.5;
}
.storefront-form-grid :deep(.el-form-item) { margin-bottom: 15px; }
.storefront-form-grid :deep(.el-form-item__label) {
  color: #526074;
  font-size: 11px;
  font-weight: 600;
  line-height: 1.5;
}
.storefront-form-grid :deep(.el-input-number),
.storefront-form-grid :deep(.el-select) { width: 100%; }
.storefront-tab-toolbar + .el-table,
.table-card :deep(.el-table) { width: 100%; }

@media (max-width: 640px) {
  .page-heading {
    align-items: flex-start;
    flex-direction: column;
    gap: 12px;
  }
  .storefront-form-grid { grid-template-columns: minmax(0, 1fr); }
  .storefront-form-grid .span-2 { grid-column: span 1; }
  .storefront-tab-toolbar { gap: 10px; }
  .storefront-announcement-preview { max-width: 200px; }
  .table-card :deep(.el-card__body) { overflow-x: auto; }
}
</style>
