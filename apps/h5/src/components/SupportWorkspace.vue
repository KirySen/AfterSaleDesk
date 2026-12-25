<script setup lang="ts">
import {
  nextTick,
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
  ApiError,
  clearSession,
  customerApi,
  getRefreshToken,
  getToken,
  orderStatusLabels,
  setSession,
  ticketStatusLabels,
  type CustomerOrder,
  type CustomerOrderTracking,
  type CustomerFaqAnswer,
  type CustomerProfile,
  type CustomerTicket,
  type TicketAttachment,
} from '../api';

export interface SupportDraft {
  subject: string;
  description: string;
  orderId: string;
  nonce: number;
}

const props = defineProps<{
  draft: SupportDraft;
  tenantRef: string;
  brandName?: string;
}>();

const profile = ref<CustomerProfile | null>(null);
const tickets = ref<CustomerTicket[]>([]);
const orders = ref<CustomerOrder[]>([]);
const selectedOrder = ref<CustomerOrder | null>(null);
const orderDetailLoadingId = ref<string | null>(null);
const orderTracking = ref<{
  orderId: string;
  data: CustomerOrderTracking;
} | null>(null);
const trackingLoading = ref(false);
const trackingError = ref('');
const faqQuestion = ref('');
const faqAnswer = ref<CustomerFaqAnswer | null>(null);
const faqLoading = ref(false);
const faqError = ref('');
const selectedTicket = ref<CustomerTicket | null>(null);
const attachmentUrls = ref<Record<string, string>>({});
const previewAttachment = ref<{
  attachment: TicketAttachment;
  url: string;
} | null>(null);
const createCardRef = ref<HTMLElement | null>(null);
const detailCardRef = ref<HTMLElement | null>(null);
let ticketSocket: Socket | null = null;
let socketTicketId: string | null = null;
const busy = ref(false);
const errorMessage = ref('');
const successMessage = ref('');
const reply = ref('');
const uploadFileName = ref('');
const loginForm = reactive({ phone: '', password: '' });
type AuthMode = 'login' | 'register';
type RegisterField = 'email' | 'code' | 'phone' | 'password';
const authMode = ref<AuthMode>('login');
const registerForm = reactive({ email: '', code: '', phone: '', password: '' });
const registerFieldErrors = reactive<Record<RegisterField, string>>({
  email: '',
  code: '',
  phone: '',
  password: '',
});
const emailCodeSending = ref(false);
const registerSubmitting = ref(false);
const resendCooldown = ref(0);
let resendTimer: number | undefined;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_PATTERN = /^\+?[0-9]{7,15}$/;
const CODE_PATTERN = /^\d{6}$/;
const createForm = reactive({ subject: '', description: '', orderId: '' });
const pendingDraft = ref<SupportDraft | null>(null);
if (props.draft.subject || props.draft.description) {
  pendingDraft.value = { ...props.draft };
}

watch(
  () => props.draft.nonce,
  () => {
    if (!props.draft.subject && !props.draft.description) return;
    const draft = { ...props.draft };
    if (profile.value) {
      applyDraft(draft);
    } else {
      pendingDraft.value = draft;
    }
  },
);

function applyDraft(draft: SupportDraft) {
  createForm.subject = draft.subject;
  createForm.description = draft.description;
  createForm.orderId = draft.orderId || '';
  void nextTick(() => {
    createCardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

function showError(error: unknown) {
  errorMessage.value =
    error instanceof Error ? error.message : '操作失败，请稍后重试';
  successMessage.value = '';
}

async function refreshOrders() {
  const result = await customerApi.orders();
  orders.value = result.items;
  if (selectedOrder.value) {
    const refreshed = result.items.find(
      (order) => order.id === selectedOrder.value?.id,
    );
    if (refreshed) selectedOrder.value = { ...selectedOrder.value, ...refreshed };
  }
}

async function toggleOrderDetails(orderId: string) {
  if (orderDetailLoadingId.value) return;
  if (selectedOrder.value?.id === orderId) {
    selectedOrder.value = null;
    orderTracking.value = null;
    trackingError.value = '';
    return;
  }
  selectedOrder.value = null;
  orderTracking.value = null;
  trackingError.value = '';
  orderDetailLoadingId.value = orderId;
  errorMessage.value = '';
  try {
    selectedOrder.value = await customerApi.order(orderId);
  } catch (error) {
    showError(error);
  } finally {
    orderDetailLoadingId.value = null;
  }
}

async function queryOrderTracking(order: CustomerOrder) {
  if (trackingLoading.value) return;
  trackingLoading.value = true;
  trackingError.value = '';
  try {
    orderTracking.value = {
      orderId: order.id,
      data: await customerApi.orderTracking(props.tenantRef, order.id),
    };
  } catch (error) {
    orderTracking.value = null;
    trackingError.value =
      error instanceof Error ? error.message : '物流轨迹查询失败，请稍后重试';
  } finally {
    trackingLoading.value = false;
  }
}

async function askFaq() {
  const question = faqQuestion.value.trim();
  if (!question || faqLoading.value) return;
  const sessionToken = getToken();
  if (!sessionToken) return;

  faqLoading.value = true;
  faqError.value = '';
  faqAnswer.value = null;
  try {
    const result = await customerApi.askFaq(question);
    if (sessionToken !== getToken()) return;
    faqAnswer.value = result;
  } catch {
    if (sessionToken !== getToken()) return;
    faqError.value =
      '暂时无法获取自助答案，请稍后重试或提交人工售后申请。';
  } finally {
    if (sessionToken === getToken()) faqLoading.value = false;
  }
}

function trackingStateLabel(state: string | null) {
  if (!state) return '物流状态暂不可用';
  const labels: Record<string, string> = {
    '0': '运输中',
    '1': '已揽收',
    '2': '运输异常',
    '3': '已签收',
    '4': '退签',
    '5': '派送中',
    '6': '退回中',
    '7': '转运中',
    '8': '清关',
    '10': '待清关',
    '11': '清关中',
    '12': '已清关',
    '13': '清关异常',
    '14': '拒收',
  };
  return labels[state] ?? '物流状态更新中';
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

async function selectTicket(id: string) {
  try {
    await openTicket(id);
    await nextTick();
    detailCardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showError(error);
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

function clearRegisterFieldErrors() {
  registerFieldErrors.email = '';
  registerFieldErrors.code = '';
  registerFieldErrors.phone = '';
  registerFieldErrors.password = '';
}

function switchAuthMode(mode: AuthMode) {
  if (authMode.value === mode) return;
  authMode.value = mode;
  errorMessage.value = '';
  successMessage.value = '';
  clearRegisterFieldErrors();
}

function startResendCooldown(seconds: number) {
  if (resendTimer) window.clearInterval(resendTimer);
  resendTimer = undefined;
  resendCooldown.value = Math.max(0, Math.floor(seconds));
  if (resendCooldown.value <= 0) return;
  resendTimer = window.setInterval(() => {
    resendCooldown.value = Math.max(0, resendCooldown.value - 1);
    if (resendCooldown.value === 0 && resendTimer) {
      window.clearInterval(resendTimer);
      resendTimer = undefined;
    }
  }, 1000);
}

function mapRegisterError(error: unknown): {
  field?: RegisterField;
  message: string;
} {
  const code = error instanceof ApiError ? error.code : undefined;
  const status = error instanceof ApiError ? error.status : 0;
  if (code === 'EMAIL_ALREADY_REGISTERED') {
    return {
      field: 'email',
      message: '该邮箱已在当前商城注册，请直接登录。',
    };
  }
  if (code === 'EMAIL_CODE_COOLDOWN') {
    return { field: 'email', message: '验证码发送过于频繁，请稍后再试。' };
  }
  if (
    code === 'TOO_MANY_EMAIL_CODE_REQUESTS' ||
    code === 'TOO_MANY_EMAIL_VERIFICATION_ATTEMPTS'
  ) {
    return { message: '操作过于频繁，请稍后再试。' };
  }
  if (code === 'EMAIL_CODE_EXPIRED') {
    return { field: 'code', message: '邮箱验证码已过期，请重新获取。' };
  }
  if (code === 'EMAIL_CODE_ATTEMPTS_EXCEEDED') {
    return { field: 'code', message: '验证码尝试次数过多，请重新获取。' };
  }
  if (code === 'EMAIL_CODE_INVALID') {
    return { field: 'code', message: '邮箱验证码不正确或已使用。' };
  }
  if (code === 'ACCOUNT_ALREADY_EXISTS') {
    return { message: '该手机号或邮箱已在当前商城注册，请直接登录。' };
  }
  if (code === 'MAIL_NOT_CONFIGURED') {
    return {
      message: '邮件服务尚未配置，暂时无法发送验证码，请联系人工客服。',
    };
  }
  if (code === 'MAIL_DELIVERY_FAILED') {
    return { message: '验证邮件发送失败，请稍后重试。' };
  }
  if (error instanceof TypeError || status === 0) {
    return { message: '网络连接失败，请检查网络后重试。' };
  }
  const text =
    error instanceof Error && error.message
      ? error.message
      : '操作失败，请稍后重试。';
  if (status === 400) {
    if (text.includes('邮箱')) return { field: 'email', message: text };
    if (text.includes('验证码')) return { field: 'code', message: text };
    if (text.includes('手机号')) return { field: 'phone', message: text };
    if (text.includes('密码')) return { field: 'password', message: text };
  }
  return { message: text };
}

function validateRegisterForm() {
  clearRegisterFieldErrors();
  let valid = true;
  if (!registerForm.email.trim() || !EMAIL_PATTERN.test(registerForm.email.trim())) {
    registerFieldErrors.email = '请输入有效的邮箱地址';
    valid = false;
  }
  if (!CODE_PATTERN.test(registerForm.code.trim())) {
    registerFieldErrors.code = '请输入 6 位数字验证码';
    valid = false;
  }
  if (!PHONE_PATTERN.test(registerForm.phone.trim())) {
    registerFieldErrors.phone = '请输入 7-15 位手机号（可含 + 号）';
    valid = false;
  }
  const password = registerForm.password;
  if (
    password.length < 8 ||
    password.length > 72 ||
    !/[A-Za-z]/.test(password) ||
    !/\d/.test(password)
  ) {
    registerFieldErrors.password = '密码需为 8-72 位，且同时包含字母和数字';
    valid = false;
  }
  return valid;
}

async function sendEmailCode() {
  if (emailCodeSending.value || resendCooldown.value > 0) return;
  errorMessage.value = '';
  successMessage.value = '';
  registerFieldErrors.email = '';
  const email = registerForm.email.trim().toLowerCase();
  if (!email || !EMAIL_PATTERN.test(email)) {
    registerFieldErrors.email = '请输入有效的邮箱地址';
    return;
  }
  emailCodeSending.value = true;
  try {
    const result = await customerApi.sendRegistrationCode(
      props.tenantRef,
      email,
    );
    const minutes = Math.max(1, Math.round(result.expiresInSeconds / 60));
    successMessage.value = `验证码已发送至 ${email}，${minutes} 分钟内有效。`;
    startResendCooldown(result.resendAfterSeconds);
  } catch (error) {
    const mapped = mapRegisterError(error);
    if (mapped.field) registerFieldErrors[mapped.field] = mapped.message;
    else errorMessage.value = mapped.message;
  } finally {
    emailCodeSending.value = false;
  }
}

async function registerAccount() {
  if (registerSubmitting.value) return;
  errorMessage.value = '';
  successMessage.value = '';
  if (!validateRegisterForm()) return;
  registerSubmitting.value = true;
  try {
    const result = await customerApi.register(props.tenantRef, {
      email: registerForm.email.trim().toLowerCase(),
      code: registerForm.code.trim(),
      phone: registerForm.phone.trim(),
      password: registerForm.password,
    });
    setSession(result.accessToken, result.refreshToken);
    profile.value = result.customer;
    registerForm.code = '';
    registerForm.password = '';
    successMessage.value = '注册成功，已自动登录。';
    try {
      await refreshWorkspace();
      if (pendingDraft.value) {
        applyDraft(pendingDraft.value);
        pendingDraft.value = null;
      }
    } catch (error) {
      showError(error);
    }
  } catch (error) {
    const mapped = mapRegisterError(error);
    if (mapped.field) registerFieldErrors[mapped.field] = mapped.message;
    else errorMessage.value = mapped.message;
  } finally {
    registerSubmitting.value = false;
  }
}

async function signIn() {
  busy.value = true;
  errorMessage.value = '';
  successMessage.value = '';
  try {
    const result = await customerApi.login(loginForm);
    setSession(result.accessToken, result.refreshToken);
    profile.value = result.customer;
    await refreshWorkspace();
    if (pendingDraft.value) {
      applyDraft(pendingDraft.value);
      pendingDraft.value = null;
    }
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
    if (pendingDraft.value) {
      applyDraft(pendingDraft.value);
      pendingDraft.value = null;
    }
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
    await nextTick();
    detailCardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function confirmOrderReceipt(order: CustomerOrder) {
  busy.value = true;
  errorMessage.value = '';
  try {
    const completedOrder = await customerApi.confirmReceipt(
      props.tenantRef,
      order.id,
    );
    successMessage.value = '已确认收货，订单已完成';
    selectedOrder.value = completedOrder;
    await refreshOrders();
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function payOrder(order: CustomerOrder) {
  busy.value = true;
  errorMessage.value = '';
  try {
    const intent = await customerApi.createPayment(props.tenantRef, order.id);
    if (intent.gateway.driver === 'alipay') {
      if (!intent.gateway.checkoutUrl) {
        throw new Error('暂时无法获取支付宝收银台地址，请刷新后重试');
      }
      window.location.assign(intent.gateway.checkoutUrl);
      return;
    }
    const result = await customerApi.confirmPayment(
      props.tenantRef,
      order.id,
      intent.payment.id,
      'SUCCESS',
    );
    selectedOrder.value = result.order;
    if (result.success) {
      successMessage.value =
        intent.gateway.driver === 'mock'
          ? '模拟支付成功，订单已付款'
          : '支付成功，订单已付款';
    } else {
      showError(new Error(result.message || '支付未完成，请重试'));
    }
    await refreshOrders();
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

async function cancelOrder(order: CustomerOrder) {
  if (!window.confirm('确定取消这笔订单吗？')) return;
  busy.value = true;
  errorMessage.value = '';
  try {
    selectedOrder.value = await customerApi.cancelOrder(
      props.tenantRef,
      order.id,
    );
    successMessage.value = '订单已取消';
    await refreshOrders();
  } catch (error) {
    showError(error);
  } finally {
    busy.value = false;
  }
}

function startAfterSale(order: CustomerOrder) {
  createForm.orderId = order.id;
  createForm.subject = `订单 ${order.orderNo} 售后申请`;
  createForm.description = `针对订单 ${order.orderNo}（${order.currency} ${order.amount}）提交售后申请：`;
  successMessage.value = '已带入订单信息，请补充问题描述后提交';
  errorMessage.value = '';
  void nextTick(() => {
    createCardRef.value?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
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
    await customerApi.deleteAttachment(selectedTicket.value.id, attachmentId);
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
    selectedOrder.value = null;
    selectedTicket.value = null;
    pendingDraft.value = null;
    faqQuestion.value = '';
    faqAnswer.value = null;
    faqError.value = '';
    faqLoading.value = false;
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

function formatOrderAmount(value: string | number, currency: string) {
  const amount = Number(value);
  const formatted = Number.isFinite(amount)
    ? amount.toLocaleString('zh-CN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      })
    : String(value);
  return `${currency} ${formatted}`;
}

function paymentStatusLabel(status: string) {
  const labels: Record<string, string> = {
    PENDING: '处理中',
    PAID: '支付成功',
    FAILED: '支付失败',
    CANCELLED: '已关闭',
    REFUNDED: '已退款',
  };
  return labels[status] ?? status;
}

function paymentProviderLabel(provider: string) {
  if (provider.toLowerCase() === 'mock') return '模拟支付';
  if (provider.toLowerCase() === 'alipay') return '支付宝';
  return provider;
}

onMounted(restoreSession);
onBeforeUnmount(() => {
  ticketSocket?.disconnect();
  if (resendTimer) window.clearInterval(resendTimer);
  for (const url of Object.values(attachmentUrls.value)) URL.revokeObjectURL(url);
});
</script>

<template>
  <div class="support-root">
    <section
      v-if="!profile"
      class="support-login"
    >
      <div class="login-intro">
        <p class="eyebrow">
          MEMBER SERVICE
        </p>
        <h1>把问题交给我们，<br>每一步都有回音。</h1>
        <p class="intro-copy">
          登录后可查看本人订单、提交售后申请、补充附件，并跟踪公开处理进度。
        </p>
        <div class="intro-note">
          <span class="note-icon">↗</span>
          <span>专属安全会话 · 仅本人可见</span>
        </div>
      </div>
      <form
        v-if="authMode === 'login'"
        class="card login-card"
        @submit.prevent="signIn"
      >
        <div
          class="auth-tabs"
          role="tablist"
          aria-label="会员账户入口"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="authMode === 'login'"
            :class="{ active: authMode === 'login' }"
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="false"
            @click="switchAuthMode('register')"
          >
            邮箱注册
          </button>
        </div>
        <div class="card-heading">
          <p class="eyebrow">
            SIGN IN
          </p>
          <h2>登录会员服务</h2>
          <p>使用注册手机号和密码继续，系统会自动匹配您的账户</p>
        </div>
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
          role="alert"
        >
          {{ errorMessage }}
        </p>
        <p
          v-if="successMessage"
          class="notice success"
        >
          {{ successMessage }}
        </p>
        <button
          class="button primary full"
          :disabled="busy"
        >
          {{ busy ? '正在登录…' : '登录' }}
          <span aria-hidden="true">→</span>
        </button>
        <p class="auth-switch">
          还没有账户？
          <button
            type="button"
            class="text-link"
            @click="switchAuthMode('register')"
          >
            用邮箱注册
          </button>
        </p>
      </form>

      <form
        v-else
        class="card login-card register-card"
        @submit.prevent="registerAccount"
      >
        <div
          class="auth-tabs"
          role="tablist"
          aria-label="会员账户入口"
        >
          <button
            type="button"
            role="tab"
            :aria-selected="false"
            @click="switchAuthMode('login')"
          >
            登录
          </button>
          <button
            type="button"
            role="tab"
            :aria-selected="true"
            :class="{ active: authMode === 'register' }"
          >
            邮箱注册
          </button>
        </div>
        <div class="card-heading">
          <p class="eyebrow">
            CREATE ACCOUNT
          </p>
          <h2>注册会员账户</h2>
          <p>
            注册到当前商城「{{ brandName || '本品牌商城' }}」，手机号用于后续手机号 + 密码登录
          </p>
        </div>
        <label>
          邮箱
          <input
            v-model.trim="registerForm.email"
            type="email"
            autocomplete="email"
            inputmode="email"
            maxlength="254"
            required
            placeholder="name@example.com"
            :aria-invalid="Boolean(registerFieldErrors.email)"
          >
          <span
            v-if="registerFieldErrors.email"
            class="field-error"
            role="alert"
          >{{ registerFieldErrors.email }}</span>
        </label>
        <label>
          邮箱验证码
          <span class="code-row">
            <input
              v-model.trim="registerForm.code"
              inputmode="numeric"
              autocomplete="one-time-code"
              maxlength="6"
              pattern="[0-9]*"
              required
              placeholder="6 位数字验证码"
              :aria-invalid="Boolean(registerFieldErrors.code)"
            >
            <button
              type="button"
              class="code-button"
              :disabled="emailCodeSending || resendCooldown > 0"
              @click="sendEmailCode"
            >
              <template v-if="emailCodeSending">
                发送中…
              </template>
              <template v-else-if="resendCooldown > 0">
                {{ resendCooldown }}s 后重发
              </template>
              <template v-else>
                获取验证码
              </template>
            </button>
          </span>
          <span
            v-if="registerFieldErrors.code"
            class="field-error"
            role="alert"
          >{{ registerFieldErrors.code }}</span>
        </label>
        <label>
          手机号
          <input
            v-model.trim="registerForm.phone"
            type="tel"
            autocomplete="tel"
            inputmode="tel"
            maxlength="20"
            required
            placeholder="用于注册后手机号 + 密码登录"
            :aria-invalid="Boolean(registerFieldErrors.phone)"
          >
          <span
            v-if="registerFieldErrors.phone"
            class="field-error"
            role="alert"
          >{{ registerFieldErrors.phone }}</span>
        </label>
        <label>
          设置密码
          <input
            v-model="registerForm.password"
            type="password"
            autocomplete="new-password"
            maxlength="72"
            required
            placeholder="8-72 位，同时包含字母和数字"
            :aria-invalid="Boolean(registerFieldErrors.password)"
          >
          <span
            v-if="registerFieldErrors.password"
            class="field-error"
            role="alert"
          >{{ registerFieldErrors.password }}</span>
        </label>
        <p
          v-if="errorMessage"
          class="notice error"
          role="alert"
        >
          {{ errorMessage }}
        </p>
        <p
          v-if="successMessage"
          class="notice success"
        >
          {{ successMessage }}
        </p>
        <button
          class="button primary full"
          :disabled="registerSubmitting"
        >
          {{ registerSubmitting ? '正在注册…' : '验证并注册' }}
          <span aria-hidden="true">→</span>
        </button>
        <p class="auth-switch">
          已有账户？
          <button
            type="button"
            class="text-link"
            @click="switchAuthMode('login')"
          >
            用手机号登录
          </button>
        </p>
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
          <h1>你好，{{ profile.name }}</h1>
          <p class="muted">
            {{ profile.phone }} · 查看订单与售后进度
          </p>
        </div>
        <button
          type="button"
          class="text-button"
          @click="signOut"
        >
          退出
        </button>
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
            ref="createCardRef"
            class="card create-card"
            @submit.prevent="submitTicket"
          >
            <div class="section-title">
              <div>
                <p class="eyebrow">
                  NEW REQUEST
                </p>
                <h2>提交售后或咨询</h2>
              </div>
              <span class="step-number">01</span>
            </div>
            <label>
              申请主题
              <input
                v-model.trim="createForm.subject"
                required
                maxlength="120"
                placeholder="例如：商品需要更换或咨询规格"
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
              class="button primary full"
              :disabled="busy"
            >
              提交申请 <span aria-hidden="true">→</span>
            </button>
          </form>

          <section class="card faq-card">
            <div class="section-title">
              <div>
                <p class="eyebrow">
                  SELF-SERVICE FAQ
                </p>
                <h2>先查一下常见问题</h2>
              </div>
              <span class="step-number">AI</span>
            </div>
            <p class="faq-description">
              根据本店售后知识库整理答案并标注引用。结果仅供参考，具体政策以商家说明为准。
            </p>
            <form
              class="faq-form"
              @submit.prevent="askFaq"
            >
              <label for="customer-faq-question">您想了解什么？</label>
              <textarea
                id="customer-faq-question"
                v-model="faqQuestion"
                maxlength="1000"
                rows="3"
                required
                placeholder="例如：收到商品后如何申请退货？"
              />
              <p
                v-if="faqError"
                class="faq-error"
                role="alert"
              >
                {{ faqError }}
              </p>
              <button
                type="submit"
                class="button secondary full"
                :disabled="faqLoading || !faqQuestion.trim()"
              >
                {{ faqLoading ? '正在查找答案…' : '获取自助建议' }}
              </button>
            </form>
            <section
              v-if="faqAnswer"
              class="faq-answer"
              aria-live="polite"
              aria-label="自助问答结果"
            >
              <h3>参考答复</h3>
              <p class="faq-answer-text">
                {{ faqAnswer.answer }}
              </p>
              <div
                v-if="faqAnswer.citations.length"
                class="faq-citations"
              >
                <strong>参考资料</strong>
                <ul>
                  <li
                    v-for="citation in faqAnswer.citations"
                    :key="citation.id"
                  >
                    [{{ citation.index }}] {{ citation.title }}
                  </li>
                </ul>
              </div>
              <p class="faq-human-note">
                没有解决您的问题？可在上方提交售后申请，由客服进一步协助。
              </p>
            </section>
          </section>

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
                <button
                  type="button"
                  class="order-detail-trigger"
                  :disabled="Boolean(orderDetailLoadingId)"
                  :aria-expanded="selectedOrder?.id === order.id"
                  :aria-label="`${selectedOrder?.id === order.id ? '收起' : '查看'}订单 ${order.orderNo} 详情`"
                  @click="toggleOrderDetails(order.id)"
                >
                  <span class="order-detail-trigger-main">
                    <span class="order-row-heading">
                      <strong>{{ order.orderNo }}</strong>
                      <span class="status">{{ orderStatusLabels[order.status] }}</span>
                    </span>
                    <small>
                      {{ formatDate(order.placedAt) }} · {{ formatOrderAmount(order.amount, order.currency) }}
                      <template v-if="order.logisticsSummary"> · {{ order.logisticsSummary }}</template>
                    </small>
                    <span class="order-items">
                      <span
                        v-for="item in order.items"
                        :key="item.id"
                      >
                        {{ item.title }} × {{ item.quantity }}
                      </span>
                    </span>
                  </span>
                  <span class="order-detail-link">
                    <span class="order-detail-link-label">
                      {{ orderDetailLoadingId === order.id ? '加载中…' : selectedOrder?.id === order.id ? '收起详情' : '查看详情' }}
                    </span>
                    <span
                      class="order-detail-chevron"
                      :class="{ expanded: selectedOrder?.id === order.id }"
                      aria-hidden="true"
                    />
                  </span>
                </button>
                <div
                  v-if="order.tickets?.length"
                  class="order-ticket-hint"
                >
                  已关联 {{ order.tickets.length }} 条售后记录
                </div>
                <section
                  v-if="selectedOrder?.id === order.id"
                  class="order-detail-panel"
                  :aria-label="`订单 ${selectedOrder.orderNo} 详情`"
                >
                  <div class="order-detail-panel-heading">
                    <div>
                      <p class="eyebrow">
                        ORDER DETAILS
                      </p>
                      <h3>订单详情</h3>
                    </div>
                    <span class="status">{{ orderStatusLabels[selectedOrder.status] }}</span>
                  </div>
                  <div class="order-detail-meta">
                    <span>订单编号</span>
                    <strong>{{ selectedOrder.orderNo }}</strong>
                    <span>下单时间</span>
                    <strong>{{ formatDate(selectedOrder.placedAt, true) }}</strong>
                  </div>

                  <div class="order-detail-section">
                    <h4>商品清单</h4>
                    <div
                      v-for="item in selectedOrder.items"
                      :key="item.id"
                      class="order-detail-item"
                    >
                      <div>
                        <strong>{{ item.title }}</strong>
                        <small v-if="item.sku">SKU：{{ item.sku }}</small>
                        <small>单价 {{ formatOrderAmount(item.unitAmount, selectedOrder.currency) }} × {{ item.quantity }}</small>
                      </div>
                      <strong>{{ formatOrderAmount(Number(item.unitAmount) * item.quantity, selectedOrder.currency) }}</strong>
                    </div>
                    <div class="order-detail-totals">
                      <div>
                        <span>商品小计</span>
                        <span>{{ formatOrderAmount(selectedOrder.subtotalAmount ?? selectedOrder.amount, selectedOrder.currency) }}</span>
                      </div>
                      <div>
                        <span>配送费</span>
                        <span>{{ Number(selectedOrder.shippingFee ?? 0) > 0 ? formatOrderAmount(selectedOrder.shippingFee ?? 0, selectedOrder.currency) : '包邮' }}</span>
                      </div>
                      <div class="order-detail-total">
                        <strong>实付款</strong>
                        <strong>{{ formatOrderAmount(selectedOrder.amount, selectedOrder.currency) }}</strong>
                      </div>
                    </div>
                  </div>

                  <div class="order-detail-section">
                    <h4>收货信息</h4>
                    <div class="order-detail-address">
                      <strong>{{ selectedOrder.shippingName || '—' }} · {{ selectedOrder.shippingPhone || '—' }}</strong>
                      <p>{{ selectedOrder.shippingAddress || '暂无收货地址' }}</p>
                    </div>
                  </div>

                  <div
                    v-if="selectedOrder.shippingCarrier || selectedOrder.shippingTrackingNo || selectedOrder.shippedAt"
                    class="order-detail-section"
                  >
                    <h4>配送信息</h4>
                    <div class="order-detail-meta">
                      <span>物流公司</span>
                      <strong>{{ selectedOrder.shippingCarrier || '—' }}</strong>
                      <span>物流单号</span>
                      <strong>{{ selectedOrder.shippingTrackingNo || '—' }}</strong>
                      <template v-if="selectedOrder.shippedAt">
                        <span>发货时间</span>
                        <strong>{{ formatDate(selectedOrder.shippedAt, true) }}</strong>
                      </template>
                    </div>
                    <div
                      v-if="
                        selectedOrder.shippingTrackingNo &&
                          ['SHIPPED', 'COMPLETED'].includes(selectedOrder.status)
                      "
                      class="tracking-query-row"
                    >
                      <button
                        type="button"
                        class="mini-button ghost"
                        :disabled="trackingLoading"
                        @click="queryOrderTracking(selectedOrder)"
                      >
                        {{ trackingLoading ? '正在查询…' : orderTracking?.orderId === selectedOrder.id ? '刷新物流轨迹' : '查询物流轨迹' }}
                      </button>
                    </div>
                    <p
                      v-if="trackingError"
                      class="tracking-error"
                      role="alert"
                    >
                      {{ trackingError }}
                    </p>
                    <div
                      v-if="orderTracking?.orderId === selectedOrder.id"
                      class="tracking-result"
                      aria-live="polite"
                    >
                      <strong class="tracking-current-status">
                        {{ trackingStateLabel(orderTracking.data.state) }}
                      </strong>
                      <p
                        v-if="!orderTracking.data.events.length"
                        class="tracking-empty"
                      >
                        暂无物流轨迹记录，请稍后刷新。
                      </p>
                      <ol
                        v-else
                        class="tracking-events"
                      >
                        <li
                          v-for="(event, index) in orderTracking.data.events"
                          :key="`${event.time}-${index}`"
                          :class="{ latest: index === 0 }"
                        >
                          <span class="tracking-event-marker" />
                          <div class="tracking-event-content">
                            <time>{{ event.time || '时间暂缺' }}</time>
                            <strong v-if="event.status">{{ event.status }}</strong>
                            <p>{{ event.context }}</p>
                            <small v-if="event.location">{{ event.location }}</small>
                          </div>
                        </li>
                      </ol>
                    </div>
                  </div>

                  <div
                    v-if="selectedOrder.payments?.length"
                    class="order-detail-section"
                  >
                    <h4>支付记录</h4>
                    <div
                      v-for="payment in selectedOrder.payments"
                      :key="payment.id"
                      class="order-detail-payment"
                    >
                      <div>
                        <strong>{{ paymentProviderLabel(payment.provider) }} · {{ paymentStatusLabel(payment.status) }}</strong>
                        <small>{{ formatDate(payment.createdAt, true) }}</small>
                        <small v-if="payment.failureReason">{{ payment.failureReason }}</small>
                        <small v-if="payment.refundedAt">退款时间：{{ formatDate(payment.refundedAt, true) }}</small>
                      </div>
                      <strong>{{ formatOrderAmount(payment.amount, payment.currency) }}</strong>
                    </div>
                  </div>

                  <div
                    v-if="selectedOrder.completedAt"
                    class="order-detail-completed"
                  >
                    完成时间：{{ formatDate(selectedOrder.completedAt, true) }}
                  </div>
                  <div class="order-detail-actions">
                    <button
                      v-if="selectedOrder.status === 'SHIPPED'"
                      type="button"
                      class="mini-button ghost"
                      :disabled="busy"
                      @click="confirmOrderReceipt(selectedOrder)"
                    >
                      确认收货
                    </button>
                    <template
                      v-if="
                        selectedOrder.status === 'PENDING_CONFIRMATION' ||
                          selectedOrder.status === 'PENDING_PAYMENT'
                      "
                    >
                      <p
                        v-if="selectedOrder.status === 'PENDING_CONFIRMATION'"
                        class="order-confirmation-note"
                      >
                        等待客服确认订单，确认后即可付款。
                      </p>
                      <button
                        v-if="selectedOrder.status === 'PENDING_PAYMENT'"
                        type="button"
                        class="mini-button solid"
                        :disabled="busy"
                        @click="payOrder(selectedOrder)"
                      >
                        前往付款
                      </button>
                      <button
                        type="button"
                        class="mini-button ghost"
                        :disabled="busy"
                        @click="cancelOrder(selectedOrder)"
                      >
                        取消订单
                      </button>
                    </template>
                    <button
                      type="button"
                      class="mini-button solid"
                      @click="startAfterSale(selectedOrder)"
                    >
                      申请售后 / 咨询
                    </button>
                  </div>
                </section>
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
                type="button"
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
                type="button"
                class="ticket-row"
                :class="{ selected: selectedTicket?.id === ticket.id }"
                @click="selectTicket(ticket.id)"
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

        <section
          ref="detailCardRef"
          class="card detail-card"
        >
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
  </div>
</template>
