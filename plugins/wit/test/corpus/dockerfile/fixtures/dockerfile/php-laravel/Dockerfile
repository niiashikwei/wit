FROM php:8.3-fpm-alpine AS php-base
RUN docker-php-ext-install pdo_mysql opcache
WORKDIR /var/www/html

FROM composer:2 AS composer

FROM php-base AS vendor
COPY --from=composer /usr/bin/composer /usr/bin/composer
COPY composer.json composer.lock ./
RUN composer install --no-dev --no-scripts --prefer-dist

FROM node:20-alpine AS assets
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci && npm run build

FROM php-base AS app
COPY --from=vendor /var/www/html/vendor ./vendor
COPY --from=assets /app/public/build ./public/build
COPY . .

FROM app AS app-dev
RUN apk add --no-cache $PHPIZE_DEPS && pecl install xdebug && docker-php-ext-enable xdebug
