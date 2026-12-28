terraform {
  required_version = ">= 1.7"
}

resource "azurerm_cdn_frontdoor_profile" "main" {
  name                = "afd-${var.name}"
  resource_group_name = var.resource_group
  sku_name            = "Standard_AzureFrontDoor"
}

resource "azurerm_cdn_frontdoor_endpoint" "main" {
  name                     = "ep-${var.name}"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
}

resource "azurerm_cdn_frontdoor_origin_group" "main" {
  name                     = "og-app"
  cdn_frontdoor_profile_id = azurerm_cdn_frontdoor_profile.main.id
  load_balancing {}
  health_probe {
    path     = "/health"
    protocol = "Https"
  }
}

resource "azurerm_cdn_frontdoor_origin" "app" {
  name                           = "app"
  cdn_frontdoor_origin_group_id  = azurerm_cdn_frontdoor_origin_group.main.id
  host_name                      = var.origin_host
  origin_host_header             = var.origin_host
  certificate_name_check_enabled = true
  enabled                        = true
}

/* routes */ resource "azurerm_cdn_frontdoor_route" "main" {
  name                          = "default"
  cdn_frontdoor_endpoint_id     = azurerm_cdn_frontdoor_endpoint.main.id
  cdn_frontdoor_origin_group_id = azurerm_cdn_frontdoor_origin_group.main.id
  cdn_frontdoor_origin_ids      = [azurerm_cdn_frontdoor_origin.app.id]
  patterns_to_match             = ["/*"]
  supported_protocols           = ["Http", "Https"]
  link_to_default_domain        = "${var.name}" != "" ? true : false
}

import {
  to = azurerm_cdn_frontdoor_rule_set.imported
  id = "/subscriptions/0000/resourceGroups/rg/providers/Microsoft.Cdn/profiles/afd/ruleSets/rules"
}
