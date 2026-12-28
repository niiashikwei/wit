locals {
  # resource "aws_ssm_parameter" "in_locals" {}
  params = {
    "/app/url"   = "https://example.com/path//double"
    "/app/glob"  = "logs/*"
    "/app/heredoc" = "<<EOT"
  }
}

resource "aws_ssm_parameter" "app" {
  for_each = local.params
  name     = each.key
  type     = "String"
  value    = each.value
}

resource "aws_ssm_parameter" "hash" {
  name  = "/app/hash"
  type  = "String"
  value = "#not-a-comment"
}

resource "aws_ssm_parameter" "template" {
  name  = "/app/template"
  type  = "String"
  value = "$${literal} and %%{ literal } and ${var.env == "prod" ? "}" : "{"}"
}

resource "aws_ssm_parameter" "after_tricks" {
  name  = "/app/after"
  type  = "String"
  value = "*/"
}

resource "aws_ssm_document" "runbook" {
  name          = "runbook"
  document_type = "Command"
  content = <<DOC
schemaVersion: "2.2"
description: "resource \"aws_ssm_document\" \"inner\" {"
mainSteps:
  - action: aws:runShellScript
    name: run
    inputs:
      runCommand:
        - echo "}"
DOC
}
