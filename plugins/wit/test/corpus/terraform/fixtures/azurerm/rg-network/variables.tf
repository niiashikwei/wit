variable "name" {
  type = string
}

variable "location" {
  type    = string
  default = "westeurope"
}

variable "rules" {
  type = map(object({ priority = number, port = string }))
}
