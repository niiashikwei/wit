variable "instances" {
  type = map(object({ id = string, threshold = number }))
}

variable "log_group" {
  type = string
}

variable "primary_instance" {
  type = string
}
