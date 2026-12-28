"""Operations reused by tests: not a migration module."""
from django.db import migrations, models

OPS = [
    migrations.CreateModel("Scratch", [("id", models.AutoField(primary_key=True))]),
    migrations.DeleteModel("Account"),
]


class Migration(migrations.Migration):
    operations = [migrations.RemoveField("contact", "phone")]
