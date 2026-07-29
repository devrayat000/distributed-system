FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json tsconfig.json react-router.config.ts vite.config.ts ./
RUN npm install

COPY app ./app
RUN npm run build

FROM node:20-alpine AS runner

WORKDIR /app
COPY package.json ./
RUN npm install --only=production

COPY --from=builder /app/build ./build
COPY react-router.config.ts vite.config.ts ./

EXPOSE 3005
CMD ["npm", "run", "start"]
