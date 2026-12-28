variable "email" {
  type = string
}

resource "google_monitoring_notification_channel" "email" {
  display_name = "On-call"
  type         = "email"
  labels = {
    email_address = var.email
  }
}

resource "google_logging_metric" "errors" {
  name   = "errors"
  filter = "severity>=ERROR AND textPayload:\"resource \\\"google\\\" {\""
  metric_descriptor {
    metric_kind = "DELTA"
    value_type  = "INT64"
  }
}

resource "google_monitoring_alert_policy" "cpu" {
  display_name = "High CPU"
  combiner     = "OR"
  conditions {
    display_name = "cpu > 80%"
    condition_threshold {
      filter          = "resource.type = \"gce_instance\" AND metric.type = \"compute.googleapis.com/instance/cpu/utilization\""
      comparison      = "COMPARISON_GT"
      threshold_value = 0.8
      duration        = "300s"
    }
  }
  documentation {
    mime_type = "text/markdown"
    content   = <<-EOT
      ## High CPU
      Check `resource "google_compute_instance" "runbook" {` in the runbook.
      %{ if var.email != "" }Page ${var.email}.%{ endif }
    EOT
  }
  notification_channels = [google_monitoring_notification_channel.email.id]
}

resource "google_monitoring_dashboard" "main" {
  dashboard_json = jsonencode({
    displayName = "Main"
    gridLayout = {
      widgets = [{ title = "resource { braces }" }]
    }
  })
}
