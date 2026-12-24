<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, type Order, type Page } from '../api/http';
import { orderStatusLabels } from '../labels';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();
const rows = ref<Order[]>([]);
const loading = ref(false);
const confirmingOrderId = ref<string | null>(null);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({ keyword: '', status: '', source: '' });

const statusOptions = Object.entries(orderStatusLabels).map(([value, label]) => ({
  value,
  label,
}));

async function load() {
  loading.value = true;
  try {
    const query = new URLSearchParams({
      page: String(pagination.page),
      pageSize: String(pagination.pageSize),
    });
    for (const [key, value] of Object.entries(filters)) {
      if (value) query.set(key, value);
    }
    const response = await api.get<Page<Order>>(`/orders?${query}`);
    rows.value = response.items;
    Object.assign(pagination, response.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单加载失败');
  } finally {
    loading.value = false;
  }
}

function search() {
  pagination.page = 1;
  void load();
}

function reset() {
  filters.keyword = '';
  filters.status = '';
  filters.source = '';
  search();
}

async function confirmOrder(order: Order) {
  try {
    await ElMessageBox.confirm(
      `确认已核对订单 ${order.orderNo} 的商品、金额与配送信息，并通知买家付款吗？`,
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

  confirmingOrderId.value = order.id;
  try {
    await api.post(
      `/storefront-admin/orders/${encodeURIComponent(order.id)}/confirm`,
    );
    ElMessage.success('订单已确认，买家现在可以付款');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单确认失败');
  } finally {
    confirmingOrderId.value = null;
  }
}

watch(() => pagination.page, load);
onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        ORDERS
      </p>
      <h1>订单中心</h1>
      <p>查看 ERP 同步及品牌商城线上订单与买家信息</p>
    </div>
    <el-button
      :loading="loading"
      @click="load"
    >
      刷新
    </el-button>
  </section>

  <el-card
    class="filter-card"
    shadow="never"
  >
    <div class="filter-row">
      <el-input
        v-model.trim="filters.keyword"
        placeholder="订单号 / 客户 / 手机号"
        clearable
        @keyup.enter="search"
      />
      <el-select
        v-model="filters.status"
        placeholder="全部状态"
        clearable
        @change="search"
      >
        <el-option
          v-for="item in statusOptions"
          :key="item.value"
          :label="item.label"
          :value="item.value"
        />
      </el-select>
      <el-input
        v-model.trim="filters.source"
        placeholder="来源（MOCK / HTTP / STOREFRONT / MANUAL）"
        clearable
        @keyup.enter="search"
      />
      <el-button
        type="primary"
        @click="search"
      >
        查询
      </el-button>
      <el-button @click="reset">
        重置
      </el-button>
    </div>
  </el-card>

  <el-card
    class="table-card"
    shadow="never"
  >
    <el-table
      v-loading="loading"
      :data="rows"
      row-key="id"
      empty-text="暂无订单；可先在 ERP 连接中同步，或等待消费者在品牌商城下单"
      @row-click="(row: Order) => router.push(`/orders/${row.id}`)"
    >
      <el-table-column
        prop="orderNo"
        label="订单号"
        min-width="180"
      >
        <template #default="{ row }">
          <span class="ticket-number">{{ row.orderNo }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="客户"
        min-width="150"
      >
        <template #default="{ row }">
          {{ row.customer?.name ?? row.customerName ?? '未匹配客户' }}
        </template>
      </el-table-column>
      <el-table-column
        label="手机号"
        min-width="140"
      >
        <template #default="{ row }">
          {{ row.customer?.phone ?? row.customerPhone ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="金额"
        width="120"
      >
        <template #default="{ row }">
          {{ row.currency }} {{ row.amount }}
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="120"
      >
        <template #default="{ row }">
          <el-tag effect="light">
            {{ orderStatusLabels[row.status] ?? row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="来源"
        width="90"
      >
        <template #default="{ row }">
          {{ row.source }}
        </template>
      </el-table-column>
      <el-table-column
        label="下单时间"
        min-width="170"
      >
        <template #default="{ row }">
          {{ new Date(row.placedAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
      <el-table-column
        label=""
        :width="['ADMIN', 'AGENT'].includes(auth.user?.role ?? '') ? 270 : 80"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            v-if="
              ['ADMIN', 'AGENT'].includes(auth.user?.role ?? '') &&
                row.source === 'STOREFRONT' &&
                row.status === 'PENDING_CONFIRMATION'
            "
            link
            type="primary"
            :loading="confirmingOrderId === row.id"
            @click.stop="confirmOrder(row)"
          >
            确认并通知付款
          </el-button>
          <el-button
            v-if="
              ['ADMIN', 'AGENT'].includes(auth.user?.role ?? '') &&
                row.source === 'STOREFRONT' &&
                row.status === 'PAID'
            "
            link
            type="primary"
            @click.stop="router.push(`/orders/${row.id}`)"
          >
            发货
          </el-button>
          <el-button
            link
            type="primary"
            @click.stop="router.push(`/orders/${row.id}`)"
          >
            查看 →
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-row">
      <span>共 {{ pagination.total }} 条订单</span>
      <el-pagination
        v-model:current-page="pagination.page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
        layout="prev, pager, next"
        background
      />
    </div>
  </el-card>
</template>
