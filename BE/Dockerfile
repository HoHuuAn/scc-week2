# ── Backend Dockerfile ──────────────────────────────────────
# Uses Node.js 20 LTS (Debian base for native module compatibility)
FROM node:20-bookworm-slim AS builder

WORKDIR /app

# Install build tools for native deps like better-sqlite3
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 make g++ \
    && rm -rf /var/lib/apt/lists/*

# Install dependencies first (benefits Docker layer cache). npm ci installs
# exactly the lockfile, so the image matches what the SCA stage scanned.
COPY package*.json ./
RUN npm ci --omit=dev --build-from-source=better-sqlite3

# ── Production stage ───────────────────────────────────────
FROM node:20-bookworm-slim

WORKDIR /app

# Pull in OS security patches. The base image lags Debian's security suite,
# and libgnutls30 in particular ships with fixed CRITICALs outstanding
# (CVE-2026-33845, CVE-2026-42010) that would otherwise fail the image scan.
RUN apt-get update && apt-get upgrade -y --no-install-recommends \
    && rm -rf /var/lib/apt/lists/*

# Create non-root user for security
RUN groupadd --gid 1001 appgroup && \
    useradd --uid 1001 --gid appgroup --create-home --shell /usr/sbin/nologin appuser

# The runtime only ever runs `node server.js`, so npm and its bundled
# dependencies are dead weight in the final image — and they are what drags
# in the vulnerable node-tar (CVE-2026-59873) that fails the CRITICAL gate.
# Removing them shrinks the attack surface rather than suppressing the finding.
RUN rm -rf /usr/local/lib/node_modules/npm \
           /usr/local/bin/npm \
           /usr/local/bin/npx

# Copy dependencies from builder
COPY --from=builder --chown=appuser:appgroup /app/node_modules ./node_modules

# Copy application code
COPY --chown=appuser:appgroup . .

# Create directory for database file and set ownership
RUN mkdir -p /data && chown -R appuser:appgroup /data

# Switch to non-root user
USER appuser

# Environment variables
ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV PORT=3000
ENV DB_PATH=/data/app.db

# Expose application port
EXPOSE 3000

# Health check — uses node directly, no extra tools needed
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
    CMD node -e "require('http').get('http://localhost:3000/health',(r)=>process.exit(r.statusCode===200?0:1)).on('error',()=>process.exit(1))"

# Start the application
CMD ["node", "server.js"]
