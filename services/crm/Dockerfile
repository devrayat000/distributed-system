FROM docker.io/oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
RUN bun install

COPY src ./src

EXPOSE 3001
# src/index.ts applies the crm_domain DDL before it binds the port.
CMD ["bun", "run", "src/index.ts"]
