FROM postgres:16 AS db
HEALTHCHECK --interval=5s CMD pg_isready -U postgres || exit 1
SHELL ["/bin/bash", "-o", "pipefail", "-c"]
RUN psql -c "SELECT * FROM pg_tables AS t"
ENTRYPOINT ["docker-entrypoint.sh"]
