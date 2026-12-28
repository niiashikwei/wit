FROM redis:7.4-alpine AS redis
VOLUME ["/data"]
STOPSIGNAL SIGTERM
EXPOSE 6379
CMD ["redis-server", "--appendonly", "yes"]
