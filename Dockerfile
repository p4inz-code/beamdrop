FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY src ./src
COPY build ./build
ENV NODE_ENV=production BEAMDROP_PORT=5050 BEAMDROP_SAVE_DIR=/data
VOLUME ["/data"]
EXPOSE 5050
CMD ["node", "src/cli.js"]
