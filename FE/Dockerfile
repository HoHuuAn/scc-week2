FROM node:20-alpine AS build

WORKDIR /app

ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}

# npm ci installs exactly the lockfile, so a CI build cannot silently drift
# to newer transitive versions than the ones that were scanned.
COPY package*.json ./
RUN npm ci

COPY . .
RUN npm run build

# The unprivileged variant runs as UID 101 and listens on 8080 instead of 80,
# so no capability is needed to bind the port and the container never runs
# as root.
FROM nginxinc/nginx-unprivileged:alpine

USER root
RUN rm -rf /usr/share/nginx/html/*
COPY --from=build /app/dist /usr/share/nginx/html
USER 101

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
    CMD wget -qO- http://localhost:8080/ >/dev/null || exit 1

CMD ["nginx", "-g", "daemon off;"]
