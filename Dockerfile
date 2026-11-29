FROM node:20-alpine

WORKDIR /app

# No npm dependencies, so there is nothing to install.
COPY package.json ./
COPY . .

ENV NODE_ENV=production \
    PORT=3000

EXPOSE 3000

CMD ["node", "server.js"]
