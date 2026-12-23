<script setup lang="ts">
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import {
  api,
  type CustomerDetail,
  type Employee,
  type FollowUpTask,
} from '../api/http';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  followUpStatusLabels,
  orderStatusLabels,
} from '../labels';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const customer = ref<CustomerDetail | null>(null);
const agents = ref<Pick<Employee, 'id' | 'email' | 'role'>[]>([]);
const loading = ref(false);
const saving = ref(false);
const noteContent = ref('');
const followUpDialog = ref(false);
const customerId = computed(() => String(route.params.id));
const isAdmin = computed(() => auth.user?.role === 'ADMIN');
const followUpForm = reactive({
  title: '',
  note: '',
  orderId: '',
  ticketId: '',
  assigneeId: '',
  dueAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
});

async function load() {
  loading.value = true;
  try {
    customer.value = await api.get<CustomerDetail>(
      `/customers/${encodeURIComponent(customerId.value)}`,
    );
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '客户加载失败');
  } finally {
    loading.value = false;
  }
}

async function loadAgents() {
  if (!isAdmin.value) {
    if (auth.user) {
      agents.value = [{ id: auth.user.id, email: auth.user.email, role: auth.user.role }];
    }
    return;
  }
  try {
    agents.value = await api.get<Pick<Employee, 'id' | 'email' | 'role'>[]>(
      '/users/agents',
    );
  } catch {
    agents.value = [];
  }
}

async function addNote() {
  if (!customer.value || !noteContent.value.trim()) return;
  saving.value = true;
  try {
    await api.post(`/customers/${customer.value.id}/notes`, {
      content: noteContent.value.trim(),
    });
    noteContent.value = '';
    ElMessage.success('内部备注已保存');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '备注保存失败');
  } finally {
    saving.value = false;
  }
}

function openOrder(row: { id: string }) {
  void router.push(`/orders/${row.id}`);
}

function openFollowUp() {
  followUpForm.title = '';
  followUpForm.note = '';
  followUpForm.orderId = '';
  followUpForm.ticketId = '';
  followUpForm.assigneeId = agents.value[0]?.id ?? '';
  followUpForm.dueAt = new Date(Date.now() + 86_400_000).toISOString().slice(0, 16);
  followUpDialog.value = true;
}

async function createFollowUp() {
  if (!customer.value) return;
  if (!followUpForm.title.trim() || !followUpForm.assigneeId) {
    ElMessage.warning('请填写任务标题并选择负责人');
    return;
  }
  saving.value = true;
  try {
    await api.post('/follow-ups', {
      customerId: customer.value.id,
      ...(followUpForm.ticketId ? { ticketId: followUpForm.ticketId } : {}),
      ...(followUpForm.orderId ? { orderId: followUpForm.orderId } : {}),
      title: followUpForm.title.trim(),
      ...(followUpForm.note.trim() ? { note: followUpForm.note.trim() } : {}),
      assigneeId: followUpForm.assigneeId,
      dueAt: new Date(followUpForm.dueAt).toISOString(),
    });
    followUpDialog.value = false;
    ElMessage.success('回访任务已创建');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '回访任务创建失败');
  } finally {
    saving.value = false;
  }
}

async function completeFollowUp(task: FollowUpTask) {
  const result = window.prompt('请填写回访结果', '已电话回访，客户确认问题解决');
  if (!result?.trim()) return;
  try {
    await api.patch(`/follow-ups/${task.id}`, {
      status: 'COMPLETED',
      result: result.trim(),
    });
    ElMessage.success('回访任务已完成');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '回访任务更新失败');
  }
}

watch(customerId, load);
onMounted(async () => {
  await loadAgents();
  await load();
});
</script>

<template>
  <div v-loading="loading">
    <div class="detail-back-row">
      <el-button
        text
        @click="router.push('/customers')"
      >
        ← 返回客户列表
      </el-button>
      <el-button
        :loading="loading"
        @click="load"
      >
        刷新
      </el-button>
    </div>

    <template v-if="customer">
      <section class="page-heading detail-page-heading">
        <div>
          <p class="eyebrow">
            CUSTOMER 360
          </p>
          <h1>{{ customer.name }}</h1>
          <p>
            {{ customer.phone ?? '未填写手机号' }} ·
            注册于 {{ new Date(customer.createdAt).toLocaleDateString('zh-CN') }}
          </p>
        </div>
        <div class="detail-heading-actions">
          <el-button
            type="primary"
            @click="openFollowUp"
          >
            新建回访任务
          </el-button>
        </div>
      </section>

      <div class="metric-grid">
        <el-card
          class="metric-card"
          shadow="never"
        >
          <span class="metric-icon blue">▤</span>
          <span class="metric-label">累计订单</span>
          <strong>{{ customer.stats.orderCount }}</strong>
          <small>累计金额 {{ customer.stats.totalOrderAmount ?? 0 }}</small>
        </el-card>
        <el-card
          class="metric-card"
          shadow="never"
        >
          <span class="metric-icon amber">◷</span>
          <span class="metric-label">售后工单</span>
          <strong>{{ customer.stats.ticketCount }}</strong>
          <small>全部历史工单</small>
        </el-card>
        <el-card
          class="metric-card"
          shadow="never"
        >
          <span class="metric-icon green">↗</span>
          <span class="metric-label">售后处理</span>
          <strong>{{ customer.stats.afterSaleCount }}</strong>
          <small>退货/退款/换货等记录</small>
        </el-card>
        <el-card
          class="metric-card"
          shadow="never"
        >
          <span class="metric-icon purple">✓</span>
          <span class="metric-label">最近下单</span>
          <strong class="metric-date">
            {{ customer.stats.lastOrderAt ? new Date(customer.stats.lastOrderAt).toLocaleDateString('zh-CN') : '—' }}
          </strong>
          <small>来自订单最近下单时间</small>
        </el-card>
      </div>

      <div class="dashboard-grid mt-4">
        <el-card
          class="panel-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>最近订单</strong>
              <span>{{ customer.orders.length }} 条</span>
            </div>
          </template>
          <el-table
            :data="customer.orders"
            empty-text="暂无订单"
            @row-click="openOrder"
          >
            <el-table-column
              prop="orderNo"
              label="订单号"
              min-width="150"
            />
            <el-table-column
              label="状态"
              width="100"
            >
              <template #default="{ row }">
                {{ orderStatusLabels[row.status] ?? row.status }}
              </template>
            </el-table-column>
            <el-table-column
              label="金额"
              width="100"
            >
              <template #default="{ row }">
                {{ row.amount }}
              </template>
            </el-table-column>
            <el-table-column
              label="下单时间"
              min-width="130"
            >
              <template #default="{ row }">
                {{ new Date(row.placedAt).toLocaleDateString('zh-CN') }}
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
              <strong>最近工单</strong>
              <span>{{ customer.tickets.length }} 条</span>
            </div>
          </template>
          <div
            v-for="ticket in customer.tickets"
            :key="ticket.id"
            class="related-row"
            @click="router.push(`/tickets/${ticket.id}`)"
          >
            <span class="ticket-number">{{ ticket.ticketNo }}</span>
            <span>{{ ticket.subject }}</span>
          </div>
          <el-empty
            v-if="!customer.tickets.length"
            :image-size="44"
            description="暂无工单"
          />
        </el-card>
      </div>

      <div class="dashboard-grid">
        <el-card
          class="panel-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>售后记录</strong>
              <span>{{ customer.afterSales.length }} 条</span>
            </div>
          </template>
          <div
            v-for="afterSale in customer.afterSales"
            :key="afterSale.id"
            class="related-row"
            @click="router.push(`/tickets/${afterSale.ticketId}`)"
          >
            <span class="ticket-number">{{ afterSale.ticket.ticketNo }}</span>
            <span>
              {{ afterSaleTypeLabels[afterSale.type] ?? afterSale.type }} ·
              {{ afterSaleStatusLabels[afterSale.status] ?? afterSale.status }}
            </span>
            <span class="muted">{{ afterSale.reason }}</span>
          </div>
          <el-empty
            v-if="!customer.afterSales.length"
            :image-size="44"
            description="暂无售后记录"
          />
        </el-card>

        <el-card
          class="panel-card"
          shadow="never"
        >
          <template #header>
            <div class="panel-header">
              <strong>内部备注</strong>
              <span>仅员工可见</span>
            </div>
          </template>
          <el-input
            v-model="noteContent"
            type="textarea"
            :rows="3"
            maxlength="2000"
            placeholder="记录客户偏好、沟通结论或注意事项…"
          />
          <div class="reply-actions">
            <span />
            <el-button
              type="primary"
              :loading="saving"
              :disabled="!noteContent.trim()"
              @click="addNote"
            >
              保存备注
            </el-button>
          </div>
          <div
            v-for="note in customer.notes"
            :key="note.id"
            class="note-row"
          >
            <p>{{ note.content }}</p>
            <small>{{ new Date(note.createdAt).toLocaleString('zh-CN') }}</small>
          </div>
          <el-empty
            v-if="!customer.notes.length"
            :image-size="44"
            description="暂无内部备注"
          />
        </el-card>
      </div>

      <el-card
        class="panel-card mt-4"
        shadow="never"
      >
        <template #header>
          <div class="panel-header">
            <strong>回访任务</strong>
            <span>{{ customer.followUps.length }} 条</span>
          </div>
        </template>
        <el-table
          :data="customer.followUps"
          empty-text="暂无回访任务"
        >
          <el-table-column
            prop="title"
            label="任务"
            min-width="180"
          />
          <el-table-column
            label="状态"
            width="100"
          >
            <template #default="{ row }">
              {{ followUpStatusLabels[row.status] ?? row.status }}
            </template>
          </el-table-column>
          <el-table-column
            label="负责人"
            min-width="150"
          >
            <template #default="{ row }">
              {{ row.assignee?.email ?? '—' }}
            </template>
          </el-table-column>
          <el-table-column
            label="到期时间"
            min-width="150"
          >
            <template #default="{ row }">
              {{ new Date(row.dueAt).toLocaleString('zh-CN') }}
            </template>
          </el-table-column>
          <el-table-column
            label="结果"
            min-width="170"
            show-overflow-tooltip
          >
            <template #default="{ row }">
              {{ row.result ?? '—' }}
            </template>
          </el-table-column>
          <el-table-column
            label=""
            width="90"
            align="right"
          >
            <template #default="{ row }">
              <el-button
                v-if="row.status === 'PENDING'"
                link
                type="primary"
                @click="completeFollowUp(row)"
              >
                完成
              </el-button>
            </template>
          </el-table-column>
        </el-table>
      </el-card>
    </template>

    <el-dialog
      v-model="followUpDialog"
      title="新建回访任务"
      width="520px"
    >
      <el-form label-width="92px">
        <el-form-item label="任务标题">
          <el-input
            v-model.trim="followUpForm.title"
            maxlength="160"
            placeholder="例如：签收后 3 天回访使用体验"
          />
        </el-form-item>
        <el-form-item label="关联订单">
          <el-select
            v-model="followUpForm.orderId"
            clearable
            placeholder="可不选"
            style="width: 100%"
          >
            <el-option
              v-for="order in customer?.orders ?? []"
              :key="order.id"
              :label="order.orderNo"
              :value="order.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="关联工单">
          <el-select
            v-model="followUpForm.ticketId"
            clearable
            placeholder="可不选"
            style="width: 100%"
          >
            <el-option
              v-for="ticket in customer?.tickets ?? []"
              :key="ticket.id"
              :label="`${ticket.ticketNo} · ${ticket.subject}`"
              :value="ticket.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="负责人">
          <el-select
            v-model="followUpForm.assigneeId"
            placeholder="选择员工"
            style="width: 100%"
          >
            <el-option
              v-for="agent in agents"
              :key="agent.id"
              :label="agent.email"
              :value="agent.id"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="到期时间">
          <el-date-picker
            v-model="followUpForm.dueAt"
            type="datetime"
            value-format="YYYY-MM-DDTHH:mm"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item label="备注">
          <el-input
            v-model="followUpForm.note"
            type="textarea"
            :rows="2"
            maxlength="2000"
            placeholder="回访目的、注意事项"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="followUpDialog = false">
          取消
        </el-button>
        <el-button
          type="primary"
          :loading="saving"
          @click="createFollowUp"
        >
          创建任务
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>
