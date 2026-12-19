<script setup lang="ts">
import { computed } from 'vue';
import { colorFor } from '@/lib/text';

const props = defineProps<{ name: string; size?: number; online?: boolean; square?: boolean; initials?: number }>();
const label = computed(() => {
  const words = (props.name || '?').trim().split(/\s+/).filter(Boolean);
  const n = props.initials ?? 1;
  const pick = n > 1 && words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return pick.map((w) => Array.from(w)[0] || '').join('').toUpperCase() || '?';
});
</script>

<template>
  <span class="avatar" :class="{ square }" :style="{ width: (size ?? 40) + 'px', height: (size ?? 40) + 'px', fontSize: Math.round((size ?? 40) * 0.4) + 'px', background: colorFor(name || '?') }" :title="name">
    {{ label }}
    <i v-if="online" class="online-dot" />
  </span>
</template>
