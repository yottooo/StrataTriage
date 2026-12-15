# syntax=docker/dockerfile:1

# ---- deps: install every workspace once (cached until a package.json or the lockfile changes)
FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci

# ---- source: deps + the code. Base for tests and for the dev compose file
FROM deps AS source
COPY . .

# ---- test: `docker compose run --rm test`
FROM source AS test
CMD ["sh", "-c", "npm run typecheck && npm run lint && npm test"]

# ---- web-build: static bundle
FROM source AS web-build
RUN npm run build -w apps/web

# ---- web: nginx serves the bundle and proxies /api to the api service
FROM nginx:1.29-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=web-build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80

# ---- api: production dependencies of the api workspace only; TypeScript runs through tsx
FROM node:24-alpine AS api
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev -w apps/api && npm cache clean --force
COPY packages/shared/src packages/shared/src
COPY apps/api/src apps/api/src
USER node
EXPOSE 3000
HEALTHCHECK --interval=5s --timeout=3s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "--import", "tsx", "apps/api/src/server.ts"]
