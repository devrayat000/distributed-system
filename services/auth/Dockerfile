FROM docker.io/oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
# --production keeps wrangler and the Workers types out of the local/compose
# image; production runs on Cloudflare, not from this container.
RUN bun install --production

COPY src ./src

EXPOSE 3000
# src/index.ts runs the Better-Auth migrations before it binds the port.
CMD ["bun", "run", "src/index.ts"]
