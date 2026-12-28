import logging
import re

from sqlalchemy import engine_from_config, pool

from alembic import context

USE_TWOPHASE = False
config = context.config
db_names = config.get_main_option("databases", "")


def run_migrations_online() -> None:
    engines = {}
    for name in re.split(r",\s*", db_names):
        engines[name] = rec = {}
        rec["engine"] = engine_from_config(
            context.config.get_section(name, {}),
            prefix="sqlalchemy.",
            poolclass=pool.NullPool,
        )
    for name, rec in engines.items():
        logging.info("Migrating database %s" % name)
        context.configure(connection=rec["connection"], upgrade_token="%s_upgrades" % name, downgrade_token="%s_downgrades" % name)
        context.run_migrations(engine_name=name)


run_migrations_online()
