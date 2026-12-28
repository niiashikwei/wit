variable "name" {
  type = string
}

variable "region" {
  type = string
}

variable "tier" {
  type    = string
  default = "db-custom-2-7680"
}

variable "network_id" {
  type = string
}
