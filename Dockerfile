FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY *.js style.css ./
ENV NODE_ENV=production
EXPOSE 3000
CMD ["node", "server.js"]

