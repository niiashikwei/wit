variable "name" {
  type = string
}

variable "cidr" {
  type    = string
  default = "10.10.0.0/16"
}

variable "location" {
  type    = string
  default = "westeurope"
}

variable "resource_group" {
  type    = string
  default = "rg-spoke"
}

variable "hub_resource_group" {
  type    = string
  default = "rg-hub"
}

variable "hub_vnet_id" {
  type = string
}

variable "hub_vnet_name" {
  type = string
}

variable "firewall_ip" {
  type    = string
  default = "10.0.1.4"
}
