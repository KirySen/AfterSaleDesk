<script setup lang="ts">
import { reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { ApiError } from '../api/http';
import BrandLogo from '../components/BrandLogo.vue';
import { useAuthStore } from '../stores/auth';

const auth = useAuthStore();
const router = useRouter();
const loading = ref(false);
const error = ref('');
const form = reactive({ tenantId: '', email: '', password: '' });

async function submit() {
  error.value = '';
  loading.value = true;
  try {
    await auth.login(form);
    ElMessage.success('登录成功');
    await router.replace(
      auth.user?.role === 'ADMIN' ? '/dashboard' : '/tickets',
    );
  } catch (reason) {
    error.value =
      reason instanceof ApiError
        ? reason.message
        : '登录失败，请检查网络连接后重试';
  } finally {
    loading.value = false;
  }
}
</script>

<template>
  <main class="login-page">
    <section class="login-promo">
      <router-link
        class="admin-brand light-brand"
        to="/login"
      >
        <span class="admin-brand-mark"><BrandLogo /></span>
        <span>山岚手作</span>
      </router-link>
      <div class="promo-copy">
        <p class="eyebrow">
          AFTER-SALES OPERATIONS
        </p>
        <h1>把每一张工单，<br>都处理得清清楚楚。</h1>
        <p>分配、沟通、跟踪与复盘，让服务团队专注解决问题。</p>
      </div>
      <div class="promo-foot">
        MULTI-TENANT SUPPORT PLATFORM
      </div>
    </section>
    <section class="login-panel">
      <el-card
        class="login-card"
        shadow="never"
      >
        <p class="eyebrow">
          TEAM WORKSPACE
        </p>
        <h2>员工登录</h2>
        <p class="login-subtitle">
          使用所属商户的员工账号继续
        </p>
        <el-alert
          v-if="error"
          :title="error"
          type="error"
          :closable="false"
          show-icon
          class="login-error"
        />
        <el-form
          :model="form"
          label-position="top"
          @submit.prevent="submit"
        >
          <el-form-item label="租户 ID">
            <el-input
              v-model.trim="form.tenantId"
              size="large"
              autocomplete="organization"
              placeholder="输入商户提供的租户 ID"
            />
          </el-form-item>
          <el-form-item label="工作邮箱">
            <el-input
              v-model.trim="form.email"
              size="large"
              type="email"
              autocomplete="username"
              placeholder="name@company.com"
            />
          </el-form-item>
          <el-form-item label="密码">
            <el-input
              v-model="form.password"
              size="large"
              type="password"
              autocomplete="current-password"
              show-password
              placeholder="输入登录密码"
              @keyup.enter="submit"
            />
          </el-form-item>
          <el-button
            type="primary"
            size="large"
            class="login-submit"
            :loading="loading"
            @click="submit"
          >
            登录工作台 <span aria-hidden="true">→</span>
          </el-button>
        </el-form>
        <p class="login-safety">
          身份与租户权限将在每次请求时验证
        </p>
      </el-card>
    </section>
  </main>
</template>
