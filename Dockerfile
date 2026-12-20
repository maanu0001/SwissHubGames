# --- Build: Web-Client bauen ---
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci
COPY . .
RUN npm run build

# --- Laufzeit: nur Server-Abhängigkeiten ---
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production PORT=3001
COPY package.json package-lock.json .npmrc ./
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN npm ci --omit=dev --workspace @swisshub/server --include-workspace-root=false && npm cache clean --force
COPY apps/server apps/server
COPY packages packages
COPY games games
COPY --from=build /app/apps/web/dist apps/web/dist
# Einstellungen, Sperren und Statistik (Volume, siehe docker-compose.yml)
RUN mkdir -p /app/data && chown node:node /app/data
ENV DATA_DIR=/app/data
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s CMD wget -qO- http://localhost:3001/health || exit 1
CMD ["node", "--import", "tsx", "apps/server/src/index.ts"]
