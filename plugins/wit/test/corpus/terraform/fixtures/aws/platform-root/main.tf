terraform {
  backend "s3" {
    bucket = "tf-state-platform"
    key    = "platform/terraform.tfstate"
    region = "us-east-1"
  }
}

provider "aws" {
  region = var.region
}

resource "aws_kms_key" "main" {
  description             = "platform key"
  deletion_window_in_days = 14
  enable_key_rotation     = true
}

resource "aws_kms_alias" "main" {
  name          = "alias/platform"
  target_key_id = aws_kms_key.main.key_id
}

module "storage" {
  source  = "./modules/storage"
  name    = "platform-artifacts"
  kms_key = aws_kms_key.main.arn
}

output "artifacts_bucket" {
  value = module.storage.bucket_id
}
