import { createRouter, createWebHistory } from 'vue-router';
import { pinia } from './stores/pinia';
import { useAuthStore } from './stores/auth';

export const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/login',
      name: 'login',
      component: () => import('./views/LoginView.vue'),
      meta: { public: true },
    },
    {
      path: '/',
      component: () => import('./views/AdminLayout.vue'),
      children: [
        { path: '', redirect: '/tickets' },
        {
          path: 'dashboard',
          component: () => import('./views/MonthlyDashboardView.vue'),
          meta: { adminOnly: true, title: '运营看板' },
        },
        {
          path: 'tickets',
          component: () => import('./views/TicketListView.vue'),
          meta: { title: '售后工单' },
        },
        {
          path: 'tickets/:id',
          component: () => import('./views/TicketDetailView.vue'),
          meta: { title: '工单详情' },
        },
        {
          path: 'storefront',
          component: () => import('./views/StorefrontView.vue'),
          meta: { adminOnly: true, title: '品牌商城' },
        },
        {
          path: 'orders',
          component: () => import('./views/OrderListView.vue'),
          meta: { title: '订单中心' },
        },
        {
          path: 'orders/:id',
          component: () => import('./views/OrderDetailView.vue'),
          meta: { title: '订单详情' },
        },
        {
          path: 'customers',
          component: () => import('./views/CustomerListView.vue'),
          meta: { title: '客户管理' },
        },
        {
          path: 'customers/:id',
          component: () => import('./views/CustomerDetailView.vue'),
          meta: { title: '客户详情' },
        },
        {
          path: 'follow-ups',
          component: () => import('./views/FollowUpListView.vue'),
          meta: { title: '回访任务' },
        },
        {
          path: 'erp',
          component: () => import('./views/ErpConnectionsView.vue'),
          meta: { adminOnly: true, title: 'ERP 连接' },
        },
        {
          path: 'audit-logs',
          component: () => import('./views/AuditLogView.vue'),
          meta: { adminOnly: true, title: '操作审计' },
        },
      ],
    },
  ],
});

router.beforeEach(async (to) => {
  const auth = useAuthStore(pinia);
  await auth.restore();
  if (to.meta.public) {
    return auth.user ? '/tickets' : true;
  }
  if (!auth.user) return '/login';
  if (to.meta.adminOnly && auth.user.role !== 'ADMIN') return '/tickets';
  return true;
});
