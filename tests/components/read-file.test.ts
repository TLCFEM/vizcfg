import { afterEach, describe, expect, it, vi } from 'vitest';
import { read_text_file } from '../../src/components/read-file';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('read_text_file', () => {
    it('uses the standard File.text() when available', async () => {
        const file = new File(['hello world'], 'notes.txt', { type: 'text/plain' });
        const text = vi.spyOn(file, 'text');

        await expect(read_text_file(file)).resolves.toBe('hello world');
        expect(text).toHaveBeenCalledTimes(1);
    });

    it('falls back to FileReader when File.text is unavailable', async () => {
        const file = new File(['legacy content'], 'legacy.txt', { type: 'text/plain' });
        Object.defineProperty(file, 'text', { value: undefined });

        await expect(read_text_file(file)).resolves.toBe('legacy content');
    });

    it('resolves an empty string when the reader has no result', async () => {
        const file = new File(['ignored'], 'empty.txt');
        Object.defineProperty(file, 'text', { value: undefined });
        vi.stubGlobal(
            'FileReader',
            class {
                result: string | null = null;
                error: DOMException | null = null;
                private listeners = new Map<string, () => void>();

                addEventListener(type: string, listener: () => void): void {
                    this.listeners.set(type, listener);
                }

                readAsText(): void {
                    this.listeners.get('load')?.();
                }
            },
        );

        await expect(read_text_file(file)).resolves.toBe('');
    });

    it('rejects with the reader error when reading fails', async () => {
        const file = new File(['ignored'], 'broken.txt');
        Object.defineProperty(file, 'text', { value: undefined });
        const failure = new DOMException('Could not read', 'NotReadableError');
        vi.stubGlobal(
            'FileReader',
            class {
                result: string | null = null;
                error: DOMException | null = failure;
                private listeners = new Map<string, () => void>();

                addEventListener(type: string, listener: () => void): void {
                    this.listeners.set(type, listener);
                }

                readAsText(): void {
                    this.listeners.get('error')?.();
                }
            },
        );

        await expect(read_text_file(file)).rejects.toBe(failure);
    });
});
