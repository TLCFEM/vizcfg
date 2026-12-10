import { defineConfig } from 'vitest/config';
import solid from '@solidjs/vite-plugin';
import { solid_two_compat_plugin } from './vite-plugin-solid2-compat.ts';

/**
 * Vitest uses a dedicated config so tests get the Solid JSX transform and the
 * Ark UI compatibility redirect without enabling the production build options.
 */
export default defineConfig({
    plugins: [solid_two_compat_plugin(), solid({ diagnostics: false })],
    resolve: {
        conditions: ['browser', 'development'],
        dedupe: ['solid-js', '@solidjs/web'],
    },
    optimizeDeps: {
        exclude: ['@ark-ui/solid', '@zag-js/solid', '@solid-primitives/keyed'],
    },
    test: {
        environment: 'happy-dom',
        include: ['src/**/*.test.{ts,tsx}'],
        setupFiles: ['./src/test/setup.ts'],
        server: {
            deps: {
                // Ark UI 5 imports Solid 1 paths, so these packages have to run
                // through Vite (and the compat plugin) instead of native Node.
                inline: [/@ark-ui[\\/]/, /@zag-js[\\/]/, /@solid-primitives[\\/]/],
            },
        },
        coverage: {
            provider: 'v8',
            reporter: ['text', 'html'],
            include: ['src/**/*.{ts,tsx}'],
            exclude: [
                'src/**/*.test.{ts,tsx}',
                'src/compat/**',
                'src/test/**',
                'src/schema/**',
                'src/components/ark-ui.ts',
            ],
        },
    },
});
