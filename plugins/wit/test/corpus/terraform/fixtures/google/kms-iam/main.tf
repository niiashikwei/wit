resource "google_kms_key_ring" "main" {
  name     = "main"
  location = var.region
}

resource "google_kms_crypto_key" "app" {
  name            = "app"
  key_ring        = google_kms_key_ring.main.id
  rotation_period = "7776000s"
  lifecycle {
    prevent_destroy = true
  }
}

resource "google_kms_crypto_key_iam_member" "encrypter" {
  for_each      = toset(var.encrypters)
  crypto_key_id = google_kms_crypto_key.app.id
  role          = "roles/cloudkms.cryptoKeyEncrypterDecrypter"
  member        = each.value
}

resource "google_service_account" "ci" {
  account_id = "ci"
}

resource "google_service_account_key" "ci" {
  service_account_id = google_service_account.ci.name
}

import {
  to = google_kms_key_ring.legacy
  id = "projects/p/locations/global/keyRings/legacy"
}

removed {
  from = google_kms_crypto_key.old
  lifecycle {
    destroy = false
  }
}

output "ci_key" {
  value     = google_service_account_key.ci.private_key
  sensitive = true
}
