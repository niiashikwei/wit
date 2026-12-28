resource "azurerm_service_plan" "main" {
  name                = "plan-api"
  location            = var.location
  resource_group_name = var.resource_group
  os_type             = "Linux"
  sku_name            = "P1v3"
}

resource "azurerm_application_insights" "main" {
  name                = "appi-api"
  location            = var.location
  resource_group_name = var.resource_group
  application_type    = "web"
}

resource "azurerm_linux_web_app" "api" {
  name                = "app-api"
  location            = var.location
  resource_group_name = var.resource_group
  service_plan_id     = azurerm_service_plan.main.id

  site_config {
    always_on = true
    application_stack {
      node_version = "20-lts"
    }
  }

  app_settings = {
    "APPINSIGHTS_CONNECTION_STRING" = azurerm_application_insights.main.connection_string
    "BANNER"                        = "resource \"azurerm_linux_web_app\" \"banner\" {"
    "PATTERN"                       = "/api/*"
  }
}

resource "azurerm_linux_web_app_slot" "staging" {
  name           = "staging"
  app_service_id = azurerm_linux_web_app.api.id
  site_config {}
}

moved {
  from = azurerm_app_service.api
  to   = azurerm_linux_web_app.api
}

output "default_hostname" {
  value = azurerm_linux_web_app.api.default_hostname
}
