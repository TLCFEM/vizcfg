import { stat } from 'node:fs/promises';
import path from 'node:path';

const client_dir = path.resolve(import.meta.dir, 'client');
const index_file = Bun.file(path.join(client_dir, 'index.html'));

const server = Bun.serve({
    port: Number(Bun.env.PORT ?? 3000),
    async fetch(request) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response('Method Not Allowed', {
                status: 405,
                headers: { Allow: 'GET, HEAD' },
            });
        }

        let pathname: string;

        try {
            pathname = decodeURIComponent(new URL(request.url).pathname);
        } catch {
            return new Response('Bad Request', { status: 400 });
        }

        const file_path = path.join(client_dir, pathname);

        if (file_path !== client_dir && !file_path.startsWith(`${client_dir}${path.sep}`)) {
            return new Response('Forbidden', { status: 403 });
        }

        const file_stats = await stat(file_path).catch(() => null);

        if (file_stats?.isFile()) {
            const file = Bun.file(file_path);
            return new Response(file, { headers: { 'Content-Type': file.type } });
        }

        const accepts_html =
            request.headers.get('accept')?.toLowerCase().includes('text/html') ?? false;

        if (pathname === '/' || accepts_html || !path.extname(pathname)) {
            return new Response(index_file, {
                headers: { 'Content-Type': index_file.type },
            });
        }

        return new Response('Not Found', { status: 404 });
    },
});

console.log(`Serving Pipeline Config Studio on ${server.url}`);
