resource "google_service_account" "run" {
  account_id = "run-api"
}

resource "google_artifact_registry_repository" "images" {
  location      = var.region
  repository_id = "images"
  format        = "DOCKER"
}

resource "google_cloud_run_v2_service" "api" {
  name     = "api"
  location = var.region
  template {
    service_account = google_service_account.run.email
    containers {
      image = "${var.region}-docker.pkg.dev/${var.project}/images/api:${var.tag}"
      dynamic "env" {
        for_each = var.env
        content {
          name  = env.key
          value = env.value
        }
      }
      startup_probe {
        http_get {
          path = "/healthz"
        }
      }
    }
  }
  lifecycle {
    ignore_changes = [client, client_version]
  }
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.api.name
  location = google_cloud_run_v2_service.api.location
  role     = "roles/run.invoker"
  member   = "allUsers"
}

moved {
  from = google_cloud_run_service.api
  to   = google_cloud_run_v2_service.api
}

check "service_ready" {
  data "http" "health" {
    url = "${google_cloud_run_v2_service.api.uri}/healthz"
  }
  assert {
    condition     = data.http.health.status_code == 200
    error_message = "API is not healthy"
  }
}

output "url" {
  value       = google_cloud_run_v2_service.api.uri
  description = <<EOT
The service URL.
resource "google_cloud_run_v2_service" "in_description" {}
EOT
}
