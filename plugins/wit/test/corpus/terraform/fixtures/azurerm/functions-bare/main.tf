data azurerm_resource_group fn {
  name = "rg-fn"
}

resource random_string suffix { length = 6 }

resource "azurerm_storage_account" "fn" {
  name                     = "stfn${random_string.suffix.result}"
  resource_group_name      = data.azurerm_resource_group.fn.name
  location                 = data.azurerm_resource_group.fn.location
  account_tier             = "Standard"
  account_replication_type = "LRS"
}

resource azurerm_service_plan fn {
  name                = "plan-fn"
  resource_group_name = data.azurerm_resource_group.fn.name
  location            = data.azurerm_resource_group.fn.location
  os_type             = "Linux"
  sku_name            = "Y1"
}

resource azurerm_linux_function_app api {
  name                       = "func-api"
  resource_group_name        = data.azurerm_resource_group.fn.name
  location                   = data.azurerm_resource_group.fn.location
  service_plan_id            = azurerm_service_plan.fn.id
  storage_account_name       = azurerm_storage_account.fn.name
  storage_account_access_key = azurerm_storage_account.fn.primary_access_key
  site_config {}
}

output "function_url" {
  value = "https://${azurerm_linux_function_app.api.default_hostname}/api"
}
