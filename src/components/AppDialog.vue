<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useAppStore } from '@/stores/app';

const app = useAppStore();
const el = ref<HTMLDialogElement>();
const input = ref<HTMLInputElement>();
const value = ref('');

watch(() => app.dialog, async (d) => {
  if (!el.value) return;
  if (!d) { if (el.value.open) el.value.close(); return; }
  value.value = d.value || '';
  if (!el.value.open) el.value.showModal();
  await nextTick();
  if (d.input) { input.value?.focus(); input.value?.select(); }
});

function submit() {
  const d = app.dialog;
  if (!d) return;
  if (!d.input) return app.closeDialog(true);
  const v = value.value.trim();
  if (v) app.closeDialog(v.slice(0, 40));
}
function cancel(e?: Event) {
  if (app.dialog && app.dialog.cancellable === false) { e?.preventDefault(); return; }
  app.closeDialog(app.dialog?.input ? null : false);
}
</script>

<template>
  <dialog ref="el" class="dlg" @cancel.prevent="cancel">
    <form v-if="app.dialog" @submit.prevent="submit">
      <h2>{{ app.dialog.title }}</h2>
      <p v-if="app.dialog.text">{{ app.dialog.text }}</p>
      <input v-if="app.dialog.input" ref="input" v-model="value" maxlength="40" autocomplete="off" :placeholder="app.dialog.placeholder" required />
      <div class="actions">
        <button v-if="app.dialog.cancellable !== false" type="button" class="btn ghost" @click="cancel()">Huỷ</button>
        <button type="submit" class="btn" :class="{ danger: app.dialog.danger }">{{ app.dialog.ok || 'Lưu' }}</button>
      </div>
    </form>
  </dialog>
</template>
