<script setup lang="ts">
import {
  computed,
  onBeforeUnmount,
  onMounted,
  reactive,
  ref,
  watch,
} from 'vue';
import { io, type Socket } from 'socket.io-client';
import {
  afterSaleStatusLabels,
  afterSaleTypeLabels,
  customerApi,
  clearSession,
  getRefreshToken,
  getToken,
  orderStatusLabels,
  setSession,
  ticketStatusLabels,
  type CustomerOrder,
  type CustomerProfile,
  type CustomerTicket,
  type TicketAttachment,
} from './api';

const profile = ref<CustomerProfile | null>(null);
const tickets = ref<CustomerTicket[]>([]);
const orders = ref<CustomerOrder[]>([]);
const selectedTicket = ref<CustomerTicket | null>(null);
const attachmentUrls = ref<Record<string, string>>({});
const previewAttachment = ref<{
  attachment: TicketAttachment;
  url: string;
} | null>(null);
let ticketSocket: Socket | null = null;
let socketTicketId: string | null = null;
const busy = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const reply = ref('');
const uploadFileName = ref('');
const loginForm = reactive({ tenantId: '', phone: '', password: '' });
const createForm = reactive({ subject: '', description: '', orderId: '' });
const isLoggedIn = computed(() => profile.value !== null);

function showError(error: unknown) {
  errorMessage.value =
    error instanceof Error ? error.message : '操作失败，请稍后重试';
  successMessage.value = '';
}

async function refreshOrders() {
  const result = await customerApi.orders();
  orders.value = result.items;
}

async function refreshWorkspace(selectId?: string) {
  await Promise.all([refreshTickets(selectId), refreshOrders()]);
}

async function refreshTickets(selectId?: string) {
  const result = await customerApi.tickets();
  tickets.value = result.items;
  const nextId = selectId ?? selectedTicket.value?.id;
  if (nextId && tickets.value.some((ticket) => ticket.id === nextId)) {
    await openTicket(nextId);
  } else {
    selectedTicket.value = null;
  }
}

async function openTicket(id: string) {
  const ticket = await customerApi.ticket(id);
  previewAttachment.value = null;
  for (const url of Object.values(attachmentUrls.value)) URL.revokeObjectURL(url);
  attachmentUrls.value = {};
  selectedTicket.value = ticket;
  connectTicketSocket(id);
  const loaded = await Promise.allSettled(
    (ticket.attachments ?? []).map(async (attachment) => [
      attachment.id,
      await customerApi.attachmentUrl(ticket.id, attachment.id),
    ] as const),
  );
  attachmentUrls.value = Object.fromEntries(
    loaded.flatMap((result) =>
      result.status === 'fulfilled' ? [result.value] : [],
    ),
  );
  const failed = loaded.filter((result) => result.status === 'rejected').length;
  if (failed > 0) {
    showError(new Error(`有 ${failed} 个附件加载失败，请刷新重试`));
  }
}

function openAttachmentPreview(attachment: TicketAttachment) {
  const url = attachmentUrls.value[attachment.id];
  if (!url) {
    showError(new Error('附件仍在加载或加载失败，请刷新重试'));
    return;
  }
  previewAttachment.value = { attachment, url };
}

function closePreview() {
  previewAttachment.value = null;
}

function downloadAttachment(attachment: TicketAttachment) {
  const url = attachmentUrls.value[attachment.id];
  if (!url) {
    showError(new Error('附件仍在加载或加载失败，请刷新重试'));
    return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.download = attachment.originalName;
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function connectTicketSocket(ticketId: string) {
  if (ticketSocket?.connected && socketTicketId === ticketId) return;
  ticketSocket?.disconnect();
  const token = getToken();
  if (!token) return;

  socketTicketId = ticketId;
  ticketSocket = io('/tickets', {
    path: '/socket.io',
    auth: { token },
    reconnection: true,
  });
  ticketSocket.on('connect', () => {
    ticketSocket?.emit('ticket:join', { ticketId });
  });
  ticketSocket.on('ticket:message', (event: { ticketId: string }) => {
    if (event.ticketId === selectedTicket.value?.id) {
      void refreshTickets(event.ticketId);
    }
  });
  ticketSocket.on('ticket:status', (event: { ticketId: string }) => {
    if (event.ticketId === selectedTicket.value?.id) {
      void refreshTickets(event.ticketId);
    }
  });
  ticketSocket.on('disconnect', (reason) => {
    if (reason === 'io server disconnect') void reauthenticateTicketSocket();
  });
}

async function reauthenticateTicketSocket() {
  const socket = ticketSocket;
  if (!socket) return;
  try {
    await customerApi.profile();
    if (ticketSocket !== socket) return;
    socket.auth = { token: getToken() };
    socket.connect();
  } catch {
    clearSession();
    profile.value = null;
    tickets.value = [];
    orders.value = [];
    orders.value = [];
    selectedTicket.value = null;
  }
}

watch(
  () => selectedTicket.value?.id,
  (id) => {
    if (id) return;
    ticketSocket?.disconnect();
    ticketSocket = null;
    socketTicketId = null;
  },
);

async function signIn() {
  busy.value = true;
  errorMessage.value = '';
  try {
    const result = await customerApi.login(loginForm);
    setSession(result.accessToken, result.refreshToken);
    profile.value = result.customer;
    await refreshWorkspace();
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function restoreSession() {
  if (!getToken()) return;
  try {
    profile.value = await customerApi.profile();
    await refreshWorkspace();
  } catch {
    clearSession();
    profile.value = null;
  }
}

async function submitTicket() {
  busy.value = true;
  errorMessage.value = '';
  try {
    const ticket = await customerApi.createTicket({
      subject: createForm.subject,
      description: createForm.description,
      ...(createForm.orderId ? { orderId: createForm.orderId } : {}),
    });
    createForm.subject = '';
    createForm.description = '';
    createForm.orderId = '';
    successMessage.value = '售后申请已提交';
    await refreshWorkspace(ticket.id);
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function sendReply() {
  if (!selectedTicket.value || !reply.value.trim()) return;
  busy.value = true;
  try {
    await customerApi.sendMessage(selectedTicket.value.id, reply.value);
    reply.value = '';
    await refreshTickets(selectedTicket.value.id);
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function uploadAttachment(event: Event) {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (!file || !selectedTicket.value) return;
  uploadFileName.value = file.name;
  if (file.size > 5 * 1024 * 1024) {
    showError(new Error('附件不能超过 5 MB'));
    input.value = '';
    return;
  }
  busy.value = true;
  errorMessage.value = '';
  try {
    await customerApi.uploadAttachment(selectedTicket.value.id, file);
    successMessage.value = '附件已添加到工单';
    await refreshTickets(selectedTicket.value.id);
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
    input.value = '';
    uploadFileName.value = '';
  }
}

async function removeAttachment(attachmentId: string) {
  if (!selectedTicket.value) return;
  if (!window.confirm('确定删除这个附件吗？')) return;
  busy.value = true;
  errorMessage.value = '';
  try {
    await customerApi.deleteAttachment(
      selectedTicket.value.id,
      attachmentId,
    );
    successMessage.value = '附件已删除';
    await refreshTickets(selectedTicket.value.id);
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function confirmClose() {
  if (!selectedTicket.value) return;
  busy.value = true;
  try {
    await customerApi.closeTicket(
      selectedTicket.value.id,
      selectedTicket.value.version,
    );
    successMessage.value = '工单已确认关闭';
    await refreshTickets(selectedTicket.value.id);
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function signOut() {
  ticketSocket?.disconnect();
  ticketSocket = null;
  socketTicketId = null;
  for (const url of Object.values(attachmentUrls.value)) URL.revokeObjectURL(url);
  attachmentUrls.value = {};
  const refreshToken = getRefreshToken();
  try {
    if (refreshToken) await customerApi.logout(refreshToken);
  } catch {
    // The local session is cleared even if the API is unreachable.
  } finally {
    clearSession();
    profile.value = null;
    tickets.value = [];
    orders.value = [];
    orders.value = [];
    selectedTicket.value = null;
  }
}

function formatDate(value: string, withTime = false) {
  const date = new Date(value);
  return new Intl.DateTimeFormat(
    'zh-CN',
    withTime
      ? { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  ).format(date);
}

onMounted(restoreSession);
onBeforeUnmount(() => {
  ticketSocket?.disconnect();
  for (const url of Object.values(attachmentUrls.value)) URL.revokeObjectURL(url);
});
</script>

<template>
  <main class="page-shell">
    <header class="topbar">
      <a
        class="brand"
        href="#"
        @click.prevent="selectedTicket = null"
      >
        <span class="brand-mark">A</span>
        <span>AfterSale <b>Desk</b></span>
      </a>
      <div
        v-if="profile"
        class="account"
      >
        <span class="account-name">{{ profile.name }}</span>
        <button
          class="text-button"
          @click="signOut"
        >
          退出
        </button>
      </div>
    </header>

    <section
      v-if="!isLoggedIn"
      class="login-layout"
    >
      <div class="intro">
        <p class="eyebrow">
          CUSTOMER CARE
        </p>
        <h1>让每一次售后<br>都有清晰回音。</h1>
        <p class="intro-copy">
          提交申请、补充信息、跟踪处理进度。我们的服务团队会在这里持续跟进。
        </p>
        <div class="intro-note">
          <span class="note-icon">↗</span>
          <span>安全、专属的售后服务空间</span>
        </div>
      </div>
      <form
        class="card login-card"
        @submit.prevent="signIn"
      >
        <div class="card-heading">
          <p class="eyebrow">
            WELCOME BACK
          </p>
          <h2>登录售后服务</h2>
          <p>使用商户提供的手机号和密码继续</p>
        </div>
        <label>
          商户 ID
          <input
            v-model.trim="loginForm.tenantId"
            autocomplete="organization"
            required
            placeholder="输入商户提供的 ID"
          >
        </label>
        <label>
          手机号
          <input
            v-model.trim="loginForm.phone"
            autocomplete="tel"
            inputmode="tel"
            required
            placeholder="注册时使用的手机号"
          >
        </label>
        <label>
          密码
          <input
            v-model="loginForm.password"
            type="password"
            autocomplete="current-password"
            required
            placeholder="输入登录密码"
          >
        </label>
        <p
          v-if="errorMessage"
          class="notice error"
        >
          {{ errorMessage }}
        </p>
        <button
          class="button primary full"
          :disabled="busy"
        >
          {{ busy ? '正在登录…' : '登录' }}
          <span aria-hidden="true">→</span>
        </button>
      </form>
    </section>

    <section
      v-else
      class="workspace"
    >
      <div class="welcome-row">
        <div>
          <p class="eyebrow">
            YOUR SUPPORT SPACE
          </p>
          <h1>你好，{{ profile?.name }}</h1>
          <p class="muted">
            在这里查看申请进度，或告诉我们更多情况。
          </p>
        </div>
        <div class="secure-chip">
          <span />专属安全会话
        </div>
      </div>

      <p
        v-if="errorMessage"
        class="notice error"
      >
        {{ errorMessage }}
      </p>
      <p
        v-if="successMessage"
        class="notice success"
      >
        {{ successMessage }}
      </p>

      <div class="workspace-grid">
        <div class="left-column">
          <form
            class="card create-card"
            @submit.prevent="submitTicket"
          >
            <div class="section-title">
              <div>
                <p class="eyebrow">
                  NEW REQUEST
                </p>
                <h2>提交售后申请</h2>
              </div>
              <span class="step-number">01</span>
            </div>
            <label>
              申请主题
              <input
                v-model.trim="createForm.subject"
                required
                maxlength="120"
                placeholder="例如：商品需要维修"
              >
            </label>
            <label>
              关联订单 <span class="optional">选填</span>
              <select v-model="createForm.orderId">
                <option value="">
                  不关联订单
                </option>
                <option
                  v-for="order in orders"
                  :key="order.id"
                  :value="order.id"
                >
                  {{ order.orderNo }} · {{ orderStatusLabels[order.status] }} · {{ order.currency }} {{ order.amount }}
                </option>
              </select>
            </label>
            <label>
              问题描述
              <textarea
                v-model.trim="createForm.description"
                required
                maxlength="5000"
                rows="4"
                placeholder="请描述遇到的问题，以及您希望我们如何协助…"
              />
            </label>
            <button
              class="button primary"
              :disabled="busy"
            >
              提交申请 <span aria-hidden="true">→</span>
            </button>
          </form>

          <section class="card orders-card">
            <div class="section-title">
              <div>
                <p class="eyebrow">
                  MY ORDERS
                </p>
                <h2>我的订单 <span class="count">{{ orders.length }}</span></h2>
              </div>
              <button
                type="button"
                class="text-button"
                @click="refreshOrders()"
              >
                刷新
              </button>
            </div>
            <div
              v-if="orders.length"
              class="order-list"
            >
              <div
                v-for="order in orders"
                :key="order.id"
                class="order-row"
              >
                <div class="order-row-heading">
                  <strong>{{ order.orderNo }}</strong>
                  <span class="status">{{ orderStatusLabels[order.status] }}</span>
                </div>
                <small>
                  {{ formatDate(order.placedAt) }} · {{ order.currency }} {{ order.amount }}
                  <template v-if="order.logisticsSummary"> · {{ order.logisticsSummary }}</template>
                </small>
                <div class="order-items">
                  <span
                    v-for="item in order.items"
                    :key="item.id"
                  >
                    {{ item.title }} × {{ item.quantity }}
                  </span>
                </div>
              </div>
            </div>
            <p
              v-else
              class="muted"
            >
              暂时没有可关联的订单。
            </p>
          </section>

          <section class="card ticket-list-card">
            <div class="section-title">
              <div>
                <p class="eyebrow">
                  YOUR REQUESTS
                </p>
                <h2>售后记录 <span class="count">{{ tickets.length }}</span></h2>
              </div>
              <button
                class="text-button"
                @click="refreshTickets()"
              >
                刷新
              </button>
            </div>
            <div
              v-if="tickets.length"
              class="ticket-list"
            >
              <button
                v-for="ticket in tickets"
                :key="ticket.id"
                class="ticket-row"
                :class="{ selected: selectedTicket?.id === ticket.id }"
                @click="openTicket(ticket.id)"
              >
                <span class="ticket-icon">↗</span>
                <span class="ticket-main">
                  <strong>{{ ticket.subject }}</strong>
                  <small>{{ ticket.ticketNo }} · {{ formatDate(ticket.createdAt) }}</small>
                </span>
                <span
                  class="status"
                  :class="`status-${ticket.status.toLowerCase()}`"
                >
                  {{ ticketStatusLabels[ticket.status] }}
                </span>
              </button>
            </div>
            <div
              v-else
              class="empty-state"
            >
              <span class="empty-icon">✳</span>
              <strong>还没有售后记录</strong>
              <span>提交申请后，处理进度会显示在这里。</span>
            </div>
          </section>
        </div>

        <section class="card detail-card">
          <template v-if="selectedTicket">
            <div class="section-title detail-heading">
              <div>
                <p class="eyebrow">
                  TICKET {{ selectedTicket.ticketNo }}
                </p>
                <h2>{{ selectedTicket.subject }}</h2>
              </div>
              <span
                class="status"
                :class="`status-${selectedTicket.status.toLowerCase()}`"
              >
                {{ ticketStatusLabels[selectedTicket.status] }}
              </span>
            </div>
            <div
              v-if="selectedTicket.order"
              class="ticket-order-card"
            >
              <div class="ticket-order-heading">
                <strong>订单 {{ selectedTicket.order.orderNo }}</strong>
                <span class="status">{{ orderStatusLabels[selectedTicket.order.status] }}</span>
              </div>
              <p>
                {{ selectedTicket.order.currency }} {{ selectedTicket.order.amount }}
                · 下单于 {{ formatDate(selectedTicket.order.placedAt) }}
                <template v-if="selectedTicket.order.logisticsSummary">
                  · {{ selectedTicket.order.logisticsSummary }}
                </template>
              </p>
              <p
                v-for="item in selectedTicket.order.items"
                :key="item.id"
                class="ticket-order-item"
              >
                {{ item.title }} × {{ item.quantity }}
              </p>
            </div>
            <div
              v-if="selectedTicket.afterSales?.length"
              class="after-sale-progress"
            >
              <h3>售后公开进度</h3>
              <div
                v-for="afterSale in selectedTicket.afterSales"
                :key="afterSale.id"
                class="after-sale-block"
              >
                <div class="after-sale-heading">
                  <strong>{{ afterSaleTypeLabels[afterSale.type] ?? afterSale.type }}</strong>
                  <span class="status">{{ afterSaleStatusLabels[afterSale.status] ?? afterSale.status }}</span>
                </div>
                <p class="muted">
                  {{ afterSale.reason }}
                </p>
                <div
                  v-for="event in afterSale.events"
                  :key="event.id"
                  class="after-sale-event"
                >
                  <small>{{ formatDate(event.createdAt, true) }}</small>
                  <span>
                    <template v-if="event.fromStatus || event.toStatus">
                      {{ event.fromStatus ? (afterSaleStatusLabels[event.fromStatus] ?? event.fromStatus) : '—' }}
                      →
                      {{ event.toStatus ? (afterSaleStatusLabels[event.toStatus] ?? event.toStatus) : '—' }}
                    </template>
                    {{ event.note ? ` · ${event.note}` : '' }}
                  </span>
                </div>
                <p
                  v-if="!afterSale.events.length"
                  class="muted"
                >
                  暂无公开处理进展
                </p>
              </div>
            </div>
            <div class="timeline">
              <article
                v-for="message in selectedTicket.messages"
                :key="message.id"
                class="message"
                :class="{ mine: message.senderType === 'CUSTOMER' }"
              >
                <div class="message-meta">
                  <strong>{{ message.senderType === 'CUSTOMER' ? '我' : '售后团队' }}</strong>
                  <time>{{ formatDate(message.createdAt, true) }}</time>
                </div>
                <p>{{ message.content }}</p>
              </article>
              <p
                v-if="!selectedTicket.messages.length"
                class="muted"
              >
                暂无沟通记录。
              </p>
              <div
                v-if="selectedTicket.attachments?.length"
                class="attachments"
              >
                <div
                  v-for="attachment in selectedTicket.attachments"
                  :key="attachment.id"
                  class="attachment-card"
                >
                  <button
                    type="button"
                    class="attachment-preview"
                    @click="openAttachmentPreview(attachment)"
                  >
                    <img
                      v-if="
                        attachment.mimeType.startsWith('image/') &&
                          attachmentUrls[attachment.id]
                      "
                      :src="attachmentUrls[attachment.id]"
                      :alt="attachment.originalName"
                    >
                    <span
                      v-else
                      class="attachment-file-icon"
                    >
                      {{ attachment.mimeType === 'application/pdf' ? 'PDF' : '▧' }}
                    </span>
                    <span class="attachment-name">{{ attachment.originalName }}</span>
                  </button>
                  <div class="attachment-actions">
                    <button
                      type="button"
                      class="attachment-action"
                      :disabled="busy"
                      @click="openAttachmentPreview(attachment)"
                    >
                      查看
                    </button>
                    <button
                      type="button"
                      class="attachment-action"
                      :disabled="busy"
                      @click="downloadAttachment(attachment)"
                    >
                      下载
                    </button>
                    <button
                      v-if="
                        attachment.uploaderType === 'CUSTOMER' &&
                          selectedTicket.status !== 'CLOSED'
                      "
                      type="button"
                      class="attachment-delete"
                      :disabled="busy"
                      @click="removeAttachment(attachment.id)"
                    >
                      删除
                    </button>
                  </div>
                </div>
              </div>
            </div>
            <div class="detail-actions">
              <form
                v-if="selectedTicket.status !== 'CLOSED'"
                class="reply-form"
                @submit.prevent="sendReply"
              >
                <textarea
                  v-model.trim="reply"
                  rows="3"
                  maxlength="5000"
                  required
                  placeholder="补充信息或回复售后团队…"
                />
                <div class="upload-field">
                  <span class="upload-caption">添加附件（图片 / PDF）</span>
                  <label class="upload-control">
                    <span class="upload-button">选择文件</span>
                    <span class="upload-filename">
                      {{ uploadFileName || '未选择文件（支持 JPG / PNG / WebP / PDF，最大 5 MB）' }}
                    </span>
                    <input
                      class="upload-input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      :disabled="busy"
                      @change="uploadAttachment"
                    >
                  </label>
                </div>
                <div class="reply-actions-row">
                  <button
                    type="submit"
                    class="button primary"
                    :disabled="busy"
                  >
                    发送回复
                  </button>
                  <button
                    v-if="selectedTicket.status === 'RESOLVED'"
                    type="button"
                    class="button secondary"
                    :disabled="busy"
                    @click="confirmClose"
                  >
                    问题已解决，确认关闭
                  </button>
                </div>
              </form>
              <p
                v-if="selectedTicket.status === 'CLOSED'"
                class="closed-note"
              >
                此工单已关闭。如需进一步帮助，请提交新的售后申请。
              </p>
            </div>
          </template>
          <div
            v-else
            class="detail-empty"
          >
            <span class="detail-art">✳</span>
            <h2>每一步都有记录</h2>
            <p>选择一条售后记录，查看处理进度并与团队沟通。</p>
          </div>
        </section>
      </div>
    </section>

    <div
      v-if="previewAttachment"
      class="preview-backdrop"
      @click.self="closePreview"
    >
      <div class="preview-dialog">
        <header class="preview-header">
          <strong>{{ previewAttachment.attachment.originalName }}</strong>
          <div class="preview-actions">
            <button
              type="button"
              class="attachment-action"
              @click="downloadAttachment(previewAttachment.attachment)"
            >
              下载
            </button>
            <button
              type="button"
              class="attachment-action"
              @click="closePreview"
            >
              关闭
            </button>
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

    <footer>
      <span>AFTERSALE DESK</span>
      <span>每一次服务，都值得认真对待。</span>
    </footer>
  </main>
</template>
