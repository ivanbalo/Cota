FROM node:22-alpine
LABEL app=cota
WORKDIR /app
COPY . .
RUN mkdir -p /datos && chown node:node /datos
ENV COTA_DATA=/datos PORT=8020
USER node
VOLUME /datos
EXPOSE 8020
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:$PORT/api/version || exit 1
CMD ["node", "server.js"]
