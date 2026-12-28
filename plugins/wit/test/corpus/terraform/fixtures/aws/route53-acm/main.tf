data "aws_route53_zone" "parent" {
  name = "example.com."
}

resource "aws_route53_zone" "main" {
  name = "app.example.com"
}

resource "aws_acm_certificate" "main" {
  domain_name               = "app.example.com"
  subject_alternative_names = ["*.app.example.com"]
  validation_method         = "DNS"
  lifecycle {
    create_before_destroy = true
  }
}

/* resource "aws_route53_record" "manual" {
     zone_id = "Z123"
   } */

resource "aws_route53_record" "validation" {
  for_each = {
    for dvo in aws_acm_certificate.main.domain_validation_options : dvo.domain_name => {
      name   = dvo.resource_record_name
      record = dvo.resource_record_value
      type   = dvo.resource_record_type
    }
  }
  zone_id = aws_route53_zone.main.zone_id
  name    = each.value.name
  records = [each.value.record]
  ttl     = 60
  type    = each.value.type
}

resource "aws_acm_certificate_validation" "main" {
  certificate_arn         = aws_acm_certificate.main.arn
  validation_record_fqdns = [for r in aws_route53_record.validation : r.fqdn]
}

resource "aws_route53_record" "ns" {
  zone_id = data.aws_route53_zone.parent.zone_id
  name    = "app"
  type    = "NS"
  ttl     = 300
  records = aws_route53_zone.main.name_servers
}

moved {
  from = aws_route53_record.cert_validation
  to   = aws_route53_record.validation
}
