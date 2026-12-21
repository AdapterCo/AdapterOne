# API image. The payment simulator is a devDependency and is NOT present in this image
# (`pnpm deploy --prod`), so production artifacts cannot run it even if misconfigured.
FROM node:24-alpine AS build
WORKDIR /repo
RUN corepack enable
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/api ./apps/api
RUN pnpm install --frozen-lockfile --filter "@adapter/api..." \
 && pnpm --filter "@adapter/api..." build \
 && pnpm --filter @adapter/api deploy --prod --legacy /out \
 && cp -r apps/api/dist apps/api/migrations /out/

FROM node:24-alpine
ENV NODE_ENV=production ADAPTER_ENV=production HOST=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=build /out /app
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://127.0.0.1:3000/health || exit 1
CMD ["node", "dist/src/main.js"]
