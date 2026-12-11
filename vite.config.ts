import { defineConfig } from 'vite';
import solid from '@solidjs/vite-plugin';
import { solid_two_compat_plugin } from './vite-plugin-solid2-compat.ts';

export default defineConfig({
    // Relative asset URLs let the same build be served from the domain root or
    // from a subpath (e.g. behind nginx at /vizcfg/) without rebuilding.
    base: './',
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
