FROM node:24.16.0-bookworm-slim
WORKDIR /opt/coink
COPY . .
RUN npm ci --no-audit --no-fund && npm run build && mkdir -p /workspace/data && chown node:node /workspace/data
USER node
ENV DATA_DIR=/workspace/data PORT=5173
VOLUME ["/workspace/data"]
HEALTHCHECK --interval=30s --timeout=5s CMD ["node","-e","fetch('http://127.0.0.1:5173/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","--use-env-proxy","--import","tsx","server/index.ts","--production"]
