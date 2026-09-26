FROM denoland/deno:2.9.7

WORKDIR /app

COPY deno.json deno.lock ./
COPY packages/domain ./packages/domain
COPY packages/api ./packages/api
COPY packages/telegram-bot ./packages/telegram-bot

RUN deno cache packages/telegram-bot/src/server.ts

CMD ["deno", "run", "--allow-net", "--allow-env", "packages/telegram-bot/src/server.ts"]
