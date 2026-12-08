FROM node:24-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY . .
ENV DATOS_DIR=/datos
VOLUME /datos
EXPOSE 3000
CMD ["node", "src/index.js"]
