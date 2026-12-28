data "google_client_config" "default" {}

locals {
  roles = [
    "roles/logging.logWriter",
    "roles/monitoring.metricWriter",
  ]
  banner = "resource \"google_container_cluster\" \"from_string\" {"
}

module "gke_auth" {
  source       = "terraform-google-modules/kubernetes-engine/google//modules/auth"
  project_id   = var.project
  cluster_name = google_container_cluster.primary.name
  location     = var.region
}

resource "google_service_account" "gke" {
  account_id   = "gke-nodes"
  display_name = "GKE nodes"
}

resource "google_project_iam_member" "gke" {
  for_each = toset(local.roles)
  project  = var.project
  role     = each.value
  member   = "serviceAccount:${google_service_account.gke.email}"
}

resource "google_container_cluster" "primary" {
  name                     = "primary"
  location                 = var.region
  remove_default_node_pool = true
  initial_node_count       = 1
  networking_mode          = "VPC_NATIVE"
  ip_allocation_policy {}
  release_channel {
    channel = "REGULAR"
  }
  lifecycle {
    ignore_changes = [node_config]
  }
}

resource "google_container_node_pool" "primary" {
  for_each   = var.pools
  name       = each.key
  cluster    = google_container_cluster.primary.id
  node_count = each.value.count
  node_config {
    machine_type    = each.value.machine_type
    service_account = google_service_account.gke.email
    oauth_scopes    = ["https://www.googleapis.com/auth/cloud-platform"]
  }
  autoscaling {
    min_node_count = 1
    max_node_count = each.value.max
  }
}
