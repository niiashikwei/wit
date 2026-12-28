data "azurerm_client_config" "current" {}

resource "azurerm_key_vault" "main" {
  name                       = "kv-${var.name}"
  location                   = var.location
  resource_group_name        = var.resource_group
  tenant_id                  = data.azurerm_client_config.current.tenant_id
  sku_name                   = "standard"
  purge_protection_enabled   = true

  dynamic "access_policy" {
    for_each = var.readers
    content {
      tenant_id          = data.azurerm_client_config.current.tenant_id
      object_id          = access_policy.value
      secret_permissions = ["Get", "List"]
    }
  }
}

resource "azurerm_key_vault_access_policy" "app" {
  key_vault_id    = azurerm_key_vault.main.id
  tenant_id       = data.azurerm_client_config.current.tenant_id
  object_id       = var.app_object_id
  key_permissions = ["Get", "WrapKey", "UnwrapKey"]
}

resource "azurerm_key_vault_key" "cmk" {
  name         = "cmk"
  key_vault_id = azurerm_key_vault.main.id
  key_type     = "RSA"
  key_size     = 3072
  key_opts     = ["wrapKey", "unwrapKey"]
  rotation_policy {
    automatic {
      time_before_expiry = "P30D"
    }
  }
}

resource "azurerm_private_endpoint" "kv" {
  name                = "pe-kv"
  location            = var.location
  resource_group_name = var.resource_group
  subnet_id           = var.subnet_id
  private_service_connection {
    name                           = "kv"
    private_connection_resource_id = azurerm_key_vault.main.id
    subresource_names              = ["vault"]
    is_manual_connection           = false
  }
}

import {
  to = azurerm_key_vault_secret.imported
  id = "https://kv-main.vault.azure.net/secrets/imported/0123"
}

check "vault_reachable" {
  assert {
    condition     = azurerm_key_vault.main.vault_uri != ""
    error_message = "The vault has no URI."
  }
}
