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
          component: () => import('./views/DashboardView.vue'),
          meta: { adminOnly: true },
        },
        { path: 'tickets', component: () => import('./views/TicketListView.vue') },
        {
          path: 'tickets/:id',
          component: () => import('./views/TicketDetailView.vue'),
        },
        {
          path: 'audit-logs',
          component: () => import('./views/AuditLogView.vue'),
          meta: { adminOnly: true },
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
