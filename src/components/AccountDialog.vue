<script setup lang="ts">
import { ref, watch } from 'vue';
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import AppModal from './AppModal.vue';
import Avatar from './Avatar.vue';
import Icon from './Icon.vue';

const account = useAccountStore();
const app = useAppStore();
const name = ref('');
const devices = ref<Awaited<ReturnType<typeof account.sessions>>>([]);
const fileInput = ref<HTMLInputElement>();
const saving = ref(false);

watch(() => account.accountOpen, async (open) => {
  if (!open) return;
  name.value = account.user?.name || '';
  try { devices.value = await account.sessions(); } catch { devices.value = []; }
});

async function saveName() {
  const n = name.value.trim();
  if (!n || n === account.user?.name) return;
  saving.value = true;
  try { await account.updateProfile({ name: n }); app.toast('Đã đổi tên'); } catch (e) { app.toast((e as Error).message); } finally { saving.value = false; }
}

/** Square crop, 192 px JPEG. */
async function squareJpeg(file: File): Promise<string> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
  const side = Math.min(bmp.width, bmp.height);
  const c = document.createElement('canvas');
  c.width = c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 192, 192);
  g.drawImage(bmp, (bmp.width - side) / 2, (bmp.height - side) / 2, side, side, 0, 0, 192, 192);
  return c.toDataURL('image/jpeg', 0.82);
}
async function pickAvatar(e: Event) {
  const f = (e.target as HTMLInputElement).files?.[0];
  (e.target as HTMLInputElement).value = '';
  if (!f || !f.type.startsWith('image/')) return;
  saving.value = true;
  try { await account.updateProfile({ avatar: await squareJpeg(f) }); app.toast('Đã đổi ảnh đại diện'); } catch (er) { app.toast((er as Error).message || 'Không đọc được ảnh'); } finally { saving.value = false; }
}
async function removeAvatar() {
  await account.updateProfile({ avatar: null });
}
async function endSession(id: string) {
  await account.endSession(id);
  devices.value = devices.value.filter((d) => d.id !== id);
  app.toast('Đã đăng xuất thiết bị đó');
}
async function newCode() {
  const ok = await app.ask({ title: 'Tạo mã khôi phục mới?', text: 'Mã cũ sẽ không dùng được nữa.', ok: 'Tạo mã mới', input: false });
  if (ok) await account.newRecovery();
}
const when = (ts: number) => new Date(ts).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
</script>

<template>
  <AppModal :open="account.accountOpen && !!account.user" title="Tài khoản" wide @close="account.accountOpen = false">
    <template v-if="account.user">
      <div class="profile">
        <button class="profile-photo" title="Đổi ảnh đại diện" :disabled="saving" @click="fileInput?.click()">
          <Avatar :name="account.user.name" :uid="account.myUid" :size="84" />
          <span class="cam"><Icon name="camera" :size="16" /></span>
        </button>
        <input ref="fileInput" type="file" accept="image/*" hidden data-test="avatar-file" @change="pickAvatar" />
        <div class="profile-main">
          <form class="row-form" @submit.prevent="saveName">
            <input v-model="name" maxlength="40" aria-label="Tên hiển thị" data-test="profile-name" />
            <button class="btn" :disabled="saving || !name.trim() || name.trim() === account.user.name" data-test="profile-save">Lưu</button>
          </form>
          <p class="muted">{{ account.user.email }}</p>
          <button v-if="account.user.avatarV" class="link-btn" @click="removeAvatar">Bỏ ảnh đại diện</button>
        </div>
      </div>

      <section class="info-sec">
        <h4><Icon name="key" :size="18" /> Mã khôi phục</h4>
        <p class="muted">Dùng khi đăng nhập trên máy mới mà không còn thiết bị cũ.</p>
        <button class="btn ghost" :disabled="account.stage !== 'ready'" @click="newCode">Tạo mã khôi phục mới</button>
      </section>

      <section class="info-sec">
        <h4><Icon name="devices" :size="18" /> Thiết bị đang đăng nhập</h4>
        <ul class="devices">
          <li v-for="d in devices" :key="d.id">
            <div><b>{{ d.device || 'Thiết bị' }}</b><small>{{ d.current ? 'Thiết bị này' : 'Dùng lần cuối ' + when(d.lastSeen) }}</small></div>
            <button v-if="!d.current" class="link-btn danger" @click="endSession(d.id)">Đăng xuất</button>
          </li>
        </ul>
      </section>

      <button class="leave" data-test="logout" @click="account.logout()"><Icon name="logout" :size="18" /> Đăng xuất khỏi thiết bị này</button>
    </template>
  </AppModal>
</template>
