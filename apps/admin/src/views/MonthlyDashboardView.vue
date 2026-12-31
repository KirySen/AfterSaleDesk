<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api/http';
import { afterSaleStatusLabels, afterSaleTypeLabels } from '../labels';

interface MonthlyBucket {
  month: string;
  orderCount: number;
  paidCount: number;
  completedCount: number;
  refundedCount: number;
  grossRevenue: number;
  refundAmount: number;
  netRevenue: number;
  ticketCount: number;
  afterSaleCount: number;
}

interface MonthlyReport {
  month: string;
  series: MonthlyBucket[];
  current: MonthlyBucket & {
    afterSaleByStatus: Record<string, number>;
    afterSaleByType: Record<string, number>;
  };
  currency: string;
  revenueBasis: string;
}

const month = ref(currentMonth());
const report = ref<MonthlyReport | null>(null);
const loading = ref(false);

const maxOrders = computed(() =>
  Math.max(1, ...(report.value?.series.map((item) => item.orderCount) ?? [])),
);
const maxRevenue = computed(() =>
  Math.max(
    1,
    ...(report.value?.series.flatMap((item) => [
      item.grossRevenue,
      item.netRevenue,
    ]) ?? []),
  ),
);
const currencyLabel = computed(() =>
  report.value?.currency === 'MIXED' ? '多币种' : report.value?.currency ?? 'CNY',
);

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function money(value: number) {
  return new Intl.NumberFormat('zh-CN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

function monthLabel(value: string) {
  return `${Number(value.slice(5))}月`;
}

function barHeight(value: number, max: number) {
  return `${value > 0 ? Math.max(4, (value / max) * 100) : 0}%`;
}

async function load() {
  loading.value = true;
  try {
    report.value = await api.get<MonthlyReport>(
      `/dashboard/monthly?month=${encodeURIComponent(month.value)}`,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '月度报表加载失败');
  } finally {
    loading.value = false;
  }
}

onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        SALES OVERVIEW
      </p>
      <h1>运营看板</h1>
      <p>按月查看订单成交、退款、营业额和售后申请情况</p>
    </div>
    <div class="dashboard-actions">
      <el-date-picker
        v-model="month"
        type="month"
        value-format="YYYY-MM"
        format="YYYY年M月"
        placeholder="选择月份"
        :clearable="false"
        @change="load"
      />
      <el-button
        :loading="loading"
        @click="load"
      >
        刷新数据
      </el-button>
    </div>
  </section>

  <div
    v-loading="loading"
    class="dashboard-content monthly-dashboard"
  >
    <template v-if="report">
      <section class="dashboard-section">
        <div class="dashboard-section-heading">
          <div>
            <h2>{{ month.slice(0, 4) }}年{{ Number(month.slice(5)) }}月经营概况</h2>
            <p>订单按下单月份归属；成交包含已付款、履约中、已完成及已退款订单</p>
          </div>
        </div>

        <div class="metric-grid">
          <el-card
            class="metric-card"
            shadow="never"
          >
            <span class="metric-icon blue">▥</span>
            <span class="metric-label">订单总数</span>
            <strong>{{ report.current.orderCount }}</strong>
            <small>本月新下单</small>
          </el-card>
          <el-card
            class="metric-card"
            shadow="never"
          >
            <span class="metric-icon green">↗</span>
            <span class="metric-label">成交订单</span>
            <strong>{{ report.current.paidCount }}</strong>
            <small>已付款订单（含后续退款）</small>
          </el-card>
          <el-card
            class="metric-card"
            shadow="never"
          >
            <span class="metric-icon purple">✓</span>
            <span class="metric-label">已完成订单</span>
            <strong>{{ report.current.completedCount }}</strong>
            <small>订单状态为已完成</small>
          </el-card>
          <el-card
            class="metric-card"
            shadow="never"
          >
            <span class="metric-icon amber">↩</span>
            <span class="metric-label">退款订单</span>
            <strong>{{ report.current.refundedCount }}</strong>
            <small>订单状态为已退款</small>
          </el-card>
        </div>
      </section>

      <section class="revenue-overview">
        <div class="revenue-main">
          <span>净营业额 <small>{{ currencyLabel }}</small></span>
          <strong>{{ money(report.current.netRevenue) }}</strong>
          <p>成交金额 {{ money(report.current.grossRevenue) }} − 退款金额 {{ money(report.current.refundAmount) }}</p>
        </div>
        <div class="revenue-detail">
          <span>成交金额</span>
          <strong>{{ currencyLabel }} {{ money(report.current.grossRevenue) }}</strong>
        </div>
        <div class="revenue-detail refund">
          <span>退款金额</span>
          <strong>− {{ currencyLabel }} {{ money(report.current.refundAmount) }}</strong>
        </div>
        <div class="revenue-profit">
          <span>利润</span>
          <strong>待补成本</strong>
          <small>净利润 = 净营业额 − 商品成本 − 其他经营费用</small>
        </div>
      </section>

      <section class="dashboard-grid monthly-chart-grid">
        <el-card
          class="panel-card chart-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>每月订单量</strong>
              <span>最近 12 个月 · {{ month }} 结束</span>
            </div>
          </template>
          <div class="monthly-bars">
            <div
              v-for="item in report.series"
              :key="item.month"
              class="monthly-bar-column"
              :class="{ selected: item.month === report.month }"
              :title="`${item.month}：${item.orderCount} 单`"
            >
              <strong>{{ item.orderCount }}</strong>
              <div class="monthly-bar-area">
                <div
                  class="monthly-bar orders-bar"
                  :style="{ height: barHeight(item.orderCount, maxOrders) }"
                />
              </div>
              <span>{{ monthLabel(item.month) }}</span>
            </div>
          </div>
        </el-card>

        <el-card
          class="panel-card chart-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>每月营业额</strong>
              <span>{{ currencyLabel }} · 成交金额 / 净营业额</span>
            </div>
          </template>
          <div class="chart-legend">
            <span><i class="legend-dot gross-dot" />成交金额</span>
            <span><i class="legend-dot net-dot" />净营业额</span>
          </div>
          <div class="monthly-bars revenue-bars">
            <div
              v-for="item in report.series"
              :key="item.month"
              class="monthly-bar-column"
              :class="{ selected: item.month === report.month }"
              :title="`${item.month}：成交 ${money(item.grossRevenue)}，净营业额 ${money(item.netRevenue)}`"
            >
              <div class="monthly-bar-area grouped-bars">
                <div
                  class="monthly-bar gross-bar"
                  :style="{ height: barHeight(item.grossRevenue, maxRevenue) }"
                />
                <div
                  class="monthly-bar net-bar"
                  :style="{ height: barHeight(item.netRevenue, maxRevenue) }"
                />
              </div>
              <span>{{ monthLabel(item.month) }}</span>
            </div>
          </div>
        </el-card>
      </section>

      <section class="dashboard-grid monthly-aftersales-grid">
        <el-card
          class="panel-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>本月工单与售后申请</strong>
              <span>按申请 / 工单创建时间统计</span>
            </div>
          </template>
          <div class="aftersale-total-row">
            <div><strong>{{ report.current.ticketCount }}</strong><span>新建工单</span></div>
            <div><strong>{{ report.current.afterSaleCount }}</strong><span>售后申请</span></div>
          </div>
          <el-divider />
          <strong class="list-subheading">售后申请处理状态</strong>
          <div
            v-for="(count, status) in report.current.afterSaleByStatus"
            :key="status"
            class="bar-row"
          >
            <span>{{ afterSaleStatusLabels[status] ?? status }}</span>
            <div class="bar-track">
              <div
                class="bar-fill"
                :style="{ width: `${report.current.afterSaleCount ? Math.max(4, (count / report.current.afterSaleCount) * 100) : 0}%` }"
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
              <strong>售后申请类型</strong>
              <span>本月共 {{ report.current.afterSaleCount }} 条</span>
            </div>
          </template>
          <div
            v-for="(count, type) in report.current.afterSaleByType"
            :key="type"
            class="priority-row"
          >
            <span>{{ afterSaleTypeLabels[type] ?? type }}</span>
            <b>{{ count }}</b>
          </div>
        </el-card>
      </section>

      <p class="report-footnote">
        口径说明：{{ report.revenueBasis }}
        {{ report.currency === 'MIXED' ? '当前报表含多种币种，金额未换算，不能直接相加比较。' : '' }}
        利润还需录入商品成本及其他经营费用；当前净营业额不等于净利润。
      </p>
    </template>
  </div>
</template>
