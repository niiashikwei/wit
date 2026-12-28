from django.db import migrations, models


def create_public_tenant(apps, schema_editor):
    Tenant = apps.get_model("tenants", "Tenant")
    Tenant.objects.get_or_create(schema_name="public", defaults={"name": "Public"})


def make_ops():
    return [migrations.AddField("tenant", "plan", models.CharField(max_length=10))]
