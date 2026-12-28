terraform {
  backend "gcs" {
    bucket = "tf-state-org"
    prefix = "projects/team-a"
  }
}

provider "google" {
  alias = "billing"
  user_project_override = true
}

data google_billing_account acct {
  display_name = "Main"
  open         = true
}

resource google_folder team {
  display_name = "team-a"
  parent       = "organizations/${var.org_id}"
}

resource google_project project {
  name            = "team-a-prod"
  project_id      = "team-a-prod-${random_id.suffix.hex}"
  folder_id       = google_folder.team.name
  billing_account = data.google_billing_account.acct.id
}

resource "random_id" "suffix" { byte_length = 2 }

resource "google_project_service" "apis" {
  for_each           = toset(["compute.googleapis.com", "container.googleapis.com"])
  project            = google_project.project.project_id
  service            = each.value
  disable_on_destroy = false
}

resource "google_project_iam_binding" "owners" {
  project = google_project.project.project_id
  role    = "roles/owner"
  members = var.owners
}
