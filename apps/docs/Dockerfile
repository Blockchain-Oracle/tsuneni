# Tsuneni docs: the static export, served by nginx. Build from the repository root:
#   docker build -f apps/docs/Dockerfile -t tsuneni-docs .
FROM node:22.21-alpine AS build
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install --global pnpm@11.24.0
WORKDIR /repo
COPY . .
# The docs need none of the app's packages (and so none of their install scripts).
RUN pnpm install --frozen-lockfile --filter "@tsuneni/docs..." --ignore-scripts
RUN pnpm --filter @tsuneni/docs build

FROM nginx:1.27.5-alpine
COPY apps/docs/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/docs/out /usr/share/nginx/html
EXPOSE 80
