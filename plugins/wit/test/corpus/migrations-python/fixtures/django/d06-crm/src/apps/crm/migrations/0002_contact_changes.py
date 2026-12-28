from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("crm", "0001_initial")]
    operations = [
        migrations.AddField("contact", "phone", models.CharField(max_length=20, blank=True)),
        migrations.RemoveField("contact", "fax"),
        migrations.RenameField("contact", "email", "primary_email"),
        migrations.RenameModel("Company", "Account"),
        migrations.DeleteModel("Lead"),
        migrations.RunSQL(
            sql="CREATE INDEX crm_contact_phone_trgm ON crm_contact USING gin (phone gin_trgm_ops)",
            reverse_sql="DROP INDEX crm_contact_phone_trgm",
        ),
    ]
