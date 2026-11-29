FROM node:20-alpine

WORKDIR /app

# No npm dependencies, so there is nothing to install.
COPY package.json ./
COPY . .

ENV NODE_ENV=production \
    PORT=3001

EXPOSE 3001

CMD ["node", "server.js"]
