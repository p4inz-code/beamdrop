FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --ignore-scripts

COPY bin ./bin
COPY src ./src
COPY apps ./apps

ENV HOME=/var/lib/beam-studio
RUN mkdir -p /var/lib/beam-studio && useradd -r -s /bin/false beamstudio && chown -R beamstudio:beamstudio /var/lib/beam-studio
USER beamstudio

EXPOSE 5050 5065 5075 5090
CMD ["node", "bin/beam.js", "serve", "--headless", "--modules=lock,dailies"]
