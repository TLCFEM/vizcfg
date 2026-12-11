import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';
import { solid_two_compat_plugin } from './vite-plugin-solid2-compat.ts';

export default defineConfig({
    plugins: [solid_two_compat_plugin(), solid({ start: true, diagnostics: true })],
    server: {
        allowedHosts: ['drum'],
        host: true,
        port: 3000,
    },
    optimizeDeps: {
        exclude: ['@ark-ui/solid', '@zag-js/solid', '@solid-primitives/keyed'],
    },
    resolve: {
        dedupe: ['solid-js', '@solidjs/web'],
    },
    build: {
        target: 'esnext',
        assetsInlineLimit: 0,
    },
});
