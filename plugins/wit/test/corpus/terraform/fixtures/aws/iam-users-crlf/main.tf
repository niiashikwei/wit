// IAM for the CI user (this file has CRLF line endings).
// resource "aws_iam_user" "old_ci" {}
locals {
  policies = {
    deploy = "arn:aws:iam::aws:policy/PowerUserAccess"
  }
}

resource "aws_iam_group" "ops" {
  name = "ops"
}

resource "aws_iam_user" "ci" {
  name = "ci"
  path = "/system/"
}

resource "aws_iam_access_key" "ci" {
  user = aws_iam_user.ci.name
}

resource "aws_iam_policy" "deploy" {
  name = "deploy"
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["ecr:*"], Resource = "*" }]
  })
}

resource "aws_iam_user_policy_attachment" "ci" {
  for_each   = merge(local.policies, { custom = aws_iam_policy.deploy.arn })
  user       = aws_iam_user.ci.name
  policy_arn = each.value
}

output "ci_secret" {
  value     = aws_iam_access_key.ci.secret
  sensitive = true
}
