<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import {
  api,
  type CustomerSummary,
  type Order,
  type Page,
  type Ticket,
} from '../api/http';
import { orderStatusLabels } from '../labels';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();
const rows = ref<Ticket[]>([]);
const loading = ref(false);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({ status: '', priority: '', assigneeId: '' });
const createVisible = ref(false);
const saving = ref(false);
const customerOptions = ref<CustomerSummary[]>([]);
const orderOptions = ref<Order[]>([]);
const createForm = reactive({
  subject: '',
  description: '',
  customerId: '',
  orderId: '',
  priority: 'NORMAL',
});

const statusOptions = [
  { value: 'OPEN', label: '待分配' },
  { value: 'ASSIGNED', label: '已分配' },
  { value: 'IN_PROGRESS', label: '处理中' },
  { value: 'WAITING_CUSTOMER', label: '待客户补充' },
  { value: 'RESOLVED', label: '已解决' },
  { value: 'CLOSED', label: '已关闭' },
];
const priorityOptions = [
  { value: 'LOW', label: '低' },
  { value: 'NORMAL', label: '普通' },
  { value: 'HIGH', label: '高' },
  { value: 'URGENT', label: '紧急' },
];

function statusLabel(status: string) {
  return statusOptions.find((option) => option.value === status)?.label ?? status;
}

function priorityLabel(priority: string) {
  return priorityOptions.find((option) => option.value === priority)?.label ?? priority;
}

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
    const response = await api.get<Page<Ticket>>(`/tickets?${query}`);
    rows.value = response.items;
    Object.assign(pagination, response.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '工单加载失败');
  } finally {
    loading.value = false;
  }
}

function reset() {
  filters.status = '';
  filters.priority = '';
  filters.assigneeId = '';
  pagination.page = 1;
  void load();
}

function openTicket(ticket: Ticket) {
  void router.push(`/tickets/${ticket.id}`);
}

async function openCreate() {
  createForm.subject = '';
  createForm.description = '';
  createForm.customerId = '';
  createForm.orderId = '';
  createForm.priority = 'NORMAL';
  orderOptions.value = [];
  createVisible.value = true;
  try {
    const response = await api.get<Page<CustomerSummary>>('/customers?pageSize=100');
    customerOptions.value = response.items;
  } catch {
    customerOptions.value = [];
  }
}

watch(
  () => createForm.customerId,
  async (customerId) => {
    createForm.orderId = '';
    if (!customerId) {
      orderOptions.value = [];
      return;
    }
    try {
      const response = await api.get<Page<Order>>(
        `/orders?customerId=${encodeURIComponent(customerId)}&pageSize=100`,
      );
      orderOptions.value = response.items;
    } catch {
      orderOptions.value = [];
    }
  },
);

async function createTicket() {
  if (!createForm.subject.trim() || !createForm.description.trim()) {
    ElMessage.warning('请填写工单主题和问题描述');
    return;
  }
  if (!createForm.customerId && !createForm.orderId) {
    ElMessage.warning('请选择客户或关联订单');
    return;
  }
  saving.value = true;
  try {
    const ticket = await api.post<Ticket>('/tickets', {
      subject: createForm.subject.trim(),
      description: createForm.description.trim(),
      ...(createForm.customerId ? { customerId: createForm.customerId } : {}),
      ...(createForm.orderId ? { orderId: createForm.orderId } : {}),
      priority: createForm.priority,
    });
    createVisible.value = false;
    ElMessage.success('工单已创建');
    await router.push(`/tickets/${ticket.id}`);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '工单创建失败');
  } finally {
    saving.value = false;
  }
}

watch(() => pagination.page, load);
onMounted(load);
</script>

<template>
  <div class="ticket-list-page">
    <section class="page-heading">
      <div>
        <p class="eyebrow">
          SUPPORT QUEUE
        </p>
        <h1>售后工单</h1>
        <p>筛选、分配并跟进客户售后申请</p>
      </div>
      <div class="heading-actions">
        <el-button
          type="primary"
          @click="openCreate"
        >
          新建工单
        </el-button>
        <el-button
          :loading="loading"
          @click="load"
        >
          刷新
        </el-button>
      </div>
    </section>

    <el-card
      class="filter-card"
      shadow="never"
    >
      <div class="filter-row">
        <el-select
          v-model="filters.status"
          placeholder="全部状态"
          clearable
          @change="pagination.page = 1; load()"
        >
          <el-option
            v-for="item in statusOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        <el-select
          v-model="filters.priority"
          placeholder="全部优先级"
          clearable
          @change="pagination.page = 1; load()"
        >
          <el-option
            v-for="item in priorityOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        <el-input
          v-if="auth.user?.role === 'ADMIN'"
          v-model.trim="filters.assigneeId"
          placeholder="按客服 ID 筛选"
          clearable
          @keyup.enter="pagination.page = 1; load()"
        />
        <el-button
          type="primary"
          @click="pagination.page = 1; load()"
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
        table-layout="fixed"
        empty-text="暂无符合条件的工单"
        @row-click="openTicket"
      >
        <el-table-column
          prop="ticketNo"
          label="工单编号"
          min-width="140"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            <span class="ticket-number">{{ row.ticketNo }}</span>
          </template>
        </el-table-column>
        <el-table-column
          prop="subject"
          label="主题"
          min-width="140"
          show-overflow-tooltip
        />
        <el-table-column
          label="消费者"
          min-width="90"
        >
          <template #default="{ row }">
            <span>{{ row.customer?.name ?? '—' }}</span>
          </template>
        </el-table-column>
        <el-table-column
          label="状态"
          width="85"
        >
          <template #default="{ row }">
            <el-tag
              :type="row.status === 'OPEN' ? 'warning' : row.status === 'RESOLVED' ? 'success' : 'info'"
              effect="light"
            >
              {{ statusLabel(row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column
          label="优先级"
          width="70"
          class-name="ticket-priority-column"
          label-class-name="ticket-priority-column"
        >
          <template #default="{ row }">
            {{ priorityLabel(row.priority) }}
          </template>
        </el-table-column>
        <el-table-column
          label="处理客服"
          min-width="100"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            {{ row.assignee?.email ?? '待分配' }}
          </template>
        </el-table-column>
        <el-table-column
          label="创建时间"
          width="120"
          class-name="ticket-created-column"
          label-class-name="ticket-created-column"
          show-overflow-tooltip
        >
          <template #default="{ row }">
            {{ new Date(row.createdAt).toLocaleString('zh-CN') }}
          </template>
        </el-table-column>
        <el-table-column
          label=""
          width="60"
          align="right"
        >
          <template #default>
            <el-button
              link
              type="primary"
            >
              查看 →
            </el-button>
          </template>
        </el-table-column>
      </el-table>
      <div class="pagination-row">
        <span>共 {{ pagination.total }} 条工单</span>
        <el-pagination
          v-model:current-page="pagination.page"
          :page-size="pagination.pageSize"
          :total="pagination.total"
          layout="prev, pager, next"
          background
        />
      </div>
    </el-card>
  </div>

  <el-dialog
    v-model="createVisible"
    title="新建售后工单"
    width="560px"
  >
    <el-form label-width="88px">
      <el-form-item label="客户">
        <el-select
          v-model="createForm.customerId"
          filterable
          clearable
          placeholder="选择客户"
          style="width: 100%"
        >
          <el-option
            v-for="customer in customerOptions"
            :key="customer.id"
            :label="`${customer.name} · ${customer.phone ?? '无手机号'}`"
            :value="customer.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="关联订单">
        <el-select
          v-model="createForm.orderId"
          clearable
          :disabled="!createForm.customerId"
          placeholder="选择该客户名下订单（可不选）"
          style="width: 100%"
        >
          <el-option
            v-for="order in orderOptions"
            :key="order.id"
            :label="`${order.orderNo} · ${orderStatusLabels[order.status] ?? order.status}`"
            :value="order.id"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="优先级">
        <el-select
          v-model="createForm.priority"
          style="width: 100%"
        >
          <el-option
            v-for="item in priorityOptions"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
      </el-form-item>
      <el-form-item label="主题">
        <el-input
          v-model.trim="createForm.subject"
          maxlength="120"
          placeholder="例如：客户来电反馈商品破损"
        />
      </el-form-item>
      <el-form-item label="问题描述">
        <el-input
          v-model.trim="createForm.description"
          type="textarea"
          :rows="4"
          maxlength="5000"
          placeholder="记录客户诉求与已知情况"
        />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="createVisible = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="saving"
        @click="createTicket"
      >
        创建工单
      </el-button>
    </template>
  </el-dialog>
</template>
