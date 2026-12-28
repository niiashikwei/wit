from django.test import TestCase
from django.urls import reverse


class QuestionIndexViewTests(TestCase):
    def test_no_questions(self):
        response = self.client.get(reverse("polls:index"))
        self.assertEqual(response.status_code, 200)

    def test_vote(self):
        response = self.client.post("/polls/1/vote/", {"choice": 1})
        self.assertEqual(response.status_code, 302)
