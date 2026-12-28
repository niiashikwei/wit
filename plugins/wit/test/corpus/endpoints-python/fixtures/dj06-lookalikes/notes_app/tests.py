from django.test import Client, TestCase
from django.urls import resolve, reverse


class NotesTests(TestCase):
    def test_index(self):
        self.assertEqual(self.client.get("/").status_code, 200)

    def test_detail(self):
        self.assertEqual(self.client.get(reverse("detail", args=[1])).status_code, 200)

    def test_print(self):
        r = Client().post("/print/1.pdf")
        self.assertEqual(r.status_code, 200)

    def test_resolve(self):
        self.assertEqual(resolve("/1/").url_name, "detail")
