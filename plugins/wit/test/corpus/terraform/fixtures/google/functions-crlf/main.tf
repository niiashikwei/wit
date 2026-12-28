data "archive_file" "source" {
  type        = "zip"
  source_dir  = "${path.module}/fn"
  output_path = "${path.module}/fn.zip"
}

variable "schedule" {
  type    = string
  default = "0 3 * * *"
}

resource "google_storage_bucket" "source" {
  name     = "${var.project}-fn-source"
  location = "EU"
}

resource "google_storage_bucket_object" "archive" {
  name   = "fn-${data.archive_file.source.output_md5}.zip"
  bucket = google_storage_bucket.source.name
  source = data.archive_file.source.output_path
}

resource "google_cloudfunctions2_function" "handler" {
  name     = "nightly"
  location = var.region
  build_config {
    runtime     = "python312"
    entry_point = "main"
    source {
      storage_source {
        bucket = google_storage_bucket.source.name
        object = google_storage_bucket_object.archive.name
      }
    }
  }
  service_config {
    max_instance_count = 1
  }
}

resource "google_cloud_scheduler_job" "nightly" {
  name     = "nightly"
  schedule = var.schedule
  http_target {
    uri         = google_cloudfunctions2_function.handler.service_config[0].uri
    http_method = "POST"
    body        = base64encode("{\"resource\": \"nightly\"}")
  }
}

output "function_uri" {
  value = google_cloudfunctions2_function.handler.service_config[0].uri
}
