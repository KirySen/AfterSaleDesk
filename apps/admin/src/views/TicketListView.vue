<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, type Page, type Ticket } from '../api/http';
import { useAuthStore } from '../stores/auth';

const router = useRouter();
const auth = useAuthStore();
const rows = ref<Ticket[]>([]);
const loading = ref(false);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const filters = reactive({ status: '', priority: '', assigneeId: '' });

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

watch(() => pagination.page, load);
onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        SUPPORT QUEUE
      </p>
      <h1>售后工单</h1>
      <p>筛选、分配并跟进客户售后申请</p>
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
      empty-text="暂无符合条件的工单"
      @row-click="openTicket"
    >
      <el-table-column
        prop="ticketNo"
        label="工单编号"
        min-width="190"
      >
        <template #default="{ row }">
          <span class="ticket-number">{{ row.ticketNo }}</span>
        </template>
      </el-table-column>
      <el-table-column
        prop="subject"
        label="主题"
        min-width="190"
        show-overflow-tooltip
      />
      <el-table-column
        label="消费者"
        min-width="150"
      >
        <template #default="{ row }">
          <span>{{ row.customer?.name ?? '—' }}</span>
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="130"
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
        width="100"
      >
        <template #default="{ row }">
          {{ priorityLabel(row.priority) }}
        </template>
      </el-table-column>
      <el-table-column
        label="处理客服"
        min-width="160"
      >
        <template #default="{ row }">
          {{ row.assignee?.email ?? '待分配' }}
        </template>
      </el-table-column>
      <el-table-column
        label="创建时间"
        min-width="170"
      >
        <template #default="{ row }">
          {{ new Date(row.createdAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
      <el-table-column
        label=""
        width="90"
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
</template>
