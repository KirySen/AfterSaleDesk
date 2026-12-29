<script setup lang="ts">
import { computed } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import BrandLogo from '../components/BrandLogo.vue';
import { useAuthStore } from '../stores/auth';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const isAdmin = computed(() => auth.user?.role === 'ADMIN');

async function signOut() {
  try {
    await auth.logout();
  } catch {
    auth.clear();
  }
  ElMessage.success('已安全退出');
  await router.replace('/login');
}
</script>

<template>
  <div class="admin-shell">
    <aside class="sidebar">
      <router-link
        class="admin-brand"
        to="/tickets"
      >
        <span class="admin-brand-mark"><BrandLogo /></span>
        <span>山岚手作</span>
      </router-link>
      <div class="workspace-label">
        WORKSPACE
      </div>
      <nav class="side-nav">
        <router-link
          v-if="isAdmin"
          to="/dashboard"
          :class="{ active: route.path === '/dashboard' }"
        >
          <span class="nav-glyph">▦</span>运营看板
        </router-link>
        <router-link
          v-if="isAdmin"
          to="/storefront"
          :class="{ active: route.path.startsWith('/storefront') }"
        >
          <span class="nav-glyph">▣</span>品牌商城
        </router-link>
        <router-link
          to="/tickets"
          :class="{ active: route.path.startsWith('/tickets') }"
        >
          <span class="nav-glyph">▤</span>售后工单
        </router-link>
        <router-link
          to="/orders"
          :class="{ active: route.path.startsWith('/orders') }"
        >
          <span class="nav-glyph">▥</span>订单中心
        </router-link>
        <router-link
          to="/customers"
          :class="{ active: route.path.startsWith('/customers') }"
        >
          <span class="nav-glyph">◉</span>客户管理
        </router-link>
        <router-link
          to="/follow-ups"
          :class="{ active: route.path.startsWith('/follow-ups') }"
        >
          <span class="nav-glyph">✓</span>回访任务
        </router-link>
        <router-link
          v-if="isAdmin"
          to="/erp"
          :class="{ active: route.path.startsWith('/erp') }"
        >
          <span class="nav-glyph">⇄</span>ERP 连接
        </router-link>
        <router-link
          v-if="isAdmin"
          to="/audit-logs"
          :class="{ active: route.path === '/audit-logs' }"
        >
          <span class="nav-glyph">◷</span>操作审计
        </router-link>
      </nav>
      <div class="sidebar-bottom">
        <span class="online-dot" />
        <span>服务运行中</span>
        <small>API · PostgreSQL</small>
      </div>
    </aside>

    <div class="main-shell">
      <header class="admin-topbar">
        <div class="breadcrumb">
          山岚手作 <span>/</span> {{ route.meta.title ?? (route.path.startsWith('/tickets') ? '售后工单' : route.path === '/dashboard' ? '运营看板' : route.path.startsWith('/storefront') ? '品牌商城' : '工作台') }}
        </div>
        <div class="topbar-user">
          <span class="role-badge">{{ auth.user?.role === 'ADMIN' ? '管理员' : '客服' }}</span>
          <span class="user-avatar">{{ auth.user?.email?.slice(0, 1).toUpperCase() }}</span>
          <span class="user-email">{{ auth.user?.email }}</span>
          <el-button
            text
            @click="signOut"
          >
            退出
          </el-button>
        </div>
      </header>
      <main class="page-content">
        <router-view />
      </main>
    </div>
  </div>
</template>
