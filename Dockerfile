# Multi-stage build for StarWise application
# Build stage for React frontend
FROM node:20-alpine AS frontend-builder

# Add labels for better container management
LABEL maintainer="StarWise Contributors"
LABEL version="1.8.1"
LABEL description="StarWise - AI-powered GitHub Stars organization tool"

# Install security updates and required packages
RUN apk update && apk upgrade && \
    apk add --no-cache dumb-init && \
    rm -rf /var/cache/apk/*

# Set working directory
WORKDIR /app

# Copy package files for better layer caching
COPY package*.json ./

# Install ALL dependencies (including dev dependencies for building)
RUN npm ci && npm cache clean --force

# Copy source code
COPY . .

# Build the application with version information
ARG APP_VERSION=1.8.1
ENV VITE_APP_VERSION=${APP_VERSION}
ENV NPM_PACKAGE_VERSION=${APP_VERSION}
RUN echo "Building StarWise version: ${VITE_APP_VERSION}" && npm run build

# Production stage
FROM node:24-slim AS production

# Add labels
LABEL maintainer="StarWise Contributors"
LABEL version="1.8.1"

# dumb-init for proper signal handling, curl for the healthcheck.
# `upgrade` pulls the current Debian security fixes: the stock node:24-slim
# ships known-vulnerable openssl/libc builds, and Trivy gates this image on
# HIGH/CRITICAL CVEs.
RUN apt-get update && apt-get upgrade -y && \
    apt-get install -y --no-install-recommends dumb-init curl ca-certificates && \
    rm -rf /var/lib/apt/lists/*

# Create non-root user for security
RUN groupadd -g 1001 nodejs && \
    useradd -u 1001 -g nodejs -m starwise

# Set working directory
WORKDIR /app

# Copy built frontend from builder stage
COPY --from=frontend-builder --chown=starwise:nodejs /app/dist ./public

# Copy backend files
COPY --chown=starwise:nodejs backend/package*.json ./backend/
COPY --chown=starwise:nodejs backend/ ./backend/



# Install production dependencies for backend. No prebuilt download is
# assumed to work (restricted networks fall back to node-gyp), so the
# glibc toolchain compiles better-sqlite3 from source - the standard,
# battle-tested path - and is purged right after to keep the image slim.
# The node one-liner is a mandatory build-time smoke test: it runs a real
# query, so an image with a broken native binding can never be produced
# (an earlier musl build loaded fine but SIGSEGV'd on first call).
WORKDIR /app/backend
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && \
    npm_config_build_from_source=true npm ci --omit=dev && npm cache clean --force && \
    apt-get purge -y python3 make g++ && apt-get autoremove -y && \
    apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/* && \
    node -e "const D=require('better-sqlite3'); const d=new D(':memory:'); d.exec('CREATE TABLE t (a INTEGER)'); d.prepare('INSERT INTO t VALUES (?)').run(1); if (d.prepare('SELECT a FROM t').get().a !== 1) throw new Error('smoke test failed'); console.log('better-sqlite3 binding OK - smoke test passed on final image state');"

# npm is only needed while this image is built (the `npm ci` above) - the
# runtime never invokes it, since CMD is `node backend/index.js`. npm's own
# bundled dependency tree (tar) carries known HIGH CVEs that no npm release
# fixes yet, so drop the package manager rather than ship (or scan-skip)
# known-vulnerable code in a production image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

# Create data directory with proper permissions
RUN mkdir -p /data && chown -R starwise:nodejs /data && chown -R starwise:nodejs /app

# Switch back to app directory
WORKDIR /app

# Set NODE_ENV to production
ENV NODE_ENV=production

# Expose port
EXPOSE 4000

# Add health check
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD curl -f http://localhost:4000/ || exit 1

# dumb-init forwards signals; the entrypoint then migrates a legacy root-owned
# /data volume and re-execs node as the unprivileged app user (uid 1001).
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

# Use dumb-init to handle signals properly
ENTRYPOINT ["/usr/bin/dumb-init", "--", "/usr/local/bin/docker-entrypoint.sh"]

# Start the main backend
CMD ["node", "backend/index.js"]
