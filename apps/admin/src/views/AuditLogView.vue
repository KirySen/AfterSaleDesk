<script setup lang="ts">
import { onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { api, type Page } from '../api/http';

interface AuditLog {
  id: string;
  actorId: string;
  actorType: string;
  actorRole: string | null;
  action: string;
  entityType: string;
  entityId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
}

const rows = ref<AuditLog[]>([]);
const loading = ref(false);
const page = reactive({ page: 1, pageSize: 25, total: 0 });
const filters = reactive({ entityType: '', action: '', entityId: '' });

async function load() {
  loading.value = true;
  try {
    const query = new URLSearchParams({
      page: String(page.page),
      pageSize: String(page.pageSize),
    });
    for (const [key, value] of Object.entries(filters)) {
      if (value) query.set(key, value);
    }
    const result = await api.get<Page<AuditLog>>(`/audit-logs?${query}`);
    rows.value = result.items;
    Object.assign(page, result.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '审计日志加载失败');
  } finally {
    loading.value = false;
  }
}

function metadataText(metadata: AuditLog['metadata']) {
  return metadata ? JSON.stringify(metadata) : '—';
}

onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        AUDIT TRAIL
      </p>
      <h1>操作审计</h1>
      <p>本租户内的工单和账号操作记录</p>
    </div>
    <el-button
      :loading="loading"
      @click="load"
    >
      刷新
    </el-button>
  </section>
  <el-card
    class="filter-card"
    shadow="never"
  >
    <div class="filter-row">
      <el-input
        v-model.trim="filters.entityType"
        placeholder="资源类型，如 TICKET"
        clearable
      />
      <el-input
        v-model.trim="filters.action"
        placeholder="操作名称"
        clearable
      />
      <el-input
        v-model.trim="filters.entityId"
        placeholder="资源 ID"
        clearable
      />
      <el-button
        type="primary"
        @click="page.page = 1; load()"
      >
        查询
      </el-button>
    </div>
  </el-card>
  <el-card
    class="table-card"
    shadow="never"
  >
    <el-table
      v-loading="loading"
      :data="rows"
      row-key="id"
      empty-text="暂无审计记录"
    >
      <el-table-column
        label="时间"
        min-width="180"
      >
        <template #default="{ row }">
          {{ new Date(row.createdAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
      <el-table-column
        prop="action"
        label="操作"
        min-width="190"
      />
      <el-table-column
        label="操作者"
        min-width="190"
      >
        <template #default="{ row }">
          {{ row.actorType }} · {{ row.actorRole ?? '—' }} · {{ row.actorId }}
        </template>
      </el-table-column>
      <el-table-column
        label="资源"
        min-width="190"
      >
        <template #default="{ row }">
          {{ row.entityType }} · {{ row.entityId }}
        </template>
      </el-table-column>
      <el-table-column
        label="元数据"
        min-width="240"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ metadataText(row.metadata) }}
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-row">
      <span>共 {{ page.total }} 条记录</span>
      <el-pagination
        v-model:current-page="page.page"
        :page-size="page.pageSize"
        :total="page.total"
        layout="prev, pager, next"
        background
        @current-change="load"
      />
    </div>
  </el-card>
</template>
