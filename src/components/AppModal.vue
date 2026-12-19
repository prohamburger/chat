<script setup lang="ts">
import { onMounted, ref, watch } from 'vue';

/** A modal <dialog>. Closing by Esc or the × button emits "close" unless locked. */
const props = defineProps<{ open: boolean; title: string; locked?: boolean; wide?: boolean }>();
const emit = defineEmits<{ close: [] }>();
const el = ref<HTMLDialogElement>();

function sync() {
  if (!el.value) return;
  if (props.open && !el.value.open) el.value.showModal();
  if (!props.open && el.value.open) el.value.close();
}
watch(() => props.open, sync);
onMounted(sync);
function cancel() { if (!props.locked) emit('close'); }
</script>

<template>
  <dialog ref="el" class="dlg modal" :class="{ wide }" @cancel.prevent="cancel">
    <div v-if="open" class="modal-body">
      <div class="modal-head">
        <h2>{{ title }}</h2>
        <button v-if="!locked" type="button" class="icon-btn sm" title="Đóng" aria-label="Đóng" @click="emit('close')">×</button>
      </div>
      <slot />
    </div>
  </dialog>
</template>
