# An old main.tf saved under the wrong name; Terraform never loads a .tfvars file as configuration.
resource "aws_db_instance" "replica" {
  replicate_source_db = "app-db"
}
