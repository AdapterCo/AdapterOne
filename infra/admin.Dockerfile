FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY apps/admin ./apps/admin
RUN pnpm install --frozen-lockfile --filter @adapter/admin \
 && pnpm --filter @adapter/admin build

FROM node:24-alpine
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
WORKDIR /app/apps/admin
COPY --from=build /repo/node_modules /app/node_modules
COPY --from=build /repo/apps/admin /app/apps/admin
USER node
EXPOSE 3001
# ADMIN_API_URL points to the API on the internal network; the browser never talks to the API directly.
CMD ["node", "/app/apps/admin/node_modules/next/dist/bin/next", "start", "--hostname", "0.0.0.0", "--port", "3001"]
