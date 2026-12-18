// Source of lib/p2p.mjs: bundled so the app doesn't depend on a CDN at runtime.
// Rebuild:
//   npm i trystero@0.27.0 @noble/secp256k1@3.3.0 esbuild@0.24
//   npx esbuild lib/p2p-entry.mjs --bundle --format=esm --minify --target=es2020 --legal-comments=none --outfile=lib/p2p.mjs
export { joinRoom, defaultRelayUrls } from 'trystero';
export { schnorr } from '@noble/secp256k1';
