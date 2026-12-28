resource "google_storage_bucket" "data" {
  name                        = "${var.project}-data"
  location                    = "EU"
  uniform_bucket_level_access = true
  lifecycle_rule {
    condition {
      age = 30
    }
    action {
      type          = "SetStorageClass"
      storage_class = "NEARLINE"
    }
  }
  lifecycle {
    prevent_destroy = true
  }
}

resource "google_storage_bucket" "logs" {
  name     = "${var.project}-logs"
  location = "EU"
  logging {
    log_bucket = "${var.project}-audit"
  }
}

resource "google_storage_bucket_iam_member" "reader" {
  for_each = toset(var.readers)
  bucket   = google_storage_bucket.data.name
  role     = "roles/storage.objectViewer"
  member   = each.value
}

resource "google_storage_bucket_object" "readme" {
  name    = "README.md"
  bucket  = google_storage_bucket.data.name
  content = <<-EOT
    # Data bucket
    Managed by Terraform. Example:

        resource "google_storage_bucket_object" "example" {
          name = "x"
        }
    EOT
}

removed {
  from = google_storage_bucket.tmp
  lifecycle {
    destroy = false
  }
}

output "data_bucket" {
  value = google_storage_bucket.data.url
}
