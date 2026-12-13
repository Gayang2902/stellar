FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY index.html tsconfig.json vite.config.ts ./
COPY src ./src
COPY public ./public
RUN npm run build

FROM nginx:stable-alpine
COPY nginx.conf.template /etc/nginx/templates/default.conf.template
ENV NGINX_ENVSUBST_FILTER=^(JELLYFIN_URL|STELLAR_SETTINGS_URL)$
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80

COPY LICENSE /usr/share/nginx/html/LICENSE
