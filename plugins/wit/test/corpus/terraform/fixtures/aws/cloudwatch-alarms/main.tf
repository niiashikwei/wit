resource "aws_sns_topic" "alerts" {
  name = "alerts"
}

resource "aws_cloudwatch_metric_alarm" "cpu" {
  for_each            = var.instances
  alarm_name          = "cpu-high-${each.key}"
  comparison_operator = "GreaterThanThreshold"
  evaluation_periods  = 2
  metric_name         = "CPUUtilization"
  namespace           = "AWS/EC2"
  period              = 300
  statistic           = "Average"
  threshold           = each.value.threshold
  alarm_actions       = [aws_sns_topic.alerts.arn]
  dimensions = {
    InstanceId = each.value.id
  }
}

resource "aws_cloudwatch_log_metric_filter" "errors" {
  name           = "errors"
  log_group_name = var.log_group
  pattern        = "{ $.level = \"error\" && $.msg = \"resource \\\"x\\\" failed\" }"
  metric_transformation {
    name      = "Errors"
    namespace = "App"
    value     = "1"
  }
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = "main"
  dashboard_body = <<EOT
{
  "widgets": [
    {
      "type": "metric",
      "properties": {
        "title": "resource \"aws_cloudwatch_dashboard\" \"inner\" {",
        "metrics": [["AWS/EC2", "CPUUtilization", "InstanceId", "${var.primary_instance}"]]
      }
    }
  ]
}
EOT
}
