from django.test import Client, TestCase


class ShopTests(TestCase):
    def setUp(self):
        self.c = Client()

    def test_catalog(self):
        self.assertEqual(self.c.get("/shop/").status_code, 200)

    def test_checkout(self):
        self.assertEqual(self.c.post("/shop/checkout/", {}).status_code, 302)
