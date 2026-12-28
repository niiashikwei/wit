Run `migrations.DeleteModel("Choice")` only after the vote export. `op.drop_table("polls_choice")` is the Alembic way.
