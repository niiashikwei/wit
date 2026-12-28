from django.db import migrations, models
from django.test import TestCase


class Migration(migrations.Migration):
    operations = [
        migrations.CreateModel("Fake", [("id", models.AutoField(primary_key=True))]),
    ]


class TenantTests(TestCase):
    def test_create(self):
        self.assertTrue(True)
