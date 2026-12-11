# syntax=docker/dockerfile:1

FROM oven/bun:1-alpine AS build

WORKDIR /app

COPY package.json ./
RUN bun install --no-save

COPY . .
RUN bun x --bun vite build

FROM oven/bun:1-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=build /app/dist/client ./client
COPY docker/server.ts ./server.ts

USER bun

EXPOSE 3000

CMD ["bun", "server.ts"]
