data aws_ami al2023 {
  most_recent = true
  owners      = ["amazon"]
}

provider "aws" {
  alias  = "ops"
  region = "eu-west-1"
}

resource tls_private_key ops {
  algorithm = "ED25519"
}

resource "aws_key_pair" "ops" { public_key = tls_private_key.ops.public_key_openssh }

resource aws_instance bastion {
  ami           = data.aws_ami.al2023.id
  instance_type = "t3.micro"
  key_name      = aws_key_pair.ops.key_name
  tags = {
    resource = "bastion"
    Name     = "bastion-${var.env}"
  }
}

resource "aws_eip" "bastion" { instance = aws_instance.bastion.id }

resource "aws_security_group_rule" "ssh" {
  type              = "ingress"
  from_port         = 22
  to_port           = 22
  protocol          = "tcp"
  cidr_blocks       = var.admin_cidrs
  security_group_id = aws_instance.bastion.vpc_security_group_ids[0]
}
