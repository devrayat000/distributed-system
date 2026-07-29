FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.json drizzle.config.ts ./
RUN bun install --frozen-lockfile || bun install

COPY src ./src
RUN bun run build

FROM oven/bun:1-alpine AS runner

WORKDIR /app
COPY package.json ./
RUN bun install --production

COPY --from=builder /app/dist ./dist

EXPOSE 3000
CMD ["bun", "dist/index.js"]
