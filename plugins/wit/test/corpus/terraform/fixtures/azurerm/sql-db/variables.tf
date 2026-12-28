variable "name" {
  type = string
}

variable "sku" {
  type    = string
  default = "S1"
}

variable "resource_group" {
  type = string
}

variable "location" {
  type = string
}

variable "key_vault_id" {
  type = string
}
