FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends bzip2 ca-certificates curl ffmpeg python3 && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp && chmod +x /usr/local/bin/yt-dlp
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV LD_LIBRARY_PATH=/app/node_modules/sherpa-onnx-linux-x64
CMD ["sh", "-c", "node scripts/baixar.mjs && exec node src/index.js"]
