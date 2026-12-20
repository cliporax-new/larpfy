FROM node:22-slim AS build
WORKDIR /app
COPY source/ ./
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ENV DEPLOY_TARGET=vps NODE_OPTIONS=--max-old-space-size=640 VITE_SUPABASE_URL=$VITE_SUPABASE_URL VITE_SUPABASE_PUBLISHABLE_KEY=$VITE_SUPABASE_PUBLISHABLE_KEY
RUN npm install -g bun --no-audit --no-fund && bun install --frozen-lockfile && npm run build && test -f .output/server/index.mjs
FROM node:22-slim AS runtime
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
COPY --from=build /app/.output ./.output
USER node
EXPOSE 3000
CMD ["node", ".output/server/index.mjs"]
