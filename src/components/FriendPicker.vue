<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useAccountStore, type Person } from '@/stores/account';
import AppModal from './AppModal.vue';
import Avatar from './Avatar.vue';

/** Pick friends to add to a room. Friends already in it are not offered. */
const props = defineProps<{ open: boolean; exclude: string[] }>();
const emit = defineEmits<{ close: []; pick: [people: Person[]] }>();
const account = useAccountStore();
const chosen = ref<Set<string>>(new Set());

watch(() => props.open, (o) => { if (o) { chosen.value = new Set(); account.loadFriends().catch(() => {}); } });
const list = computed(() => account.friends.filter((p) => !props.exclude.includes(p.id)));
function toggle(id: string) {
  const s = new Set(chosen.value);
  if (s.has(id)) s.delete(id); else s.add(id);
  chosen.value = s;
}
function done() { emit('pick', list.value.filter((p) => chosen.value.has(p.id))); }
</script>

<template>
  <AppModal :open="open" title="Thêm bạn bè vào phòng" @close="emit('close')">
    <ul class="people pick">
      <li v-for="p in list" :key="p.id" :class="{ on: chosen.has(p.id) }" :data-pick="p.email" @click="toggle(p.id)">
        <Avatar :name="p.name" :uid="'u_' + p.id" :size="36" />
        <span class="people-name">{{ p.name }}<small>{{ p.email }}</small></span>
        <input type="checkbox" :checked="chosen.has(p.id)" tabindex="-1" @click.stop="toggle(p.id)" />
      </li>
      <li v-if="!list.length" class="muted empty-li">Không còn bạn bè nào để thêm. Kết bạn ở mục Bạn bè.</li>
    </ul>
    <div class="actions">
      <button class="btn ghost" @click="emit('close')">Huỷ</button>
      <button class="btn" :disabled="!chosen.size" data-test="pick-done" @click="done">Thêm {{ chosen.size || '' }}</button>
    </div>
  </AppModal>
</template>
