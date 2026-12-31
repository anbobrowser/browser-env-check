FROM node:22-alpine

ARG VERSION=0.3.0

LABEL org.opencontainers.image.title="AnBoBrowser Environment Check CLI & MCP Server" \
      org.opencontainers.image.description="Zero-dependency Node.js CLI and 7-tool MCP server to audit browser timezone/locale vs. egress, Client Hints, Dedicated & SharedWorker parity, GPU/OS sanity, lieCount, CDP, WebRTC, and vector PDF reports." \
      org.opencontainers.image.url="https://www.anbobrowser.com/" \
      org.opencontainers.image.documentation="https://www.anbobrowser.com/" \
      org.opencontainers.image.source="https://github.com/anbobrowser/browser-env-check" \
      org.opencontainers.image.vendor="AnBoBrowser" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}"

WORKDIR /app

COPY package.json LICENSE ./
COPY bin ./bin
COPY src ./src

RUN sed -i 's/\r$//' /app/bin/browser-env-check.mjs \
    && chmod +x /app/bin/browser-env-check.mjs \
    && ln -s /app/bin/browser-env-check.mjs /usr/local/bin/browser-env-check

USER node

ENTRYPOINT ["node", "/app/bin/browser-env-check.mjs"]
CMD ["mcp"]
