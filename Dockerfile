FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src/ ./src/
COPY public/ ./public/
COPY scripts/ ./scripts/
COPY server.js feature.js migrate-mongo.js ./
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]

