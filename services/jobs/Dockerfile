FROM docker.io/oven/bun:1-alpine

WORKDIR /app

COPY package.json ./
RUN bun install

COPY src ./src

EXPOSE 3007
CMD ["bun", "run", "src/index.ts"]
