FROM node:22-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV PORT=5000 SPARKS_DATA=/app/data
VOLUME /app/data
EXPOSE 5000
CMD ["node", "--no-warnings", "server.js"]
