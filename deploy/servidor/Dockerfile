# El programa llega ya compilado en app/ (lo arma empaquetar.sh): aquí no se descarga ni se compila nada más.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
COPY --chown=node:node app ./
USER node
EXPOSE 3000
CMD ["node", "server.js"]
