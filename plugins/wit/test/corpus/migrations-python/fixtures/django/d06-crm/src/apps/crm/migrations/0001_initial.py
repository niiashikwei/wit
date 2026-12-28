from django.db import migrations, models


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            "Company",
            [
                ("id", models.AutoField(primary_key=True)),
                ("name", models.CharField(max_length=150)),
                ("vat", models.CharField(max_length=20, blank=True)),
            ],
        ),
        migrations.CreateModel(
            "Contact",
            [
                ("id", models.AutoField(primary_key=True)),
                ("email", models.EmailField(max_length=254, unique=True)),
                ("fax", models.CharField(max_length=30, blank=True)),
                ("company", models.ForeignKey("crm.Company", models.CASCADE)),
            ],
        ),
        migrations.CreateModel(
            "Lead",
            [
                ("id", models.AutoField(primary_key=True)),
                ("source", models.CharField(max_length=40)),
            ],
        ),
    ]
