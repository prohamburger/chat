<script setup lang="ts">
import { computed, ref } from 'vue';
import { useAccountStore } from '@/stores/account';
import { useAppStore } from '@/stores/app';
import AppModal from './AppModal.vue';
import Icon from './Icon.vue';

/**
 * Account key screens:
 *  - a new recovery code, shown once;
 *  - a new device: get the key from another device, or with the recovery code.
 */
const account = useAccountStore();
const app = useAppStore();
const code = ref('');
const wrong = ref(false);
const saved = ref(false);

const needsKey = computed(() => account.stage === 'setup' && !!account.user?.hasKeys);

async function copyCode() {
  try { await navigator.clipboard.writeText(account.recoveryShown); app.toast('Đã chép mã khôi phục'); } catch { app.toast('Hãy tự ghi lại mã'); }
}
function doneCode() { account.recoveryShown = ''; saved.value = false; }
async function recover() {
  wrong.value = false;
  if (!(await account.useRecovery(code.value))) wrong.value = true;
  else code.value = '';
}
</script>

<template>
  <AppModal :open="!!account.recoveryShown" title="Mã khôi phục của bạn" locked>
    <p class="modal-lead">Ghi lại mã này và cất kỹ (ví dụ chụp ảnh, lưu trong trình quản lý mật khẩu). Khi đăng nhập trên máy mới mà không còn thiết bị cũ, đây là cách duy nhất để đọc lại các phòng của bạn.</p>
    <div class="recovery-code" data-test="recovery-code">{{ account.recoveryShown }}</div>
    <button class="btn ghost wide" @click="copyCode"><Icon name="copy" :size="18" /> Chép mã</button>
    <label class="check"><input v-model="saved" type="checkbox" data-test="recovery-saved" /> Tôi đã lưu mã ở nơi an toàn</label>
    <div class="actions"><button class="btn" :disabled="!saved" data-test="recovery-done" @click="doneCode">Xong</button></div>
  </AppModal>

  <AppModal :open="needsKey && !account.recoveryShown" title="Mở khoá trên thiết bị này" locked>
    <p class="modal-lead">Các phòng của bạn được mã hoá bằng khoá chỉ thiết bị của bạn giữ. Chọn một cách để chuyển khoá sang thiết bị này:</p>

    <section class="key-way">
      <h3><Icon name="devices" :size="20" /> Duyệt từ thiết bị khác</h3>
      <template v-if="account.link">
        <p>Mở Chat nhanh trên thiết bị đã đăng nhập. Nó sẽ hỏi cho phép thiết bị mới; kiểm tra mã trùng với mã này:</p>
        <div class="recovery-code small" data-test="link-code">{{ account.link.code.slice(0, 3) }} {{ account.link.code.slice(3) }}</div>
        <p class="muted">Đang chờ… (mã hết hạn sau 10 phút)</p>
        <button class="btn ghost" @click="account.cancelLink()">Huỷ</button>
      </template>
      <button v-else class="btn" data-test="link-start" @click="account.requestLink()">Gửi yêu cầu duyệt</button>
    </section>

    <section class="key-way">
      <h3><Icon name="key" :size="20" /> Nhập mã khôi phục</h3>
      <form class="row-form" @submit.prevent="recover">
        <input v-model="code" placeholder="XXXXX-XXXXX-XXXXX-XXXXX" autocomplete="off" autocapitalize="characters" spellcheck="false" data-test="recovery-input" required />
        <button class="btn" :disabled="account.busy" data-test="recovery-go">Mở khoá</button>
      </form>
      <p v-if="wrong" class="error">Mã không đúng.</p>
    </section>

    <div class="key-foot">
      <button class="link-btn danger" @click="account.resetKeys()">Mất cả hai? Tạo khoá mới</button>
      <button class="link-btn" @click="account.logout()">Đăng xuất</button>
    </div>
  </AppModal>
</template>
