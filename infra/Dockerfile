FROM node:24.14.0-bookworm-slim AS app
WORKDIR /app
RUN npm install --global pnpm@11.21.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY packages/contracts/package.json packages/contracts/package.json
COPY packages/platform/package.json packages/platform/package.json
COPY services/applications/package.json services/applications/package.json
COPY services/exam-operations/package.json services/exam-operations/package.json
COPY services/assessment/package.json services/assessment/package.json
COPY services/results/package.json services/results/package.json
COPY services/delivery/package.json services/delivery/package.json
COPY apps/web/package.json apps/web/package.json
COPY tools/foundation-check/package.json tools/foundation-check/package.json
COPY tools/scenario-runner/package.json tools/scenario-runner/package.json
COPY simulators/payment-gateway/package.json simulators/payment-gateway/package.json
RUN --mount=type=cache,target=/pnpm/store pnpm install --frozen-lockfile --store-dir /pnpm/store
COPY . .
RUN pnpm build
ENV NODE_ENV=production

FROM app AS tests
CMD ["pnpm", "check"]

FROM docker:28-cli AS dockercli
FROM app AS foundation-check
COPY --from=dockercli /usr/local/bin/docker /usr/local/bin/docker
COPY --from=dockercli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose
CMD ["pnpm", "test:foundation"]
