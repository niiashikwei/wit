provider "google" {
  project = var.host_project
}

resource "google_compute_shared_vpc_host_project" "host" {
  project = var.host_project
}

resource "google_compute_shared_vpc_service_project" "svc" {
  for_each        = toset(var.service_projects)
  host_project    = google_compute_shared_vpc_host_project.host.project
  service_project = each.value
}

module "private_dns" {
  source  = "./modules/zone-dns"
  project = var.host_project
  network = var.network_self_link
}
