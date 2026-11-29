# ============================================================================
# AeroPulse 3D — Dockerfile for Condense Deployment
# ============================================================================

FROM node:20-alpine AS builder

WORKDIR /app

# Copy package files
COPY package*.json ./
COPY packages/shared/package.json packages/shared/
COPY packages/condense-transform/package.json packages/condense-transform/
COPY packages/web-command/package.json packages/web-command/
COPY packages/web-command/src/ui/package.json packages/web-command/src/ui/

# Install dependencies
RUN npm install
RUN cd packages/shared && npm install
RUN cd packages/condense-transform && npm install
RUN cd packages/web-command && npm install
RUN cd packages/web-command/src/ui && npm install

# Copy source code
COPY . .

# Build all packages
RUN cd packages/shared && npx tsc
RUN cd packages/condense-transform && npx tsc
RUN cd packages/web-command && npx tsc
RUN cd packages/web-command/src/ui && npm run build

# ============================================================================
# Production image
# ============================================================================
FROM node:20-alpine

WORKDIR /app

# Copy built artifacts
COPY --from=builder /app/packages/shared/dist /app/packages/shared/dist
COPY --from=builder /app/packages/condense-transform/dist /app/packages/condense-transform/dist
COPY --from=builder /app/packages/web-command/dist /app/packages/web-command/dist
COPY --from=builder /app/packages/web-command/src/ui/dist /app/packages/web-command/src/ui/dist

# Copy package.json for runtime deps
COPY --from=builder /app/package.json /app/
COPY --from=builder /app/packages/shared/package.json /app/packages/shared/
COPY --from=builder /app/packages/condense-transform/package.json /app/packages/condense-transform/
COPY --from=builder /app/packages/web-command/package.json /app/packages/web-command/

# Install production dependencies
RUN npm install --production
RUN cd packages/shared && npm install --production
RUN cd packages/condense-transform && npm install --production
RUN cd packages/web-command && npm install --production

# Expose ports
EXPOSE 3001 5173

# Start script
COPY <<'EOF' /app/start.sh
#!/bin/sh
cd /app/packages/condense-transform
KAFKA_BROKERS=$KAFKA_BROKERS \
TEAM_PREFIX=$TEAM_PREFIX \
SASL_MECHANISM=$SASL_MECHANISM \
KAFKA_USERNAME=$KAFKA_USERNAME \
KAFKA_PASSWORD=$KAFKA_PASSWORD \
SSL_ENABLED=$SSL_ENABLED \
node dist/index.js &

sleep 2

cd /app/packages/web-command
KAFKA_BROKERS=$KAFKA_BROKERS \
TEAM_PREFIX=$TEAM_PREFIX \
SASL_MECHANISM=$SASL_MECHANISM \
KAFKA_USERNAME=$KAFKA_USERNAME \
KAFKA_PASSWORD=$KAFKA_PASSWORD \
SSL_ENABLED=$SSL_ENABLED \
PORT=3001 \
node dist/index.js &

sleep 3

cd /app/packages/web-command/src/ui
VITE_API_URL=http://localhost:3001 \
VITE_WS_URL=ws://localhost:3001/ws \
npx vite preview --host 0.0.0.0 --port 5173

wait
EOF

RUN chmod +x /app/start.sh

CMD ["/app/start.sh"]