data "google_project" "current" {}

locals {
  subscriber = "serviceAccount:service-${data.google_project.current.number}@gcp-sa-pubsub.iam.gserviceaccount.com"
}

resource "google_pubsub_topic" "events" {
  name = "events"
  message_retention_duration = "86400s"
}

resource "google_pubsub_topic" "dead_letter" {
  name = "events-dead-letter"
}

// resource "google_pubsub_subscription" "draft" {}
resource "google_pubsub_subscription" "worker" {
  name  = "worker"
  topic = google_pubsub_topic.events.id
  dead_letter_policy {
    dead_letter_topic     = google_pubsub_topic.dead_letter.id
    max_delivery_attempts = 5
  }
  retry_policy {
    minimum_backoff = "10s"
  }
  filter = "attributes.kind = \"order\""
}

resource "google_pubsub_subscription_iam_member" "sub" {
  subscription = google_pubsub_subscription.worker.name
  role         = "roles/pubsub.subscriber"
  member       = local.subscriber
}

import {
  to = google_pubsub_topic.imported
  id = "projects/p/topics/legacy"
}
