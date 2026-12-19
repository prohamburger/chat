<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { colorFor } from '@/lib/text';
import { avatarUrl } from '@/services/api';
import { useAccountStore } from '@/stores/account';

/** Initials on a colour, or the person's photo when they have an account with one (uid "u_<id>"). */
const props = defineProps<{ name: string; size?: number; online?: boolean; square?: boolean; initials?: number; uid?: string }>();
const account = useAccountStore();
const broken = ref(false);

const label = computed(() => {
  const words = (props.name || '?').trim().split(/\s+/).filter(Boolean);
  const n = props.initials ?? 1;
  const pick = n > 1 && words.length > 1 ? [words[0], words[words.length - 1]] : words.slice(0, 1);
  return pick.map((w) => Array.from(w)[0] || '').join('').toUpperCase() || '?';
});
const photo = computed(() => {
  const uid = props.uid || '';
  const v = account.avatars[uid];
  return uid.startsWith('u_') && v > 0 && !broken.value ? avatarUrl(uid.slice(2), v) : '';
});
watch(() => props.uid + ':' + (props.uid ? account.avatars[props.uid] : ''), () => { broken.value = false; });
</script>

<template>
  <span class="avatar" :class="{ square, photo: !!photo }" :style="{ width: (size ?? 40) + 'px', height: (size ?? 40) + 'px', fontSize: Math.round((size ?? 40) * 0.4) + 'px', background: colorFor(name || '?') }" :title="name">
    <img v-if="photo" :src="photo" alt="" loading="lazy" @error="broken = true" />
    <template v-else>{{ label }}</template>
    <i v-if="online" class="online-dot" />
  </span>
</template>
