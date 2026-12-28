terraform {
  required_version = ">= 1.6"
}

resource "google_compute_global_address" "lb" {
  name = "lb-ip"
}

resource "google_compute_managed_ssl_certificate" "app" {
  name = "app-cert"
  managed {
    domains = [var.domain]
  }
}

resource "google_compute_backend_service" "app" {
  name                  = "app"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTP"
  backend {
    group = var.instance_group
  }
  custom_request_headers = ["X-Client-Geo: {client_region}", "X-Note: ${jsonencode({ a = "}" })}"]
}

resource "google_compute_url_map" "app" {
  name            = "app"
  default_service = google_compute_backend_service.app.id
  host_rule {
    hosts        = ["*"]
    path_matcher = "all"
  }
  path_matcher {
    name            = "all"
    default_service = google_compute_backend_service.app.id
    path_rule {
      paths   = ["/static/*", "/*/assets"]
      service = google_compute_backend_service.app.id
    }
  }
}

/*
 * The HTTPS proxy and its forwarding rule.
 */
resource "google_compute_target_https_proxy" "app" {
  name             = "app"
  url_map          = google_compute_url_map.app.id
  ssl_certificates = [google_compute_managed_ssl_certificate.app.id]
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "https"
  target                = google_compute_target_https_proxy.app.id
  port_range            = "443"
  ip_address            = google_compute_global_address.lb.address
  load_balancing_scheme = "EXTERNAL_MANAGED"
}

check "certificate" {
  assert {
    condition     = length(google_compute_managed_ssl_certificate.app.managed[0].domains) > 0
    error_message = "No domains."
  }
}
