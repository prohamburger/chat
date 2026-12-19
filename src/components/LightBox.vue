<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useAppStore } from '@/stores/app';
const app = useAppStore();
const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') app.lightbox = null; };
onMounted(() => addEventListener('keydown', onKey));
onBeforeUnmount(() => removeEventListener('keydown', onKey));
</script>

<template>
  <div v-if="app.lightbox" class="lightbox" @click="app.lightbox = null"><img :src="app.lightbox" alt="" /></div>
</template>
