FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.json react-router.config.ts vite.config.ts components.json ./
RUN bun install

COPY app ./app
RUN bun run build

FROM docker.io/library/nginx:alpine AS runner

COPY --from=builder /app/build/client /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 3006
CMD ["nginx", "-g", "daemon off;"]
