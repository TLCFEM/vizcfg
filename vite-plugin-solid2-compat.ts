import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';

const solid_compat_path = fileURLToPath(new URL('./src/compat/solid.ts', import.meta.url));
const solid_web_compat_path = fileURLToPath(new URL('./src/compat/solid-web.ts', import.meta.url));
const solid_store_compat_path = fileURLToPath(
    new URL('./src/compat/solid-store.ts', import.meta.url),
);

// pnpm keeps packages under `node_modules/.pnpm/<pkg>/node_modules/<pkg>`,
// while Vite's test runner may resolve the real path instead of the symlink.
const compat_importers =
    /node_modules[\\/](?:\.pnpm[\\/][^\\/]+[\\/]node_modules[\\/])?(?:@ark-ui|@zag-js|@solid-primitives)[\\/]/;

/**
 * Ark UI 5 is compiled against Solid 1.x. Redirect only its imports to the
 * compatibility layer; application code keeps the unmodified Solid 2 package.
 */
export function solid_two_compat_plugin(): Plugin {
    const redirects: Record<string, string> = {
        'solid-js': solid_compat_path,
        'solid-js/web': solid_web_compat_path,
        'solid-js/store': solid_store_compat_path,
    };

    return {
        name: 'solid-two-compat-for-ark-ui',
        enforce: 'pre',
        resolveId(source, importer) {
            if (!importer || !compat_importers.test(importer)) {
                return null;
            }
            return redirects[source] ?? null;
        },
    };
}
