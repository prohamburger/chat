<script setup lang="ts">
import { ref } from 'vue';
import { EMOJI_SETS } from '@/lib/emoji-data';
import { STICKERS, stickerUrl } from '@/lib/stickers';

const emit = defineEmits<{ emoji: [e: string]; sticker: [id: string] }>();
const tab = ref<'emoji' | 'sticker'>('emoji');
const sets = EMOJI_SETS as { icon: string; label: string; list: string[] }[];
const cat = ref(0);
</script>

<template>
  <div class="picker" role="dialog" aria-label="Chọn emoji hoặc sticker" @mousedown.prevent>
    <div class="picker-tabs">
      <button :class="{ active: tab === 'emoji' }" @click="tab = 'emoji'">Emoji</button>
      <button :class="{ active: tab === 'sticker' }" data-test="sticker-tab" @click="tab = 'sticker'">Sticker</button>
    </div>
    <template v-if="tab === 'emoji'">
      <div class="picker-cats">
        <button v-for="(s, i) in sets" :key="s.label" :class="{ active: cat === i }" :title="s.label" @click="cat = i">{{ s.icon }}</button>
      </div>
      <div class="emoji-grid">
        <button v-for="e in sets[cat].list" :key="e" class="emo" @click="emit('emoji', e)">{{ e }}</button>
      </div>
    </template>
    <div v-else class="sticker-grid">
      <button v-for="s in STICKERS" :key="s[0]" class="stk" :title="s[5]" :data-sticker="s[0]" @click="emit('sticker', s[0])"><img :src="stickerUrl(s[0])" :alt="s[5]" /></button>
    </div>
  </div>
</template>
