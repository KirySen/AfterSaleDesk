<script setup lang="ts">
import { computed } from 'vue';
import {
  availabilityLabels,
  type StorefrontProductDetail,
} from '../api';
import ProductVisual from './ProductVisual.vue';
import ProductCard from './ProductCard.vue';

const props = defineProps<{
  product: StorefrontProductDetail;
  favorite: boolean;
  serviceNotice: string;
  onlineSalesMessage: string;
  favorites: string[];
}>();

const emit = defineEmits<{
  (event: 'close'): void;
  (event: 'favorite'): void;
  (event: 'consult'): void;
  (event: 'view', product: StorefrontProductDetail['related'][number]): void;
  (event: 'favorite-related', slug: string): void;
  (event: 'consult-related', product: StorefrontProductDetail['related'][number]): void;
}>();

const gallery = computed(() => {
  const urls = [
    props.product.imageUrl,
    ...(props.product.gallery ?? []),
  ].filter((value): value is string => Boolean(value && value.trim()));
  return [...new Set(urls)];
});

const priceText = computed(() => {
  if (
    props.product.referencePrice === null ||
    props.product.referencePrice === undefined ||
    props.product.referencePrice === ''
  ) {
    return '咨询获取参考价';
  }
  const value = Number(props.product.referencePrice);
  const formatted = Number.isFinite(value)
    ? value.toLocaleString('zh-CN', { maximumFractionDigits: 2 })
    : String(props.product.referencePrice);
  return `${props.product.currency} ${formatted}`;
});
</script>

<template>
  <div class="sheet-backdrop">
    <div class="product-sheet">
      <header class="sheet-header">
        <button
          type="button"
          class="icon-button"
          aria-label="返回"
          @click="emit('close')"
        >
          ←
        </button>
        <span class="sheet-header-title">商品详情</span>
        <button
          type="button"
          class="icon-button"
          :class="{ active: favorite }"
          :aria-label="favorite ? '取消收藏' : '加入收藏'"
          @click="emit('favorite')"
        >
          {{ favorite ? '♥' : '♡' }}
        </button>
      </header>

      <div class="product-sheet-scroll">
        <div class="detail-hero">
          <ProductVisual
            :product="product"
            variant="detail"
          />
          <div
            v-if="gallery.length > 1"
            class="detail-gallery"
          >
            <img
              v-for="url in gallery"
              :key="url"
              :src="url"
              :alt="`${product.name} 展示图`"
            >
          </div>
        </div>

        <section class="detail-block">
          <div class="detail-tags">
            <span class="tag">{{ product.category.name }}</span>
            <span class="tag">{{ product.brand ?? '自有品牌' }}</span>
            <span
              class="tag availability-tag"
              :class="`availability-${product.availability.toLowerCase()}`"
            >
              {{ availabilityLabels[product.availability] }}
            </span>
          </div>
          <h1>{{ product.name }}</h1>
          <p
            v-if="product.subtitle"
            class="detail-subtitle"
          >
            {{ product.subtitle }}
          </p>
          <div class="detail-price-row">
            <div>
              <small>参考展示价</small>
              <strong>{{ priceText }}</strong>
            </div>
            <span class="compliance-pill">仅展示 · 不下单</span>
          </div>
        </section>

        <section class="detail-block detail-facts">
          <h2>商品资料</h2>
          <dl>
            <template v-if="product.origin">
              <dt>产地</dt><dd>{{ product.origin }}</dd>
            </template>
            <template v-if="product.spec">
              <dt>规格</dt><dd>{{ product.spec }}</dd>
            </template>
            <template v-if="product.brand">
              <dt>品牌</dt><dd>{{ product.brand }}</dd>
            </template>
            <dt>分类</dt><dd>{{ product.category.name }}</dd>
          </dl>
          <p class="detail-description">
            {{ product.description }}
          </p>
          <div
            v-if="product.tags.length"
            class="detail-tag-list"
          >
            <span
              v-for="tag in product.tags"
              :key="tag"
              class="soft-tag"
            >
              #{{ tag }}
            </span>
          </div>
        </section>

        <section class="detail-compliance">
          <strong>展示与合规说明</strong>
          <p>{{ serviceNotice }}</p>
          <p>{{ onlineSalesMessage }}</p>
        </section>

        <section
          v-if="product.related.length"
          class="detail-block"
        >
          <div class="section-heading-row">
            <h2>同分类推荐</h2>
            <span>看看其他资料</span>
          </div>
          <div class="product-grid">
            <ProductCard
              v-for="item in product.related"
              :key="item.slug"
              :product="item"
              :favorite="favorites.includes(item.slug)"
              @view="emit('view', item)"
              @favorite="emit('favorite-related', item.slug)"
              @consult="emit('consult-related', item)"
            />
          </div>
        </section>
      </div>

      <footer class="sheet-footer">
        <button
          type="button"
          class="button primary full"
          @click="emit('consult')"
        >
          咨询人工客服
        </button>
      </footer>
    </div>
  </div>
</template>
