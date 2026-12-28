# Roon Web as a container (built from the repository's own folder: docker build -f packaging/Dockerfile .)
# It has to be on the host's network to find the Core: see the README.
FROM node:24-slim
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY node-roon-api-master ./node-roon-api-master
COPY lib/deep-roon-patch.js ./lib/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY server.js history.js deeproon.js LICENSE ./
COPY lib ./lib
COPY features ./features
COPY public ./public
COPY packaging/launch.js packaging/THIRD-PARTY.md ./
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
CMD ["node", "launch.js", "--service", "--data", "/data"]
