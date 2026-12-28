data "azurerm_resource_group" "main" {
  name = var.resource_group
}

// resource "azurerm_storage_account" "legacy" {}

resource "azurerm_storage_account" "main" {
  name                     = "st${var.name}"
  resource_group_name      = data.azurerm_resource_group.main.name
  location                 = data.azurerm_resource_group.main.location
  account_tier             = "Standard"
  account_replication_type = "ZRS"

  blob_properties {
    versioning_enabled = true
    delete_retention_policy {
      days = 14
    }
  }

  network_rules {
    default_action = "Deny"
    bypass         = ["AzureServices"]
  }
}

resource "azurerm_storage_container" "data" {
  for_each              = toset(["raw", "curated", "exports"])
  name                  = each.key
  storage_account_name  = azurerm_storage_account.main.name
  container_access_type = "private"
}

resource "azurerm_storage_queue" "jobs" {
  name                 = "jobs"
  storage_account_name = azurerm_storage_account.main.name
}

resource "azurerm_storage_management_policy" "main" {
  storage_account_id = azurerm_storage_account.main.id
  rule {
    name    = "expire-raw"
    enabled = true
    filters {
      prefix_match = ["raw/"]
      blob_types   = ["blockBlob"]
    }
    actions {
      base_blob {
        delete_after_days_since_modification_greater_than = 90
      }
    }
  }
}

removed {
  from = azurerm_storage_share.files
  lifecycle {
    destroy = false
  }
}

output "primary_endpoint" {
  value = azurerm_storage_account.main.primary_blob_endpoint
}
