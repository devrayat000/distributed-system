# Build on Node, but keep bun as the package manager.
#
# react-dom ships a "bun" export condition (server.bun.js) that lacks
# renderToPipeableStream, so prerendering the SPA fallback fails whenever the
# build runs under the Bun runtime. With node on PATH, `bun run build` honours
# the `#!/usr/bin/env node` shebang on node_modules/.bin/react-router and runs
# the build under Node, which resolves react-dom's "node" condition instead.
#
# node:22-slim and oven/bun:1-slim are both Debian/glibc, so the bun binary
# copied across runs as-is. Only the static output is copied out of this stage,
# so the runtime image stays nginx:alpine.
FROM docker.io/node:22-slim AS builder

COPY --from=docker.io/oven/bun:1-slim /usr/local/bin/bun /usr/local/bin/bun

WORKDIR /app

COPY package.json tsconfig.json react-router.config.ts vite.config.ts ./
COPY app ./app
RUN bun install
RUN bun run build

FROM docker.io/library/nginx:alpine

COPY --from=builder /app/build/client /usr/share/nginx/html
COPY nginx.conf /etc/nginx/conf.d/default.conf

EXPOSE 3005
CMD ["nginx", "-g", "daemon off;"]
