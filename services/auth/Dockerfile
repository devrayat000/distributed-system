FROM docker.io/oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
RUN bun install

COPY src ./src

EXPOSE 3000
# src/index.ts runs the Better-Auth migrations before it binds the port.
CMD ["bun", "run", "src/index.ts"]
