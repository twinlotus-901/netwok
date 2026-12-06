# ============================================================
# Dockerfile SERVER ONLY (dashboard + API + database client).
# Agent ping TIDAK dibungkus Docker (harus di jaringan lokal).
# ============================================================
FROM node:22-slim

# openssl dibutuhkan Prisma
RUN apt-get update -y && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# prisma/ + prisma.config.ts di-copy SEBELUM npm ci, karena postinstall
# menjalankan "npx prisma generate" yang membutuhkan schema.
COPY package.json package-lock.json* ./
COPY prisma ./prisma
COPY prisma.config.ts ./

# prisma.config.ts membaca DATABASE_URL saat load — beri dummy khusus BUILD
# (nilai asli tetap dari env container saat runtime).
ARG PRISMA_BUILD_DATABASE_URL="mysql://build:build@localhost:3306/build"
ENV DATABASE_URL=${PRISMA_BUILD_DATABASE_URL}
RUN npm ci

# Copy sisa source
COPY server.js ./
COPY routes ./routes
COPY services ./services
COPY public ./public

# Generate Prisma Client sekalian di layer build (jaga-jaga postinstall
# skip oleh cache; idempotent)
RUN npx prisma generate

EXPOSE 3000

# db push membuat/menyelaraskan tabel saat container start,
# lalu jalankan server.
CMD ["sh", "-c", "npx prisma db push && node server.js"]
