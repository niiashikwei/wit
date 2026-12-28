variable "targets" {
  type = map(string)
}

resource "azurerm_monitor_action_group" "ops" {
  name                = "ag-ops"
  resource_group_name = var.resource_group
  short_name          = "ops"
  email_receiver {
    name          = "oncall"
    email_address = "oncall@example.com"
  }
}

resource "azurerm_monitor_metric_alert" "cpu" {
  for_each            = var.targets
  name                = "cpu-${each.key}"
  resource_group_name = var.resource_group
  scopes              = [each.value]
  criteria {
    metric_namespace = "Microsoft.Compute/virtualMachines"
    metric_name      = "Percentage CPU"
    aggregation      = "Average"
    operator         = "GreaterThan"
    threshold        = 85
  }
  action {
    action_group_id = azurerm_monitor_action_group.ops.id
  }
}

resource "azurerm_monitor_diagnostic_setting" "kv" {
  name                       = "diag-kv"
  target_resource_id         = var.key_vault_id
  log_analytics_workspace_id = var.workspace_id
  dynamic "enabled_log" {
    for_each = ["AuditEvent", "AzurePolicyEvaluationDetails"]
    content {
      category = enabled_log.value
    }
  }
}

resource "azurerm_monitor_scheduled_query_rules_alert_v2" "errors" {
  name                 = "errors"
  resource_group_name  = var.resource_group
  location             = var.location
  scopes               = [var.workspace_id]
  severity             = 2
  evaluation_frequency = "PT5M"
  window_duration      = "PT5M"
  criteria {
    query = <<-QUERY
      AppExceptions
      | where Message has 'resource "azurerm_monitor" "kql" {'
      | summarize count() by bin(TimeGenerated, 5m)
      QUERY
    time_aggregation_method = "Count"
    operator                = "GreaterThan"
    threshold               = 10
  }
  action {
    action_groups = [azurerm_monitor_action_group.ops.id]
  }
}
