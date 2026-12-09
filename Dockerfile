# AaaS server. Data (kv.json, browser profile) lives in /app/data: mount a volume there.
# Chromium is included, so the Browser/Research agents' real browser and the in-app sign-in (for example "Sign in to X in the app's
# browser") start on a server. Without a browser the app answers "Could not start a browser". The remote browser (Slack "open browser")
# still needs Xvfb + noVNC and is not set up here. See README "Docker".
FROM node:20-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000

WORKDIR /app

# A real browser for lib/browser.js, installed as root before the app drops to the "node" user. BROWSER_EXECUTABLE makes the app use
# exactly this binary (no Playwright download needed). The app runs it headless and streams the screen to the owner's page.
RUN apt-get update \
    && apt-get install -y --no-install-recommends chromium fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
ENV BROWSER_EXECUTABLE=/usr/bin/chromium
# Chrome's own sandbox cannot start under Docker's default seccomp profile (checked on Docker 29: the launch fails); the container is the
# boundary. Set BROWSER_NO_SANDBOX=0 in .env to turn Chrome's sandbox back on (then run the container with security_opt seccomp:unconfined).
ENV BROWSER_NO_SANDBOX=1

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# Only what the server runs (no recursive "COPY . .": nothing from data/, .env, .git or clients/ can slip in)
COPY server.js *.html *.css *.js ./
COPY lib ./lib
COPY api ./api
COPY scripts ./scripts
COPY assets ./assets
COPY brand ./brand
COPY logos ./logos

RUN mkdir -p /app/data && chown -R node:node /app

USER node
VOLUME ["/app/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
