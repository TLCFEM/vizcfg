import type { ParentProps } from 'solid-js';
import { HydrationScript } from '@solidjs/web';

export default function Document(props: ParentProps) {
    return (
        <html lang="en">
            <head>
                <meta charset="utf-8" />
                <meta name="viewport" content="width=device-width, initial-scale=1" />
                <meta
                    name="description"
                    content="A visual generator for directed pipeline configuration files."
                />
                <meta name="theme-color" content="#0b1020" />
                <link rel="icon" href="./favicon.ico" />
                <title>Pipeline Config Studio</title>
                <HydrationScript />
            </head>
            <body>{props.children}</body>
        </html>
    );
}
