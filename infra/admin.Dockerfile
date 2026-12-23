# One Manager (Next.js BFF). Built as a standalone server: only the traced dependencies are copied, which keeps the
# image and the resident memory small on the shared VPS. Build context: repository root.
FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/admin ./apps/admin
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
RUN pnpm install --frozen-lockfile --filter @adapter/admin \
 && pnpm --filter @adapter/admin build \
 && mkdir -p apps/admin/public \
 && cp -r apps/admin/.next/static apps/admin/.next/standalone/apps/admin/.next/static \
 && cp -r apps/admin/public apps/admin/.next/standalone/apps/admin/public

FROM node:24-alpine
LABEL org.opencontainers.image.title="adapter-one-admin" \
      org.opencontainers.image.source="https://github.com/AdapterCo/AdapterOne"
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3001
WORKDIR /app
COPY --from=build --chown=root:root /repo/apps/admin/.next/standalone /app
# .next/cache is the only writable path (tmpfs in compose); everything else stays read-only.
RUN mkdir -p /app/apps/admin/.next/cache && chown node:node /app/apps/admin/.next/cache
USER node
EXPOSE 3001
# ADMIN_API_URL points to the API on the private network; the browser never talks to the API directly.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -q -O /dev/null http://127.0.0.1:3001/login || exit 1
CMD ["node", "apps/admin/server.js"]
