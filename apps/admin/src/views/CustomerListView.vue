<script setup lang="ts">
import { onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api, type CustomerSummary, type Page } from '../api/http';

const router = useRouter();
const rows = ref<CustomerSummary[]>([]);
const loading = ref(false);
const pagination = reactive({ page: 1, pageSize: 20, total: 0 });
const keyword = ref('');

async function load() {
  loading.value = true;
  try {
    const query = new URLSearchParams({
      page: String(pagination.page),
      pageSize: String(pagination.pageSize),
    });
    if (keyword.value) query.set('keyword', keyword.value);
    const response = await api.get<Page<CustomerSummary>>(`/customers?${query}`);
    rows.value = response.items;
    Object.assign(pagination, response.pagination);
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '客户加载失败');
  } finally {
    loading.value = false;
  }
}

function search() {
  pagination.page = 1;
  void load();
}

watch(() => pagination.page, load);
onMounted(load);
</script>

<template>
  <section class="page-heading">
    <div>
      <p class="eyebrow">
        CUSTOMERS
      </p>
      <h1>客户管理</h1>
      <p>查看客户资料、订单、售后历史与内部回访</p>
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
        v-model.trim="keyword"
        placeholder="按姓名或手机号搜索"
        clearable
        @keyup.enter="search"
      />
      <el-button
        type="primary"
        @click="search"
      >
        查询
      </el-button>
      <el-button @click="keyword = ''; search()">
        重置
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
      empty-text="暂无客户"
      @row-click="(row: CustomerSummary) => router.push(`/customers/${row.id}`)"
    >
      <el-table-column
        prop="name"
        label="姓名"
        min-width="150"
      />
      <el-table-column
        label="手机号"
        min-width="150"
      >
        <template #default="{ row }">
          {{ row.phone ?? '—' }}
        </template>
      </el-table-column>
      <el-table-column
        label="订单数"
        width="90"
      >
        <template #default="{ row }">
          {{ row._count.orders }}
        </template>
      </el-table-column>
      <el-table-column
        label="工单数"
        width="90"
      >
        <template #default="{ row }">
          {{ row._count.tickets }}
        </template>
      </el-table-column>
      <el-table-column
        label="回访任务"
        width="100"
      >
        <template #default="{ row }">
          {{ row._count.followUps }}
        </template>
      </el-table-column>
      <el-table-column
        label="注册时间"
        min-width="170"
      >
        <template #default="{ row }">
          {{ new Date(row.createdAt).toLocaleString('zh-CN') }}
        </template>
      </el-table-column>
      <el-table-column
        label=""
        width="80"
        align="right"
      >
        <template #default>
          <el-button
            link
            type="primary"
          >
            查看 →
          </el-button>
        </template>
      </el-table-column>
    </el-table>
    <div class="pagination-row">
      <span>共 {{ pagination.total }} 位客户</span>
      <el-pagination
        v-model:current-page="pagination.page"
        :page-size="pagination.pageSize"
        :total="pagination.total"
        layout="prev, pager, next"
        background
      />
    </div>
  </el-card>
</template>
