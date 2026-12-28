locals {
  resource = "google_compute_instance"
  map = {
    resource = "web"
  }
}

module "labels" {
  source   = "cloudposse/label/null"
  resource = "google_compute_instance"
}

resource "google_compute_instance" "web" {
  name         = "web"
  machine_type = "e2-small"
  zone         = var.zone
  boot_disk {
    initialize_params {
      image = "debian-cloud/debian-12"
    }
  }
  network_interface {
    network = "default"
  }
  metadata = {
    resource       = "web"
    startup-script = "#!/bin/bash\necho 'resource \"google_compute_instance\" \"x\" {'"
  }
  labels = { resource = "web" }
}

resource "google_compute_disk" "data" {
  name = "data"
  zone = var.zone
  size = 100
}

resource "google_compute_attached_disk" "data" {
  disk     = google_compute_disk.data.id
  instance = google_compute_instance.web.id
}
