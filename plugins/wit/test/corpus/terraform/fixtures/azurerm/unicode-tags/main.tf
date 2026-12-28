# Ressourcen für das Team — résumé of the stack. 日本語のコメント
# resource "azurerm_resource_group" "kommentar" {}

resource "azurerm_resource_group" "team" {
  name     = "rg-équipe"
  location = "francecentral"
  tags = {
    "propriétaire" = "Zoë Ångström"
    "説明"          = "resource \"azurerm_resource_group\" \"説明\" {}"
    emoji          = "🚀"
  }
}

resource "azurerm_user_assigned_identity" "team" {
  name                = "id-équipe"
  location            = azurerm_resource_group.team.location
  resource_group_name = azurerm_resource_group.team.name
}

resource "azurerm_role_assignment" "team_reader" {
  scope                = azurerm_resource_group.team.id
  role_definition_name = "Reader"
  principal_id         = azurerm_user_assigned_identity.team.principal_id
  description          = <<-TEXT
    Lecture seule — « resource » n'est qu'un mot ici.
    resource "azurerm_role_assignment" "dans_heredoc" {
    }
  TEXT
}
