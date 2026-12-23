# API image (also used by the one-shot `migrate` service and the onboarding CLI).
# The payment simulator is a devDependency: `pnpm deploy --prod` leaves it out, so production artifacts cannot run
# it even if misconfigured (the API also refuses PAYMENT_PROVIDER=simulator in production).
# Build context: repository root (see infra/docker-compose.gateway.yml and .dockerignore).
FROM node:24-alpine AS build
WORKDIR /repo
# pnpm version comes from package.json "packageManager" (corepack ships with Node 24).
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter "@adapter/api..." \
 && pnpm --filter "@adapter/api..." build \
 && pnpm --filter @adapter/api deploy --prod --legacy /out \
 && rm -rf /out/dist /out/test /out/scripts /out/src /out/migrations \
 && cp -r apps/api/dist apps/api/migrations /out/ \
 && rm -rf /out/dist/test /out/dist/scripts \
 && test ! -e /out/node_modules/@adapter/payment-simulator

FROM node:24-alpine
LABEL org.opencontainers.image.title="adapter-one-api" \
      org.opencontainers.image.source="https://github.com/AdapterCo/AdapterOne"
ENV NODE_ENV=production ADAPTER_ENV=production HOST=0.0.0.0 PORT=3000 PAYMENT_PROVIDER=none
WORKDIR /app
COPY --from=build --chown=root:root /out /app
# Runs as the unprivileged "node" user (UID 1000): secret files must be readable by UID 1000 (init-secrets.sh).
USER node
EXPOSE 3000
# Readiness: database reachable and all migrations shipped in this image applied.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -q -O /dev/null http://127.0.0.1:3000/health/ready || exit 1
CMD ["node", "dist/src/main.js"]
