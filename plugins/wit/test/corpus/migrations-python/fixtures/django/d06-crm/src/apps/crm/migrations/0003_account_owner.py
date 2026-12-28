from django.conf import settings
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("crm", "0002_contact_changes"), migrations.swappable_dependency(settings.AUTH_USER_MODEL)]
    operations = [
        migrations.AddField("account", "owner", models.ForeignKey(settings.AUTH_USER_MODEL, models.SET_NULL, null=True)),
        migrations.AddField("account", "parent", models.ForeignKey("crm.Account", models.SET_NULL, null=True, related_name="+")),
        migrations.AddIndex("contact", models.Index(fields=["company", "primary_email"], name="crm_contact_company_email")),
    ]
