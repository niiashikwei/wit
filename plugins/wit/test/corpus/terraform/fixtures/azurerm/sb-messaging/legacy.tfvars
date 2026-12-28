# Copied from an old module by mistake; a .tfvars file is never read as configuration.
resource "azurerm_servicebus_queue" "from_tfvars" {
  name = "old"
}
