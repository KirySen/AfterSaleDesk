<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api, type FollowUpTask, type Page } from '../api/http';
import { followUpStatusLabels } from '../labels';

const rows = ref<FollowUpTask[]>([]);
const loading = ref(false);
const status = ref('');
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const completeDialog = ref(false);
const activeTask = ref<FollowUpTask | null>(null);
const result = ref('');
const saving = ref(false);

async function load() {
  loading.value = true;
  try {
    const query = new URLSearchParams({
      page: String(pagination.page),
      pageSize: String(pagination.pageSize),
    });
    if (status.value) query.set('status', status.value);
    const response = await api.get<Page<FollowUpTask>>(`/follow-ups?${query}`);
    rows.value = response.items;
    Object.assign(pagination, response.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '回访任务加载失败');
  } finally {
    loading.value = false;
  }
}

function openComplete(task: FollowUpTask) {
  activeTask.value = task;
  result.value = '';
  completeDialog.value = true;
}

async function complete() {
  if (!activeTask.value || !result.value.trim()) {
    ElMessage.warning('请填写回访结果');
    return;
  }
  saving.value = true;
  try {
    await api.patch(`/follow-ups/${activeTask.value.id}`, {
      status: 'COMPLETED',
      result: result.value.trim(),
    });
    completeDialog.value = false;
    ElMessage.success('回访任务已完成');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '回访任务更新失败');
  } finally {
    saving.value = false;
  }
}

async function cancelTask(task: FollowUpTask) {
  try {
    await ElMessageBox.confirm(`确定取消回访任务「${task.title}」吗？`, '取消任务', {
      confirmButtonText: '取消任务',
      cancelButtonText: '返回',
      type: 'warning',
    });
  } catch {
    return;
  }
  try {
    await api.patch(`/follow-ups/${task.id}`, { status: 'CANCELLED' });
    ElMessage.success('回访任务已取消');
    await load();
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '回访任务取消失败');
  }
}

watch([() => pagination.page, status], load);
onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        FOLLOW-UPS
      </p>
      <h1>人工回访任务</h1>
      <p>由客服手动执行回访并记录结果，系统不会自动向消费者发送消息</p>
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
      <el-select
        v-model="status"
        placeholder="全部状态"
        clearable
        @change="pagination.page = 1"
      >
        <el-option
          v-for="(label, value) in followUpStatusLabels"
          :key="value"
          :label="label"
          :value="value"
        />
      </el-select>
      <el-button
        type="primary"
        @click="load"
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
      empty-text="暂无回访任务，可在客户详情中创建"
    >
      <el-table-column
        prop="title"
        label="任务"
        min-width="190"
      />
      <el-table-column
        label="客户"
        min-width="130"
      >
        <template #default="{ row }">
          {{ row.customer?.name ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="关联"
        min-width="150"
      >
        <template #default="{ row }">
          {{ row.ticket?.ticketNo ?? row.order?.orderNo ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="负责人"
        min-width="150"
      >
        <template #default="{ row }">
          {{ row.assignee?.email ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="到期时间"
        min-width="160"
      >
        <template #default="{ row }">
          {{ new Date(row.dueAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
      <el-table-column
        label="状态"
        width="100"
      >
        <template #default="{ row }">
          <el-tag
            :type="row.status === 'COMPLETED' ? 'success' : row.status === 'CANCELLED' ? 'info' : 'warning'"
          >
            {{ followUpStatusLabels[row.status] ?? row.status }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column
        label="结果"
        min-width="170"
        show-overflow-tooltip
      >
        <template #default="{ row }">
          {{ row.result ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="操作"
        width="150"
        align="right"
      >
        <template #default="{ row }">
          <template v-if="row.status === 'PENDING'">
            <el-button
              link
              type="primary"
              @click="openComplete(row)"
            >
              完成
            </el-button>
            <el-button
              link
              type="danger"
              @click="cancelTask(row)"
            >
              取消
            </el-button>
          </template>
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-row">
      <span>共 {{ pagination.total }} 条回访任务</span>
      <el-pagination
        v-model:current-page="pagination.page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
        layout="prev, pager, next"
        background
      />
    </div>
  </el-card>

  <el-dialog
    v-model="completeDialog"
    title="完成回访任务"
    width="460px"
  >
    <p class="dialog-hint">
      {{ activeTask?.title }} · {{ activeTask?.customer?.name }}
    </p>
    <el-input
      v-model="result"
      type="textarea"
      :rows="4"
      maxlength="2000"
      placeholder="记录本次人工回访的结果与客户反馈"
    />
    <template #footer>
      <el-button @click="completeDialog = false">
        取消
      </el-button>
      <el-button
        type="primary"
        :loading="saving"
        @click="complete"
      >
        保存结果
      </el-button>
    </template>
  </el-dialog>
</template>
