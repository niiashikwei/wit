from django.test import TestCase


class NotesTests(TestCase):
    def test_list(self):
        r = self.client.get("/api/notes/")
        self.assertEqual(r.status_code, 200)

    def test_create(self):
        r = self.client.post("/api/notes/", {"title": "x"})
        self.assertEqual(r.status_code, 201)
