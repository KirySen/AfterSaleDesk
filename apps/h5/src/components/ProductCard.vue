<script setup lang="ts">
import { computed } from 'vue';
import {
  availabilityLabels,
  type StorefrontProduct,
} from '../api';
import ProductVisual from './ProductVisual.vue';

const props = defineProps<{
  product: StorefrontProduct;
  favorite: boolean;
}>();

const emit = defineEmits<{
  (event: 'view'): void;
  (event: 'favorite'): void;
  (event: 'consult'): void;
}>();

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

const availabilityClass = computed(() => {
  return `availability-${props.product.availability.toLowerCase()}`;
});
</script>

<template>
  <article class="product-card">
    <div class="product-card-media">
      <button
        type="button"
        class="product-media-button"
        :aria-label="`查看 ${product.name}`"
        @click="emit('view')"
      >
        <ProductVisual :product="product" />
      </button>
      <button
        type="button"
        class="favorite-button"
        :class="{ active: favorite }"
        :aria-label="favorite ? '取消收藏' : '加入收藏'"
        :title="favorite ? '取消收藏' : '加入收藏'"
        @click.stop="emit('favorite')"
      >
        {{ favorite ? '♥' : '♡' }}
      </button>
      <span
        v-if="product.isFeatured"
        class="product-flag"
      >
        精选
      </span>
      <span
        v-if="product.availability !== 'IN_STOCK'"
        class="availability-pill"
        :class="availabilityClass"
      >
        {{ availabilityLabels[product.availability] }}
      </span>
    </div>

    <div class="product-card-body">
      <div class="product-card-meta">
        <span>{{ product.category.name }}</span>
        <span
          v-if="product.brand"
          class="meta-brand"
        >{{ product.brand }}</span>
      </div>
      <h3 class="product-card-name">
        <button
          type="button"
          class="inline-title"
          @click="emit('view')"
        >
          {{ product.name }}
        </button>
      </h3>
      <p
        v-if="product.subtitle"
        class="product-card-subtitle"
      >
        {{ product.subtitle }}
      </p>
      <p
        v-if="product.spec"
        class="product-card-spec"
      >
        {{ product.spec }}
      </p>
      <div class="product-card-price">
        <small>参考展示价</small>
        <strong>{{ priceText }}</strong>
      </div>
      <div class="product-card-actions">
        <button
          type="button"
          class="mini-button ghost"
          @click="emit('view')"
        >
          查看详情
        </button>
        <button
          type="button"
          class="mini-button solid"
          @click="emit('consult')"
        >
          咨询客服
        </button>
      </div>
    </div>
  </article>
</template>
