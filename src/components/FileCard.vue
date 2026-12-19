<script setup lang="ts">
import { ref } from 'vue';
import { fmtSize } from '@/lib/text';
import { saveAs } from '@/services/files';
import { useAppStore } from '@/stores/app';
import { useChatStore } from '@/stores/chat';
import type { FileRef } from '@/types';
import Icon from './Icon.vue';

const props = defineProps<{ file: FileRef }>();
const chat = useChatStore();
const app = useAppStore();
const busy = ref(false);

async function download() {
  if (busy.value) return;
  busy.value = true;
  const url = await chat.attachmentUrl(props.file.i, props.file.type);
  busy.value = false;
  if (!url) return app.toast('Tệp không còn trên máy chủ');
  saveAs(url, props.file.name);
}
const ext = (n: string) => (n.split('.').pop() || '').slice(0, 4).toUpperCase();
</script>

<template>
  <button class="file-card" :title="'Tải ' + file.name" @click.stop="download">
    <span class="file-ic"><Icon name="file" /><b v-if="ext(file.name)">{{ ext(file.name) }}</b></span>
    <span class="file-meta"><span class="file-name">{{ file.name }}</span><span class="file-size">{{ fmtSize(file.size) }}</span></span>
    <span class="file-dl"><span v-if="busy" class="spin" /><Icon v-else name="download" :size="20" /></span>
  </button>
</template>
