# Multi-stage Dockerfile for Krikbuzz Live
# Runs the unified Node 24 server (Express API + /ws WebSocket hub + demo simulator + built React PWA)

FROM node:24-alpine AS client-builder
WORKDIR /app/client
COPY client/package*.json ./
RUN npm ci
COPY client/ ./
RUN npm run build

FROM node:24-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV DB_PATH=/app/data/krikbuzz.db

# Install server production dependencies
COPY server/package*.json ./server/
RUN npm --prefix server ci --omit=dev --omit=optional

# Copy server source and built client static bundle
COPY package.json ./
COPY server/src ./server/src
COPY --from=client-builder /app/client/dist ./client/dist

# Ensure data directory exists (mount a persistent volume at /app/data in production)
RUN mkdir -p /app/data

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/src/index.js"]
