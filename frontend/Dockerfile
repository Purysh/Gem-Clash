FROM node:22-alpine AS build
WORKDIR /src
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
# Public build-time values (bot username / Mini App short name for invite links). Not secrets.
ARG VITE_BOT_USERNAME=
ARG VITE_APP_NAME=
ENV VITE_BOT_USERNAME=$VITE_BOT_USERNAME VITE_APP_NAME=$VITE_APP_NAME VITE_DEV_AUTH=false
RUN npm run build

FROM nginx:1.27-alpine
COPY --from=build /src/dist /usr/share/nginx/html
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
