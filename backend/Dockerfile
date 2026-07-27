FROM node:20-alpine AS base
ENV DIR=/app
WORKDIR $DIR
RUN npm install -g pnpm

# Install dependencies needed for compiling native modules (like bcrypt if needed)
RUN apk add --no-cache python3 make g++

FROM base AS dependencies
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --no-frozen-lockfile

FROM dependencies AS build
COPY . .
RUN pnpm build

# Target: development (used in docker-compose.yml)
FROM base AS development
COPY package.json pnpm-lock.yaml ./
RUN pnpm install
COPY . .
RUN pnpm build
CMD ["pnpm", "run", "dev"]

# Target: production
FROM base AS production
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --prod --no-frozen-lockfile
COPY --from=build /app/dist ./dist
CMD ["node", "dist/main.js"]
