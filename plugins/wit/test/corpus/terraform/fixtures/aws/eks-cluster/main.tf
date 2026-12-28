data "aws_caller_identity" "current" {}

module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "5.8.1"
  name    = "eks"
  cidr    = "10.20.0.0/16"
}

resource "aws_iam_role" "cluster" {
  name               = "eks-cluster"
  assume_role_policy = data.aws_iam_policy_document.eks_assume.json
}

resource "aws_iam_role_policy_attachment" "cluster" {
  for_each = toset([
    "arn:aws:iam::aws:policy/AmazonEKSClusterPolicy",
    "arn:aws:iam::aws:policy/AmazonEKSVPCResourceController",
  ])
  role       = aws_iam_role.cluster.name
  policy_arn = each.value
}

resource "aws_cloudwatch_log_group" "eks" {
  name              = "/aws/eks/main/cluster"
  retention_in_days = 30
}

resource "aws_eks_cluster" "main" {
  name     = "main"
  role_arn = aws_iam_role.cluster.arn
  vpc_config {
    subnet_ids = module.vpc.private_subnets
  }
  enabled_cluster_log_types = ["api", "audit"]
  depends_on = [
    aws_iam_role_policy_attachment.cluster,
    aws_cloudwatch_log_group.eks,
  ]
}

resource "aws_iam_role" "node" {
  name               = "eks-node"
  assume_role_policy = data.aws_iam_policy_document.node_assume.json
}

resource "aws_eks_node_group" "default" {
  for_each        = var.node_groups
  cluster_name    = aws_eks_cluster.main.name
  node_group_name = each.key
  node_role_arn   = aws_iam_role.node.arn
  subnet_ids      = module.vpc.private_subnets
  instance_types  = each.value.instance_types
  scaling_config {
    desired_size = each.value.desired
    max_size     = each.value.max
    min_size     = each.value.min
  }
  lifecycle {
    ignore_changes = [scaling_config[0].desired_size]
  }
}

import {
  to = aws_iam_role.imported_admin
  id = "eks-admin"
}
