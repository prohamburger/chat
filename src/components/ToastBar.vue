<script setup lang="ts">
import { useAppStore } from '@/stores/app';
const app = useAppStore();
</script>

<template>
  <div class="toast" :class="{ show: !!app.toastText }" role="status">{{ app.toastText }}</div>
</template>
