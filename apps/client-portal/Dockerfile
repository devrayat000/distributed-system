FROM docker.io/oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json ./
RUN bun install

COPY tsconfig.json react-router.config.ts vite.config.ts ./
COPY app ./app
RUN bun run build

FROM docker.io/library/nginx:alpine

COPY --from=builder /app/build/client /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 3006
CMD ["nginx", "-g", "daemon off;"]
