from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('blog', '0002_post_table'),
    ]

    operations = [
        migrations.RenameModel(old_name='Post', new_name='Article'),
        migrations.AddField(
            model_name='article',
            name='summary',
            field=models.CharField(blank=True, max_length=300),
        ),
        migrations.AddField(
            model_name='legacystats',
            name='shares',
            field=models.IntegerField(default=0),
        ),
        migrations.RemoveField(
            model_name='legacystats',
            name='views',
        ),
        migrations.DeleteModel(
            name='PublishedPost',
        ),
        migrations.DeleteModel(
            name='Draft',
        ),
    ]
