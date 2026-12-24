<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, type Order } from '../api/http';
import { useAuthStore } from '../stores/auth';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  orderStatusLabels,
} from '../labels';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const order = ref<Order | null>(null);
const loading = ref(false);
const actionLoading = ref(false);
const shipForm = reactive({ carrier: '', trackingNo: '' });
const shippingPhotos = ref<File[]>([]);
const shippingPhotoInput = ref<HTMLInputElement | null>(null);
const selectedShippingPhotoPreviews = ref<
  Array<{ file: File; url: string }>
>([]);
const shippingPhotoPreviews = ref<Record<string, string>>({});
const orderId = computed(() => String(route.params.id));
const paymentStatusNames: Record<string, string> = {
  PENDING: '待支付',
  PAID: '已支付',
  FAILED: '支付失败',
  CANCELLED: '已取消',
  REFUNDED: '已退款',
};

async function load() {
  loading.value = true;
  try {
    order.value = await api.get<Order>(`/orders/${encodeURIComponent(orderId.value)}`);
    await loadShippingPhotoPreviews();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单加载失败');
  } finally {
    loading.value = false;
  }
}

function clearShippingPhotoPreviews() {
  for (const url of Object.values(shippingPhotoPreviews.value)) {
    URL.revokeObjectURL(url);
  }
  shippingPhotoPreviews.value = {};
}

async function loadShippingPhotoPreviews() {
  clearShippingPhotoPreviews();
  if (!order.value?.shippingPhotoKeys?.length) return;
  const entries = await Promise.all(
    order.value.shippingPhotoKeys.map(async (photoKey) => {
      try {
        const blob = await api.download(
          `/storefront-admin/orders/${encodeURIComponent(order.value!.id)}/shipping-photos/${encodeURIComponent(photoKey)}`,
        );
        return [photoKey, URL.createObjectURL(blob)] as const;
      } catch {
        return null;
      }
    }),
  );
  shippingPhotoPreviews.value = Object.fromEntries(
    entries.filter((entry): entry is readonly [string, string] => entry !== null),
  );
}

function selectShippingPhotos(event: Event) {
  const input = event.target as HTMLInputElement;
  const selected = Array.from(input.files ?? []);
  if (selected.length > 5) {
    ElMessage.warning('一次最多上传 5 张发货照片');
  }
  clearSelectedShippingPhotoPreviews();
  shippingPhotos.value = selected.slice(0, 5);
  selectedShippingPhotoPreviews.value = shippingPhotos.value.map((file) => ({
    file,
    url: URL.createObjectURL(file),
  }));
}

function clearSelectedShippingPhotoPreviews() {
  for (const preview of selectedShippingPhotoPreviews.value) {
    URL.revokeObjectURL(preview.url);
  }
  selectedShippingPhotoPreviews.value = [];
}

function removeSelectedShippingPhoto(index: number) {
  const [removed] = selectedShippingPhotoPreviews.value.splice(index, 1);
  if (removed) URL.revokeObjectURL(removed.url);
  shippingPhotos.value.splice(index, 1);
  if (shippingPhotoInput.value && !shippingPhotos.value.length) {
    shippingPhotoInput.value.value = '';
  }
}

function openShippingPhotoPicker() {
  shippingPhotoInput.value?.click();
}

async function confirmOrder() {
  if (!order.value) return;
  try {
    await ElMessageBox.confirm(
      `确认已核对订单 ${order.value.orderNo} 的商品、金额与配送信息，并通知买家付款吗？`,
      '客服确认订单',
      {
        confirmButtonText: '确认并通知付款',
        cancelButtonText: '再检查一下',
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  actionLoading.value = true;
  try {
    order.value = await api.post<Order>(
      `/storefront-admin/orders/${order.value.id}/confirm`,
    );
    ElMessage.success('订单已确认，买家现在可以付款');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单确认失败');
  } finally {
    actionLoading.value = false;
  }
}

async function shipOrder() {
  if (!order.value) return;
  if (!shipForm.carrier.trim() || !shipForm.trackingNo.trim()) {
    ElMessage.warning('请填写物流公司和物流单号');
    return;
  }
  if (!shippingPhotos.value.length) {
    ElMessage.warning('请至少选择一张发货照片');
    return;
  }
  const form = new FormData();
  form.append('carrier', shipForm.carrier.trim());
  form.append('trackingNo', shipForm.trackingNo.trim());
  for (const photo of shippingPhotos.value) {
    form.append('photos', photo);
  }
  actionLoading.value = true;
  try {
    order.value = await api.upload<Order>(
      `/storefront-admin/orders/${order.value.id}/ship`,
      form,
    );
    shippingPhotos.value = [];
    clearSelectedShippingPhotoPreviews();
    if (shippingPhotoInput.value) shippingPhotoInput.value.value = '';
    await loadShippingPhotoPreviews();
    ElMessage.success('订单已发货');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '发货失败');
  } finally {
    actionLoading.value = false;
  }
}

async function completeOrder() {
  if (!order.value) return;
  actionLoading.value = true;
  try {
    order.value = await api.post<Order>(
      `/storefront-admin/orders/${order.value.id}/complete`,
    );
    ElMessage.success('订单已标记完成');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单完成操作失败');
  } finally {
    actionLoading.value = false;
  }
}

async function refundOrder() {
  if (!order.value) return;
  try {
    await ElMessageBox.confirm(
      `确定为订单 ${order.value.orderNo} 发起退款吗？退款结果以支付渠道返回为准。`,
      '订单退款',
      {
        confirmButtonText: '确认退款',
        cancelButtonText: '取消',
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  actionLoading.value = true;
  try {
    order.value = await api.post<Order>(
      `/storefront-admin/orders/${order.value.id}/refund`,
    );
    ElMessage.success('订单已退款');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '退款失败');
  } finally {
    actionLoading.value = false;
  }
}

watch(orderId, load);
onMounted(load);
onBeforeUnmount(() => {
  clearShippingPhotoPreviews();
  clearSelectedShippingPhotoPreviews();
});
</script>

<template>
  <div v-loading="loading">
    <div class="detail-back-row">
      <el-button
        text
        @click="router.push('/orders')"
      >
        ← 返回订单列表
      </el-button>
      <el-button
        :loading="loading"
        @click="load"
      >
        刷新
      </el-button>
    </div>

    <template v-if="order">
      <section class="page-heading detail-page-heading">
        <div>
          <p class="eyebrow">
            ORDER {{ order.orderNo }}
          </p>
          <h1>{{ order.customer?.name ?? order.customerName ?? '未匹配客户' }}</h1>
          <p>
            {{ order.currency }} {{ order.amount }} ·
            {{ new Date(order.placedAt).toLocaleString('zh-CN') }} ·
            来源 {{ order.source }}
          </p>
        </div>
        <div class="detail-heading-actions">
          <el-tag
            size="large"
            effect="light"
          >
            {{ orderStatusLabels[order.status] ?? order.status }}
          </el-tag>
        </div>
      </section>

      <div class="ticket-detail-grid">
        <div class="ticket-main-column">
          <el-card
            v-if="order.source === 'STOREFRONT'"
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>线上订单、支付与配送</strong>
                <el-tag
                  size="small"
                  effect="plain"
                >
                  {{ paymentStatusNames[order.payments?.[0]?.status ?? ''] ?? order.payments?.[0]?.status ?? '无支付记录' }}
                </el-tag>
              </div>
            </template>
            <dl class="order-detail-facts">
              <dt>商品小计</dt>
              <dd>{{ order.currency }} {{ order.subtotalAmount ?? order.amount }}</dd>
              <dt>运费</dt>
              <dd>{{ order.currency }} {{ order.shippingFee ?? 0 }}</dd>
              <dt>应付总额</dt>
              <dd>{{ order.currency }} {{ order.amount }}</dd>
              <dt>收货人</dt>
              <dd>{{ order.shippingName ?? order.customerName ?? '—' }} · {{ order.shippingPhone ?? order.customerPhone ?? '—' }}</dd>
              <dt>收货地址</dt>
              <dd>{{ order.shippingAddress ?? '—' }}</dd>
              <dt>物流公司</dt>
              <dd>{{ order.shippingCarrier ?? '—' }}</dd>
              <dt>物流单号</dt>
              <dd>{{ order.shippingTrackingNo ?? '—' }}</dd>
              <dt>发货时间</dt>
              <dd>{{ order.shippedAt ? new Date(order.shippedAt).toLocaleString('zh-CN') : '—' }}</dd>
              <dt>完成时间</dt>
              <dd>{{ order.completedAt ? new Date(order.completedAt).toLocaleString('zh-CN') : '—' }}</dd>
            </dl>
            <div
              v-if="order.payments?.length"
              class="commerce-payment-list"
            >
              <div
                v-for="payment in order.payments"
                :key="payment.id"
                class="commerce-payment-row"
              >
                <span>{{ payment.provider }} · {{ paymentStatusNames[payment.status] ?? payment.status }}</span>
                <span>{{ payment.currency }} {{ payment.amount }}</span>
                <small>
                  {{ new Date(payment.createdAt).toLocaleString('zh-CN') }}
                  <template v-if="payment.paidAt"> · 支付于 {{ new Date(payment.paidAt).toLocaleString('zh-CN') }}</template>
                  <template v-if="payment.failureReason"> · {{ payment.failureReason }}</template>
                </small>
              </div>
            </div>
            <div
              v-if="order.shippingPhotoKeys?.length"
              class="shipping-photo-grid"
            >
              <el-image
                v-for="(photoKey, index) in order.shippingPhotoKeys"
                v-show="shippingPhotoPreviews[photoKey]"
                :key="photoKey"
                :src="shippingPhotoPreviews[photoKey]"
                :alt="`发货照片 ${index + 1}`"
                :preview-src-list="Object.values(shippingPhotoPreviews)"
                :initial-index="Object.keys(shippingPhotoPreviews).indexOf(photoKey)"
                :preview-teleported="true"
                fit="cover"
              />
            </div>
            <template
              v-if="
                ['ADMIN', 'AGENT'].includes(auth.user?.role ?? '') &&
                  order.status === 'PENDING_CONFIRMATION'
              "
            >
              <el-divider />
              <el-alert
                title="确认后，买家才能在 H5 订单中付款。"
                type="info"
                :closable="false"
                show-icon
              />
              <el-button
                class="confirm-order-button"
                type="primary"
                :loading="actionLoading"
                @click="confirmOrder"
              >
                确认订单并通知付款
              </el-button>
            </template>
            <template
              v-if="['ADMIN', 'AGENT'].includes(auth.user?.role ?? '')"
            >
              <el-divider />
              <div
                v-if="order.status === 'PAID'"
                class="ticket-pick-row"
              >
                <el-input
                  :model-value="order.orderNo"
                  readonly
                  aria-label="当前发货订单号"
                />
                <el-input
                  v-model.trim="shipForm.carrier"
                  placeholder="物流公司，例如：顺丰"
                  maxlength="60"
                />
                <el-input
                  v-model.trim="shipForm.trackingNo"
                  placeholder="物流单号"
                  maxlength="80"
                />
                <input
                  ref="shippingPhotoInput"
                  class="shipping-photo-file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  multiple
                  aria-label="上传发货照片"
                  @change="selectShippingPhotos"
                >
                <el-button
                  @click="openShippingPhotoPicker"
                >
                  选择发货照片
                </el-button>
                <span
                  v-if="shippingPhotos.length"
                  class="shipping-photo-count"
                >
                  已选择 {{ shippingPhotos.length }} 张
                </span>
                <div
                  v-if="selectedShippingPhotoPreviews.length"
                  class="shipping-photo-preview-grid"
                >
                  <figure
                    v-for="(preview, index) in selectedShippingPhotoPreviews"
                    :key="`${preview.file.name}-${preview.file.lastModified}`"
                    class="shipping-photo-preview"
                  >
                    <el-image
                      :src="preview.url"
                      :alt="`待上传发货照片 ${preview.file.name}`"
                      :preview-src-list="selectedShippingPhotoPreviews.map((item) => item.url)"
                      :initial-index="index"
                      :preview-teleported="true"
                      fit="cover"
                    />
                    <figcaption>{{ preview.file.name }}</figcaption>
                    <el-button
                      class="shipping-photo-remove"
                      circle
                      size="small"
                      aria-label="移除发货照片"
                      @click="removeSelectedShippingPhoto(index)"
                    >
                      ×
                    </el-button>
                  </figure>
                </div>
                <el-button
                  type="primary"
                  :loading="actionLoading"
                  :disabled="
                    !shipForm.carrier ||
                      !shipForm.trackingNo ||
                      !shippingPhotos.length
                  "
                  @click="shipOrder"
                >
                  发货
                </el-button>
              </div>
            </template>
            <template v-if="auth.user?.role === 'ADMIN'">
              <el-divider />
              <div
                v-if="['PAID', 'SHIPPED', 'COMPLETED'].includes(order.status)"
                class="ticket-pick-row commerce-order-actions"
              >
                <el-button
                  v-if="order.status === 'SHIPPED'"
                  type="success"
                  :loading="actionLoading"
                  @click="completeOrder"
                >
                  标记完成
                </el-button>
                <el-button
                  type="danger"
                  plain
                  :loading="actionLoading"
                  @click="refundOrder"
                >
                  发起退款
                </el-button>
              </div>
            </template>
          </el-card>

          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>商品明细</strong>
                <span>{{ order.items?.length ?? 0 }} 项</span>
              </div>
            </template>
            <el-table
              :data="order.items ?? []"
              empty-text="没有商品明细"
            >
              <el-table-column
                prop="sku"
                label="SKU"
                min-width="110"
              />
              <el-table-column
                prop="title"
                label="商品"
                min-width="180"
              />
              <el-table-column
                prop="quantity"
                label="数量"
                width="80"
              />
              <el-table-column
                label="单价"
                width="120"
              >
                <template #default="{ row }">
                  {{ order.currency }} {{ row.unitAmount }}
                </template>
              </el-table-column>
            </el-table>
          </el-card>

          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>关联工单</strong>
                <span>{{ order.tickets?.length ?? 0 }} 条</span>
              </div>
            </template>
            <div
              v-for="ticket in order.tickets ?? []"
              :key="ticket.id"
              class="related-row"
              @click="router.push(`/tickets/${ticket.id}`)"
            >
              <span class="ticket-number">{{ ticket.ticketNo }}</span>
              <span>{{ ticket.subject }}</span>
              <span class="muted">{{ ticket.status }}</span>
            </div>
            <el-empty
              v-if="!order.tickets?.length"
              :image-size="44"
              description="暂无关联工单"
            />
          </el-card>

          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>售后记录</strong>
                <span>{{ order.afterSales?.length ?? 0 }} 条</span>
              </div>
            </template>
            <el-table
              :data="order.afterSales ?? []"
              empty-text="暂无售后记录"
            >
              <el-table-column
                label="类型"
                width="90"
              >
                <template #default="{ row }">
                  {{ afterSaleTypeLabels[row.type] ?? row.type }}
                </template>
              </el-table-column>
              <el-table-column
                label="状态"
                width="130"
              >
                <template #default="{ row }">
                  {{ afterSaleStatusLabels[row.status] ?? row.status }}
                </template>
              </el-table-column>
              <el-table-column
                prop="reason"
                label="原因"
                min-width="180"
                show-overflow-tooltip
              />
              <el-table-column
                label="外部单号"
                min-width="130"
              >
                <template #default="{ row }">
                  {{ row.externalRef ?? '—' }}
                </template>
              </el-table-column>
              <el-table-column
                label="创建时间"
                min-width="160"
              >
                <template #default="{ row }">
                  {{ new Date(row.createdAt).toLocaleString('zh-CN') }}
                </template>
              </el-table-column>
            </el-table>
          </el-card>
        </div>

        <aside class="ticket-side-column">
          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <strong>订单信息</strong>
            </template>
            <dl class="order-detail-facts">
              <dt>订单号</dt><dd>{{ order.orderNo }}</dd>
              <dt>外部 ID</dt><dd>{{ order.externalOrderId ?? '—' }}</dd>
              <dt>客户</dt>
              <dd>
                <el-button
                  v-if="order.customer"
                  link
                  type="primary"
                  @click="router.push(`/customers/${order.customer.id}`)"
                >
                  {{ order.customer.name }}
                </el-button>
                <span v-else>{{ order.customerName ?? '未匹配' }}</span>
              </dd>
              <dt>手机号</dt><dd>{{ order.customer?.phone ?? order.customerPhone ?? '—' }}</dd>
              <dt>物流</dt><dd>{{ order.logisticsSummary ?? '—' }}</dd>
              <dt>同步时间</dt>
              <dd>
                {{ order.lastSyncedAt ? new Date(order.lastSyncedAt).toLocaleString('zh-CN') : '手动录入' }}
              </dd>
            </dl>
          </el-card>
        </aside>
      </div>
    </template>
  </div>
</template>
