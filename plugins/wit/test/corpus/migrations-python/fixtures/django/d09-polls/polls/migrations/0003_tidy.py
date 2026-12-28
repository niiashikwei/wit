from django.db import migrations, models

extra = [
    migrations.DeleteModel('Choice'),
    migrations.AddField('question', 'archived', models.BooleanField(default=False)),
]


class Migration(migrations.Migration):

    dependencies = [
        ('polls', '0002_question_slug_and_more'),
    ]

    operations = [
        migrations.RemoveField(
            model_name='question',
            name='pub_date',
        ),
        migrations.AddIndex(
            model_name='choice',
            index=models.Index(fields=['question', '-votes'], name='polls_choice_q_votes_idx'),
        ),
    ]

    def describe(self):
        return [migrations.DeleteModel('Question')]
