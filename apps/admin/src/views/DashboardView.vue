<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api/http';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  orderStatusLabels,
} from '../labels';

interface DashboardSummary {
  total: number;
  byStatus: Record<string, number>;
  byPriority: Record<string, number>;
  sla: {
    averageFirstResponseMinutes: number | null;
    averageResolutionMinutes: number | null;
    overdueOpenCount: number;
    resolvedWithinSlaPercent: number | null;
  };
  orders: {
    total: number;
    totalAmount: string | number | null;
    last7Days: number;
    byStatus: Record<string, number>;
  };
  customers: { total: number };
  afterSales: {
    total: number;
    byStatus: Record<string, number>;
    byType: Record<string, number>;
  };
  followUps: {
    pending: number;
    overdue: number;
    completed: number;
  };
}

const summary = ref<DashboardSummary | null>(null);
const loading = ref(false);
const statusNames: Record<string, string> = {
  OPEN: '待分配',
  ASSIGNED: '已分配',
  IN_PROGRESS: '处理中',
  WAITING_CUSTOMER: '待客户补充',
  RESOLVED: '已解决',
  CLOSED: '已关闭',
};
const priorityNames: Record<string, string> = {
  LOW: '低',
  NORMAL: '普通',
  HIGH: '高',
  URGENT: '紧急',
};

async function load() {
  loading.value = true;
  try {
    summary.value = await api.get<DashboardSummary>('/dashboard/summary');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '看板加载失败');
  } finally {
    loading.value = false;
  }
}

function duration(minutes: number | null) {
  if (minutes === null) return '—';
  if (minutes < 60) return `${minutes} 分钟`;
  const hours = Math.floor(minutes / 60);
  const remain = minutes % 60;
  return remain ? `${hours} 小时 ${remain} 分` : `${hours} 小时`;
}

onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        OVERVIEW
      </p>
      <h1>运营看板</h1>
      <p>查看本租户工单处理与服务时效概况</p>
    </div>
    <el-button
      :loading="loading"
      @click="load"
    >
      刷新数据
    </el-button>
  </section>

  <div
    v-loading="loading"
    class="dashboard-content"
  >
    <div class="metric-grid">
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon blue">▤</span>
        <span class="metric-label">工单总量</span>
        <strong>{{ summary?.total ?? '—' }}</strong>
        <small>当前租户累计工单</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon amber">◷</span>
        <span class="metric-label">待处理超时</span>
        <strong>{{ summary?.sla.overdueOpenCount ?? '—' }}</strong>
        <small>未解决且超过 SLA 时限</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon green">↗</span>
        <span class="metric-label">平均首响</span>
        <strong>{{ duration(summary?.sla.averageFirstResponseMinutes ?? null) }}</strong>
        <small>工单创建至首次公开回复</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon purple">✓</span>
        <span class="metric-label">SLA 内解决率</span>
        <strong>
          {{ summary?.sla.resolvedWithinSlaPercent == null ? '—' : `${summary.sla.resolvedWithinSlaPercent}%` }}
        </strong>
        <small>已解决工单中按时解决的比例</small>
      </el-card>
    </div>

    <div class="dashboard-grid">
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>工单状态</strong><span>按当前状态统计</span>
          </div>
        </template>
        <div
          v-for="(count, status) in summary?.byStatus"
          :key="status"
          class="bar-row"
        >
          <span>{{ statusNames[status] ?? status }}</span>
          <div class="bar-track">
            <div
              class="bar-fill"
              :style="{ width: `${summary?.total ? Math.max(4, (count / summary.total) * 100) : 0}%` }"
            />
          </div>
          <b>{{ count }}</b>
        </div>
      </el-card>
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>优先级分布</strong><span>按工单优先级统计</span>
          </div>
        </template>
        <div
          v-for="(count, priority) in summary?.byPriority"
          :key="priority"
          class="priority-row"
        >
          <span
            class="priority-dot"
            :class="`priority-${priority.toLowerCase()}`"
          />
          <span>{{ priorityNames[priority] ?? priority }}</span>
          <b>{{ count }}</b>
        </div>
        <el-divider />
        <div class="sla-summary">
          <span>平均解决时长</span>
          <strong>{{ duration(summary?.sla.averageResolutionMinutes ?? null) }}</strong>
        </div>
      </el-card>
    </div>

    <div class="metric-grid mt-4">
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon blue">▥</span>
        <span class="metric-label">同步订单</span>
        <strong>{{ summary?.orders.total ?? '—' }}</strong>
        <small>近 7 天下单 {{ summary?.orders.last7Days ?? 0 }} 笔</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon green">¥</span>
        <span class="metric-label">订单金额</span>
        <strong>{{ summary?.orders.totalAmount ?? 0 }}</strong>
        <small>本租户同步订单累计金额</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon purple">◉</span>
        <span class="metric-label">客户总数</span>
        <strong>{{ summary?.customers.total ?? '—' }}</strong>
        <small>已注册消费者账号</small>
      </el-card>
      <el-card
        class="metric-card"
        shadow="never"
      >
        <span class="metric-icon amber">✓</span>
        <span class="metric-label">待人工回访</span>
        <strong>{{ summary?.followUps.pending ?? '—' }}</strong>
        <small>已逾期 {{ summary?.followUps.overdue ?? 0 }} 条 · 已完成 {{ summary?.followUps.completed ?? 0 }} 条</small>
      </el-card>
    </div>

    <div class="dashboard-grid">
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>售后处理状态</strong><span>退货 / 退款 / 换货等记录</span>
          </div>
        </template>
        <div
          v-for="(count, status) in summary?.afterSales.byStatus"
          :key="status"
          class="bar-row"
        >
          <span>{{ afterSaleStatusLabels[status] ?? status }}</span>
          <div class="bar-track">
            <div
              class="bar-fill"
              :style="{ width: `${summary?.afterSales.total ? Math.max(4, (count / summary.afterSales.total) * 100) : 0}%` }"
            />
          </div>
          <b>{{ count }}</b>
        </div>
      </el-card>
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>售后类型分布</strong><span>共 {{ summary?.afterSales.total ?? 0 }} 条</span>
          </div>
        </template>
        <div
          v-for="(count, type) in summary?.afterSales.byType"
          :key="type"
          class="priority-row"
        >
          <span>{{ afterSaleTypeLabels[type] ?? type }}</span>
          <b>{{ count }}</b>
        </div>
      </el-card>
    </div>

    <div class="dashboard-grid">
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>订单状态</strong><span>订单中心同步数据</span>
          </div>
        </template>
        <div
          v-for="(count, status) in summary?.orders.byStatus"
          :key="status"
          class="bar-row"
        >
          <span>{{ orderStatusLabels[status] ?? status }}</span>
          <div class="bar-track">
            <div
              class="bar-fill"
              :style="{ width: `${summary?.orders.total ? Math.max(4, (count / summary.orders.total) * 100) : 0}%` }"
            />
          </div>
          <b>{{ count }}</b>
        </div>
      </el-card>
      <el-card
        class="panel-card"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>工单优先级</strong><span>按优先级统计</span>
          </div>
        </template>
        <div
          v-for="(count, priority) in summary?.byPriority"
          :key="priority"
          class="priority-row"
        >
          <span
            class="priority-dot"
            :class="`priority-${String(priority).toLowerCase()}`"
          />
          <span>{{ priorityNames[priority] ?? priority }}</span>
          <b>{{ count }}</b>
        </div>
      </el-card>
    </div>
  </div>
</template>
