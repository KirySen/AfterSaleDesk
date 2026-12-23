<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, type Order } from '../api/http';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  orderStatusLabels,
} from '../labels';

const route = useRoute();
const router = useRouter();
const order = ref<Order | null>(null);
const loading = ref(false);
const orderId = computed(() => String(route.params.id));

async function load() {
  loading.value = true;
  try {
    order.value = await api.get<Order>(`/orders/${encodeURIComponent(orderId.value)}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单加载失败');
  } finally {
    loading.value = false;
  }
}

watch(orderId, load);
onMounted(load);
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
            <dl class="detail-facts">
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
