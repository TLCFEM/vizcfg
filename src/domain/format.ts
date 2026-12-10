/** Format a count with its singular or plural noun, for example `1 object`. */
export function pluralize(count: number, singular: string, plural = `${singular}s`): string {
    return `${count} ${count === 1 ? singular : plural}`;
}
