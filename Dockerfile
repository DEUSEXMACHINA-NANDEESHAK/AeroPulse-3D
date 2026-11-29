# ============================================================================
# AeroPulse 3D — single-container image (UI + API + WS + Kafka transform)
# Exposes ONE port (3001). The web-command server serves the built React UI
# statically, so no separate Vite server is needed in production.
# ============================================================================

FROM node:20-alpine AS builder
WORKDIR /app

COPY package*.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/condense-transform/package.json packages/condense-transform/
COPY packages/web-command/package.json packages/web-command/
COPY packages/web-command/src/ui/package.json packages/web-command/src/ui/

RUN npm install --no-audit --no-fund
RUN cd packages/shared && npm install --no-audit --no-fund
RUN cd packages/condense-transform && npm install --no-audit --no-fund
RUN cd packages/web-command && npm install --no-audit --no-fund
RUN cd packages/web-command/src/ui && npm install --no-audit --no-fund

COPY . .

RUN cd packages/shared && rm -f *.tsbuildinfo && npx tsc --module CommonJS --moduleResolution node
RUN cd packages/condense-transform && rm -f *.tsbuildinfo && npx tsc --module CommonJS --moduleResolution node
RUN cd packages/web-command && rm -f *.tsbuildinfo && npx tsc
RUN cd packages/web-command/src/ui && npx vite build

# ============================================================================
FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production

COPY --from=builder /app/packages/shared/dist packages/shared/dist
COPY --from=builder /app/packages/shared/package.json packages/shared/
COPY --from=builder /app/packages/condense-transform/dist packages/condense-transform/dist
COPY --from=builder /app/packages/condense-transform/package.json packages/condense-transform/
COPY --from=builder /app/packages/web-command/dist packages/web-command/dist
COPY --from=builder /app/packages/web-command/package.json packages/web-command/
COPY --from=builder /app/packages/web-command/src/ui/dist packages/web-command/src/ui/dist
COPY --from=builder /app/package.json ./

RUN cd packages/condense-transform && npm install --omit=dev --no-audit --no-fund
RUN cd packages/web-command && npm install --omit=dev --no-audit --no-fund

COPY docker-start.sh /app/docker-start.sh
RUN chmod +x /app/docker-start.sh

EXPOSE 3001
CMD ["/app/docker-start.sh"]
