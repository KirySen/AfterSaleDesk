# syntax=docker/dockerfile:1.7

FROM node:22-bookworm-slim AS deps
WORKDIR /workspace

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/h5/package.json apps/h5/package.json
COPY apps/admin/package.json apps/admin/package.json
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

FROM deps AS build
ENV DATABASE_URL=postgresql://build:build-only@localhost:5432/build
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY apps ./apps
ENV BUILD_BASE=/admin/
RUN npm run db:generate \
  && npm run build \
  && npm run build:admin \
  && npm run build:h5

FROM build AS migrate
CMD ["npm", "run", "db:deploy"]

FROM build AS production-deps
RUN npm prune --omit=dev

FROM node:22-bookworm-slim AS api
ENV NODE_ENV=production
WORKDIR /workspace
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*

COPY --from=production-deps /workspace/package.json /workspace/package-lock.json ./
COPY --from=production-deps /workspace/node_modules ./node_modules
COPY --from=build /workspace/apps/api/package.json ./apps/api/package.json
COPY --from=build /workspace/apps/api/dist ./apps/api/dist

WORKDIR /workspace/apps/api
EXPOSE 3000
CMD ["node", "dist/src/main.js"]

FROM nginx:1.27-alpine AS admin
COPY apps/admin/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/admin/dist /usr/share/nginx/html
EXPOSE 80

FROM nginx:1.27-alpine AS h5
COPY apps/h5/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /workspace/apps/h5/dist /usr/share/nginx/html
EXPOSE 80
