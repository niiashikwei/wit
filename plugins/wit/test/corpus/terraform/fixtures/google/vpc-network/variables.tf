variable "project" {
  type = string
}

variable "region" {
  type    = string
  default = "europe-west1"
}

variable "subnets" {
  type = map(string)
}

variable "ports" {
  type    = list(string)
  default = ["22"]
}
