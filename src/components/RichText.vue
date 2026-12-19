<script setup lang="ts">
import { computed } from 'vue';
import { textParts } from '@/lib/text';

const props = defineProps<{ text: string; query?: string }>();
const parts = computed(() => textParts(props.text, props.query || ''));
</script>

<template>
  <template v-for="(p, i) in parts" :key="i"
    ><a v-if="p.href" :href="p.href" target="_blank" rel="noopener noreferrer"><mark v-if="p.mark">{{ p.t }}</mark><template v-else>{{ p.t }}</template></a
    ><mark v-else-if="p.mark">{{ p.t }}</mark
    ><template v-else>{{ p.t }}</template></template
  >
</template>
