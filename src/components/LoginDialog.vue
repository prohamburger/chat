<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import AppModal from './AppModal.vue';

/**
 * Sign in with Google (Google Identity Services button). In "welcome" mode
 * (first visit) it also lets people go on without an account, with just a name.
 */
const account = useAccountStore();
const app = useAppStore();
const gbtn = ref<HTMLDivElement>();
const guestName = ref('');
const devEmail = ref('');
const devName = ref('');
const gisError = ref('');

interface Gis { accounts: { id: { initialize(o: object): void; renderButton(el: HTMLElement, o: object): void } } }
let gisLoading: Promise<Gis> | null = null;
function loadGis(): Promise<Gis> {
  const w = window as unknown as { google?: Gis };
  if (w.google?.accounts) return Promise.resolve(w.google);
  gisLoading ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.onload = () => (w.google ? resolve(w.google) : reject(new Error('gis')));
    s.onerror = () => { gisLoading = null; reject(new Error('gis')); };
    document.head.appendChild(s);
  });
  return gisLoading;
}

async function renderGoogle() {
  gisError.value = '';
  const id = account.config.googleClientId;
  if (!id) return;
  try {
    const g = await loadGis();
    await nextTick();
    if (!gbtn.value) return;
    g.accounts.id.initialize({ client_id: id, callback: (r: { credential: string }) => account.loginGoogle(r.credential), ux_mode: 'popup', use_fedcm_for_button: true });
    g.accounts.id.renderButton(gbtn.value, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', locale: 'vi', width: 300 });
  } catch {
    gisError.value = 'Không tải được nút Google. Kiểm tra mạng rồi thử lại.';
  }
}
watch(() => [account.loginOpen, account.config.googleClientId] as const, ([open]) => { if (open) renderGoogle(); }, { immediate: true });

function goGuest() {
  const n = guestName.value.trim().slice(0, 40);
  if (!n) return;
  app.setMyName(n);
  account.loginOpen = false;
}
function close() {
  if (account.loginOpen === 'welcome') return; // a name or an account is needed first
  account.loginOpen = false;
}
</script>

<template>
  <AppModal :open="!!account.loginOpen" :title="account.loginOpen === 'welcome' ? 'Chào bạn 👋' : 'Đăng nhập'" :locked="account.loginOpen === 'welcome'" @close="close">
    <p class="modal-lead">Đăng nhập để dùng trên nhiều thiết bị, kết bạn và nhắn riêng. Tin nhắn vẫn được mã hoá đầu-cuối.</p>
    <div class="login-google">
      <div v-if="account.config.googleClientId" ref="gbtn" class="gbtn" data-test="google-btn" />
      <p v-else class="muted">Đăng nhập Google chưa được bật trên máy chủ này.</p>
      <p v-if="gisError" class="error">{{ gisError }}</p>
      <p v-if="account.busy" class="muted">Đang đăng nhập…</p>
      <small class="legal"><a href="/privacy.html" target="_blank">Quyền riêng tư</a> · <a href="/terms.html" target="_blank">Điều khoản</a></small>
    </div>
    <form v-if="account.config.devLogin" class="dev-login" @submit.prevent="account.loginDev(devEmail, devName)">
      <small>Đăng nhập thử (chỉ máy local)</small>
      <input v-model="devEmail" type="email" placeholder="email" data-test="dev-email" required />
      <input v-model="devName" placeholder="tên" data-test="dev-name" />
      <button class="btn" data-test="dev-login">Đăng nhập thử</button>
    </form>
    <template v-if="account.loginOpen === 'welcome'">
      <div class="or"><span>hoặc dùng ngay, không cần tài khoản</span></div>
      <form class="guest" @submit.prevent="goGuest">
        <input v-model="guestName" maxlength="40" placeholder="Tên hiển thị của bạn" autocomplete="nickname" data-test="guest-name" required />
        <button class="btn" data-test="guest-go">Vào chat</button>
      </form>
    </template>
  </AppModal>
</template>
