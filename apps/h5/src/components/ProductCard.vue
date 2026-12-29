<script setup lang="ts">
import { computed } from 'vue';
import {
  availabilityLabels,
  type StorefrontProduct,
} from '../api';
import ProductVisual from './ProductVisual.vue';

const props = withDefaults(
  defineProps<{
    product: StorefrontProduct;
    favorite: boolean;
    checkoutAvailable?: boolean;
    learningMode?: boolean;
  }>(),
  { checkoutAvailable: false, learningMode: false },
);

const emit = defineEmits<{
  (event: 'view'): void;
  (event: 'favorite'): void;
  (event: 'consult'): void;
  (event: 'add-to-cart'): void;
}>();

const inStock = computed(
  () => props.product.stock === undefined || Number(props.product.stock) > 0,
);

const purchasable = computed(
  () =>
    Boolean(props.product.id) &&
    props.product.referencePrice !== null &&
    props.product.referencePrice !== undefined &&
    props.product.referencePrice !== '' &&
    (props.product.onlineSaleEligible === true || props.learningMode) &&
    props.product.availability !== 'SOLD_OUT' &&
    props.product.availability !== 'INQUIRY' &&
    inStock.value,
);

const purchaseBlockedReason = computed(() => {
  if (!props.checkoutAvailable) return '商城线上交易总开关未开放';
  if (!props.product.onlineSaleEligible && !props.learningMode) {
    return '商品尚未获准线上销售';
  }
  if (
    props.product.referencePrice === null ||
    props.product.referencePrice === undefined ||
    props.product.referencePrice === ''
  ) {
    return '尚未设置参考售价';
  }
  if (props.product.availability === 'SOLD_OUT') return '商品暂时售罄';
  if (props.product.availability === 'INQUIRY') {
    return '当前仅支持咨询，暂不可加购';
  }
  if (!inStock.value) return '商品库存不足';
  return '';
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
        <small>
          {{ checkoutAvailable && product.onlineSaleEligible ? '线上售价' : '参考展示价' }}
        </small>
        <strong>{{ priceText }}</strong>
      </div>
      <small
        v-if="purchaseBlockedReason"
        class="product-purchase-hint"
      >
        {{ purchaseBlockedReason }}
      </small>
      <div class="product-card-actions">
        <template v-if="checkoutAvailable && purchasable">
          <button
            type="button"
            class="mini-button solid"
            @click="emit('add-to-cart')"
          >
            加入购物车
          </button>
          <button
            type="button"
            class="mini-button ghost"
            @click="emit('view')"
          >
            查看详情
          </button>
        </template>
        <template v-else>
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
        </template>
      </div>
    </div>
  </article>
</template>
