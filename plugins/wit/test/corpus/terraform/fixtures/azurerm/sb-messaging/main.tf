resource "azurerm_servicebus_namespace" "main" {
  name                = "sb-${var.name}"
  location            = var.location
  resource_group_name = var.resource_group
  sku                 = "Standard"
}

resource "azurerm_servicebus_queue" "this" {
  for_each     = toset(var.queues)
  name         = each.value
  namespace_id = azurerm_servicebus_namespace.main.id
}

resource "azurerm_servicebus_topic" "events" {
  name         = "events"
  namespace_id = azurerm_servicebus_namespace.main.id
}

resource "azurerm_servicebus_subscription" "audit" {
  name               = "audit"
  topic_id           = azurerm_servicebus_topic.events.id
  max_delivery_count = 10
}

// A send-only rule for the producers.
resource "azurerm_servicebus_namespace_authorization_rule" "send" {
  name         = "send"
  namespace_id = azurerm_servicebus_namespace.main.id
  listen       = false
  send         = true
  manage       = false
}

removed {
  from = azurerm_servicebus_queue.legacy
  lifecycle {
    destroy = false
  }
}

output "send_connection_string" {
  value     = azurerm_servicebus_namespace_authorization_rule.send.primary_connection_string
  sensitive = true
}
