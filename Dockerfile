# syntax=docker/dockerfile:1
# Base pinned by digest; Dependabot proposes updates. Build requirements: docs/OPERATIONS.md.
FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS build
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Public values are baked into the build. They are not secrets. DATABASE_URL is, so it is a BuildKit secret: the build
# reads published content for prerendering and the value never lands in a layer or in the image history.
ARG NEXT_PUBLIC_SUPABASE_URL
ARG NEXT_PUBLIC_SUPABASE_ANON_KEY
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_CONTACT_EMAIL
ARG NEXT_PUBLIC_CONTACT_PHONE
ARG NEXT_PUBLIC_CONTACT_WHATSAPP
ARG R2_PUBLIC_URL
ARG ALLOW_INDEXING
ARG GTM_ID
ARG NEXT_PUBLIC_SENTRY_DSN
ARG GOOGLE_SITE_VERIFICATION
ARG BING_SITE_VERIFICATION
RUN --mount=type=secret,id=database_url,env=DATABASE_URL npm run build

FROM node:22-alpine@sha256:4e5e4d771c83a7427bf92fa7706b43a3bb0e0374ff2583319a4af2e46e05e694 AS runner
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
# The server only needs node: drop the package managers and their dependencies from the running image.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack /opt/yarn* \
  && addgroup -S app && adduser -S app -G app
COPY --from=build --chown=app:app /app/.next/standalone ./
COPY --from=build --chown=app:app /app/.next/static ./.next/static
COPY --from=build --chown=app:app /app/public ./public
USER app
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 CMD wget -qO /dev/null http://127.0.0.1:3000/api/health/live || exit 1
CMD ["node", "server.js"]
