# A stale copy of a resource block; Terraform never reads a .tfvars file as configuration.
resource "google_kms_crypto_key" "from_tfvars" {
  name = "old"
}
