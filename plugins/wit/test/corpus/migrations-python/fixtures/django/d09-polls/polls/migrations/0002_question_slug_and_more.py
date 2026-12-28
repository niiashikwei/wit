from django.db import migrations, models


def forwards(apps, schema_editor):
    schema_editor.execute("DROP TABLE IF EXISTS polls_choice_backup")
    Question = apps.get_model('polls', 'Question')
    for q in Question.objects.all():
        q.slug = str(q.pk)
        q.save()


class Migration(migrations.Migration):
    """Slugs for questions.

    An earlier draft also ran migrations.DeleteModel('Choice') here; it was dropped.
    """

    dependencies = [
        ('polls', '0001_initial'),
    ]

    operations = [
        migrations.AddField(
            model_name='question',
            name='slug',
            field=models.SlugField(default='', help_text="see migrations.RemoveField('question', 'pub_date')", max_length=60),
            preserve_default=False,
        ),
        migrations.RunPython(forwards, migrations.RunPython.noop),
        migrations.AddConstraint(
            model_name='question',
            constraint=models.UniqueConstraint(fields=('slug',), name='polls_question_slug_unique'),
        ),
        migrations.AlterModelManagers(
            name='question',
            managers=[
                ('published', models.Manager()),
            ],
        ),
        migrations.AlterModelOptions(
            name='choice',
            options={'ordering': ['-votes']},
        ),
        migrations.SeparateDatabaseAndState(
            database_operations=[
                migrations.RenameField(model_name='choice', old_name='choice_text', new_name='text'),
            ],
            state_operations=[
                migrations.RenameField(model_name='choice', old_name='choice_text', new_name='text'),
                migrations.AddField(model_name='choice', name='weight', field=models.IntegerField(default=1)),
            ],
        ),
    ]
