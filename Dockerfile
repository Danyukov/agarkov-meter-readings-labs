# syntax=docker/dockerfile:1
FROM mcr.microsoft.com/dotnet/sdk:10.0 AS csharp-build
WORKDIR /build
COPY lab4/functions/levenshtein/Levenshtein.csproj ./
COPY lab4/functions/levenshtein/Program.cs ./
RUN dotnet publish Levenshtein.csproj -c Release -o /out --no-self-contained /p:UseAppHost=false

FROM node:22-bookworm-slim AS node-binary

FROM mcr.microsoft.com/dotnet/runtime:10.0
USER root
RUN apt-get update && apt-get install -y --no-install-recommends python3 ca-certificates \
    && rm -rf /var/lib/apt/lists/*
COPY --from=node-binary /usr/local/bin/node /usr/local/bin/node
WORKDIR /app
COPY package.json ./
COPY lab2/package.json lab2/server.js ./lab2/
COPY lab2/public ./lab2/public
COPY lab4/server.js ./lab4/server.js
COPY lab4/functions ./lab4/functions
COPY lab4/public ./lab4/public
COPY --from=csharp-build /out ./lab4/functions/levenshtein/out
ENV PORT=10000 HOST=0.0.0.0 DATA_FILE=/tmp/meter-readings/db.json \
    STORAGE_MODE=ephemeral PYTHON_BIN=python3 DOTNET_BIN=dotnet \
    DOTNET_APP=/app/lab4/functions/levenshtein/out/Levenshtein.dll \
    DOTNET_CLI_TELEMETRY_OPTOUT=1 DOTNET_NOLOGO=1
USER 1654
EXPOSE 10000
CMD ["node", "lab4/server.js"]
