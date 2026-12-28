resource "google_dns_managed_zone" "private" {
  name       = "internal"
  dns_name   = "internal.example.com."
  visibility = "private"
  private_visibility_config {
    networks {
      network_url = var.network
    }
  }
}

resource "google_dns_record_set" "api" {
  name         = "api.${google_dns_managed_zone.private.dns_name}"
  managed_zone = google_dns_managed_zone.private.name
  type         = "A"
  ttl          = 300
  rrdatas      = ["10.0.0.10"]
}

resource "google_dns_record_set" "db" {
  count        = var.with_db ? 1 : 0
  name         = "db.${google_dns_managed_zone.private.dns_name}"
  managed_zone = google_dns_managed_zone.private.name
  type         = "A"
  ttl          = 300
  rrdatas      = ["10.0.0.20"]
}
