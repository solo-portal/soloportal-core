# --- Stage 1: Build Next.js (Standalone) ---
FROM node:20-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci

COPY . .

ARG NEXT_PUBLIC_PLATFORM_CARD_NUMBER=6037-6976-4456-7411
ARG NEXT_PUBLIC_PLATFORM_CARD_HOLDER="حساب واسط پلتفرم سولوپورتال"
ENV NEXT_PUBLIC_PLATFORM_CARD_NUMBER=$NEXT_PUBLIC_PLATFORM_CARD_NUMBER
ENV NEXT_PUBLIC_PLATFORM_CARD_HOLDER=$NEXT_PUBLIC_PLATFORM_CARD_HOLDER
ENV NEXT_TELEMETRY_DISABLED=1

RUN npm run build

# --- Stage 2: Minimal Production Runner (Runflare-ready) ---
FROM node:20-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV HOSTNAME="0.0.0.0"
ENV PORT=3000

RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

CMD ["node", "server.js"]
