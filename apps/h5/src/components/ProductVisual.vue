<script setup lang="ts">
import { computed } from 'vue';
import type { StorefrontProduct } from '../api';

const props = withDefaults(
  defineProps<{
    product: Pick<
      StorefrontProduct,
      'name' | 'slug' | 'imageUrl' | 'category'
    >;
    variant?: 'hero' | 'card' | 'detail';
  }>(),
  { variant: 'card' },
);

const glyph = computed(() => {
  if (props.product.category.icon) return props.product.category.icon;
  return props.product.name.trim().slice(0, 1) || '品';
});

const tone = computed(() => {
  const seed = props.product.slug
    .split('')
    .reduce((total, char) => total + char.charCodeAt(0), 0);
  return seed % 4;
});
</script>

<template>
  <div
    class="product-visual"
    :class="[`visual-${variant}`, `tone-${tone}`]"
  >
    <img
      v-if="product.imageUrl"
      :src="product.imageUrl"
      :alt="product.name"
      :loading="variant === 'hero' ? 'eager' : 'lazy'"
    >
    <template v-else>
      <span class="visual-orbit orbit-one" />
      <span class="visual-orbit orbit-two" />
      <span class="visual-glyph">{{ glyph }}</span>
      <span class="visual-caption">{{ product.category.name }}</span>
    </template>
  </div>
</template>
