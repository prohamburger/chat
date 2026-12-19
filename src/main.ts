import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import { installRipple } from './services/ripple';
import './styles/app.css';
import './styles/skins.css';
import './styles/sheet.css';
import './styles/code.css';
import './styles/project.css';
import './styles/music.css';

createApp(App).use(createPinia()).mount('#app');
installRipple();
(window as { __cnBooted?: boolean }).__cnBooted = true;
