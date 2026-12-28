data "azurerm_resource_group" "db" {
  name = var.resource_group
}

locals {
  containers = {
    items  = "/tenantId"
    orders = "/customerId"
  }
}

resource "azurerm_cosmosdb_account" "main" {
  name                = "cosmos-${var.name}"
  location            = data.azurerm_resource_group.db.location
  resource_group_name = data.azurerm_resource_group.db.name
  offer_type          = "Standard"
  kind                = "GlobalDocumentDB"

  consistency_policy {
    consistency_level = "Session"
  }

  dynamic "geo_location" {
    for_each = var.regions
    content {
      location          = geo_location.value
      failover_priority = geo_location.key
    }
  }
}

resource "azurerm_cosmosdb_sql_database" "app" {
  name                = "app"
  resource_group_name = azurerm_cosmosdb_account.main.resource_group_name
  account_name        = azurerm_cosmosdb_account.main.name
}

resource "azurerm_cosmosdb_sql_container" "items" {
  for_each            = local.containers
  name                = each.key
  resource_group_name = azurerm_cosmosdb_account.main.resource_group_name
  account_name        = azurerm_cosmosdb_account.main.name
  database_name       = azurerm_cosmosdb_sql_database.app.name
  partition_key_paths = [each.value]
}

resource "azurerm_private_dns_zone" "cosmos" {
  name                = "privatelink.documents.azure.com"
  resource_group_name = data.azurerm_resource_group.db.name
}

moved {
  from = azurerm_cosmosdb_sql_container.main
  to   = azurerm_cosmosdb_sql_container.items
}
