data "azurerm_client_config" "current" {}

locals {
  pools = {
    system = { vm_size = "Standard_D4s_v5", count = 3 }
    batch  = { vm_size = "Standard_F8s_v2", count = 2 }
  }
}

module "acr" {
  source              = "Azure/avm-res-containerregistry-registry/azurerm"
  name                = "acrplatform"
  resource_group_name = var.resource_group
}

resource "azurerm_log_analytics_workspace" "main" {
  name                = "law-aks"
  location            = var.location
  resource_group_name = var.resource_group
  sku                 = "PerGB2018"
  retention_in_days   = 30
}

resource "azurerm_kubernetes_cluster" "main" {
  name                = "aks-main"
  location            = var.location
  resource_group_name = var.resource_group
  dns_prefix          = "aksmain"
  description_note    = "resource \"azurerm_kubernetes_cluster\" \"shadow\" {}"

  default_node_pool {
    name       = "default"
    node_count = 3
    vm_size    = "Standard_D4s_v5"
  }

  identity {
    type = "SystemAssigned"
  }

  oms_agent {
    log_analytics_workspace_id = azurerm_log_analytics_workspace.main.id
  }

  lifecycle {
    ignore_changes = [default_node_pool[0].node_count]
  }
}

resource "azurerm_kubernetes_cluster_node_pool" "user" {
  for_each              = local.pools
  name                  = each.key
  kubernetes_cluster_id = azurerm_kubernetes_cluster.main.id
  vm_size               = each.value.vm_size
  node_count            = each.value.count
}

resource "azurerm_role_assignment" "acr_pull" {
  principal_id         = azurerm_kubernetes_cluster.main.kubelet_identity[0].object_id
  role_definition_name = "AcrPull"
  scope                = module.acr.resource_id
}
