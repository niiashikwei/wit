from django.db import migrations


class Migration(migrations.Migration):
    """Move Post onto the table the old PHP site used, and rename Tag in state only."""

    dependencies = [
        ('blog', '0001_initial'),
    ]

    operations = [
        migrations.SeparateDatabaseAndState(
            state_operations=[
                migrations.CreateModel(
                    name='Tag',
                    fields=[
                        ('id', models.AutoField(primary_key=True, serialize=False)),
                        ('label', models.CharField(max_length=40)),
                    ],
                    options={'db_table': 'tags'},
                ),
                migrations.AlterField(
                    model_name='post',
                    name='title',
                    field=models.CharField(max_length=250),
                ),
            ],
            database_operations=[
                migrations.AlterModelTable(name='post', table='blog_posts'),
            ],
        ),
    ]
