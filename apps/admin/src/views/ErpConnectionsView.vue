<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import {
  api,
  type ErpConnection,
  type ErpSyncRun,
  type Page,
} from '../api/http';

const connections = ref<ErpConnection[]>([]);
const runs = ref<ErpSyncRun[]>([]);
const loading = ref(false);
const saving = ref(false);
const syncingId = ref<string | null>(null);
const dialogVisible = ref(false);
const runPagination = reactive({ page: 1, pageSize: 10, total: 0 });
const form = reactive({
  name: '',
  provider: 'MOCK' as 'MOCK' | 'HTTP',
  baseUrl: '',
  apiKey: '',
  samplePrefix: 'DEMO',
  customerPhone: '+15555550100',
  enabled: true,
});

const runStatusLabels: Record<string, string> = {
  RUNNING: '同步中',
  SUCCEEDED: '成功',
  PARTIAL: '部分成功',
  FAILED: '失败',
};

async function loadConnections() {
  loading.value = true;
  try {
    connections.value = await api.get<ErpConnection[]>('/erp/connections');
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '连接加载失败');
  } finally {
    loading.value = false;
  }
}

async function loadRuns() {
  try {
    const response = await api.get<Page<ErpSyncRun>>(
      `/erp/sync-runs?page=${runPagination.page}&pageSize=${runPagination.pageSize}`,
    );
    runs.value = response.items;
    Object.assign(runPagination, response.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '同步记录加载失败');
  }
}

function openCreate() {
  form.name = '';
  form.provider = 'MOCK';
  form.baseUrl = '';
  form.apiKey = '';
  form.samplePrefix = 'DEMO';
  form.customerPhone = '+15555550100';
  form.enabled = true;
  dialogVisible.value = true;
}

async function createConnection() {
  if (!form.name.trim()) {
    ElMessage.warning('请填写连接名称');
    return;
  }
  saving.value = true;
  try {
    const config =
      form.provider === 'MOCK'
        ? {
            samplePrefix: form.samplePrefix.trim() || 'DEMO',
            customerPhone: form.customerPhone.trim() || '+15555550100',
          }
        : undefined;
    await api.post('/erp/connections', {
      name: form.name.trim(),
      provider: form.provider,
      ...(form.provider === 'HTTP' ? { baseUrl: form.baseUrl.trim() } : {}),
      ...(form.apiKey.trim() ? { apiKey: form.apiKey.trim() } : {}),
      ...(config ? { config } : {}),
      enabled: form.enabled,
    });
    ElMessage.success('ERP 连接已创建');
    dialogVisible.value = false;
    await loadConnections();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '创建失败');
  } finally {
    saving.value = false;
  }
}

async function sync(connection: ErpConnection) {
  syncingId.value = connection.id;
  try {
    const run = await api.post<ErpSyncRun>(
      `/erp/connections/${connection.id}/sync`,
    );
    if (run.status === 'SUCCEEDED') {
      ElMessage.success(
        `同步完成：获取 ${run.fetchedCount}，新增 ${run.createdCount}，更新 ${run.updatedCount}`,
      );
    } else {
      ElMessage.warning(
        `同步${runStatusLabels[run.status] ?? run.status}：${run.errorSummary ?? ''}`,
      );
    }
    await Promise.all([loadConnections(), loadRuns()]);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '同步失败');
  } finally {
    syncingId.value = null;
  }
}

async function toggleEnabled(connection: ErpConnection) {
  try {
    await api.patch(`/erp/connections/${connection.id}`, {
      enabled: !connection.enabled,
    });
    await loadConnections();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '更新失败');
  }
}

async function remove(connection: ErpConnection) {
  try {
    await ElMessageBox.confirm(
      `确定删除 ERP 连接「${connection.name}」吗？已同步的订单会保留。`,
      '删除 ERP 连接',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        type: 'warning',
      },
    );
  } catch {
    return;
  }
  try {
    await api.delete(`/erp/connections/${connection.id}`);
    ElMessage.success('连接已删除');
    await loadConnections();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '删除失败');
  }
}

watch(() => runPagination.page, loadRuns);
onMounted(async () => {
  await Promise.all([loadConnections(), loadRuns()]);
});
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        INTEGRATIONS
      </p>
      <h1>ERP 连接与订单同步</h1>
      <p>本版本仅接入一个 ERP 连接，订单只读同步，不修改 ERP 的发货与支付</p>
    </div>
    <div class="heading-actions">
      <el-button
        type="primary"
        :disabled="connections.length > 0"
        :title="connections.length > 0 ? '第一版每个租户仅支持一个 ERP 连接，删除后可重新创建' : ''"
        @click="openCreate"
      >
        新建连接
      </el-button>
      <el-button
        :loading="loading"
        @click="loadConnections"
      >
        刷新
      </el-button>
    </div>
  </section>

  <el-card
    class="panel-card table-card"
    shadow="never"
  >
    <template #header>
      <div class="panel-header">
        <strong>ERP 连接</strong>
        <span>{{ connections.length }} 个连接</span>
      </div>
    </template>
    <el-table
      v-loading="loading"
      :data="connections"
      empty-text="尚未配置 ERP 连接"
    >
      <el-table-column
        prop="name"
        label="名称"
        min-width="140"
      />
      <el-table-column
        prop="provider"
        label="适配器"
        width="100"
      />
      <el-table-column
        label="基础地址"
        min-width="200"
      >
        <template #default="{ row }">
          {{ row.baseUrl ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="凭证"
        width="100"
      >
        <template #default="{ row }">
          {{ row.hasCredential ? '已配置' : '无' }}
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="100"
      >
        <template #default="{ row }">
          <el-tag :type="row.enabled ? 'success' : 'info'">
            {{ row.enabled ? '启用' : '停用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="最近同步"
        min-width="170"
      >
        <template #default="{ row }">
          {{ row.lastSyncAt ? new Date(row.lastSyncAt).toLocaleString('zh-CN') : '尚未同步' }}
          <el-tag
            v-if="row.lastSyncStatus"
            size="small"
            effect="plain"
            class="ml-4"
          >
            {{ runStatusLabels[row.lastSyncStatus] ?? row.lastSyncStatus }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="240"
        align="right"
      >
        <template #default="{ row }">
          <el-button
            link
            type="primary"
            :loading="syncingId === row.id"
            :disabled="!row.enabled"
            @click="sync(row)"
          >
            立即同步
          </el-button>
          <el-button
            link
            @click="toggleEnabled(row)"
          >
            {{ row.enabled ? '停用' : '启用' }}
          </el-button>
          <el-button
            link
            type="danger"
            @click="remove(row)"
          >
            删除
          </el-button>
        </template>
      </el-table-column>
    </el-table>
  </el-card>

  <el-card
    class="panel-card table-card mt-4"
    shadow="never"
  >
    <template #header>
      <div class="panel-header">
        <strong>同步记录</strong>
        <span>最近同步的统计与错误</span>
      </div>
    </template>
    <el-table
      :data="runs"
      empty-text="暂无同步记录"
    >
      <el-table-column
        label="状态"
        width="110"
      >
        <template #default="{ row }">
          <el-tag
            :type="row.status === 'SUCCEEDED' ? 'success' : row.status === 'FAILED' ? 'danger' : 'warning'"
          >
            {{ runStatusLabels[row.status] ?? row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        prop="fetchedCount"
        label="获取"
        width="80"
      />
      <el-table-column
        prop="createdCount"
        label="新增"
        width="80"
      />
      <el-table-column
        prop="updatedCount"
        label="更新"
        width="80"
      />
      <el-table-column
        prop="failedCount"
        label="失败"
        width="80"
      />
      <el-table-column
        label="错误摘要"
        min-width="200"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.errorSummary ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="开始时间"
        min-width="170"
      >
        <template #default="{ row }">
          {{ new Date(row.startedAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-row">
      <span>共 {{ runPagination.total }} 条同步记录</span>
      <el-pagination
        v-model:current-page="runPagination.page"
        :page-size="runPagination.pageSize"
        :total="runPagination.total"
        layout="prev, pager, next"
        background
      />
    </div>
  </el-card>

  <el-dialog
    v-model="dialogVisible"
    title="新建 ERP 连接"
    width="520px"
  >
    <el-form label-width="92px">
      <el-form-item label="连接名称">
        <el-input
          v-model.trim="form.name"
          maxlength="80"
          placeholder="例如：门店 ERP"
        />
      </el-form-item>
      <el-form-item label="适配器">
        <el-radio-group v-model="form.provider">
          <el-radio value="MOCK">
            模拟数据（演示）
          </el-radio>
          <el-radio value="HTTP">
            通用 HTTP ERP
          </el-radio>
        </el-radio-group>
      </el-form-item>
      <template v-if="form.provider === 'HTTP'">
        <el-form-item label="基础地址">
          <el-input
            v-model.trim="form.baseUrl"
            placeholder="https://erp.example.com/api"
          />
        </el-form-item>
        <el-form-item label="API 凭证">
          <el-input
            v-model="form.apiKey"
            type="password"
            show-password
            placeholder="加密保存，不会回显"
          />
        </el-form-item>
      </template>
      <template v-else>
        <el-form-item label="样本前缀">
          <el-input
            v-model.trim="form.samplePrefix"
            placeholder="DEMO"
          />
        </el-form-item>
        <el-form-item label="客户手机号">
          <el-input
            v-model.trim="form.customerPhone"
            placeholder="匹配订单的消费者手机号"
          />
        </el-form-item>
      </template>
      <el-form-item label="启用">
        <el-switch v-model="form.enabled" />
      </el-form-item>
    </el-form>
    <template #footer>
      <el-button @click="dialogVisible = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="saving"
        @click="createConnection"
      >
        保存
      </el-button>
    </template>
  </el-dialog>
</template>
