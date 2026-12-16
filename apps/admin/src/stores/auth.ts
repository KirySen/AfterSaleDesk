import { defineStore } from 'pinia';
import { ref } from 'vue';
import {
  api,
  clearSession,
  getAccessToken,
  getRefreshToken,
  saveSession,
  type Employee,
  type SessionResponse,
} from '../api/http';

export const useAuthStore = defineStore('auth', () => {
  const user = ref<Employee | null>(null);
  const initialized = ref(false);

  async function login(input: {
    tenantId: string;
    email: string;
    password: string;
  }) {
    const session = await api.post<SessionResponse>('/auth/login', input);
    saveSession(session.accessToken, session.refreshToken);
    user.value = session.user;
    initialized.value = true;
  }

  async function restore() {
    if (initialized.value) return;
    initialized.value = true;
    if (!getAccessToken() && !getRefreshToken()) return;

    try {
      user.value = await api.get<Employee>('/auth/me');
    } catch {
      clearSession();
      user.value = null;
    }
  }

  async function logout() {
    const refreshToken = getRefreshToken();
    try {
      if (user.value && refreshToken) {
        await api.post('/auth/logout', { refreshToken });
      }
    } finally {
      clearSession();
      user.value = null;
      initialized.value = true;
    }
  }

  function clear() {
    clearSession();
    user.value = null;
    initialized.value = true;
  }

  window.addEventListener('aftersale:session-expired', clear);

  return { user, initialized, login, restore, logout, clear };
});
