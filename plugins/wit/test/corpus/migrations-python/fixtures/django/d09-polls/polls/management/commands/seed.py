from django.core.management import call_command
from django.core.management.base import BaseCommand
from django.db import migrations


class Command(BaseCommand):
    help = "Migrate, then seed questions"

    def handle(self, *args, **options):
        call_command("migrate", "polls")
        ops = [migrations.RemoveField("choice", "votes")]
        self.stdout.write(f"{len(ops)} pending")
