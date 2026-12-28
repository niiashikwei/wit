from django.db import migrations


def fill_pages(apps, schema_editor):
    Book = apps.get_model("library", "Book")
    for book in Book.objects.filter(pages=0):
        book.pages = 100
        book.save(update_fields=["pages"])


class Migration(migrations.Migration):

    dependencies = [
        ("library", "0003_rename_published_book_published_on_and_more"),
    ]

    operations = [
        migrations.RunPython(fill_pages, migrations.RunPython.noop),
        migrations.RunSQL(
            "ALTER TABLE library_book ADD CONSTRAINT pages_positive CHECK (pages >= 0)",
            reverse_sql="ALTER TABLE library_book DROP CONSTRAINT pages_positive",
        ),
    ]
