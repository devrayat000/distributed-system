FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.json react-router.config.ts vite.config.ts components.json ./
RUN bun install

COPY app ./app
RUN bun run build

FROM oven/bun:1-alpine AS runner

WORKDIR /app
COPY package.json ./
RUN bun install --production

COPY --from=builder /app/build ./build
COPY react-router.config.ts vite.config.ts ./

EXPOSE 3005
CMD ["bun", "run", "start"]
