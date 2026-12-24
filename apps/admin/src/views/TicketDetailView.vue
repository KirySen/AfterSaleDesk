<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { io, type Socket } from 'socket.io-client';
import {
  api,
  getAccessToken,
  type AfterSale,
  type AfterSaleStatus,
  type AfterSaleType,
  type Employee,
  type Order,
  type Page,
  type Ticket,
  type TimelineEvent,
} from '../api/http';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  orderStatusLabels,
} from '../labels';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const ticket = ref<Ticket | null>(null);
const timeline = ref<TimelineEvent[]>([]);
const agents = ref<Pick<Employee, 'id' | 'email' | 'role'>[]>([]);
const loading = ref(false);
const actionLoading = ref(false);
const reply = ref('');
const isInternal = ref(false);
const attachmentIsInternal = ref(false);
const assigneeId = ref('');
const attachmentInput = ref<HTMLInputElement | null>(null);
const previewAttachment = ref<{
  attachment: { id: string; originalName: string; mimeType: string };
  url: string;
} | null>(null);
const aiBusy = ref(false);
const aiSummary = ref('');
const aiSummarySource = ref('');
const aiPriority = ref<Ticket['priority'] | null>(null);
const aiPriorityReason = ref('');
const aiPrioritySource = ref('');
const customerOrders = ref<Order[]>([]);
const selectedOrderId = ref('');
const afterSaleForm = reactive({
  type: 'REFUND' as AfterSaleType,
  reason: '',
  orderId: '',
});
const afterSaleSaving = ref(false);
const afterSaleBusyId = ref<string | null>(null);
const afterSaleNotes = reactive<Record<string, string>>({});
const afterSalePublic = reactive<Record<string, boolean>>({});
const afterSaleExternalRefs = reactive<Record<string, string>>({});
let ticketSocket: Socket | null = null;
let socketTicketId: string | null = null;
const ticketId = computed(() => String(route.params.id));
const isAdmin = computed(() => auth.user?.role === 'ADMIN');
const canAct = computed(
  () =>
    isAdmin.value ||
    (ticket.value?.assigneeId && ticket.value.assigneeId === auth.user?.id),
);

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
const actionNames: Record<string, string> = {
  TICKET_CREATED: '创建工单',
  TICKET_ASSIGNED: '分配客服',
  TICKET_STATUS_CHANGED: '更新工单状态',
  TICKET_MESSAGE_ADDED: '发送工单消息',
  CUSTOMER_MESSAGE_ADDED: '消费者补充信息',
  TICKET_CLOSED_BY_CUSTOMER: '消费者确认关闭',
  TICKET_ATTACHMENT_ADDED: '上传附件',
};

async function load() {
  loading.value = true;
  try {
    const [details, events] = await Promise.all([
      api.get<Ticket>(`/tickets/${encodeURIComponent(ticketId.value)}`),
      api.get<TimelineEvent[]>(
        `/tickets/${encodeURIComponent(ticketId.value)}/timeline`,
      ),
    ]);
    ticket.value = details;
    timeline.value = events;
    assigneeId.value = details.assigneeId ?? '';
    selectedOrderId.value = details.orderId ?? '';
    if (!afterSaleForm.orderId) {
      afterSaleForm.orderId = details.orderId ?? '';
    }
    for (const record of details.afterSales ?? []) {
      afterSaleNotes[record.id] = '';
      afterSalePublic[record.id] = false;
      afterSaleExternalRefs[record.id] = record.externalRef ?? '';
    }
    connectTicketSocket(details.id);
    const tasks: Promise<unknown>[] = [];
    if (isAdmin.value) {
      tasks.push(
        api
          .get<Pick<Employee, 'id' | 'email' | 'role'>[]>('/users/agents')
          .then((result) => {
            agents.value = result;
          })
          .catch(() => undefined),
      );
    }
    tasks.push(
      api
        .get<Page<Order>>(
          `/orders?customerId=${encodeURIComponent(details.customerId)}&pageSize=100`,
        )
        .then((result) => {
          customerOrders.value = result.items;
        })
        .catch(() => {
          customerOrders.value = [];
        }),
    );
    await Promise.all(tasks);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '工单加载失败');
  } finally {
    loading.value = false;
  }
}

function connectTicketSocket(id: string) {
  if (ticketSocket?.connected && socketTicketId === id) return;
  ticketSocket?.disconnect();
  const token = getAccessToken();
  if (!token) return;

  socketTicketId = id;
  ticketSocket = io('/tickets', {
    path: '/socket.io',
    auth: { token },
    reconnection: true,
  });
  ticketSocket.on('connect', () => {
    ticketSocket?.emit('ticket:join', { ticketId: id });
  });
  ticketSocket.on('ticket:message', (event: { ticketId: string }) => {
    if (event.ticketId === ticket.value?.id) void load();
  });
  ticketSocket.on('ticket:status', (event: { ticketId: string }) => {
    if (event.ticketId === ticket.value?.id) void load();
  });
  ticketSocket.on('ticket:assigned', (event: { ticketId: string }) => {
    if (event.ticketId === ticket.value?.id) void load();
  });
  ticketSocket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') void reauthenticateSocket();
  });
  ticketSocket.on('ticket:error', (event: { code: string }) => {
    ElMessage.warning(`实时订阅失败：${event.code}`);
  });
}

async function reauthenticateSocket() {
  const socket = ticketSocket;
  if (!socket) return;
  try {
    await api.get('/auth/me');
    if (ticketSocket !== socket) return;
    socket.auth = { token: getAccessToken() };
    socket.connect();
  } catch {
    auth.clear();
  }
}

async function assign() {
  if (!ticket.value || !assigneeId.value) return;
  actionLoading.value = true;
  try {
    await api.post(`/tickets/${ticket.value.id}/assign`, {
      assigneeId: assigneeId.value,
      expectedVersion: ticket.value.version,
    });
    ElMessage.success('工单已分配');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '分配失败');
  } finally {
    actionLoading.value = false;
  }
}

async function claim() {
  if (!ticket.value) return;
  actionLoading.value = true;
  try {
    await api.post(`/tickets/${ticket.value.id}/claim`, {
      expectedVersion: ticket.value.version,
    });
    ElMessage.success('已接单');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '接单失败');
  } finally {
    actionLoading.value = false;
  }
}

async function changeStatus(status: Ticket['status']) {
  if (!ticket.value) return;
  actionLoading.value = true;
  try {
    await api.patch(`/tickets/${ticket.value.id}/status`, {
      status,
      expectedVersion: ticket.value.version,
    });
    ElMessage.success(`工单状态已更新为${statusNames[status]}`);
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '状态更新失败');
  } finally {
    actionLoading.value = false;
  }
}

async function sendReply() {
  if (!ticket.value || !reply.value.trim()) return;
  actionLoading.value = true;
  try {
    await api.post(`/tickets/${ticket.value.id}/messages`, {
      content: reply.value,
      isInternal: isInternal.value,
    });
    reply.value = '';
    ElMessage.success(isInternal.value ? '内部备注已保存' : '回复已发送');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '消息发送失败');
  } finally {
    actionLoading.value = false;
  }
}

async function uploadAttachment(event: Event) {
  if (!ticket.value) return;
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file) return;
  const form = new FormData();
  form.append('file', file);
  form.append('isInternal', String(attachmentIsInternal.value));
  actionLoading.value = true;
  try {
    await api.upload(
      `/tickets/${ticket.value.id}/attachments`,
      form,
    );
    ElMessage.success('附件上传成功');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '附件上传失败');
  } finally {
    actionLoading.value = false;
    input.value = '';
  }
}

async function downloadAttachment(attachment: {
  id: string;
  originalName: string;
}) {
  if (!ticket.value) return;
  try {
    const blob = await api.download(
      `/tickets/${ticket.value.id}/attachments/${attachment.id}`,
    );
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = attachment.originalName;
    link.click();
    URL.revokeObjectURL(url);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '附件下载失败');
  }
}

async function previewAttachmentFile(attachment: {
  id: string;
  originalName: string;
  mimeType: string;
}) {
  if (!ticket.value) return;
  try {
    const blob = await api.download(
      `/tickets/${ticket.value.id}/attachments/${attachment.id}`,
    );
    closeAttachmentPreview();
    previewAttachment.value = {
      attachment,
      url: URL.createObjectURL(blob),
    };
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '附件预览失败');
  }
}

function closeAttachmentPreview() {
  if (previewAttachment.value) {
    URL.revokeObjectURL(previewAttachment.value.url);
    previewAttachment.value = null;
  }
}

async function deleteAttachment(attachment: {
  id: string;
  originalName: string;
}) {
  if (!ticket.value) return;
  try {
    await ElMessageBox.confirm(
      `确定删除附件「${attachment.originalName}」吗？`,
      '删除附件',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  actionLoading.value = true;
  try {
    await api.delete(
      `/tickets/${ticket.value.id}/attachments/${attachment.id}`,
    );
    ElMessage.success('附件已删除');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '附件删除失败');
  } finally {
    actionLoading.value = false;
  }
}

async function generateAiSummary() {
  if (!ticket.value) return;
  aiBusy.value = true;
  try {
    const result = await api.post<{
      summary: string;
      source?: string;
      warning?: string;
    }>(`/ai/tickets/${ticket.value.id}/summary`);
    aiSummary.value = result.summary;
    aiSummarySource.value =
      result.source === 'AI' ? 'AI 生成' : '本地模板（未配置或不可用 AI）';
    if (result.source !== 'AI' && result.warning) {
      ElMessage.warning(result.warning);
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : 'AI 摘要生成失败',
    );
  } finally {
    aiBusy.value = false;
  }
}

async function generateAiDraft() {
  if (!ticket.value) return;
  aiBusy.value = true;
  try {
    const result = await api.post<{
      draft: string;
      source?: string;
      warning?: string;
    }>(`/ai/tickets/${ticket.value.id}/reply-draft`);
    reply.value = result.draft;
    isInternal.value = false;
    if (result.source === 'AI') {
      ElMessage.success('草稿已生成，请确认后再发送');
    } else {
      ElMessage.warning(
        result.warning || 'AI 未配置，已生成本地模板草稿，请修改后发送',
      );
    }
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : 'AI 回复草稿生成失败',
    );
  } finally {
    aiBusy.value = false;
  }
}

async function generateAiPriority() {
  if (!ticket.value) return;
  aiBusy.value = true;
  try {
    const result = await api.post<{
      suggestedPriority: Ticket['priority'];
      reason: string;
      source: string;
    }>(`/ai/tickets/${ticket.value.id}/priority-suggestion`);
    aiPriority.value = result.suggestedPriority;
    aiPriorityReason.value = result.reason;
    aiPrioritySource.value = result.source;
  } catch (error) {
    ElMessage.error(
      error instanceof Error ? error.message : 'AI 优先级建议失败',
    );
  } finally {
    aiBusy.value = false;
  }
}

function timelineDescription(event: TimelineEvent) {
  if (event.type === 'MESSAGE') {
    if (event.isInternal) return '添加内部备注';
    return event.actorType === 'CUSTOMER'
      ? '消费者发送消息'
      : '发送公开回复';
  }
  return actionNames[event.action] ?? event.action;
}

async function updateOrderLink() {
  if (!ticket.value) return;
  actionLoading.value = true;
  try {
    await api.patch(`/tickets/${ticket.value.id}/order`, {
      orderId: selectedOrderId.value || null,
    });
    ElMessage.success(selectedOrderId.value ? '工单已关联订单' : '已解除订单关联');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '订单关联更新失败');
  } finally {
    actionLoading.value = false;
  }
}

async function createAfterSale() {
  if (!ticket.value || !afterSaleForm.reason.trim()) {
    ElMessage.warning('请填写售后原因');
    return;
  }
  afterSaleSaving.value = true;
  try {
    await api.post(`/tickets/${ticket.value.id}/after-sales`, {
      type: afterSaleForm.type,
      reason: afterSaleForm.reason.trim(),
      ...(afterSaleForm.orderId ? { orderId: afterSaleForm.orderId } : {}),
    });
    afterSaleForm.reason = '';
    ElMessage.success('售后处理记录已创建');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '售后创建失败');
  } finally {
    afterSaleSaving.value = false;
  }
}

async function updateAfterSale(
  record: AfterSale,
  payload: {
    status?: AfterSaleStatus;
    externalRef?: string;
    note?: string;
    isInternal?: boolean;
    assigneeId?: string;
  },
) {
  afterSaleBusyId.value = record.id;
  try {
    await api.patch(`/after-sales/${record.id}`, payload);
    ElMessage.success('售后记录已更新');
    afterSaleNotes[record.id] = '';
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '售后更新失败');
  } finally {
    afterSaleBusyId.value = null;
  }
}

function nextStatuses(status: AfterSaleStatus): AfterSaleStatus[] {
  if (status === 'PENDING_REVIEW') return ['PROCESSING', 'REJECTED'];
  if (status === 'PROCESSING') return ['WAITING_EXTERNAL', 'COMPLETED', 'REJECTED'];
  if (status === 'WAITING_EXTERNAL') return ['PROCESSING', 'COMPLETED', 'REJECTED'];
  return [];
}

function statusTagType(status: string) {
  if (status === 'COMPLETED') return 'success';
  if (status === 'REJECTED') return 'danger';
  if (status === 'PROCESSING') return 'primary';
  if (status === 'WAITING_EXTERNAL') return 'info';
  return 'warning';
}

watch(ticketId, load);
onMounted(load);
onBeforeUnmount(() => {
  ticketSocket?.disconnect();
  closeAttachmentPreview();
});
</script>

<template>
  <div
    v-loading="loading"
    class="ticket-detail-page"
  >
    <div class="detail-back-row">
      <el-button
        text
        @click="router.push('/tickets')"
      >
        ← 返回工单列表
      </el-button>
      <el-button
        :loading="loading"
        @click="load"
      >
        刷新
      </el-button>
    </div>

    <template v-if="ticket">
      <section class="page-heading detail-page-heading">
        <div>
          <p class="eyebrow">
            {{ ticket.ticketNo }}
          </p>
          <h1>{{ ticket.subject }}</h1>
          <p>创建于 {{ new Date(ticket.createdAt).toLocaleString('zh-CN') }}</p>
        </div>
        <div class="ticket-heading-actions">
          <el-tag
            size="large"
            effect="light"
          >
            {{ statusNames[ticket.status] }}
          </el-tag>
          <el-tag
            size="large"
            type="info"
            effect="light"
          >
            {{ priorityNames[ticket.priority] }}优先级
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
                <strong>处理时间线</strong><span>{{ timeline.length }} 条记录</span>
              </div>
            </template>
            <el-timeline v-if="timeline.length">
              <el-timeline-item
                v-for="event in timeline"
                :key="`${event.type}-${event.id}`"
                :timestamp="new Date(event.createdAt).toLocaleString('zh-CN')"
                placement="top"
                :type="event.type === 'MESSAGE' && event.isInternal ? 'warning' : 'primary'"
              >
                <div class="timeline-event-heading">
                  <strong>{{ event.actorName }}</strong>
                  <el-tag
                    v-if="event.type === 'MESSAGE' && event.isInternal"
                    size="small"
                    type="warning"
                    effect="plain"
                  >
                    内部备注
                  </el-tag>
                  <span
                    v-else
                    class="timeline-action"
                  >{{ timelineDescription(event) }}</span>
                </div>
                <p
                  v-if="event.type === 'MESSAGE'"
                  class="timeline-content"
                >
                  {{ event.content }}
                </p>
                <p
                  v-else
                  class="timeline-content audit-content"
                >
                  {{ timelineDescription(event) }}
                  <span v-if="event.metadata?.from && event.metadata?.to">
                    · {{ statusNames[String(event.metadata.from)] ?? event.metadata.from }} → {{ statusNames[String(event.metadata.to)] ?? event.metadata.to }}
                  </span>
                </p>
              </el-timeline-item>
            </el-timeline>
            <el-empty
              v-else
              description="暂无工单时间线"
            />
          </el-card>

          <el-card
            class="panel-card reply-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>回复与内部备注</strong>
                <span>员工之间可见内部备注</span>
              </div>
            </template>
            <el-input
              v-model="reply"
              type="textarea"
              :rows="4"
              maxlength="5000"
              show-word-limit
              :disabled="ticket.status === 'CLOSED' || !canAct"
              :placeholder="canAct ? '输入回复内容…' : '请先接单后再处理此工单'"
            />
            <div class="reply-actions">
              <el-checkbox
                v-model="isInternal"
                :disabled="ticket.status === 'CLOSED' || !canAct"
              >
                仅员工可见（内部备注）
              </el-checkbox>
              <el-button
                type="primary"
                :loading="actionLoading"
                :disabled="!canAct || ticket.status === 'CLOSED' || !reply.trim()"
                @click="sendReply"
              >
                {{ isInternal ? '保存内部备注' : '发送公开回复' }}
              </el-button>
            </div>
          </el-card>
        </div>

        <aside class="ticket-side-column">
          <el-card
            class="panel-card ai-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>AI 助手</strong>
                <span>仅建议，需人工确认</span>
              </div>
            </template>
            <div class="action-stack">
              <el-button
                :loading="aiBusy"
                @click="generateAiSummary"
              >
                生成工单摘要
              </el-button>
              <el-button
                :loading="aiBusy"
                :disabled="ticket.status === 'CLOSED' || !canAct"
                @click="generateAiDraft"
              >
                生成回复草稿
              </el-button>
              <el-button
                :loading="aiBusy"
                @click="generateAiPriority"
              >
                建议优先级
              </el-button>
            </div>
            <div
              v-if="aiSummary"
              class="ai-result"
            >
              <strong>
                工单摘要
                <span
                  v-if="aiSummarySource"
                  class="ai-source"
                >· {{ aiSummarySource }}</span>
              </strong>
              <p>{{ aiSummary }}</p>
            </div>
            <div
              v-if="aiPriority"
              class="ai-result"
            >
              <strong>
                优先级建议：{{ priorityNames[aiPriority] }}（{{ aiPrioritySource === 'AI' ? 'AI' : '规则兜底' }}）
              </strong>
              <p>{{ aiPriorityReason }}</p>
            </div>
          </el-card>
          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <strong>处理操作</strong>
            </template>
            <div class="action-stack">
              <template v-if="ticket.status === 'OPEN' && auth.user?.role === 'ADMIN'">
                <el-select
                  v-model="assigneeId"
                  placeholder="选择客服"
                >
                  <el-option
                    v-for="agent in agents"
                    :key="agent.id"
                    :value="agent.id"
                    :label="agent.email"
                  />
                </el-select>
                <el-button
                  type="primary"
                  :disabled="!assigneeId"
                  :loading="actionLoading"
                  @click="assign"
                >
                  分配客服
                </el-button>
              </template>
              <el-button
                v-if="ticket.status === 'OPEN' && auth.user?.role === 'AGENT'"
                type="primary"
                :loading="actionLoading"
                @click="claim"
              >
                接单
              </el-button>
              <el-button
                v-if="ticket.status === 'ASSIGNED' && canAct"
                type="primary"
                :loading="actionLoading"
                @click="changeStatus('IN_PROGRESS')"
              >
                开始处理
              </el-button>
              <template v-if="ticket.status === 'IN_PROGRESS' && canAct">
                <el-button
                  :loading="actionLoading"
                  @click="changeStatus('WAITING_CUSTOMER')"
                >
                  请求客户补充
                </el-button>
                <el-button
                  type="success"
                  :loading="actionLoading"
                  @click="changeStatus('RESOLVED')"
                >
                  标记为已解决
                </el-button>
              </template>
              <el-button
                v-if="auth.user?.role === 'ADMIN' && ['ASSIGNED', 'CLOSED'].includes(ticket.status)"
                :loading="actionLoading"
                @click="changeStatus('OPEN')"
              >
                退回待分配
              </el-button>
            </div>
          </el-card>

          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>客户与订单</strong>
                <el-button
                  link
                  type="primary"
                  size="small"
                  @click="router.push(`/customers/${ticket.customerId}`)"
                >
                  客户 360 →
                </el-button>
              </div>
            </template>
            <dl class="ticket-detail-facts">
              <dt>客户</dt>
              <dd>
                <el-button
                  link
                  type="primary"
                  @click="router.push(`/customers/${ticket.customerId}`)"
                >
                  {{ ticket.customer.name }}
                </el-button>
              </dd>
              <dt>联系电话</dt><dd>{{ ticket.customer.phone ?? '未填写' }}</dd>
              <dt>客服</dt><dd>{{ ticket.assignee?.email ?? '待分配' }}</dd>
              <template v-if="ticket.order">
                <dt>订单编号</dt>
                <dd>
                  <el-button
                    link
                    type="primary"
                    @click="router.push(`/orders/${ticket.order!.id}`)"
                  >
                    {{ ticket.order.orderNo }}
                  </el-button>
                </dd>
                <dt>订单状态</dt><dd>{{ orderStatusLabels[ticket.order.status] ?? ticket.order.status }}</dd>
                <dt>订单金额</dt><dd>{{ ticket.order.amount }}</dd>
                <dt>商品</dt>
                <dd>
                  <span
                    v-for="item in ticket.order.items ?? []"
                    :key="item.id"
                    style="display: block"
                  >
                    {{ item.title }} × {{ item.quantity }}
                  </span>
                  <span v-if="!ticket.order.items?.length">—</span>
                </dd>
              </template>
              <template v-else>
                <dt>关联订单</dt><dd>无</dd>
              </template>
            </dl>
            <template v-if="ticket.status !== 'CLOSED' && canAct">
              <el-divider />
              <div class="ticket-pick-row">
                <el-select
                  v-model="selectedOrderId"
                  placeholder="选择客户名下订单"
                  clearable
                  size="small"
                >
                  <el-option
                    v-for="order in customerOrders"
                    :key="order.id"
                    :label="`${order.orderNo} · ${orderStatusLabels[order.status] ?? order.status}`"
                    :value="order.id"
                  />
                </el-select>
                <el-button
                  size="small"
                  type="primary"
                  :loading="actionLoading"
                  :disabled="selectedOrderId === (ticket.orderId ?? '')"
                  @click="updateOrderLink"
                >
                  保存
                </el-button>
              </div>
            </template>
          </el-card>

          <el-card
            class="panel-card after-sale-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>售后处理</strong>
                <span>{{ ticket.afterSales?.length ?? 0 }} 条记录</span>
              </div>
            </template>
            <template v-if="ticket.status !== 'CLOSED' && canAct">
              <el-select
                v-model="afterSaleForm.type"
                size="small"
                placeholder="售后类型"
                style="width: 100%; margin-bottom: 9px"
              >
                <el-option
                  v-for="(label, value) in afterSaleTypeLabels"
                  :key="value"
                  :label="label"
                  :value="value"
                />
              </el-select>
              <el-select
                v-model="afterSaleForm.orderId"
                size="small"
                clearable
                placeholder="关联订单（默认工单订单）"
                style="width: 100%; margin-bottom: 9px"
              >
                <el-option
                  v-for="order in customerOrders"
                  :key="order.id"
                  :label="order.orderNo"
                  :value="order.id"
                />
              </el-select>
              <el-input
                v-model.trim="afterSaleForm.reason"
                type="textarea"
                :rows="2"
                maxlength="2000"
                placeholder="售后原因 / 客户诉求"
              />
              <el-button
                type="primary"
                size="small"
                style="width: 100%; margin-top: 9px"
                :loading="afterSaleSaving"
                :disabled="!afterSaleForm.reason.trim()"
                @click="createAfterSale"
              >
                创建售后记录
              </el-button>
              <el-divider />
            </template>
            <div
              v-for="record in ticket.afterSales ?? []"
              :key="record.id"
              class="after-sale-event"
            >
              <div class="panel-header">
                <strong>
                  {{ afterSaleTypeLabels[record.type] ?? record.type }} ·
                  {{ record.reason }}
                </strong>
                <el-tag
                  size="small"
                  :type="statusTagType(record.status)"
                >
                  {{ afterSaleStatusLabels[record.status] ?? record.status }}
                </el-tag>
              </div>
              <small>
                {{ new Date(record.createdAt).toLocaleString('zh-CN') }}
                <template v-if="record.assignee"> · {{ record.assignee.email }}</template>
                <template v-if="record.externalRef"> · 外部单号 {{ record.externalRef }}</template>
              </small>
              <div
                v-for="event in record.events ?? []"
                :key="event.id"
                style="margin-top: 6px"
              >
                <el-tag
                  v-if="event.isInternal"
                  size="small"
                  type="warning"
                  effect="plain"
                >
                  内部
                </el-tag>
                <span>
                  {{ event.fromStatus ? `${afterSaleStatusLabels[event.fromStatus] ?? event.fromStatus} → ` : '' }}{{ event.toStatus ? (afterSaleStatusLabels[event.toStatus] ?? event.toStatus) : '' }}
                  {{ event.note ? `· ${event.note}` : '' }}
                </span>
              </div>
              <template v-if="canAct && nextStatuses(record.status).length">
                <div
                  class="ticket-pick-row"
                  style="margin-top: 8px; flex-wrap: wrap"
                >
                  <el-button
                    v-for="next in nextStatuses(record.status)"
                    :key="next"
                    size="small"
                    :type="next === 'REJECTED' ? 'danger' : next === 'COMPLETED' ? 'success' : 'primary'"
                    :loading="afterSaleBusyId === record.id"
                    @click="updateAfterSale(record, { status: next })"
                  >
                    标记为{{ afterSaleStatusLabels[next] }}
                  </el-button>
                </div>
                <div
                  class="ticket-pick-row"
                  style="margin-top: 8px"
                >
                  <el-input
                    v-model="afterSaleExternalRefs[record.id]"
                    size="small"
                    placeholder="ERP 处理单号"
                  />
                  <el-button
                    size="small"
                    :loading="afterSaleBusyId === record.id"
                    @click="updateAfterSale(record, { externalRef: afterSaleExternalRefs[record.id] ?? '' })"
                  >
                    保存
                  </el-button>
                </div>
                <div
                  class="ticket-pick-row"
                  style="margin-top: 8px"
                >
                  <el-input
                    v-model="afterSaleNotes[record.id]"
                    size="small"
                    placeholder="处理说明（内部/公开）"
                  />
                  <el-checkbox v-model="afterSalePublic[record.id]">
                    公开给客户
                  </el-checkbox>
                  <el-button
                    size="small"
                    :loading="afterSaleBusyId === record.id"
                    :disabled="!afterSaleNotes[record.id]?.trim()"
                    @click="updateAfterSale(record, { note: afterSaleNotes[record.id], isInternal: !afterSalePublic[record.id] })"
                  >
                    添加
                  </el-button>
                </div>
              </template>
            </div>
            <p
              v-if="!ticket.afterSales?.length"
              class="muted"
            >
              暂无售后处理记录。
            </p>
          </el-card>

          <el-card
            class="panel-card"
            shadow="never"
          >
            <template #header>
              <div class="panel-header">
                <strong>附件</strong>
                <div class="attachment-header-actions">
                  <el-checkbox
                    v-model="attachmentIsInternal"
                    size="small"
                    :disabled="!canAct || ticket.status === 'CLOSED'"
                  >
                    内部附件
                  </el-checkbox>
                  <el-button
                    text
                    type="primary"
                    :disabled="!canAct || ticket.status === 'CLOSED'"
                    @click="attachmentInput?.click()"
                  >
                    上传
                  </el-button>
                </div>
              </div>
            </template>
            <input
              ref="attachmentInput"
              class="hidden-file-input"
              type="file"
              accept="image/jpeg,image/png,image/webp,application/pdf"
              @change="uploadAttachment"
            >
            <div
              v-if="ticket.attachments?.length"
              class="attachment-list"
            >
              <div
                v-for="attachment in ticket.attachments"
                :key="attachment.id"
                class="attachment-row"
              >
                <button
                  class="attachment-item"
                  title="点击预览"
                  @click="previewAttachmentFile(attachment)"
                >
                  <span>{{ attachment.mimeType === 'application/pdf' ? 'PDF' : '▧' }}</span>
                  <span>{{ attachment.originalName }}</span>
                  <el-tag
                    v-if="attachment.isInternal"
                    size="small"
                    type="warning"
                  >
                    内部
                  </el-tag>
                  <small>{{ Math.ceil(attachment.size / 1024) }} KB</small>
                </button>
                <el-button
                  link
                  type="primary"
                  size="small"
                  @click="downloadAttachment(attachment)"
                >
                  下载
                </el-button>
                <el-button
                  link
                  type="danger"
                  size="small"
                  :disabled="
                    actionLoading || ticket.status === 'CLOSED' || !canAct
                  "
                  @click="deleteAttachment(attachment)"
                >
                  删除
                </el-button>
              </div>
            </div>
            <el-empty
              v-else
              :image-size="40"
              description="暂无附件"
            />
          </el-card>
        </aside>
      </div>
    </template>

    <div
      v-if="previewAttachment"
      class="preview-backdrop"
      @click.self="closeAttachmentPreview"
    >
      <div class="preview-dialog">
        <header class="preview-header">
          <strong>{{ previewAttachment.attachment.originalName }}</strong>
          <div class="preview-actions">
            <el-button
              size="small"
              @click="downloadAttachment(previewAttachment.attachment)"
            >
              下载
            </el-button>
            <el-button
              size="small"
              @click="closeAttachmentPreview"
            >
              关闭
            </el-button>
          </div>
        </header>
        <div class="preview-body">
          <img
            v-if="previewAttachment.attachment.mimeType.startsWith('image/')"
            :src="previewAttachment.url"
            :alt="previewAttachment.attachment.originalName"
          >
          <iframe
            v-else-if="previewAttachment.attachment.mimeType === 'application/pdf'"
            :src="previewAttachment.url"
            :title="previewAttachment.attachment.originalName"
          />
          <p v-else>
            此文件类型暂不支持在线预览，请下载后查看。
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
